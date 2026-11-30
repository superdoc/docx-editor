import {
  formatChapterPageNumberText,
  formatPageNumberFieldValue,
  formatSectionPageNumberText,
  type Layout,
  type FlowBlock,
  type ParagraphBlock,
  type Measure,
} from '@superdoc/contracts';
import type { DisplayPageInfo } from './pageNumbering';
import {
  checkpointLayoutExecution,
  layoutExecutionCheckpointEveryBlocks,
  type LayoutExecutionCheckpoint,
  type LayoutExecutionControl,
} from './execution.js';

/**
 * Numbering context for page token resolution.
 * Contains display page information for each physical page in the document.
 */
export interface NumberingContext {
  /** Total number of pages in the document */
  totalPages: number;
  /** Display page information for each page (indexed by physical page number - 1) */
  displayPages: DisplayPageInfo[];
}

/**
 * Result of page number token resolution.
 * Contains affected block IDs and their updated clones.
 */
export interface ResolvePageTokensResult {
  /** Set of block IDs that had tokens resolved */
  affectedBlockIds: Set<string>;
  /** Map of block ID to updated block clone (only for affected blocks) */
  updatedBlocks: Map<string, FlowBlock>;
}

/**
 * Resolves page number and total page count tokens in document blocks using layout and numbering context.
 *
 * This function walks through all pages and fragments in the layout, finding blocks with
 * page number tokens. For each affected block, it creates a clone with resolved token text,
 * using section-aware display page numbers from the numbering context.
 *
 * The function does NOT mutate original blocks - it returns clones of affected blocks.
 * This ensures thread-safety and allows for clean rollback if re-measurement fails.
 *
 * @param layout - Completed layout with page-numbered fragments
 * @param blocks - Original FlowBlocks array (will not be mutated)
 * @param measures - Measure array (parallel to blocks, used to detect hasPageTokens flag)
 * @param numberingCtx - Numbering context with display page info and total pages
 * @returns Result containing affected block IDs and updated block clones
 *
 * @example
 * ```typescript
 * const layout = layoutDocument(blocks, measures, options);
 * const numberingCtx = buildNumberingContext(layout, sections);
 * const result = resolvePageNumberTokens(layout, blocks, measures, numberingCtx);
 *
 * if (result.affectedBlockIds.size > 0) {
 *   // Re-measure affected blocks and re-run pagination
 *   const updatedBlocks = blocks.map(b => result.updatedBlocks.get(b.id) ?? b);
 *   // ... remeasure and re-layout ...
 * }
 * ```
 */
export interface ResolvePageTokensOptions {
  /**
   * When `false`, `totalPageCount` / `sectionPageCount` tokens keep their
   * source-cached DOCX result text (em dash when absent) instead of resolving
   * to the current — possibly partial — page totals. `pageNumber` always
   * resolves. Defaults to `true` (exact totals).
   */
  pageCountFieldsExact?: boolean;
}

const PROVISIONAL_PAGE_COUNT_PLACEHOLDER = '—';

function provisionalPageCountText(cachedText: string | undefined): string {
  return cachedText && cachedText.trim().length > 0 ? cachedText : PROVISIONAL_PAGE_COUNT_PLACEHOLDER;
}

function* resolvePageNumberTokenSteps(
  layout: Layout,
  blocks: FlowBlock[],
  measures: Measure[],
  numberingCtx: NumberingContext,
  options?: ResolvePageTokensOptions,
  checkpointEveryBlocks: number | null = null,
): Generator<LayoutExecutionCheckpoint, ResolvePageTokensResult, void> {
  const affectedBlockIds = new Set<string>();
  const updatedBlocks = new Map<string, FlowBlock>();

  if (checkpointEveryBlocks != null) {
    yield { phase: 'page-token:prepare', index: 0, total: blocks.length };
  }

  if (!layout?.pages || layout.pages.length === 0) {
    return { affectedBlockIds, updatedBlocks };
  }

  if (!numberingCtx || !numberingCtx.displayPages || numberingCtx.totalPages < 1) {
    console.warn('[resolvePageTokens] Invalid numbering context - skipping resolution');
    return { affectedBlockIds, updatedBlocks };
  }

  const blockMap = new Map<string, FlowBlock>();
  const blockHasTokensFlags = new Map<string, boolean>();

  for (let i = 0; i < blocks.length; i++) {
    if (checkpointEveryBlocks != null && i > 0 && i % checkpointEveryBlocks === 0) {
      yield { phase: 'page-token:prepare', index: i, total: blocks.length };
    }
    const block = blocks[i];
    blockMap.set(block.id, block);

    if (block.kind === 'paragraph' && block.attrs && 'hasPageTokens' in block.attrs) {
      blockHasTokensFlags.set(block.id, Boolean(block.attrs.hasPageTokens));
    }
  }

  const totalPagesStr = String(numberingCtx.totalPages);

  const processedBlocks = new Set<string>();
  const displayPageInfoByPhysicalPage = new Map(numberingCtx.displayPages.map((info) => [info.physicalPage, info]));

  for (let layoutPageIndex = 0; layoutPageIndex < layout.pages.length; layoutPageIndex += 1) {
    if (checkpointEveryBlocks != null) {
      yield { phase: 'page-token:page', index: layoutPageIndex, total: layout.pages.length };
    }
    const page = layout.pages[layoutPageIndex];
    if (!page) continue;
    const displayPageInfo =
      displayPageInfoByPhysicalPage.get(page.number) ?? numberingCtx.displayPages[layoutPageIndex];

    if (!displayPageInfo) {
      console.warn(`[resolvePageTokens] No display page info for page ${page.number} - skipping`);
      continue;
    }

    const sectionPageCount = displayPageInfo.sectionPageCount || numberingCtx.totalPages || 1;
    for (const fragment of page.fragments) {
      if (fragment.kind === 'para') {
        const blockId = fragment.blockId;
        if (processedBlocks.has(blockId)) continue;

        const hasTokensFlag = blockHasTokensFlags.get(blockId);
        if (hasTokensFlag === false) continue;

        const block = blockMap.get(blockId);
        if (!block || block.kind !== 'paragraph') continue;

        if (!hasPageTokens(block)) {
          processedBlocks.add(blockId);
          continue;
        }

        const clonedBlock = cloneBlockWithResolvedTokens(
          block,
          displayPageInfo,
          totalPagesStr,
          numberingCtx.totalPages,
          sectionPageCount,
          options?.pageCountFieldsExact !== false,
        );
        if (!clonedBlock) {
          processedBlocks.add(blockId);
          continue;
        }
        updatedBlocks.set(blockId, clonedBlock);
        affectedBlockIds.add(blockId);
        processedBlocks.add(blockId);
        continue;
      }
    }
  }

  return { affectedBlockIds, updatedBlocks };
}

export function resolvePageNumberTokens(
  layout: Layout,
  blocks: FlowBlock[],
  measures: Measure[],
  numberingCtx: NumberingContext,
  options?: ResolvePageTokensOptions,
): ResolvePageTokensResult {
  const steps = resolvePageNumberTokenSteps(layout, blocks, measures, numberingCtx, options);
  while (true) {
    const step = steps.next();
    if (step.done) return step.value;
  }
}

export async function resolvePageNumberTokensCooperatively(
  layout: Layout,
  blocks: FlowBlock[],
  measures: Measure[],
  numberingCtx: NumberingContext,
  options?: ResolvePageTokensOptions,
  execution?: LayoutExecutionControl,
): Promise<ResolvePageTokensResult> {
  const steps = resolvePageNumberTokenSteps(
    layout,
    blocks,
    measures,
    numberingCtx,
    options,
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

function hasPageTokens(block: ParagraphBlock): boolean {
  for (const run of block.runs) {
    if (
      'token' in run &&
      (run.token === 'pageNumber' || run.token === 'totalPageCount' || run.token === 'sectionPageCount')
    ) {
      return true;
    }
  }
  return false;
}

function cloneBlockWithResolvedTokens(
  block: ParagraphBlock,
  displayPageInfo: DisplayPageInfo,
  totalPagesStr: string,
  totalPages: number,
  sectionPageCount: number,
  pageCountFieldsExact: boolean,
): ParagraphBlock | undefined {
  let changed = false;
  const clonedRuns = block.runs.map((run) => {
    if ('token' in run && run.token) {
      if (run.token === 'pageNumber') {
        const resolvedText = run.pageNumberFieldFormat
          ? formatChapterPageNumberText({
              pageComponent: formatPageNumberFieldValue(displayPageInfo.displayNumber, run.pageNumberFieldFormat),
              chapterNumberText: displayPageInfo.chapterNumberText,
              chapterSeparator: displayPageInfo.chapterSeparator,
            })
          : displayPageInfo.chapterNumberText
            ? formatSectionPageNumberText({
                displayNumber: displayPageInfo.displayNumber,
                pageFormat: displayPageInfo.pageFormat ?? 'decimal',
                chapterNumberText: displayPageInfo.chapterNumberText,
                chapterSeparator: displayPageInfo.chapterSeparator,
              })
            : displayPageInfo.displayText;
        changed ||= run.text !== resolvedText;
        return {
          ...run,
          text: resolvedText,
        };
      } else if (run.token === 'totalPageCount') {
        const resolvedText = !pageCountFieldsExact
          ? provisionalPageCountText(run.text)
          : run.pageNumberFieldFormat
            ? formatPageNumberFieldValue(totalPages, run.pageNumberFieldFormat)
            : totalPagesStr;
        changed ||= run.text !== resolvedText;
        return {
          ...run,
          text: resolvedText,
        };
      } else if (run.token === 'sectionPageCount') {
        const resolvedText = !pageCountFieldsExact
          ? provisionalPageCountText(run.text)
          : run.pageNumberFieldFormat
            ? formatPageNumberFieldValue(sectionPageCount, run.pageNumberFieldFormat)
            : String(sectionPageCount);
        changed ||= run.text !== resolvedText;
        return {
          ...run,
          text: resolvedText,
        };
      }
    }

    return run;
  });

  return changed
    ? {
        ...block,
        runs: clonedRuns,
      }
    : undefined;
}

/**
 * Resolves page number tokens in paragraph blocks.
 *
 * This is a helper function that processes a single paragraph block's runs,
 * resolving any pageNumber or totalPageCount tokens. It's designed to be called
 * from the layout pipeline where both the layout and blocks are available.
 *
 * @param block - Paragraph block to process
 * @param pageNumber - Current page number (1-indexed)
 * @param totalPages - Total number of pages in the document
 * @returns True if any tokens were resolved in this block
 *
 * @example
 * ```typescript
 * const wasModified = resolveTokensInBlock(paragraphBlock, 3, 10);
 * if (wasModified) {
 *   // Block was modified, may need re-measurement
 * }
 * ```
 */
export function resolveTokensInBlock(block: ParagraphBlock, pageNumber: number, totalPages: number): boolean {
  if (block.kind !== 'paragraph') {
    return false;
  }

  if (!Number.isFinite(pageNumber) || pageNumber < 1) {
    console.warn('[resolvePageTokens] Invalid pageNumber:', pageNumber, '- using 1 as fallback');
    pageNumber = 1;
  }

  if (!Number.isFinite(totalPages) || totalPages < 1) {
    console.warn('[resolvePageTokens] Invalid totalPages:', totalPages, '- using 1 as fallback');
    totalPages = 1;
  }

  const pageNumberStr = String(pageNumber);
  const totalPagesStr = String(totalPages);
  let blockModified = false;

  for (const run of block.runs) {
    if ('token' in run && run.token) {
      if (run.token === 'pageNumber') {
        run.text = run.pageNumberFieldFormat
          ? formatPageNumberFieldValue(pageNumber, run.pageNumberFieldFormat)
          : pageNumberStr;
        delete run.token;
        delete run.pageNumberFieldFormat;
        blockModified = true;
      } else if (run.token === 'totalPageCount') {
        run.text = run.pageNumberFieldFormat
          ? formatPageNumberFieldValue(totalPages, run.pageNumberFieldFormat)
          : totalPagesStr;
        delete run.token;
        delete run.pageNumberFieldFormat;
        blockModified = true;
      }
    }
  }

  return blockModified;
}
