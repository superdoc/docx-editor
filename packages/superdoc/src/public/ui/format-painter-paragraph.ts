import {
  PARAGRAPH_BATCH_MAX_EXPANDED_WRITES,
  PARAGRAPH_BATCH_MAX_PAYLOAD_BYTES,
  PARAGRAPH_BATCH_MAX_TARGETS,
  type BorderSide,
  type ParagraphBatchOperation,
  type SDParagraphProps,
  type SDTabStop,
  type TextSegment,
} from '@superdoc/document-api';
import { isFiniteNumber } from '../../helpers/is-finite-number.js';
import { commandResultFromOperationResult, commandResultSucceeded, resolveDocOperation } from './command-results.js';
import type { UiDocRoute } from './commands.js';
import type { DocumentMode } from './document-policy.js';
import { FORMAT_PAINTER_SELECTION_READ_KEYS, sdRunPropsToInlineRunPatch } from './format-painter-helpers.js';
import {
  FORMAT_PAINTER_BOOLEAN_KEYS,
  type FormatPainterParagraphSnapshot,
  type FormatPainterSnapshot,
} from './format-painter-state.js';
import type { EffectiveInlineUniformityState, ProjectedInlineSelectionValues } from './inline-values.js';
import { readRecord, readRecordList, type LooseRecord } from './loose-record.js';
import { listItemTarget, paragraphTarget } from './selection-targets.js';
import type { CommandExecutionResult, SelectionInfo } from './types.js';

export type ParagraphPaintOperation = ParagraphBatchOperation;

type ParagraphPaintProperties = Omit<SDParagraphProps, 'tabs'> & { tabs?: Partial<SDTabStop>[] };

const BORDER_SIDES = new Set(['top', 'bottom', 'left', 'right', 'between', 'bar']);

function isBorderSide(side: string): side is BorderSide {
  return BORDER_SIDES.has(side);
}
const TAB_ALIGNMENTS = new Set(['left', 'center', 'right', 'decimal', 'bar', 'clear']);
const TAB_LEADERS = new Set(['none', 'dot', 'hyphen', 'underscore', 'heavy', 'middleDot']);

function colorValue(value: unknown): string | undefined {
  if (value == null) return undefined;
  if (typeof value === 'string') return /^(?:#?[\da-f]{6}|auto)$/i.test(value) ? value.replace(/^#/, '') : undefined;
  if (typeof value !== 'object' || !('model' in value)) return undefined;
  const color = value;
  if (color.model === 'auto') return 'auto';
  return color.model === 'rgb' &&
    'value' in color &&
    typeof color.value === 'string' &&
    /^[\da-f]{6}$/i.test(color.value)
    ? color.value
    : undefined;
}

function hasOnlyKeys(value: object, keys: string[]): boolean {
  return Object.keys(value).every((key) => keys.includes(key));
}

export function captureParagraphPaintOperations(
  props: ParagraphPaintProperties,
  supports: (operationId: ParagraphPaintOperation['operationId']) => boolean = () => true,
): ParagraphPaintOperation[] {
  const operations: ParagraphPaintOperation[] = [];
  if (props.bidi == null) operations.push({ operationId: 'format.paragraph.clearDirection', input: {} });
  else
    operations.push({
      operationId: 'format.paragraph.setDirection',
      input: { direction: props.bidi ? 'rtl' : 'ltr', alignmentPolicy: 'preserve' },
    });
  const alignment = props.alignment;
  if (alignment == null) operations.push({ operationId: 'format.paragraph.clearAlignment', input: {} });
  else if (alignment === 'left' || alignment === 'right' || alignment === 'center' || alignment === 'justify')
    operations.push({ operationId: 'format.paragraph.setAlignment', input: { alignment } });

  const spacing = props.spacing;
  if (!spacing || hasOnlyKeys(spacing, ['before', 'after', 'line', 'lineRule'])) {
    operations.push({ operationId: 'format.paragraph.clearSpacing', input: {} });
    if (spacing && (['before', 'after', 'line', 'lineRule'] as const).some((key) => spacing[key] != null)) {
      const lineRule = spacing.lineRule === 'multiple' ? 'auto' : (spacing.lineRule ?? 'auto');
      operations.push({
        operationId: 'format.paragraph.setSpacing',
        input: {
          ...(spacing.before != null ? { before: Math.round(Number(spacing.before) * 20) } : {}),
          ...(spacing.after != null ? { after: Math.round(Number(spacing.after) * 20) } : {}),
          ...(spacing.line != null
            ? { line: Math.round(Number(spacing.line) * (lineRule === 'auto' ? 240 : 20)) }
            : {}),
          ...(spacing.line != null || spacing.lineRule != null ? { lineRule } : {}),
        },
      });
    }
  }
  const indent = props.indent;
  if (
    !indent ||
    (hasOnlyKeys(indent, ['left', 'right', 'firstLine', 'hanging']) &&
      !(indent.firstLine != null && indent.hanging != null))
  ) {
    operations.push({ operationId: 'format.paragraph.clearIndentation', input: {} });
    if (indent && Object.keys(indent).length)
      operations.push({
        operationId: 'format.paragraph.setIndentation',
        input: Object.fromEntries(
          Object.entries(indent)
            .filter(([, value]) => value != null)
            .map(([key, value]) => [key, Math.round(Number(value) * 20)]),
        ),
      });
  }

  operations.push({
    operationId: 'format.paragraph.setKeepOptions',
    input: {
      keepNext: props.keepWithNext ?? null,
      keepLines: props.keepLines ?? null,
      widowControl: props.widowControl ?? null,
    },
  });
  operations.push({
    operationId: 'format.paragraph.setFlowOptions',
    input: {
      contextualSpacing: props.contextualSpacing ?? null,
      pageBreakBefore: props.pageBreakBefore ?? null,
    },
  });
  operations.push({
    operationId: 'format.paragraph.setOutlineLevel',
    input: { outlineLevel: props.outlineLevel ?? null },
  });

  const borders = props.borders;
  if (
    !borders ||
    Object.entries(borders).every(
      ([side, border]) =>
        BORDER_SIDES.has(side) &&
        hasOnlyKeys(border, ['style', 'color', 'width', 'space']) &&
        typeof border.style === 'string' &&
        (border.color == null || colorValue(border.color) !== undefined),
    )
  ) {
    operations.push({ operationId: 'format.paragraph.clearBorder', input: { side: 'all' } });
    for (const side of Object.keys(borders ?? {})) {
      if (!isBorderSide(side)) continue;
      const border = borders?.[side];
      if (!border || typeof border.style !== 'string') continue;
      operations.push({
        operationId: 'format.paragraph.setBorder',
        input: {
          side,
          style: border.style,
          ...(border.color != null ? { color: colorValue(border.color) } : {}),
          ...(border.width != null ? { size: Math.round(Number(border.width) * 8) } : {}),
          ...(border.space != null ? { space: border.space } : {}),
        },
      });
    }
  }
  const shading = props.shading;
  if (
    !shading ||
    (hasOnlyKeys(shading, ['fill', 'color', 'pattern']) &&
      (['fill', 'color'] as const).every((key) => shading[key] == null || colorValue(shading[key]) !== undefined))
  ) {
    operations.push({ operationId: 'format.paragraph.clearShading', input: {} });
    if (shading && Object.keys(shading).length)
      operations.push({
        operationId: 'format.paragraph.setShading',
        input: {
          ...(shading.fill != null ? { fill: colorValue(shading.fill) } : {}),
          ...(shading.color != null ? { color: colorValue(shading.color) } : {}),
          ...(shading.pattern != null ? { pattern: shading.pattern } : {}),
        },
      });
  }
  const tabs = props.tabs;
  if (
    !tabs ||
    tabs.every(
      (tab) =>
        hasOnlyKeys(tab, ['kind', 'position', 'alignment', 'leader']) &&
        (tab.kind === 'clear' || TAB_ALIGNMENTS.has(String(tab.alignment ?? 'left'))) &&
        (tab.leader == null || TAB_LEADERS.has(String(tab.leader))),
    )
  ) {
    operations.push({ operationId: 'format.paragraph.clearAllTabStops', input: {} });
    for (const tab of tabs ?? []) {
      const alignment = tab.kind === 'clear' ? 'clear' : (tab.alignment ?? 'left');
      const leader = tab.leader;
      if (alignment === 'num' || leader === 'line') continue;
      operations.push({
        operationId: 'format.paragraph.setTabStop',
        input: {
          position: Math.round(Number(tab.position) * 20),
          alignment,
          ...(leader != null ? { leader } : {}),
        },
      });
    }
  }
  const replacementGroups = [
    ['clearSpacing', 'setSpacing'],
    ['clearIndentation', 'setIndentation'],
    ['clearBorder', 'setBorder'],
    ['clearShading', 'setShading'],
    ['clearAllTabStops', 'setTabStop'],
  ].map((group) => group.map((name) => `format.paragraph.${name}`));
  const unavailable = new Set(
    replacementGroups
      .filter((group) => operations.some((entry) => group.includes(entry.operationId) && !supports(entry.operationId)))
      .flat(),
  );
  return operations.filter((entry) => supports(entry.operationId) && !unavailable.has(entry.operationId));
}

const getParagraphLikeData = (value: unknown): LooseRecord | null => {
  const node = readRecord(value);
  const kind = node?.kind;
  return node && (kind === 'paragraph' || kind === 'heading') ? (readRecord(node[kind]) ?? null) : null;
};

const formatPainterTextSegments = (segments: readonly TextSegment[]): readonly TextSegment[] =>
  segments.length > 1 && segments.at(-1)?.range?.start === segments.at(-1)?.range?.end
    ? segments.slice(0, -1)
    : segments;

const paragraphTextLength = (
  inlines: readonly LooseRecord[],
  usesVisibleTextOffsets: boolean,
  liveTextLength: unknown,
): number | undefined => {
  if (isFiniteNumber(liveTextLength)) return liveTextLength;
  let length = 0;
  for (const inline of inlines) {
    if (usesVisibleTextOffsets && inline.kind === 'image') continue;
    const text = readRecord(inline.run)?.text;
    if (typeof text !== 'string' || (usesVisibleTextOffsets && text.includes('\uFFFC'))) return undefined;
    length += text.length;
  }
  return length;
};

const formatPainterParagraphSegments = (
  segments: readonly TextSegment[],
  wholeCells: boolean,
  terminalTextLength: number | undefined,
): readonly TextSegment[] => {
  if (wholeCells) return formatPainterTextSegments(segments);
  if (segments.length === 1 && segments[0].range?.start === segments[0].range?.end) return segments;
  const terminal = segments.at(-1);
  if (terminal?.range?.start === 0 && terminal.range.end > 0 && terminal.range.end === terminalTextLength) {
    return segments;
  }
  return segments.slice(0, -1);
};

const sliceRunProps = (runs: LooseRecord[], range: { start: number; end: number }): Record<string, unknown>[] => {
  let offset = 0;
  const covered: Record<string, unknown>[] = [];
  for (const run of runs) {
    const inner = readRecord(run.run);
    const text = typeof inner?.['text'] === 'string' ? inner['text'] : '';
    const start = offset;
    const end = offset + text.length;
    offset = end;
    const props = readRecord(inner?.props) ?? {};
    if (range.start === range.end) {
      if (range.start >= start && range.start <= end) return [{ ...props }];
    } else if (end > range.start && start < range.end) {
      covered.push(props);
    }
  }
  return covered;
};

const intersectRunProps = (
  base: Record<string, unknown>,
  ...rest: Record<string, unknown>[]
): Record<string, unknown> => {
  const result: Record<string, unknown> = { ...base };
  for (const other of rest) {
    for (const key of Object.keys(result)) {
      if (!(key in other)) {
        delete result[key];
        continue;
      }
      const a = result[key];
      const b = other[key];
      if (typeof a !== typeof b || JSON.stringify(a) !== JSON.stringify(b)) {
        delete result[key];
      }
    }
  }
  return result;
};

const extractParagraphSnapshot = async (
  para: LooseRecord,
  blockId: string,
  doc: LooseRecord,
  story?: unknown,
): Promise<FormatPainterParagraphSnapshot> => {
  const props = readRecord(para.props) ?? {};
  const styleId = typeof para.styleRef === 'string' ? para.styleRef : null;
  const operations = captureParagraphPaintOperations(props, (operationId) =>
    Boolean(resolveDocOperation(doc, operationId)),
  );
  const markRunProps = readRecord(props.markRunProps) ?? null;

  const rawNumbering = readRecord(props.numbering);

  const getListState = resolveDocOperation(doc, 'lists.getState');
  let listState: LooseRecord | undefined;
  try {
    listState = readRecord(await getListState?.({ target: paragraphTarget(blockId, story) }));
  } catch {
    listState = undefined;
  }
  if (!rawNumbering) {
    const inheritsNumbering = listState?.success === true && listState.isListItem === true;
    return {
      styleId,
      operations,
      markRunProps,
      numbering: inheritsNumbering ? { numId: null } : null,
      listStyle: null,
    };
  }
  if (listState?.success === true) {
    if (listState.isListItem === false) {
      return { styleId, operations, markRunProps, numbering: null, listStyle: null };
    }
    if (typeof listState.numId === 'string' && typeof listState.ilvl === 'number') {
      const numId = Number(listState.numId);
      const level = listState.ilvl;
      const validListInstance = Number.isSafeInteger(numId) && numId > 0;
      const validListLevel = Number.isInteger(level) && level >= 0 && level <= 8;
      const numbering = validListInstance && validListLevel ? { numId, level } : null;
      return { styleId, operations, markRunProps, numbering, listStyle: null };
    }
  }

  const rawNumId = rawNumbering.numId;
  const numId = typeof rawNumId === 'string' ? Number(rawNumId) : rawNumId;
  const level = rawNumbering.level;
  const validListInstance = typeof numId === 'number' && Number.isSafeInteger(numId) && numId > 0;
  const validListLevel = typeof level === 'number' && Number.isInteger(level) && level >= 0 && level <= 8;
  const numbering = validListInstance ? { numId, ...(validListLevel ? { level } : {}) } : null;

  let listStyle: unknown = null;
  const getListStyle = resolveDocOperation(doc, 'lists.getStyle');
  if (numbering && listState && getListStyle) {
    try {
      listStyle = (await getListStyle(listState)) ?? null;
    } catch {
      listStyle = null;
    }
  }

  return { styleId, operations, markRunProps, numbering, listStyle };
};

type FormatPainterCaptureInput = {
  doc: LooseRecord;
  segments: readonly TextSegment[];
  sourceStory: unknown;
  sourceActiveMarks: readonly string[];
  visibleActiveMarks: readonly string[];
  effectiveInput: LooseRecord | null;
  effectiveInlineKeys: readonly string[];
  usesVisibleTextOffsets: boolean;
  paragraphTextLengths: LooseRecord | undefined;
  readBlockNode: (address: LooseRecord) => Promise<LooseRecord | undefined>;
  projected: ProjectedInlineSelectionValues | undefined;
  readProjectedInlineValues: () => Promise<ProjectedInlineSelectionValues>;
  readEffectiveInlineUniformityNow: (
    input: LooseRecord | null,
  ) => Promise<Record<string, EffectiveInlineUniformityState> | null>;
  sourceSelectionRead: Promise<LooseRecord | null>;
};

export async function captureFormatPainterSnapshot({
  doc,
  segments,
  sourceStory,
  sourceActiveMarks,
  visibleActiveMarks,
  effectiveInput,
  effectiveInlineKeys,
  usesVisibleTextOffsets,
  paragraphTextLengths,
  readBlockNode,
  projected,
  readProjectedInlineValues,
  readEffectiveInlineUniformityNow,
  sourceSelectionRead,
}: FormatPainterCaptureInput): Promise<FormatPainterSnapshot | null> {
  const sourceWholeCells = Boolean(effectiveInput?.tableCellSelection);
  const coveredRunProps: Record<string, unknown>[] = [];
  const terminalSegment = segments.at(-1);
  let terminalTextLength: number | undefined;
  for (const segment of formatPainterTextSegments(segments)) {
    const address = paragraphTarget(segment.blockId, sourceStory);
    const nodeResult = await readBlockNode(address);
    const node = readRecord(nodeResult?.node);
    if (!node) return null;
    const para = getParagraphLikeData(node);
    const runs = readRecordList(para?.inlines).filter((run) => run !== undefined);
    if (!sourceWholeCells && segment === terminalSegment && segment.range.start === 0 && segment.range.end > 0) {
      terminalTextLength = paragraphTextLength(runs, usesVisibleTextOffsets, paragraphTextLengths?.[segment.blockId]);
    }
    coveredRunProps.push(...sliceRunProps(runs, segment.range));
  }
  const mergedRunProps = coveredRunProps.length
    ? intersectRunProps(coveredRunProps[0], ...coveredRunProps.slice(1))
    : {};
  const inlinePatch = sdRunPropsToInlineRunPatch(mergedRunProps);
  const presentKeys = new Set(coveredRunProps.flatMap((props) => Object.keys(sdRunPropsToInlineRunPatch(props))));
  const mixedInlineKeys = new Set([...presentKeys].filter((key) => !(key in inlinePatch)));

  const MARK_TO_PATCH: Record<string, string> = {
    bold: 'bold',
    italic: 'italic',
    bCs: 'bCs',
    iCs: 'iCs',
    underline: 'underline',
    strikethrough: 'strike',
  };
  const activeMarks = new Set([...sourceActiveMarks, ...visibleActiveMarks]);
  for (const [markName, patchKey] of Object.entries(MARK_TO_PATCH)) {
    if (activeMarks.has(markName)) inlinePatch[patchKey] = true;
  }

  const projectedInlineValues = projected ?? (await readProjectedInlineValues());
  if (projectedInlineValues.fontFamily) inlinePatch['fontFamily'] = projectedInlineValues.fontFamily;
  if (projectedInlineValues.color) inlinePatch['color'] = projectedInlineValues.color;
  if (projectedInlineValues.highlight) inlinePatch['highlight'] = projectedInlineValues.highlight;
  if (projectedInlineValues.fontSize) {
    const fontSize = Number.parseFloat(projectedInlineValues.fontSize);
    if (!Number.isNaN(fontSize)) inlinePatch['fontSize'] = fontSize;
  }

  const effective = await readEffectiveInlineUniformityNow(
    effectiveInput
      ? { ...effectiveInput, keys: [...effectiveInlineKeys, 'bCs', 'iCs', 'highlight'], includeCaret: true }
      : null,
  );
  for (const [markName, patchKey] of Object.entries(MARK_TO_PATCH)) {
    const entry = effective?.[markName];
    if (!entry) continue;
    if (entry.state === 'uniform' && (entry.value === 'true' || entry.value === 'false')) {
      inlinePatch[patchKey] = entry.value === 'true';
      mixedInlineKeys.delete(patchKey);
    } else {
      delete inlinePatch[patchKey];
      mixedInlineKeys.add(patchKey);
    }
  }

  const fontFamily = effective?.fontFamily;
  if (fontFamily?.state === 'uniform' && typeof fontFamily.value === 'string') {
    inlinePatch.fontFamily = fontFamily.value;
    mixedInlineKeys.delete('fontFamily');
  } else if (fontFamily) {
    delete inlinePatch.fontFamily;
    delete inlinePatch.rFonts;
    mixedInlineKeys.add('fontFamily');
    mixedInlineKeys.add('rFonts');
  }

  const highlight = effective?.highlight;
  if (highlight?.state === 'uniform') {
    inlinePatch.highlight = highlight.value;
    mixedInlineKeys.delete('highlight');
  } else if (highlight) {
    delete inlinePatch.highlight;
    mixedInlineKeys.add('highlight');
  }

  const selectionRead = await sourceSelectionRead;
  for (const key of FORMAT_PAINTER_SELECTION_READ_KEYS) {
    const entry = readRecord(selectionRead?.[key]);
    if (entry?.state === 'uniform') {
      inlinePatch[key] = entry.value ?? 'baseline';
      mixedInlineKeys.delete(key);
    } else if (entry?.state === 'mixed') {
      delete inlinePatch[key];
      mixedInlineKeys.add(key);
    }
  }

  let paragraphSnapshot: FormatPainterParagraphSnapshot | null = null;
  const paragraphSegments = formatPainterParagraphSegments(segments, sourceWholeCells, terminalTextLength);
  if (paragraphSegments.length > 0) {
    const segment = paragraphSegments[0];
    const nodeResult = await readBlockNode(paragraphTarget(segment.blockId, sourceStory));
    const node = readRecord(nodeResult?.node);
    const para = getParagraphLikeData(node);
    if (para) {
      paragraphSnapshot = await extractParagraphSnapshot(para, segment.blockId, doc, sourceStory);
    }
  }
  if (paragraphSnapshot?.styleId && effectiveInput) {
    const authored = await readEffectiveInlineUniformityNow({
      ...effectiveInput,
      keys: ['fontFamily', 'fontSize'],
      includeCaret: true,
      includeDefaultFloor: false,
    });
    const fontKeys: Array<'fontFamily' | 'fontSize'> = ['fontFamily', 'fontSize'];
    paragraphSnapshot.inheritedFontKeys = fontKeys.filter((key) => authored?.[key]?.state === 'absent');
  }

  return {
    story: sourceStory ?? null,
    inline: inlinePatch,
    mixedInlineKeys: [...mixedInlineKeys],
    paragraph: paragraphSnapshot,
    paragraphFromWholeText:
      paragraphSnapshot !== null &&
      !sourceWholeCells &&
      segments.length === 1 &&
      segments[0].range.start !== segments[0].range.end,
  };
}

type FormatPainterEntryInput = {
  selection: SelectionInfo;
  cellTarget: unknown;
  tableCellSelection: Readonly<{ anchorBlockId: string; focusBlockId: string }> | null;
  paintedTarget: unknown;
  snap: FormatPainterSnapshot;
  doc: LooseRecord;
  editorVersion: unknown;
  ownerMode: DocumentMode;
  ownerIsCurrent: () => boolean;
  paragraphTextLengths: LooseRecord | null | undefined;
  readBlockNode: (address: LooseRecord) => Promise<LooseRecord | undefined>;
  getMutationOptions: () => { changeMode: 'tracked'; success?: never } | { success: false } | undefined;
  recompute: () => void;
};

export async function buildFormatPainterEntries({
  selection,
  cellTarget,
  tableCellSelection,
  paintedTarget,
  snap,
  doc,
  editorVersion,
  ownerMode,
  ownerIsCurrent,
  paragraphTextLengths,
  readBlockNode,
  getMutationOptions,
  recompute,
}: FormatPainterEntryInput): Promise<FormatPainterEntry[] | null> {
  const selTarget = selection.target;
  const selectionTarget = readRecord(cellTarget ?? paintedTarget ?? selection.selectionTarget);

  const selectionIsEmpty = selection.empty === true;

  const segments: readonly TextSegment[] = Array.isArray(selTarget?.segments) ? selTarget.segments : [];
  const targetStory = selTarget?.story;
  const inline = { ...snap.inline };
  const terminal = segments.at(-1);
  const storyType = readRecord(targetStory)?.storyType;
  const supportsWholeTextParagraphPaint =
    editorVersion !== 2 ||
    (ownerMode === 'editing' &&
      (storyType === undefined ||
        storyType === 'body' ||
        storyType === 'headerFooterSlot' ||
        storyType === 'headerFooterPart') &&
      Boolean(resolveDocOperation(doc, 'plan.execute')));
  const paragraph = supportsWholeTextParagraphPaint || !snap.paragraphFromWholeText ? snap.paragraph : null;
  const inheritedFontKeys = paragraph?.inheritedFontKeys ?? [];
  const needsTerminalTextLength =
    paragraph !== null &&
    supportsWholeTextParagraphPaint &&
    !tableCellSelection &&
    terminal?.range.start === 0 &&
    terminal.range.end > 0;
  const needsContiguousTextLengths = inheritedFontKeys.length > 0 && !tableCellSelection;
  const contiguousTextLengths = new Map<string, number>();
  let terminalTextLength: number | undefined;
  if (!selectionIsEmpty) {
    for (const segment of formatPainterTextSegments(segments)) {
      const address = paragraphTarget(segment.blockId, targetStory);
      const result = await readBlockNode(address);
      const para = getParagraphLikeData(result?.node);
      const runs = readRecordList(para?.inlines).filter((run) => run !== undefined);
      if (segment === terminal ? needsTerminalTextLength : needsContiguousTextLengths) {
        const textLength = paragraphTextLength(runs, editorVersion === 2, paragraphTextLengths?.[segment.blockId]);
        if (segment === terminal) terminalTextLength = textLength;
        else if (textLength !== undefined) contiguousTextLengths.set(segment.blockId, textLength);
      }
      for (const props of sliceRunProps(runs, segment.range)) {
        for (const key of Object.keys(sdRunPropsToInlineRunPatch(props))) {
          const fontAlias = key === 'rFonts' ? 'fontFamily' : key === 'fontFamily' ? 'rFonts' : null;
          const capturedFontAlias = fontAlias && (fontAlias in inline || snap.mixedInlineKeys.includes(fontAlias));
          if (!(key in inline) && !snap.mixedInlineKeys.includes(key) && !capturedFontAlias) {
            inline[key] = FORMAT_PAINTER_BOOLEAN_KEYS.has(key) ? false : null;
          }
        }
      }
    }
    if (!ownerIsCurrent()) return null;
  }

  const paragraphSegments = formatPainterParagraphSegments(segments, Boolean(tableCellSelection), terminalTextLength);
  const entries: FormatPainterEntry[] = [];
  const options = getMutationOptions();
  if (options?.success === false) return null;
  const inlineMode = options && { ...options, respectDocumentFormattingTracking: true };
  const inlineOptions = {
    ...inlineMode,
    ...(tableCellSelection || paintedTarget || selectionTarget?.coordinateSpace === 'tracked'
      ? { offsetSpace: 'selection' }
      : selection.selectionTarget
        ? { offsetSpace: 'kernel' }
        : {}),
    ...(tableCellSelection ? { tableCellSelection } : {}),
  };
  const add = (operationId: UiDocRoute, input: LooseRecord, entryOptions: unknown = options) => {
    entries.push({ operationId, input, ...(entryOptions ? { options: entryOptions } : {}) });
  };
  if (
    !selectionIsEmpty &&
    Object.keys(inline).length > 0 &&
    selectionTarget &&
    resolveDocOperation(doc, 'format.apply')
  ) {
    const styledBlocks = new Set(paragraphSegments.map((segment) => segment.blockId));
    if (inheritedFontKeys.length > 0 && styledBlocks.size > 0 && !tableCellSelection) {
      const textSegments = formatPainterTextSegments(segments);
      const original = selectionTarget;
      const start = readRecord(original.start);
      const end = readRecord(original.end);
      const first = segments[0];
      const last = segments.at(-1);
      const canonical =
        original.kind === 'selection' &&
        start?.kind === 'text' &&
        end?.kind === 'text' &&
        start.blockId === first?.blockId &&
        start.offset === first?.range.start &&
        end.blockId === last?.blockId &&
        end.offset === last?.range.end &&
        JSON.stringify(original.story ?? null) === JSON.stringify(targetStory ?? null) &&
        new Set(segments.map((segment) => segment.blockId)).size === segments.length &&
        segments.every(
          (segment, index) =>
            segment.range.start >= 0 &&
            segment.range.end >= segment.range.start &&
            (index === 0 || segment.range.start === 0) &&
            (index === segments.length - 1 || contiguousTextLengths.get(segment.blockId) === segment.range.end),
        );
      if (canonical) {
        const styledInline = { ...inline };
        for (const key of inheritedFontKeys) styledInline[key] = null;
        const partial = textSegments.at(-1);
        if (partial && !styledBlocks.has(partial.blockId)) {
          const marked = textSegments.slice(0, -1);
          const markedEnd = marked.at(-1);
          if (markedEnd)
            add(
              'format.apply',
              {
                target: { ...original, end: { ...end, blockId: markedEnd.blockId, offset: markedEnd.range.end } },
                inline: styledInline,
              },
              inlineOptions,
            );
          add(
            'format.apply',
            {
              target: { ...original, start: { ...start, blockId: partial.blockId, offset: partial.range.start } },
              inline,
            },
            inlineOptions,
          );
        } else {
          add('format.apply', { target: selectionTarget, inline: styledInline }, inlineOptions);
        }
      } else {
        for (const segment of textSegments) {
          const segmentInline = { ...inline };
          if (styledBlocks.has(segment.blockId)) for (const key of inheritedFontKeys) segmentInline[key] = null;
          add(
            'format.apply',
            {
              target: {
                kind: 'selection',
                ...(targetStory ? { story: targetStory } : {}),
                start: { kind: 'text', blockId: segment.blockId, offset: segment.range.start },
                end: { kind: 'text', blockId: segment.blockId, offset: segment.range.end },
              },
              inline: segmentInline,
            },
            { ...inlineMode, offsetSpace: 'kernel' },
          );
        }
      }
    } else {
      if (tableCellSelection && styledBlocks.size > 0) for (const key of inheritedFontKeys) inline[key] = null;
      add('format.apply', { target: selectionTarget, inline }, inlineOptions);
    }
  }
  if (paragraph) {
    const capabilities = readRecord(await resolveDocOperation(doc, 'capabilities.get')?.());
    const advertised = readRecord(capabilities?.operations);
    const batchSupported =
      readRecord(advertised?.['format.paragraph.applyBatch'])?.available === true &&
      Boolean(resolveDocOperation(doc, 'format.paragraph.applyBatch'));
    const batchTargets: LooseRecord[] = [];
    const { styleId, operations, markRunProps, numbering, listStyle } = paragraph;
    const canPaintNumbering = numbering !== null && Boolean(resolveDocOperation(doc, 'format.paragraph.setNumbering'));
    const batchOperations: ParagraphBatchOperation[] = [
      styleId
        ? { operationId: 'styles.paragraph.setStyleRef', input: { styleId } }
        : { operationId: 'styles.paragraph.clearStyle', input: {} },
      ...operations,
    ];
    if (canPaintNumbering) {
      batchOperations.unshift({ operationId: 'format.paragraph.setNumbering', input: numbering });
    }
    if (markRunProps)
      batchOperations.push({ operationId: 'format.paragraph.setMarkRunProps', input: { markRunProps } });
    for (const segment of paragraphSegments) {
      const blockAddress = paragraphTarget(segment.blockId, targetStory);
      const nodeResult = await readBlockNode(blockAddress);
      const node = readRecord(nodeResult?.node);
      const para = getParagraphLikeData(node);
      if (!para) continue;
      const target = {
        ...blockAddress,
        nodeType: readRecord(nodeResult?.address)?.nodeType ?? node?.kind ?? 'paragraph',
      };
      if (batchSupported) batchTargets.push(target);
      else {
        if (canPaintNumbering) add('format.paragraph.setNumbering', { target, ...numbering });
        if (styleId) add('styles.paragraph.setStyleRef', { target, styleId });
        else if (para.styleRef) add('styles.paragraph.clearStyle', { target });
        for (const operation of operations) add(operation.operationId, { target, ...operation.input });
        if (markRunProps) add('format.paragraph.setMarkRunProps', { target, markRunProps });
      }
      if (listStyle && target.nodeType === 'listItem')
        add('lists.applyStyle', {
          target: listItemTarget(segment.blockId, targetStory),
          style: listStyle,
        });
    }
    if (batchSupported) {
      if (batchTargets.length * batchOperations.length > PARAGRAPH_BATCH_MAX_EXPANDED_WRITES) {
        recompute();
        return null;
      }
      let payloadBytes = 0;
      for (let index = 0; index < batchTargets.length; index += PARAGRAPH_BATCH_MAX_TARGETS) {
        const input = {
          targets: batchTargets.slice(index, index + PARAGRAPH_BATCH_MAX_TARGETS),
          operations: batchOperations,
        };
        payloadBytes += new TextEncoder().encode(JSON.stringify(input)).length;
        if (payloadBytes > PARAGRAPH_BATCH_MAX_PAYLOAD_BYTES) {
          recompute();
          return null;
        }
        add('format.paragraph.applyBatch', input);
      }
    }
  }
  return entries;
}

type FormatPainterEntry = { operationId: UiDocRoute; input: LooseRecord; options?: unknown };

export async function commitFormatPainterEntries(
  doc: LooseRecord,
  entries: readonly FormatPainterEntry[],
  editorVersion: unknown,
  recompute: () => void,
  committed: (receipt: CommandExecutionResult) => Promise<boolean>,
): Promise<boolean> {
  if (entries.length === 0) return false;
  let receipt: CommandExecutionResult = true;
  try {
    const execute = resolveDocOperation(doc, 'plan.execute');
    if (entries.length === 1 && entries[0].operationId === 'format.apply') {
      const apply = resolveDocOperation(doc, 'format.apply');
      if (!apply) return false;
      const result = await apply(entries[0].input, entries[0].options);
      receipt = commandResultFromOperationResult(result);
      if (!commandResultSucceeded(receipt)) {
        recompute();
        return false;
      }
    } else if (execute) {
      const result = await execute({ atomic: true, entries });
      const outcome = readRecord(result);
      if (!result || outcome?.failure || outcome?.success === false) {
        recompute();
        return false;
      }
      receipt = commandResultFromOperationResult(result);
    } else {
      if (editorVersion === 2) return false;
      for (const entry of entries) {
        const operation = resolveDocOperation(doc, entry.operationId);
        if (!operation) continue;
        const result = entry.options ? await operation(entry.input, entry.options) : await operation(entry.input);
        receipt = commandResultFromOperationResult(result);
        if (!commandResultSucceeded(receipt)) {
          recompute();
          return false;
        }
      }
    }
  } catch {
    recompute();
    return false;
  }
  return committed(receipt);
}
