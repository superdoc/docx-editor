import type { FontMeasureContext } from '@superdoc/font-system';
import { canMeasureVisualBidi, measureVisualBidiLine, type MeasuredVisualBidiLine } from './visual-bidi-geometry.js';
import type {
  FlowBlock,
  Fragment,
  Layout,
  LayoutStoryLocator,
  Line,
  Measure,
  NeutralFragmentGeometry,
  NeutralGeometryDiagnostic,
  NeutralLineGeometry,
  NeutralLineGeometryFlags,
  NeutralSegmentGeometry,
  NeutralSegmentGeometryReadback,
  NeutralTextDirection,
  ParaFragment,
  ParagraphBlock,
  ParagraphMeasure,
} from '@superdoc/contracts';
import {
  LAYOUT_SEGMENT_GEOMETRY_SCHEMA,
  adjustAvailableWidthForTextIndent,
  bodyStoryLocator,
  buildLayoutSourceIdentityForFragment,
  getFirstLineIndentOffset,
  getParagraphInlineDirection,
  interCharacterJustifyAdvanceBeforeOffset,
  sliceRunsForLine,
  usesPositionedTextGeometry,
} from '@superdoc/contracts';
import { calculatePageTopFallback, findBlockIndexByFragmentId } from './position-hit.js';
import { lineHasComplexBidiContent } from './rtl-text-geometry.js';
import { countSpaces, getJustifyAdjustment, type JustifyAdjustment } from './line-justify-adjustment.js';
import {
  calculateTextStartIndent,
  extractParagraphIndent,
  getWordLayoutConfig,
  isListItem,
} from './list-indent-utils.js';
import type { PageGeometryHelper } from './page-geometry-helper';

export type CollectSegmentGeometryOptions = {
  /**
   * Story locator for the layout being read. Defaults to body. Pass the
   * header/footer/footnote/endnote locator when collecting geometry for a
   * non-body story layout so identity stays story-correct.
   */
  story?: LayoutStoryLocator;
  /**
   * Optional `PageGeometryHelper` for page-top lookups. Strongly recommended so
   * vertical geometry matches selection rendering exactly. Falls back to
   * `calculatePageTopFallback` when omitted.
   */
  geometryHelper?: PageGeometryHelper;
  /** Exact page interval/window to read; omitted means every page. */
  pageIndices?: readonly number[];
  /** Bounded page-top lookup used with `pageIndices` without building a whole-document helper cache. */
  pageTopAt?: (pageIndex: number) => number;
};

const resolveAvailableWidth = (
  block: ParagraphBlock,
  line: Line,
  fragmentWidth: number,
  isFirstLine: boolean,
  isListItemFlag: boolean,
  markerTextWidth: number | undefined,
): number => {
  const indent = extractParagraphIndent(block.attrs?.indent);
  let effectiveLeft = indent.left;

  const wordLayout = getWordLayoutConfig(block);
  const isListParagraph = Boolean(block.attrs?.numberingProperties) || Boolean(wordLayout?.marker);
  if (isListParagraph) {
    const explicitTextStart =
      typeof wordLayout?.marker?.textStartX === 'number' && Number.isFinite(wordLayout.marker.textStartX)
        ? wordLayout.marker.textStartX
        : typeof wordLayout?.textStartPx === 'number' && Number.isFinite(wordLayout.textStartPx)
          ? wordLayout.textStartPx
          : undefined;
    if (typeof explicitTextStart === 'number' && explicitTextStart > indent.left) {
      effectiveLeft = explicitTextStart;
    }
  }

  const fallbackAvailableWidth = Math.max(0, fragmentWidth - (effectiveLeft + indent.right));
  let availableWidth =
    line.maxWidth != null && indent.left >= 0
      ? Math.min(line.maxWidth, fallbackAvailableWidth)
      : fallbackAvailableWidth;

  const hasRenderedMarkerText = isListItemFlag && (markerTextWidth ?? 0) > 0;
  if (isFirstLine && !hasRenderedMarkerText) {
    const suppressFLI = (block.attrs as Record<string, unknown> | undefined)?.suppressFirstLineIndent === true;
    const firstLineOffset = getFirstLineIndentOffset(block.attrs?.indent, suppressFLI);
    availableWidth = adjustAvailableWidthForTextIndent(availableWidth, firstLineOffset, line.maxWidth);
  }

  return availableWidth;
};

const resolveAlignmentOffset = (alignment: string | undefined, availableWidth: number, lineWidth: number): number => {
  if (alignment === 'center') return Math.max(0, (availableWidth - lineWidth) / 2);
  if (alignment === 'right') return Math.max(0, availableWidth - lineWidth);
  return 0;
};

const NO_JUSTIFY: JustifyAdjustment = {
  extraPerSpace: 0,
  totalSpaces: 0,
  interCharacterSpacing: 0,
  interCharacterBoundaries: [],
};

const resolveLineSegments = (
  block: ParagraphBlock,
  line: Line,
  originX: number,
  alignmentOffset: number,
  tabAligned: boolean,
  justify: JustifyAdjustment = NO_JUSTIFY,
): NeutralSegmentGeometry[] => {
  const segments = line.segments;
  if (!segments || segments.length === 0) return [];

  const advanceAt = (lineCharOffset: number, spacesBefore: number): number =>
    justify.extraPerSpace !== 0
      ? justify.extraPerSpace * spacesBefore
      : interCharacterJustifyAdvanceBeforeOffset(
          justify.interCharacterBoundaries,
          lineCharOffset,
          justify.interCharacterSpacing,
        );

  const out: NeutralSegmentGeometry[] = [];
  let runningX = tabAligned ? 0 : alignmentOffset;
  let spaceTally = 0;
  let lineCharOffset = 0;
  segments.forEach((segment, segmentIndex) => {
    const segStartX = segment.x !== undefined ? segment.x : runningX;
    const run = block.runs[segment.runIndex];
    const segmentText = run && 'text' in run && typeof run.text === 'string' ? run.text : undefined;
    const spacesInSegment =
      justify.extraPerSpace !== 0 && segmentText != null && !('vanish' in run && run.vanish)
        ? countSpaces(segmentText.slice(segment.fromChar, segment.toChar))
        : 0;
    const segmentCharLength = segment.toChar - segment.fromChar;
    const advanceBefore = advanceAt(lineCharOffset, spaceTally);
    const advanceAfter = advanceAt(lineCharOffset + segmentCharLength, spaceTally + spacesInSegment);
    runningX = segStartX + segment.width;
    out.push({
      segmentIndex,
      runIndex: segment.runIndex,
      fromChar: segment.fromChar,
      toChar: segment.toChar,
      x: originX + segStartX + advanceBefore,
      width: segment.width + (advanceAfter - advanceBefore),
    });
    spaceTally += spacesInSegment;
    lineCharOffset += segmentCharLength;
  });
  return out;
};

const resolveLineSegmentsRtl = (line: Line, contentLeft: number, contentWidth: number): NeutralSegmentGeometry[] => {
  const segments = line.segments;
  if (!segments || segments.length === 0) return [];

  let advance = 0;
  const mirrored: NeutralSegmentGeometry[] = segments.map((segment, segmentIndex) => {
    const logicalStart = advance;
    advance += segment.width;
    return {
      segmentIndex,
      runIndex: segment.runIndex,
      fromChar: segment.fromChar,
      toChar: segment.toChar,
      x: contentLeft + contentWidth - (logicalStart + segment.width),
      width: segment.width,
    };
  });
  mirrored.sort((left, right) => left.x - right.x);
  return mirrored;
};

const buildParagraphLineGeometry = (
  block: ParagraphBlock,
  fragment: ParaFragment,
  lines: Line[],
  startIdx: number,
  endIdx: number,
  reportIndexBase: number,
  fragmentTopAbsolute: number,
  markerWidth: number,
  markerTextWidth: number | undefined,
  isListItemFlag: boolean,
  direction: NeutralTextDirection,
): { lines: NeutralLineGeometry[]; height: number; justified: boolean } => {
  const out: NeutralLineGeometry[] = [];
  const alignment = block.attrs?.alignment;
  const isRtl = direction === 'rtl';
  const isJustified = alignment === 'justify';
  const effectiveAlignment = isRtl ? (alignment ?? 'right') : alignment;

  const indent = extractParagraphIndent(block.attrs?.indent);
  const wordLayout = getWordLayoutConfig(block);

  let cumulativeTop = 0;
  let justifiedSeen = false;

  for (let i = startIdx; i < endIdx; i += 1) {
    const line = lines[i];
    if (!line) continue;

    const reportLineIndex = reportIndexBase + (i - startIdx);
    const top = fragmentTopAbsolute + cumulativeTop;
    const halfLeading = Math.max(0, (line.lineHeight - line.ascent - line.descent) / 2);
    const baseline = top + halfLeading + line.ascent;

    const isFirstLine = reportLineIndex === fragment.fromLine && !fragment.continuesFromPrev;
    const tabAligned = Boolean(line.segments?.some((seg) => seg.x !== undefined));
    const positionedText = usesPositionedTextGeometry(line, sliceRunsForLine(block, line), isRtl);

    const availableWidth = resolveAvailableWidth(
      block,
      line,
      fragment.width,
      isFirstLine,
      isListItemFlag,
      markerTextWidth,
    );
    const indentAdjust = calculateTextStartIndent({
      isFirstLine,
      isListItem: isListItemFlag,
      markerWidth,
      markerTextWidth,
      paraIndentLeft: indent.left,
      firstLineIndent: indent.firstLine,
      hangingIndent: indent.hanging,
      wordLayout,
    });

    const marker = wordLayout?.marker;
    const inlineMarker =
      !isRtl &&
      isFirstLine &&
      !positionedText &&
      markerWidth > 0 &&
      (markerTextWidth ?? 0) > 0 &&
      marker != null &&
      !marker.run?.vanish &&
      (marker.justification ?? 'left') === 'left' &&
      (marker.suffix === 'space' || marker.suffix === 'nothing');
    const explicitTextStart = marker?.textStartX ?? wordLayout?.textStartPx;
    const effectiveLeft =
      typeof explicitTextStart === 'number' && Number.isFinite(explicitTextStart)
        ? Math.max(indent.left, explicitTextStart)
        : indent.left;
    const alignmentWidth = inlineMarker ? availableWidth + Math.max(0, effectiveLeft - indentAdjust) : availableWidth;
    const alignmentOffset =
      positionedText || isJustified ? 0 : resolveAlignmentOffset(effectiveAlignment, alignmentWidth, line.width);
    const originX = fragment.x + indentAdjust;
    const contentLeft = originX + alignmentOffset;

    const justify = isJustified
      ? getJustifyAdjustment({ block, line, availableWidthOverride: availableWidth })
      : NO_JUSTIFY;
    const lineIsStretched = justify.extraPerSpace !== 0 || justify.interCharacterSpacing !== 0;
    const contentWidth = lineIsStretched ? availableWidth : line.width;

    const flags: NeutralLineGeometryFlags = {};
    if (isJustified) {
      flags.justified = true;
      justifiedSeen = true;
    }
    if (tabAligned) flags.tabAligned = true;

    out.push({
      lineIndex: reportLineIndex,
      top,
      baseline,
      ascent: line.ascent,
      descent: line.descent,
      lineHeight: line.lineHeight,
      contentLeft,
      contentWidth,
      direction,
      ...(Object.keys(flags).length > 0 ? { flags } : {}),
      segments: isRtl
        ? resolveLineSegmentsRtl(line, contentLeft, line.width)
        : resolveLineSegments(block, line, originX, alignmentOffset, tabAligned, justify),
    });

    cumulativeTop += line.lineHeight;
  }

  return { lines: out, height: cumulativeTop, justified: justifiedSeen };
};

/**
 * Read editor-neutral measured segment geometry for every paintable fragment in
 * a layout.
 *
 * Body paragraph fragments (including word-layout list paragraphs) resolve to
 * full per-line / per-segment geometry. Fragment kinds whose text geometry this
 * version does not model (tables, inline/anchored images and drawings, and
 * standalone list-item fragments), and lines the substrate cannot place safely
 * (RTL/bidi), are emitted with identity + bounds and a diagnostic, never with a
 * guessed rect.
 */
export function collectSegmentGeometry(
  layout: Layout,
  blocks: FlowBlock[],
  measures: Measure[],
  options?: CollectSegmentGeometryOptions,
): NeutralSegmentGeometryReadback {
  const layoutRevision = layout.layoutEpoch ?? 0;
  const story = options?.story ?? bodyStoryLocator();
  const geometryHelper = options?.geometryHelper;
  const fragments: NeutralFragmentGeometry[] = [];

  const pageIndices = options?.pageIndices ?? layout.pages.map((_page, pageIndex) => pageIndex);
  for (const pageIndex of pageIndices) {
    const page = layout.pages[pageIndex];
    if (!page) continue;
    const pageTopY = options?.pageTopAt
      ? options.pageTopAt(pageIndex)
      : geometryHelper
        ? geometryHelper.getPageTop(pageIndex)
        : calculatePageTopFallback(layout, pageIndex);

    for (const fragment of page.fragments) {
      const identity = buildLayoutSourceIdentityForFragment(fragment, story);
      const base: Omit<NeutralFragmentGeometry, 'bounds' | 'lines'> = {
        schema: LAYOUT_SEGMENT_GEOMETRY_SCHEMA,
        identity,
        story: identity.story,
        blockRef: identity.blockRef,
        fragmentId: identity.fragmentId,
        sourceAnchor: identity.sourceAnchor,
        pageIndex,
        fragmentKind: fragment.kind,
      };

      if (fragment.kind === 'para') {
        fragments.push(buildParaFragmentGeometry(base, fragment, blocks, measures, pageTopY));
        continue;
      }

      const diagnostics: NeutralGeometryDiagnostic[] = [
        { code: 'unsupported-fragment-kind', fragmentKind: fragment.kind },
      ];
      fragments.push({
        ...base,
        bounds: fragmentBounds(fragment, pageTopY),
        lines: [],
        diagnostics,
      });
    }
  }

  return {
    schema: LAYOUT_SEGMENT_GEOMETRY_SCHEMA,
    layoutRevision,
    fragments,
  };
}

const fragmentBounds = (fragment: Fragment, pageTopY: number) => {
  const width = 'width' in fragment ? fragment.width : 0;
  const height = 'height' in fragment ? fragment.height : 0;
  return { x: fragment.x, y: fragment.y + pageTopY, width, height };
};

const lineVisibleText = (block: ParagraphBlock, line: Line): string => {
  if (Array.isArray(line.segments) && line.segments.length > 0) {
    return line.segments
      .map((segment) => {
        const run = block.runs[segment.runIndex];
        return run && 'text' in run ? (run.text ?? '').slice(segment.fromChar, segment.toChar) : '';
      })
      .join('');
  }
  return sliceRunsForLine(block, line)
    .map((run) => ('text' in run ? (run.text ?? '') : ''))
    .join('');
};

const classifyRtlSupport = (
  block: ParagraphBlock,
  lines: Line[],
  startIdx: number,
  endIdx: number,
  isListItemFlag: boolean,
): NeutralGeometryDiagnostic | null => {
  if (isListItemFlag) {
    return { code: 'unsupported-direction', direction: 'rtl' satisfies NeutralTextDirection };
  }
  const alignment = block.attrs?.alignment;
  for (let i = startIdx; i < endIdx; i += 1) {
    const line = lines[i];
    if (!line) continue;
    const tabAligned = Boolean(line.segments?.some((segment) => segment.x !== undefined));
    if (tabAligned || alignment === 'justify') {
      return { code: 'unsupported-direction', direction: 'rtl' satisfies NeutralTextDirection };
    }
    if (lineHasComplexBidiContent(lineVisibleText(block, line))) {
      return { code: 'unsupported-complex-bidi' };
    }
  }
  return null;
};

const buildParaFragmentGeometry = (
  base: Omit<NeutralFragmentGeometry, 'bounds' | 'lines'>,
  fragment: ParaFragment,
  blocks: FlowBlock[],
  measures: Measure[],
  pageTopY: number,
): NeutralFragmentGeometry => {
  const fragmentTopAbsolute = fragment.y + pageTopY;
  const blockIndex = findBlockIndexByFragmentId(blocks, fragment.blockId);
  const block = blockIndex === -1 ? undefined : blocks[blockIndex];
  const measure = blockIndex === -1 ? undefined : measures[blockIndex];

  if (!block || block.kind !== 'paragraph' || !measure || measure.kind !== 'paragraph') {
    return {
      ...base,
      bounds: { x: fragment.x, y: fragmentTopAbsolute, width: fragment.width, height: 0 },
      lines: [],
      diagnostics: [{ code: 'missing-measure' }],
    };
  }

  const paragraphMeasure = measure as ParagraphMeasure;
  const diagnostics: NeutralGeometryDiagnostic[] = [];

  const failClosed = (diagnostic: NeutralGeometryDiagnostic): NeutralFragmentGeometry => ({
    ...base,
    bounds: { x: fragment.x, y: fragmentTopAbsolute, width: fragment.width, height: 0 },
    lines: [],
    diagnostics: [diagnostic],
  });

  const writingMode = block.attrs?.directionContext?.writingMode;
  if (writingMode === 'vertical-rl' || writingMode === 'vertical-lr') {
    return failClosed({ code: 'unsupported-vertical-direction', writingMode });
  }

  const useRemeasured = Array.isArray(fragment.lines) && fragment.lines.length > 0;
  const lines = useRemeasured ? (fragment.lines as Line[]) : paragraphMeasure.lines;
  const startIdx = useRemeasured ? 0 : fragment.fromLine;
  const endIdx = useRemeasured ? lines.length : fragment.toLine;
  const reportIndexBase = fragment.fromLine;
  if (useRemeasured) diagnostics.push({ code: 'remeasured-lines' });

  const markerWidth = fragment.markerWidth ?? paragraphMeasure.marker?.markerWidth ?? 0;
  const markerTextWidth = fragment.markerTextWidth ?? paragraphMeasure.marker?.markerTextWidth ?? undefined;
  const isListItemFlag = isListItem(markerWidth, block);

  const direction: NeutralTextDirection = getParagraphInlineDirection(block.attrs) === 'rtl' ? 'rtl' : 'ltr';
  if (direction === 'rtl') {
    const unsupported = classifyRtlSupport(block, lines, startIdx, endIdx, isListItemFlag);
    if (unsupported) return failClosed(unsupported);
  }

  const built = buildParagraphLineGeometry(
    block,
    fragment,
    lines,
    startIdx,
    endIdx,
    reportIndexBase,
    fragmentTopAbsolute,
    markerWidth,
    markerTextWidth,
    isListItemFlag,
    direction,
  );

  return {
    ...base,
    bounds: { x: fragment.x, y: fragmentTopAbsolute, width: fragment.width, height: built.height },
    lines: built.lines,
    ...(diagnostics.length > 0 ? { diagnostics } : {}),
  };
};

export interface MeasuredVisualBidiFragment {
  readonly geometry: NeutralFragmentGeometry;
  readonly block: ParagraphBlock;
  readonly measure: ParagraphMeasure;
  readonly lines: ReadonlyMap<number, MeasuredVisualBidiLine>;
}

/** Private supplement; the frozen neutral readback keeps its unsupported diagnostic. */
export function measureVisualBidiFragment(input: {
  base: NeutralFragmentGeometry;
  fragment: ParaFragment;
  block: ParagraphBlock;
  measure: ParagraphMeasure;
  pageTopY: number;
  fontContext: FontMeasureContext;
}): MeasuredVisualBidiFragment | null {
  const { base, fragment, block, measure, pageTopY, fontContext } = input;
  const identity = buildLayoutSourceIdentityForFragment(fragment, bodyStoryLocator());
  if (
    !canMeasureVisualBidi(block) ||
    fragment.blockId !== block.id ||
    base.blockRef !== block.id ||
    base.fragmentKind !== 'para' ||
    base.story.kind !== 'body' ||
    !base.diagnostics?.length ||
    base.diagnostics.some(
      (diagnostic) => diagnostic.code !== 'unsupported-direction' && diagnostic.code !== 'unsupported-complex-bidi',
    ) ||
    block.sourceAnchor?.sourceRef?.partUri !== '/word/document.xml' ||
    JSON.stringify(base.identity) !== JSON.stringify(identity) ||
    base.fragmentId !== identity.fragmentId ||
    !block.sourceAnchor?.sourceRef ||
    JSON.stringify(fragment.sourceAnchor) !== JSON.stringify(block.sourceAnchor) ||
    JSON.stringify(base.sourceAnchor) !== JSON.stringify(block.sourceAnchor) ||
    fragment.lines?.length ||
    fragment.markerWidth ||
    measure.marker?.markerWidth ||
    !Number.isSafeInteger(base.pageIndex) ||
    base.pageIndex! < 0 ||
    !Number.isFinite(pageTopY) ||
    base.bounds.x !== fragment.x ||
    base.bounds.y !== fragment.y + pageTopY ||
    base.bounds.width !== fragment.width ||
    fragment.fromLine < 0 ||
    fragment.toLine > measure.lines.length ||
    fragment.fromLine >= fragment.toLine
  )
    return null;
  const built = buildParagraphLineGeometry(
    block,
    fragment,
    measure.lines,
    fragment.fromLine,
    fragment.toLine,
    fragment.fromLine,
    fragment.y + pageTopY,
    0,
    undefined,
    false,
    'rtl',
  );
  const ownerSignature = JSON.stringify({
    base,
    fragment,
    lines: measure.lines.slice(fragment.fromLine, fragment.toLine),
  });
  const ownerCurrent = () =>
    JSON.stringify({ base, fragment, lines: measure.lines.slice(fragment.fromLine, fragment.toLine) }) ===
    ownerSignature;
  const mapped = new Map<number, MeasuredVisualBidiLine>();
  for (const geometry of built.lines) {
    const line = measure.lines[geometry.lineIndex]!;
    const availableWidth = resolveAvailableWidth(
      block,
      line,
      fragment.width,
      geometry.lineIndex === fragment.fromLine && !fragment.continuesFromPrev,
      false,
      undefined,
    );
    const alignment = block.attrs?.alignment ?? 'right';
    const unaligned = {
      ...geometry,
      contentLeft:
        geometry.contentLeft -
        (alignment === 'justify' ? 0 : resolveAlignmentOffset(alignment, availableWidth, line.width)),
    };
    const result = measureVisualBidiLine({
      block,
      line,
      geometry: unaligned,
      availableWidth,
      fontContext,
      ownerCurrent,
    });
    if (!result) return null;
    mapped.set(geometry.lineIndex, result);
  }
  if (mapped.size !== fragment.toLine - fragment.fromLine) return null;
  return Object.freeze({
    block,
    measure,
    lines: mapped,
    geometry: Object.freeze({
      ...base,
      bounds: { ...base.bounds, height: built.height },
      lines: [...mapped.values()].map((line) => line.geometry),
      diagnostics: undefined,
    }),
  });
}
