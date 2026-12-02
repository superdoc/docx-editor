import {
  formatPageNumber,
  formatPageNumberFieldValue,
  formatSectionPageNumberText,
  type FlowBlock,
  type Layout,
  type Page,
  type PageNumberChapterSeparator,
  type PageNumberFormat,
  type ParagraphBlock,
  type SectionMetadata,
} from '@superdoc/contracts';
import {
  checkpointLayoutExecution,
  layoutExecutionCheckpointEveryBlocks,
  type LayoutExecutionCheckpoint,
  type LayoutExecutionControl,
} from './execution.js';
export { formatPageNumber, formatPageNumberFieldValue, formatSectionPageNumberText };
export type { PageNumberFormat };

export interface ChapterPageInfo {
  chapterNumberText?: string;
  chapterStyle?: number;
}

/**
 * Display page information for a single page in the document.
 * Contains both the physical page number and the section-aware display number.
 */
export interface DisplayPageInfo {
  /** Physical page number (1-indexed, continuous across the document) */
  physicalPage: number;
  /** Section-aware display page number (respects restart and offset) */
  displayNumber: number;
  /** Formatted display text (e.g., "III", "C", "23") */
  displayText: string;
  /** Index of the section this page belongs to */
  sectionIndex: number;
  /** Physical page count in the current section */
  sectionPageCount: number;
  /** Section PAGE number format before any run-local PAGE switch is applied. */
  pageFormat?: PageNumberFormat;
  /** MVP chapter prefix text derived from the nearest numbered Heading N marker. */
  chapterNumberText?: string;
  /** Separator between chapter prefix and page number component. */
  chapterSeparator?: PageNumberChapterSeparator;
}

const HEADING_STYLE_PREFIX = 'heading';
const CHAPTER_MARKER_SEPARATOR_RE = /[.\-:\u2013\u2014]/;
const CLEAN_CHAPTER_MARKER_RE = /^[A-Za-z0-9]+(?:[.\-:\u2013\u2014][A-Za-z0-9]+)*$/;

function normalizeHeadingStyleId(styleId: unknown): string | undefined {
  if (typeof styleId !== 'string') {
    return undefined;
  }
  return styleId.replace(/[\s_-]+/g, '').toLowerCase();
}

function getHeadingLevel(block: FlowBlock): number | undefined {
  if (block.kind !== 'paragraph') {
    return undefined;
  }

  const attrs = (block as ParagraphBlock).attrs;
  const resolvedHeadingLevel = attrs?.headingLevel;
  if (typeof resolvedHeadingLevel === 'number' && Number.isInteger(resolvedHeadingLevel) && resolvedHeadingLevel > 0) {
    return resolvedHeadingLevel;
  }

  const normalizedStyleId = normalizeHeadingStyleId(attrs?.styleId);
  if (!normalizedStyleId?.startsWith(HEADING_STYLE_PREFIX)) {
    return undefined;
  }

  const rawLevel = normalizedStyleId.slice(HEADING_STYLE_PREFIX.length);
  if (!/^\d+$/.test(rawLevel)) {
    return undefined;
  }

  const level = Number(rawLevel);
  return Number.isInteger(level) && level > 0 ? level : undefined;
}

export function normalizeChapterMarkerText(markerText: unknown): string | undefined {
  if (typeof markerText !== 'string') {
    return undefined;
  }

  const withoutSuffix = markerText
    .trim()
    .replace(/[.)]\s*$/, '')
    .trim();
  if (!withoutSuffix) {
    return undefined;
  }

  return CLEAN_CHAPTER_MARKER_RE.test(withoutSuffix) ? withoutSuffix : undefined;
}

function getChapterMarkerText(block: FlowBlock, headingLevel: number): string | undefined {
  if (block.kind !== 'paragraph') {
    return undefined;
  }

  const attrs = (block as ParagraphBlock).attrs;
  const markerText = normalizeChapterMarkerText(attrs?.wordLayout?.marker?.markerText);
  if (markerText && markerText.split(CHAPTER_MARKER_SEPARATOR_RE).length <= headingLevel) {
    return markerText;
  }

  const listLevelOrdinal = attrs?.listLevelOrdinal;
  if (
    headingLevel === 1 &&
    typeof listLevelOrdinal === 'number' &&
    Number.isInteger(listLevelOrdinal) &&
    listLevelOrdinal > 0
  ) {
    return String(listLevelOrdinal);
  }

  return undefined;
}

function getBlockIdFromFragment(fragment: unknown): string | undefined {
  if (
    typeof fragment === 'object' &&
    fragment !== null &&
    'blockId' in fragment &&
    typeof (fragment as { blockId?: unknown }).blockId === 'string'
  ) {
    return (fragment as { blockId: string }).blockId;
  }
  return undefined;
}

function* buildBlockByIdSteps(
  blocks: FlowBlock[] | ReadonlyMap<string, FlowBlock>,
  checkpointEveryBlocks: number | null,
): Generator<LayoutExecutionCheckpoint, ReadonlyMap<string, FlowBlock>, void> {
  const blockById = new Map<string, FlowBlock>();
  if (Array.isArray(blocks)) {
    for (let index = 0; index < blocks.length; index += 1) {
      if (checkpointEveryBlocks != null && index % checkpointEveryBlocks === 0) {
        yield { phase: 'numbering-context:chapter', index, total: blocks.length };
      }
      const block = blocks[index]!;
      blockById.set(block.id, block);
    }
    return blockById;
  }

  return blocks;
}

function getActiveChapterNumberText(
  activeChapterByStyle: ReadonlyMap<number, string>,
  chapterStyle: number,
): { chapterNumberText: string; chapterStyle: number } | undefined {
  for (let headingLevel = chapterStyle; headingLevel > 0; headingLevel -= 1) {
    const chapterNumberText = activeChapterByStyle.get(headingLevel);
    if (chapterNumberText) {
      return { chapterNumberText, chapterStyle: headingLevel };
    }
  }

  return undefined;
}

function clearChildChapterNumberText(activeChapterByStyle: Map<number, string>, headingLevel: number): void {
  for (const activeHeadingLevel of activeChapterByStyle.keys()) {
    if (activeHeadingLevel > headingLevel) {
      activeChapterByStyle.delete(activeHeadingLevel);
    }
  }
}

function* buildChapterContextByPageSteps(
  layout: Layout,
  blocks: FlowBlock[] | ReadonlyMap<string, FlowBlock>,
  sections: SectionMetadata[],
  checkpointEveryBlocks: number | null,
): Generator<LayoutExecutionCheckpoint, Map<number, ChapterPageInfo>, void> {
  const chapterStyles = new Set<number>();
  let maxChapterStyle = 0;
  const sectionByIndex = new Map<number, SectionMetadata>();
  for (let sectionOrdinal = 0; sectionOrdinal < sections.length; sectionOrdinal += 1) {
    if (checkpointEveryBlocks != null && sectionOrdinal % checkpointEveryBlocks === 0) {
      yield { phase: 'numbering-context:chapter', index: sectionOrdinal, total: sections.length };
    }
    const section = sections[sectionOrdinal]!;
    sectionByIndex.set(section.sectionIndex, section);
    const chapterStyle = section.numbering?.chapterStyle;
    if (typeof chapterStyle === 'number' && Number.isInteger(chapterStyle) && chapterStyle > 0) {
      chapterStyles.add(chapterStyle);
      maxChapterStyle = Math.max(maxChapterStyle, chapterStyle);
    }
  }

  const chapterInfoByPage = new Map<number, ChapterPageInfo>();
  if (chapterStyles.size === 0 || layout.pages.length === 0) {
    return chapterInfoByPage;
  }

  const blockById = yield* buildBlockByIdSteps(blocks, checkpointEveryBlocks);
  const activeChapterByStyle = new Map<number, string>();

  let fragmentOrdinal = 0;
  for (let pageIndex = 0; pageIndex < layout.pages.length; pageIndex += 1) {
    if (checkpointEveryBlocks != null && pageIndex % checkpointEveryBlocks === 0) {
      yield { phase: 'numbering-context:chapter', index: pageIndex, total: layout.pages.length };
    }
    const page = layout.pages[pageIndex]!;
    for (const fragment of page.fragments) {
      if (checkpointEveryBlocks != null && fragmentOrdinal % checkpointEveryBlocks === 0) {
        yield { phase: 'numbering-context:chapter', index: fragmentOrdinal };
      }
      fragmentOrdinal += 1;
      const blockId = getBlockIdFromFragment(fragment);
      if (!blockId) {
        continue;
      }

      const block = blockById.get(blockId);
      if (!block) {
        continue;
      }

      const headingLevel = getHeadingLevel(block);
      if (!headingLevel || headingLevel > maxChapterStyle) {
        continue;
      }

      const chapterNumberText = getChapterMarkerText(block, headingLevel);
      if (chapterNumberText) {
        clearChildChapterNumberText(activeChapterByStyle, headingLevel);
        activeChapterByStyle.set(headingLevel, chapterNumberText);
      }
    }

    const sectionIndex = page.sectionIndex ?? 0;
    const chapterStyle = sectionByIndex.get(sectionIndex)?.numbering?.chapterStyle;
    if (!chapterStyle) {
      continue;
    }

    const activeChapter = getActiveChapterNumberText(activeChapterByStyle, chapterStyle);
    if (activeChapter) {
      chapterInfoByPage.set(page.number, activeChapter);
    }
  }

  return chapterInfoByPage;
}

export function buildChapterContextByPage(
  layout: Layout,
  blocks: FlowBlock[] | ReadonlyMap<string, FlowBlock>,
  sections: SectionMetadata[],
): Map<number, ChapterPageInfo> {
  const steps = buildChapterContextByPageSteps(layout, blocks, sections, null);
  while (true) {
    const step = steps.next();
    if (step.done) return step.value;
  }
}

export async function buildChapterContextByPageCooperatively(
  layout: Layout,
  blocks: FlowBlock[] | ReadonlyMap<string, FlowBlock>,
  sections: SectionMetadata[],
  execution?: LayoutExecutionControl,
): Promise<Map<number, ChapterPageInfo>> {
  const steps = buildChapterContextByPageSteps(
    layout,
    blocks,
    sections,
    layoutExecutionCheckpointEveryBlocks(execution),
  );
  try {
    while (true) {
      const step = steps.next();
      if (step.done) return step.value;
      await checkpointLayoutExecution(execution, step.value);
    }
  } finally {
    steps.return?.(undefined as never);
  }
}
function* computeDisplayPageNumberSteps(
  pages: Page[],
  sections: SectionMetadata[],
  chapterInfoByPage?: ReadonlyMap<number, ChapterPageInfo>,
  checkpointEveryBlocks: number | null = null,
): Generator<LayoutExecutionCheckpoint, DisplayPageInfo[], void> {
  const result: DisplayPageInfo[] = [];

  if (pages.length === 0) {
    return result;
  }

  const sectionMap = new Map<number, SectionMetadata>();
  for (let sectionOrdinal = 0; sectionOrdinal < sections.length; sectionOrdinal += 1) {
    if (checkpointEveryBlocks != null && sectionOrdinal % checkpointEveryBlocks === 0) {
      yield { phase: 'numbering-context:page', index: sectionOrdinal, total: sections.length };
    }
    const section = sections[sectionOrdinal]!;
    sectionMap.set(section.sectionIndex, section);
  }

  const sectionPageCounts = new Map<number, number>();
  for (let pageIndex = 0; pageIndex < pages.length; pageIndex += 1) {
    if (checkpointEveryBlocks != null && pageIndex % checkpointEveryBlocks === 0) {
      yield { phase: 'numbering-context:page', index: pageIndex, total: pages.length };
    }
    const page = pages[pageIndex]!;
    const sectionIndex = page.sectionIndex ?? 0;
    sectionPageCounts.set(sectionIndex, (sectionPageCounts.get(sectionIndex) ?? 0) + 1);
  }

  let runningCounter = 1;
  let currentSectionIndex = -1;
  let _pagesInCurrentSection = 0;

  for (let i = 0; i < pages.length; i++) {
    if (checkpointEveryBlocks != null && i % checkpointEveryBlocks === 0) {
      yield { phase: 'numbering-context:page', index: i, total: pages.length };
    }
    const page = pages[i];

    const pageSectionIndex = page.sectionIndex ?? 0;

    if (pageSectionIndex !== currentSectionIndex) {
      const sectionMetadata = sectionMap.get(pageSectionIndex);

      if (sectionMetadata?.numbering?.start !== undefined) {
        runningCounter = sectionMetadata.numbering.start;
      }

      currentSectionIndex = pageSectionIndex;
      _pagesInCurrentSection = 0;
    }

    const sectionMetadata = sectionMap.get(pageSectionIndex);
    const format: PageNumberFormat = sectionMetadata?.numbering?.format ?? 'decimal';
    const chapterInfo = chapterInfoByPage?.get(page.number);
    const chapterNumberText = chapterInfo?.chapterNumberText;
    const chapterSeparator =
      chapterNumberText && sectionMetadata?.numbering?.chapterStyle
        ? (sectionMetadata.numbering.chapterSeparator ?? 'hyphen')
        : undefined;

    const displayNumber = runningCounter;
    const displayText = formatSectionPageNumberText({
      displayNumber,
      pageFormat: format,
      chapterNumberText,
      chapterSeparator,
    });

    result.push({
      physicalPage: page.number,
      displayNumber,
      displayText,
      sectionIndex: pageSectionIndex,
      sectionPageCount: sectionPageCounts.get(pageSectionIndex) ?? pages.length,
      ...(chapterNumberText ? { pageFormat: format } : {}),
      ...(chapterNumberText ? { chapterNumberText } : {}),
      ...(chapterSeparator ? { chapterSeparator } : {}),
    });

    runningCounter++;
    _pagesInCurrentSection++;
  }

  return result;
}

export function computeDisplayPageNumber(
  pages: Page[],
  sections: SectionMetadata[],
  chapterInfoByPage?: ReadonlyMap<number, ChapterPageInfo>,
): DisplayPageInfo[] {
  const steps = computeDisplayPageNumberSteps(pages, sections, chapterInfoByPage);
  while (true) {
    const step = steps.next();
    if (step.done) return step.value;
  }
}

export async function computeDisplayPageNumberCooperatively(
  pages: Page[],
  sections: SectionMetadata[],
  chapterInfoByPage: ReadonlyMap<number, ChapterPageInfo> | undefined,
  execution?: LayoutExecutionControl,
): Promise<DisplayPageInfo[]> {
  const steps = computeDisplayPageNumberSteps(
    pages,
    sections,
    chapterInfoByPage,
    layoutExecutionCheckpointEveryBlocks(execution),
  );
  try {
    while (true) {
      const step = steps.next();
      if (step.done) return step.value;
      await checkpointLayoutExecution(execution, step.value);
    }
  } finally {
    steps.return?.(undefined as never);
  }
}
