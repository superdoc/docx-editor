import {
  formatChapterPageNumberText,
  formatPageNumberFieldValue,
  formatSectionPageNumberText,
  type DrawingBlock,
  type FlowBlock,
  type ListBlock,
  type PageNumberChapterSeparator,
  type PageNumberFormat,
  type ParagraphBlock,
  type TableBlock,
} from '@superdoc/contracts';

export const PROVISIONAL_PAGE_COUNT_PLACEHOLDER = '—';

export interface ResolveHeaderFooterTokensOptions {
  pageCountFieldsExact?: boolean;
  resolveStyleReference?: (request: {
    pageNumber: number;
    styleName: string;
    preferFollowing: boolean;
    instruction: string;
  }) => string | null;
}

function provisionalPageCountText(cachedText: string | undefined): string {
  return cachedText && cachedText.trim().length > 0 ? cachedText : PROVISIONAL_PAGE_COUNT_PLACEHOLDER;
}

function forEachParagraphBlock(blocks: FlowBlock[], visit: (para: ParagraphBlock) => void): void {
  for (const block of blocks) {
    if (block.kind === 'paragraph') {
      visit(block as ParagraphBlock);
    } else if (block.kind === 'list') {
      const list = block as ListBlock;
      for (const item of list.items ?? []) {
        forEachParagraphBlock([item.paragraph], visit);
      }
    } else if (block.kind === 'table') {
      const table = block as TableBlock;
      for (const row of table.rows ?? []) {
        for (const cell of row.cells ?? []) {
          if (cell.blocks && cell.blocks.length > 0) {
            forEachParagraphBlock(cell.blocks as FlowBlock[], visit);
          } else if (cell.paragraph) {
            forEachParagraphBlock([cell.paragraph], visit);
          }
        }
      }
    } else if (block.kind === 'drawing') {
      const drawing = block as DrawingBlock;
      if (drawing.drawingKind === 'textboxShape' && Array.isArray(drawing.contentBlocks)) {
        forEachParagraphBlock(drawing.contentBlocks, visit);
      }
    }
  }
}

export function resolveHeaderFooterTokens(
  blocks: FlowBlock[],
  pageNumber: number,
  totalPages: number,
  pageNumberText?: string,
  displayPageNumber?: number,
  sectionPageCount?: number,
  pageNumberFormat?: PageNumberFormat,
  chapterNumberText?: string,
  chapterSeparator?: PageNumberChapterSeparator,
  options?: ResolveHeaderFooterTokensOptions,
): void {
  if (!blocks || blocks.length === 0) {
    return;
  }

  if (!Number.isFinite(pageNumber) || pageNumber < 1) {
    console.warn('[resolveHeaderFooterTokens] Invalid pageNumber:', pageNumber, '- using 1 as fallback');
    pageNumber = 1;
  }

  if (!Number.isFinite(totalPages) || totalPages < 1) {
    console.warn('[resolveHeaderFooterTokens] Invalid totalPages:', totalPages, '- using 1 as fallback');
    totalPages = 1;
  }

  const pageCountFieldsExact = options?.pageCountFieldsExact !== false;
  const pageNumberStr = pageNumberText ?? String(pageNumber);
  const totalPagesStr = String(totalPages);
  const displayNumber = displayPageNumber ?? pageNumber;
  const sectionPageNumberFormat = pageNumberFormat ?? 'decimal';
  const sectionPageCountNumber = sectionPageCount || totalPages || 1;
  const sectionPageCountStr = String(sectionPageCountNumber);

  forEachParagraphBlock(blocks, (paraBlock) => {
    const resolvedStyleReferences = new Set<object>();
    for (const run of paraBlock.runs) {
      if (
        'crossReferenceMetadata' in run &&
        run.crossReferenceMetadata?.kind === 'styleRef' &&
        options?.resolveStyleReference
      ) {
        const styleReference = run.crossReferenceMetadata;
        if (resolvedStyleReferences.has(styleReference)) {
          run.text = '';
          continue;
        }
        resolvedStyleReferences.add(styleReference);
        run.text =
          options.resolveStyleReference({
            pageNumber,
            styleName: styleReference.target,
            preferFollowing: styleReference.preferFollowing === true,
            instruction: styleReference.instruction,
          }) ?? 'Error! No text of specified style in document.';
        continue;
      }
      if ('token' in run && run.token) {
        if (run.token === 'pageNumber') {
          run.text = run.pageNumberFieldFormat
            ? formatChapterPageNumberText({
                pageComponent: formatPageNumberFieldValue(displayNumber, run.pageNumberFieldFormat),
                chapterNumberText,
                chapterSeparator,
              })
            : chapterNumberText
              ? formatSectionPageNumberText({
                  displayNumber,
                  pageFormat: sectionPageNumberFormat,
                  chapterNumberText,
                  chapterSeparator,
                })
              : pageNumberStr;
        } else if (run.token === 'totalPageCount') {
          run.text = !pageCountFieldsExact
            ? provisionalPageCountText(run.text)
            : run.pageNumberFieldFormat
              ? formatPageNumberFieldValue(totalPages, run.pageNumberFieldFormat)
              : totalPagesStr;
        } else if (run.token === 'sectionPageCount') {
          run.text = !pageCountFieldsExact
            ? provisionalPageCountText(run.text)
            : run.pageNumberFieldFormat
              ? formatPageNumberFieldValue(sectionPageCountNumber, run.pageNumberFieldFormat)
              : sectionPageCountStr;
        }
      }
    }
  });
}

export function cloneHeaderFooterBlocks(blocks: FlowBlock[]): FlowBlock[] {
  if (!blocks || blocks.length === 0) {
    return [];
  }

  return blocks.map(cloneHeaderFooterBlock);
}

function cloneHeaderFooterBlock(block: FlowBlock): FlowBlock {
  if (block.kind === 'paragraph') {
    const paraBlock = block as ParagraphBlock;
    return {
      ...paraBlock,
      runs: paraBlock.runs.map((run) => ({ ...run })),
      attrs: paraBlock.attrs ? { ...paraBlock.attrs } : undefined,
    };
  }
  if (block.kind === 'table') {
    const table = block as TableBlock;
    return {
      ...table,
      rows: (table.rows ?? []).map((row) => ({
        ...row,
        cells: (row.cells ?? []).map((cell) => ({
          ...cell,
          paragraph: cell.paragraph ? (cloneHeaderFooterBlock(cell.paragraph) as ParagraphBlock) : cell.paragraph,
          blocks: cell.blocks
            ? (cell.blocks.map(cloneHeaderFooterBlock) as TableBlock['rows'][number]['cells'][number]['blocks'])
            : cell.blocks,
        })),
      })),
    } as TableBlock;
  }
  if (block.kind === 'list') {
    const list = block as ListBlock;
    return {
      ...list,
      items: (list.items ?? []).map((item) => ({
        ...item,
        paragraph: cloneHeaderFooterBlock(item.paragraph) as ParagraphBlock,
      })),
    } as ListBlock;
  }
  if (block.kind === 'drawing') {
    const drawing = block as DrawingBlock;
    if (drawing.drawingKind === 'textboxShape') {
      return {
        ...drawing,
        contentBlocks: drawing.contentBlocks.map((contentBlock) => cloneHeaderFooterBlock(contentBlock)),
        contentMeasures: undefined,
      } as DrawingBlock;
    }
  }
  return { ...block };
}
