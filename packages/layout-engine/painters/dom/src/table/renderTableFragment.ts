import { completeRenderWork, type RenderWork } from '../render-work.js';
import type {
  CellBorders,
  DrawingBlock,
  DrawingMeasure,
  Fragment,
  Line,
  ParagraphBlock,
  SdtMetadata,
  TableBlock,
  TableFragment,
  TableMeasure,
} from '@superdoc/contracts';
import { getRenderedTableBorderWidthPx, getTableVisualDirection } from '@superdoc/contracts';
import type { ResolvePhysicalFamily } from '@superdoc/font-system';
import { CLASS_NAMES, fragmentStyles } from '../styles.js';
import { DOM_CLASS_NAMES } from '../constants.js';
import type { FragmentRenderContext } from '../renderer.js';
import { TABLE_ROW_ROLE_ATTRIBUTE, type TableRowRole } from './row-role.js';
import { renderTableCellWork } from './renderTableCell.js';
import { renderTableRowWork } from './renderTableRow.js';
import {
  applySdtContainerChrome,
  getSdtContainerKey,
  getSdtContainerMetadata,
  hasExplicitSdtContainerKey,
  type SdtAncestorOptions,
  type SdtBoundaryOptions,
} from '../sdt/container.js';
import {
  applyCellBorders,
  borderValueToSpec,
  createCellBorderOverlay,
  hasExplicitCellBorders,
} from './border-utils.js';
import { getTableCellGridBounds } from './grid-geometry.js';

type ApplyStylesFn = (el: HTMLElement, styles: Partial<CSSStyleDeclaration>) => void;

const applyFragmentBorders = (
  doc: Document,
  element: HTMLElement,
  borders: CellBorders,
  geometry: { left: string; top: string; width: number; height: number },
): SVGSVGElement | null => {
  applyCellBorders(element, borders);
  const compoundBorders: CellBorders = {};
  for (const side of ['top', 'right', 'bottom', 'left'] as const) {
    if (borders[side]?.style === 'thinThickThinLargeGap') compoundBorders[side] = borders[side];
  }
  applyCellBorders(element, compoundBorders, true);
  return createCellBorderOverlay(doc, compoundBorders, geometry);
};

/**
 * Dependencies required for rendering a table fragment.
 *
 * Encapsulates all external dependencies needed to render a table, including
 * document access, rendering context, pre-resolved table data, and helper functions.
 */
export type TableRenderDependencies = {
  /** Document object for creating DOM elements */
  doc: Document;
  /** Table fragment to render (contains dimensions and row range) */
  fragment: TableFragment;
  /** Rendering context (section info, etc.) */
  context: FragmentRenderContext;
  /** Pre-extracted TableBlock (replaces blockLookup.get()) */
  block: TableBlock;
  /** Pre-extracted TableMeasure (replaces blockLookup.get()) */
  measure: TableMeasure;
  /** Pre-computed cell spacing in pixels */
  cellSpacingPx: number;
  /** Pre-computed effective column widths (fragment.columnWidths ?? measure.columnWidths) */
  effectiveColumnWidths: number[];
  /** Optional SDT boundary overrides for container styling */
  sdtBoundary?: SdtBoundaryOptions;
  /** Ancestor SDT key used to suppress duplicate container chrome in nested tables */
  ancestorContainerKey?: string | null;
  /** Ancestor SDT metadata used to suppress duplicate id-less container chrome in nested tables */
  ancestorContainerSdt?: SdtMetadata | null;
  /** Ancestor SDT keys used to suppress duplicate container chrome in nested tables */
  ancestorContainerKeys?: SdtAncestorOptions['ancestorContainerKeys'];
  /** Ancestor SDT metadata chain used to suppress duplicate id-less container chrome in nested tables */
  ancestorContainerSdts?: SdtAncestorOptions['ancestorContainerSdts'];
  /** Receives notification when this table fragment or descendants render SDT container chrome */
  onSdtContainerChrome?: () => void;
  /** Built-in SDT chrome rendering mode. */
  chrome?: 'default' | 'none';
  /** Function to render a line of paragraph content */
  renderLine: (
    block: ParagraphBlock,
    line: Line,
    context: FragmentRenderContext,
    lineIndex: number,
    isLastLine: boolean,
    resolvedListTextStartPx?: number,
  ) => HTMLElement | RenderWork<HTMLElement>;
  /** Optional callback invoked after a table line's final styles/markers are applied. */
  captureLineSnapshot?: (
    lineEl: HTMLElement,
    context: FragmentRenderContext,
    options?: { inTableParagraph?: boolean; wrapperEl?: HTMLElement },
  ) => void;
  /** Function to render drawing content (images, shapes, shape groups) */
  renderDrawingContent?: (block: DrawingBlock, interactionHost: HTMLElement, measure: DrawingMeasure) => HTMLElement;
  /** Function to apply fragment positioning and dimensions */
  applyFragmentFrame: (el: HTMLElement, fragment: Fragment) => void;
  /** Function to apply SDT metadata as data attributes */
  applySdtDataset: (el: HTMLElement | null, metadata?: SdtMetadata | null) => void;
  /** Function to apply container SDT metadata as data attributes */
  applyContainerSdtDataset?: (el: HTMLElement | null, metadata?: SdtMetadata | null) => void;
  /** Function to apply CSS styles to an element */
  applyStyles: ApplyStylesFn;
  /**
   * Per-document logical->physical font resolver for in-cell list markers and drop caps. Threaded
   * from the renderer's per-document resolver so they paint the same physical family they were
   * measured in. Undefined falls back to the global resolver.
   */
  resolvePhysical?: ResolvePhysicalFamily;
};

/**
 * Renders a table fragment as a DOM element.
 *
 * Creates a container div with absolutely-positioned rows and cells. Handles:
 * - Table border overlays for outer borders
 * - Border collapse settings
 * - Cell spacing
 * - Row-by-row rendering with proper positioning
 * - Metadata embedding for interactive table resizing
 *
 * **Error Handling:**
 * If the document is unavailable, returns an error placeholder instead of
 * throwing. Table block/measure validation is performed by the caller before
 * invoking this helper.
 *
 * **SDT Container Styling:**
 * If the table block has SDT metadata (`block.attrs?.sdt`), applies appropriate
 * container styling via `applySdtContainerChrome()`:
 * - Document sections: Gray border with hover tooltip
 * - Structured content blocks: Blue border with label
 * Uses type-safe helper functions to avoid unsafe type assertions.
 *
 * **Metadata Embedding:**
 * Embeds column boundary metadata in the `data-table-boundaries` attribute
 * using a compact JSON format:
 * ```json
 * {
 *   "columns": [
 *     {"i": 0, "x": 0, "w": 100, "min": 25, "r": 1},
 *     {"i": 1, "x": 100, "w": 150, "min": 30, "r": 1}
 *   ],
 *   "rows": [
 *     {"i": 0, "y": 0, "h": 30, "min": 10, "r": 1},
 *     {"i": 1, "y": 34, "h": 25, "min": 10, "r": 1}
 *   ]
 * }
 * ```
 * Where for columns: i=index, x=position, w=width, min=minWidth, r=resizable(0/1)
 * Where for rows: i=index, y=position, h=height, min=minHeight, r=resizable(0/1)
 *
 * **Edge Cases:**
 * - Missing metadata: Element created without data-table-boundaries attribute
 * - Empty columnBoundaries: Creates empty columns array in JSON
 * - Missing block ID: Element created without data-sd-block-id attribute
 *
 * @param deps - All dependencies required for rendering
 * @returns HTMLElement containing the rendered table fragment, or error placeholder
 *
 * @example
 * ```typescript
 * const tableElement = renderTableFragment({
 *   doc: document,
 *   fragment: tableFragment,
 *   context: renderContext,
 *   block: tableBlock,
 *   measure: tableMeasure,
 *   cellSpacingPx: 0,
 *   effectiveColumnWidths: tableMeasure.columnWidths,
 *   renderLine,
 *   applyFragmentFrame,
 *   applySdtDataset,
 *   applyStyles
 * });
 * container.appendChild(tableElement);
 * ```
 */
export function* renderTableFragmentWork(deps: TableRenderDependencies): RenderWork<HTMLElement> {
  const {
    doc,
    fragment,
    block,
    measure,
    cellSpacingPx,
    effectiveColumnWidths,
    chrome,
    context,
    sdtBoundary,
    ancestorContainerKey,
    ancestorContainerSdt,
    ancestorContainerKeys,
    ancestorContainerSdts,
    onSdtContainerChrome,
    renderLine,
    captureLineSnapshot,
    renderDrawingContent,
    applyFragmentFrame,
    applySdtDataset,
    applyContainerSdtDataset,
    applyStyles,
    resolvePhysical,
  } = deps;

  if (!doc) {
    console.error('DomPainter: document is not available');

    if (typeof document !== 'undefined') {
      const placeholder = document.createElement('div');
      placeholder.classList.add(CLASS_NAMES.fragment, 'superdoc-error-placeholder');
      placeholder.textContent = '[Document not available]';
      placeholder.style.border = '1px dashed red';
      placeholder.style.padding = '8px';
      return placeholder;
    }

    throw new Error('Document is required for table rendering');
  }
  const tableBorders = block.attrs?.borders;
  const tableIndentValue = (block.attrs?.tableIndent as { width?: unknown } | null | undefined)?.width;
  const tableIndent = typeof tableIndentValue === 'number' && Number.isFinite(tableIndentValue) ? tableIndentValue : 0;

  const isRtl = getTableVisualDirection(block.attrs) === 'rtl';

  const container = doc.createElement('div');
  container.classList.add(CLASS_NAMES.fragment);
  if (block.anchor?.isAnchored) container.dataset.sdTableFloating = 'true';
  applyStyles(container, fragmentStyles);
  applyFragmentFrame(container, fragment);
  if (fragment.pmStart != null) {
    container.dataset.pmStart = String(fragment.pmStart);
  }
  if (fragment.pmEnd != null) {
    container.dataset.pmEnd = String(fragment.pmEnd);
  }
  if (fragment.continuesFromPrev) container.dataset.continuesFromPrev = 'true';
  if (fragment.continuesOnNext) container.dataset.continuesOnNext = 'true';
  container.style.height = `${fragment.height}px`;
  applySdtDataset(container, block.attrs?.sdt);
  applyContainerSdtDataset?.(container, block.attrs?.containerSdt);

  const tableBorderWidths = measure.tableBorderWidths;
  if (tableBorderWidths) {
    container.style.boxSizing = 'border-box';
  }
  const contentLeft = tableBorderWidths?.left ?? 0;
  const contentTop = tableBorderWidths?.top ?? 0;

  const groups: TablePaintCellGroup[] = [];
  let ghostCells = 0;
  let sdtChrome = false;
  const noteSdtContainerChrome = (): void => {
    sdtChrome = true;
    onSdtContainerChrome?.();
  };
  if (
    applySdtContainerChrome(
      doc,
      container,
      block.attrs?.sdt,
      block.attrs?.containerSdt,
      sdtBoundary,
      {
        ancestorContainerKey,
        ancestorContainerSdt,
        ancestorContainerKeys,
        ancestorContainerSdts,
      },
      chrome,
    )
  ) {
    noteSdtContainerChrome();
  }
  const tableContainerSdt = getSdtContainerMetadata(block.attrs?.sdt, block.attrs?.containerSdt);
  const tableContainerKey = getSdtContainerKey(block.attrs?.sdt, block.attrs?.containerSdt);
  const nextAncestorContainerKeys = [
    ...(ancestorContainerKeys ?? []),
    ancestorContainerKey,
    hasExplicitSdtContainerKey(block.attrs?.sdt, block.attrs?.containerSdt) ? tableContainerKey : null,
  ].filter((key): key is string => Boolean(key));
  const nextAncestorContainerSdts = [...(ancestorContainerSdts ?? []), ancestorContainerSdt, tableContainerSdt].filter(
    (sdt): sdt is SdtMetadata => Boolean(sdt),
  );
  const nextAncestorContainerKey = nextAncestorContainerKeys[nextAncestorContainerKeys.length - 1] ?? null;
  const nextAncestorContainerSdt = nextAncestorContainerSdts[nextAncestorContainerSdts.length - 1] ?? null;

  container.classList.add(DOM_CLASS_NAMES.TABLE_FRAGMENT);

  applyTableBoundariesMetadata(container, {
    fragment,
    measure,
    effectiveColumnWidths,
    cellSpacingPx,
    isRtl,
    contentLeft,
    contentTop,
  });

  if (block.id) {
    container.setAttribute('data-sd-block-id', block.id);
  }

  const borderCollapse = block.attrs?.borderCollapse ?? (block.attrs?.cellSpacing != null ? 'separate' : 'collapse');
  if (borderCollapse === 'separate' && tableBorders) {
    const borders = {
      top: borderValueToSpec(tableBorders.top),
      right: borderValueToSpec(isRtl ? tableBorders.left : tableBorders.right),
      bottom: borderValueToSpec(tableBorders.bottom),
      left: borderValueToSpec(isRtl ? tableBorders.right : tableBorders.left),
    };
    const leftWidth = (borders.left?.width ?? 1) > 0 ? getRenderedTableBorderWidthPx(borders.left, 1) : 0;
    const topWidth = (borders.top?.width ?? 1) > 0 ? getRenderedTableBorderWidthPx(borders.top, 1) : 0;
    const overlay = applyFragmentBorders(doc, container, borders, {
      left: `${-leftWidth}px`,
      top: `${-topWidth}px`,
      width: fragment.width,
      height: fragment.height,
    });
    if (overlay) container.appendChild(overlay);
  }

  const allRowHeights: number[] = measure.rows.map((r, idx: number) => {
    if (fragment.partialRow && fragment.partialRow.rowIndex === idx) {
      return fragment.partialRow.partialHeight;
    }
    return fragment.rowHeightOverrides?.[idx] ?? r?.height ?? 0;
  });

  const rowOccupiedRightCols: number[] = new Array(measure.rows.length).fill(0);
  measure.rows.forEach((rowM, r) => {
    for (const c of rowM?.cells ?? []) {
      const right = (c.gridColumnStart ?? 0) + (c.colSpan ?? 1);
      const lastRow = Math.min(measure.rows.length - 1, r + (c.rowSpan ?? 1) - 1);
      for (let rr = r; rr <= lastRow; rr += 1) {
        if (right > rowOccupiedRightCols[rr]) rowOccupiedRightCols[rr] = right;
      }
    }
  });

  let y = cellSpacingPx;

  if (fragment.repeatHeaderCount && fragment.repeatHeaderCount > 0) {
    for (let r = 0; r < fragment.repeatHeaderCount; r += 1) {
      const rowMeasure = measure.rows[r];
      if (!rowMeasure) break;
      yield* renderTableRowWork({
        doc,
        container,
        rowIndex: r,
        rowRole: 'repeat-header',
        y,
        rowMeasure,
        row: block.rows[r],
        prevRow: r > 0 ? block.rows[r - 1] : undefined,
        prevRowMeasure: r > 0 ? measure.rows[r - 1] : undefined,
        nextRow: r < block.rows.length - 1 ? block.rows[r + 1] : undefined,
        nextRowMeasure: r < block.rows.length - 1 ? measure.rows[r + 1] : undefined,
        rowOccupiedRightCol: rowOccupiedRightCols[r],
        nextRowOccupiedRightCol: rowOccupiedRightCols[r + 1],
        totalRows: block.rows.length,
        tableBorders,
        columnWidths: effectiveColumnWidths,
        allRowHeights,
        tableIndent,
        isRtl,
        context,
        renderLine,
        captureLineSnapshot,
        renderDrawingContent,
        applySdtDataset,
        ancestorContainerKey: nextAncestorContainerKey,
        ancestorContainerSdt: nextAncestorContainerSdt,
        ancestorContainerKeys: nextAncestorContainerKeys,
        ancestorContainerSdts: nextAncestorContainerSdts,
        onSdtContainerChrome: noteSdtContainerChrome,
        chrome,
        continuesFromPrev: false,
        continuesOnNext: false,
        cellSpacingPx,
        resolvePhysical,
        onCellRendered: (cellIndex, elements) =>
          groups.push({ rowIndex: r, cellIndex, role: 'repeat-header', elements }),
      });
      y += rowMeasure.height + cellSpacingPx;
    }
  }

  if (fragment.continuesFromPrev && fragment.fromRow > 0) {
    const repeatCount = fragment.repeatHeaderCount ?? 0;

    for (let r = repeatCount; r < fragment.fromRow; r++) {
      const srcRowMeasure = measure.rows[r];
      if (!srcRowMeasure) continue;

      for (let ci = 0; ci < srcRowMeasure.cells.length; ci++) {
        const srcCellMeasure = srcRowMeasure.cells[ci];
        const rowSpan = srcCellMeasure.rowSpan ?? 1;
        if (rowSpan <= 1) continue;

        const spanEndRow = r + rowSpan;
        if (spanEndRow <= fragment.fromRow) continue;

        const gridCol = srcCellMeasure.gridColumnStart ?? 0;
        const colSpan = srcCellMeasure.colSpan ?? 1;

        let ghostX = 0;
        for (let i = 0; i < gridCol && i < effectiveColumnWidths.length; i++) {
          ghostX += effectiveColumnWidths[i];
        }

        let ghostWidth = 0;
        for (let i = gridCol; i < gridCol + colSpan && i < effectiveColumnWidths.length; i++) {
          ghostWidth += effectiveColumnWidths[i];
        }

        if (isRtl && ghostWidth > 0) {
          let totalWidth = cellSpacingPx;
          for (let i = 0; i < effectiveColumnWidths.length; i++) {
            totalWidth += effectiveColumnWidths[i] + cellSpacingPx;
          }
          let ghostXWithSpacing = cellSpacingPx;
          for (let i = 0; i < gridCol && i < effectiveColumnWidths.length; i++) {
            ghostXWithSpacing += effectiveColumnWidths[i] + cellSpacingPx;
          }
          ghostX = totalWidth - ghostXWithSpacing - ghostWidth;
        }

        const effectiveEnd = Math.min(spanEndRow, fragment.toRow);
        let ghostHeight = 0;
        for (let ri = fragment.fromRow; ri < effectiveEnd; ri++) {
          ghostHeight +=
            fragment.partialRow?.rowIndex === ri ? fragment.partialRow.partialHeight : (allRowHeights[ri] ?? 0);
        }

        if (ghostWidth <= 0 || ghostHeight <= 0) continue;

        const srcCell = block.rows[r]?.cells?.[ci];
        const slice = fragment.mergedCellContent?.find((item) => item.rowIndex === r && item.cellIndex === ci);
        const ghostResult = slice
          ? yield* renderTableCellWork({
              doc,
              x: ghostX,
              y,
              rowHeight: ghostHeight,
              cellWidth: ghostWidth,
              cellMeasure: srcCellMeasure,
              cell: srcCell,
              fromLine: slice.fromLine,
              toLine: slice.toLine,
              renderLine,
              captureLineSnapshot,
              renderDrawingContent,
              context,
              applySdtDataset,
              ancestorContainerKey: nextAncestorContainerKey,
              ancestorContainerSdt: nextAncestorContainerSdt,
              ancestorContainerKeys: nextAncestorContainerKeys,
              ancestorContainerSdts: nextAncestorContainerSdts,
              onSdtContainerChrome: noteSdtContainerChrome,
              chrome,
              resolvePhysical,
              isRtl,
            })
          : undefined;
        const ghostDiv = ghostResult?.cellElement ?? doc.createElement('div');
        ghostDiv.setAttribute(TABLE_ROW_ROLE_ATTRIBUTE, 'body');
        ghostDiv.style.position = 'absolute';
        ghostDiv.style.left = `${ghostX}px`;
        ghostDiv.style.top = `${y}px`;
        ghostDiv.style.width = `${ghostWidth}px`;
        ghostDiv.style.height = `${ghostHeight}px`;
        ghostDiv.style.boxSizing = 'border-box';
        ghostDiv.style.overflow = 'hidden';

        const cellBordersAttr = srcCell?.attrs?.borders;
        const explicit = hasExplicitCellBorders(cellBordersAttr);
        const cellBounds = getTableCellGridBounds({
          rowIndex: r,
          rowSpan,
          gridColumnStart: gridCol,
          colSpan,
          totalRows: block.rows.length,
          totalCols: effectiveColumnWidths.length,
        });
        const cellEndsWithinFragment = effectiveEnd <= fragment.toRow && spanEndRow <= fragment.toRow;
        const touchesFragmentBottom =
          cellSpacingPx === 0 && spanEndRow >= fragment.toRow && fragment.continuesOnNext === true;

        let ghostBorderOverlay: SVGSVGElement | null = null;
        if (tableBorders) {
          const topB = (explicit ? cellBordersAttr.top : undefined) ?? borderValueToSpec(tableBorders.top);
          let leftB =
            (explicit ? cellBordersAttr.left : undefined) ??
            borderValueToSpec(cellBounds.touchesLeftEdge ? tableBorders.left : tableBorders.insideV);
          let rightB =
            (explicit ? cellBordersAttr.right : undefined) ??
            borderValueToSpec(cellBounds.touchesRightEdge ? tableBorders.right : tableBorders.insideV);
          const bottomB =
            cellEndsWithinFragment || touchesFragmentBottom
              ? ((explicit ? cellBordersAttr.bottom : undefined) ??
                borderValueToSpec(
                  cellBounds.touchesBottomEdge || touchesFragmentBottom ? tableBorders.bottom : tableBorders.insideH,
                ))
              : undefined;

          if (isRtl) {
            const tmp = leftB;
            leftB = rightB;
            rightB = tmp;
          }

          ghostBorderOverlay = applyFragmentBorders(
            doc,
            ghostDiv,
            { top: topB, left: leftB, right: rightB, bottom: bottomB },
            { left: ghostDiv.style.left, top: ghostDiv.style.top, width: ghostWidth, height: ghostHeight },
          );
        }

        if (srcCell?.attrs?.background) {
          ghostDiv.style.backgroundColor = srcCell.attrs.background;
        }

        container.appendChild(ghostDiv);
        for (const marker of ghostResult?.reviewMarkers ?? []) container.appendChild(marker);
        if (ghostBorderOverlay) container.appendChild(ghostBorderOverlay);
        ghostCells += 1;
      }
    }
  }

  for (let r = fragment.fromRow; r < fragment.toRow; r += 1) {
    yield;
    const rowMeasure = measure.rows[r];
    if (!rowMeasure) break;

    const isFirstRenderedBodyRow = r === fragment.fromRow;
    const isLastRenderedBodyRow = r === fragment.toRow - 1;

    const isPartialRow = fragment.partialRow && fragment.partialRow.rowIndex === r;
    const partialRowData = isPartialRow ? fragment.partialRow : undefined;
    const actualRowHeight = partialRowData ? partialRowData.partialHeight : allRowHeights[r];

    yield* renderTableRowWork({
      doc,
      container,
      rowIndex: r,
      rowRole: 'body',
      y,
      rowMeasure:
        fragment.rowHeightOverrides?.[r] !== undefined ? { ...rowMeasure, height: allRowHeights[r] } : rowMeasure,
      row: block.rows[r],
      prevRow: r > 0 ? block.rows[r - 1] : undefined,
      prevRowMeasure: r > 0 ? measure.rows[r - 1] : undefined,
      nextRow: r < block.rows.length - 1 ? block.rows[r + 1] : undefined,
      nextRowMeasure: r < block.rows.length - 1 ? measure.rows[r + 1] : undefined,
      rowOccupiedRightCol: rowOccupiedRightCols[r],
      nextRowOccupiedRightCol: rowOccupiedRightCols[r + 1],
      totalRows: block.rows.length,
      tableBorders,
      columnWidths: effectiveColumnWidths,
      allRowHeights,
      fragmentEndRow: fragment.toRow,
      mergedCellContent: fragment.mergedCellContent,
      tableIndent,
      isRtl,
      context,
      renderLine,
      captureLineSnapshot,
      renderDrawingContent,
      applySdtDataset,
      ancestorContainerKey: nextAncestorContainerKey,
      ancestorContainerSdt: nextAncestorContainerSdt,
      ancestorContainerKeys: nextAncestorContainerKeys,
      ancestorContainerSdts: nextAncestorContainerSdts,
      onSdtContainerChrome: noteSdtContainerChrome,
      chrome,
      continuesFromPrev: isFirstRenderedBodyRow && fragment.continuesFromPrev === true,
      continuesOnNext: isLastRenderedBodyRow && fragment.continuesOnNext === true,
      partialRow: partialRowData,
      cellSpacingPx,
      resolvePhysical,
      onCellRendered: (cellIndex, elements) => groups.push({ rowIndex: r, cellIndex, role: 'body', elements }),
    });
    y += actualRowHeight + cellSpacingPx;
  }

  tablePaintLedgers.set(container, {
    block,
    measure,
    fragment,
    context,
    effectiveColumnWidths,
    cellSpacingPx,
    chrome,
    groups,
    ghostCells,
    sdtChrome,
  });
  return container;
}

export const renderTableFragment = (deps: TableRenderDependencies): HTMLElement =>
  completeRenderWork(renderTableFragmentWork(deps));

type TableBoundariesMetadataInput = {
  fragment: TableFragment;
  measure: TableMeasure;
  effectiveColumnWidths: readonly number[];
  cellSpacingPx: number;
  isRtl: boolean;
  contentLeft: number;
  contentTop: number;
};

function applyTableBoundariesMetadata(container: HTMLElement, input: TableBoundariesMetadataInput): void {
  const { fragment, measure, effectiveColumnWidths, cellSpacingPx, isRtl, contentLeft, contentTop } = input;
  if (!fragment.metadata?.columnBoundaries) return;
  const columnCount = effectiveColumnWidths.length;

  const boundarySegments: Array<Array<{ fromRow: number; toRow: number; y: number; height: number }>> = [];
  for (let i = 0; i < columnCount; i++) {
    boundarySegments.push([]);
  }

  const renderedRows: Array<{ rowIndex: number; height: number }> = [];

  if (fragment.repeatHeaderCount && fragment.repeatHeaderCount > 0) {
    for (let r = 0; r < fragment.repeatHeaderCount; r++) {
      const rowMeasure = measure.rows[r];
      if (!rowMeasure) break;
      renderedRows.push({ rowIndex: r, height: rowMeasure.height });
    }
  }

  for (let r = fragment.fromRow; r < fragment.toRow; r++) {
    const rowMeasure = measure.rows[r];
    if (!rowMeasure) break;
    const isPartialRow = fragment.partialRow && fragment.partialRow.rowIndex === r;
    const actualHeight = isPartialRow
      ? fragment.partialRow!.partialHeight
      : (fragment.rowHeightOverrides?.[r] ?? rowMeasure.height);
    renderedRows.push({ rowIndex: r, height: actualHeight });
  }

  let rowY = cellSpacingPx;
  for (let i = 0; i < renderedRows.length; i++) {
    const { rowIndex, height } = renderedRows[i];
    const rowMeasure = measure.rows[rowIndex];
    if (!rowMeasure) continue;

    const boundariesInRow = new Set<number>();

    const occupiedCols = new Set<number>();
    for (const cellMeasure of rowMeasure.cells) {
      const s = cellMeasure.gridColumnStart ?? 0;
      const sp = cellMeasure.colSpan ?? 1;
      for (let c = s; c < s + sp; c++) occupiedCols.add(c);
    }
    const lastColIndex = columnCount - 1;
    const lastColMeta = fragment.metadata.columnBoundaries[lastColIndex];
    const skipTrailingSpacerBoundary =
      lastColIndex > 0 &&
      !occupiedCols.has(lastColIndex) &&
      !!lastColMeta &&
      typeof lastColMeta.width === 'number' &&
      typeof lastColMeta.minWidth === 'number' &&
      lastColMeta.width < lastColMeta.minWidth;

    for (const cellMeasure of rowMeasure.cells) {
      const startCol = cellMeasure.gridColumnStart ?? 0;
      const colSpan = cellMeasure.colSpan ?? 1;
      const endCol = startCol + colSpan;

      if (startCol > 0) {
        boundariesInRow.add(startCol);
      }
      if (endCol < columnCount && !(skipTrailingSpacerBoundary && endCol === lastColIndex)) {
        boundariesInRow.add(endCol);
      }
    }

    for (const boundaryCol of boundariesInRow) {
      const segments = boundarySegments[boundaryCol];
      const lastSegment = segments[segments.length - 1];

      if (lastSegment && i > 0 && lastSegment.toRow === i) {
        lastSegment.toRow = i + 1;
        lastSegment.height += height;
      } else {
        segments.push({
          fromRow: i,
          toRow: i + 1,
          y: rowY,
          height,
        });
      }
    }

    rowY += height + cellSpacingPx;
  }

  const metadata: Record<string, unknown> = {
    columns: fragment.metadata.columnBoundaries.map((boundary) => ({
      i: boundary.index,
      x: boundary.x + contentLeft,
      w: boundary.width,
      min: boundary.minWidth,
      r: boundary.resizable ? 1 : 0,
    })),
    rtl: isRtl,
    segments: boundarySegments.map((segs, colIndex) =>
      segs.map((seg) => ({
        c: colIndex,
        y: seg.y + contentTop,
        h: seg.height,
      })),
    ),
  };

  if (fragment.metadata.rowBoundaries && fragment.metadata.rowBoundaries.length > 0) {
    metadata.rows = fragment.metadata.rowBoundaries.map((rb) => ({
      i: rb.index,
      y: rb.y + contentTop,
      h: rb.height,
      min: rb.minHeight,
      r: rb.resizable ? 1 : 0,
    }));
  }

  container.setAttribute('data-table-boundaries', JSON.stringify(metadata));
}

/** One painted cell: the cell element plus any border overlays appended after it. */
export type TablePaintCellGroup = {
  rowIndex: number;
  cellIndex: number;
  role: TableRowRole;
  elements: Element[];
};

export type TablePaintLedger = {
  block: TableBlock;
  measure: TableMeasure;
  fragment: TableFragment;
  context: FragmentRenderContext;
  effectiveColumnWidths: readonly number[];
  cellSpacingPx: number;
  chrome: 'default' | 'none' | undefined;
  groups: TablePaintCellGroup[];
  /** Rowspan continuation ("ghost") cells painted outside the cell groups. */
  ghostCells: number;
  /** The table root or a descendant rendered SDT container chrome. */
  sdtChrome: boolean;
};

const tablePaintLedgers = new WeakMap<HTMLElement, TablePaintLedger>();

export function readTablePaintLedger(container: HTMLElement): TablePaintLedger | undefined {
  return tablePaintLedgers.get(container);
}

/**
 * Resolves the immutable source identity of a painted cell. The default is the
 * cell object itself; a host whose paint blocks are pm-rebased clones supplies
 * the clone's source owner so unchanged cells keep one identity across edits.
 */
export type TableCellSourceIdentity = (block: TableBlock, rowIndex: number, cellIndex: number) => object | null;

export type TableFragmentPatchInput = TableRenderDependencies & {
  /** The fragment element painted by an earlier `renderTableFragmentWork`. */
  container: HTMLElement;
  cellSourceIdentity?: TableCellSourceIdentity;
};

export type TableFragmentPatchPlan = {
  input: TableFragmentPatchInput;
  previous: TablePaintLedger;
  /** Rendered rows in paint order with the cells whose DOM must be rebuilt. */
  rows: Array<{ rowIndex: number; role: TableRowRole; y: number; changed: Set<number> }>;
  /** Unchanged cell groups and the pm delta their position attributes move by. */
  reused: Array<{ group: TablePaintCellGroup; pmDelta: number }>;
  cellsChanged: number;
};

export type TableFragmentPatchResult = { cellsRendered: number; cellsReused: number };

const defaultCellSourceIdentity: TableCellSourceIdentity = (block, rowIndex, cellIndex) =>
  block.rows[rowIndex]?.cells[cellIndex] ?? null;

function sameJson(left: unknown, right: unknown): boolean {
  if (left === right) return true;
  if (left == null || right == null) return left == right;
  return JSON.stringify(left) === JSON.stringify(right);
}

function sameNumbers(left: readonly number[] | undefined, right: readonly number[] | undefined): boolean {
  if (left === right) return true;
  if (!left || !right || left.length !== right.length) return false;
  for (let index = 0; index < left.length; index += 1) if (left[index] !== right[index]) return false;
  return true;
}

function sameRenderContext(previous: FragmentRenderContext, next: FragmentRenderContext): boolean {
  const keys = new Set([...Object.keys(previous), ...Object.keys(next)]);
  for (const key of keys) {
    const left = (previous as Record<string, unknown>)[key];
    const right = (next as Record<string, unknown>)[key];
    if (left === right) continue;
    if (key === 'story' && sameJson(left, right)) continue;
    return false;
  }
  return true;
}

function sameCellMeasureGeometry(
  previous: TableMeasure['rows'][number]['cells'][number],
  next: typeof previous,
): boolean {
  return (
    previous.width === next.width &&
    previous.height === next.height &&
    (previous.gridColumnStart ?? null) === (next.gridColumnStart ?? null) &&
    (previous.colSpan ?? 1) === (next.colSpan ?? 1) &&
    (previous.rowSpan ?? 1) === (next.rowSpan ?? 1) &&
    sameJson(previous.verticalText, next.verticalText)
  );
}

function sameCellMeasureContent(
  previous: TableMeasure['rows'][number]['cells'][number],
  next: typeof previous,
): boolean {
  if (previous.paragraph !== next.paragraph) return false;
  if (previous.blocks === next.blocks) return true;
  if (!previous.blocks || !next.blocks || previous.blocks.length !== next.blocks.length) return false;
  for (let index = 0; index < previous.blocks.length; index += 1) {
    if (previous.blocks[index] !== next.blocks[index]) return false;
  }
  return true;
}

type PmCarrier = { pmStart?: number; pmEnd?: number };

function collectPmValues(block: FlowBlockLike, out: number[]): boolean {
  if (block.kind !== 'paragraph') return false;
  const carrier = block as PmCarrier;
  if (typeof carrier.pmStart === 'number') out.push(carrier.pmStart);
  if (typeof carrier.pmEnd === 'number') out.push(carrier.pmEnd);
  for (const run of block.runs) {
    const span = run as PmCarrier;
    if (typeof span.pmStart === 'number') out.push(span.pmStart);
    if (typeof span.pmEnd === 'number') out.push(span.pmEnd);
  }
  return true;
}

type FlowBlockLike = NonNullable<TableBlock['rows'][number]['cells'][number]['blocks']>[number];

function uniformCellPmDelta(
  previous: TableBlock['rows'][number]['cells'][number],
  next: typeof previous,
): number | null {
  const previousBlocks = previous.blocks ?? (previous.paragraph ? [previous.paragraph] : []);
  const nextBlocks = next.blocks ?? (next.paragraph ? [next.paragraph] : []);
  if (previousBlocks.length !== nextBlocks.length) return null;
  const before: number[] = [];
  const after: number[] = [];
  for (let index = 0; index < previousBlocks.length; index += 1) {
    if (!collectPmValues(previousBlocks[index]!, before) || !collectPmValues(nextBlocks[index]!, after)) return null;
  }
  if (before.length !== after.length) return null;
  if (before.length === 0) return 0;
  const delta = after[0]! - before[0]!;
  for (let index = 1; index < before.length; index += 1) {
    if (after[index]! - before[index]! !== delta) return null;
  }
  return delta;
}

function renderedRowOrder(
  fragment: TableFragment,
  measure: TableMeasure,
): Array<{ rowIndex: number; role: TableRowRole }> {
  const rows: Array<{ rowIndex: number; role: TableRowRole }> = [];
  if (fragment.repeatHeaderCount && fragment.repeatHeaderCount > 0) {
    for (let r = 0; r < fragment.repeatHeaderCount; r += 1) {
      if (!measure.rows[r]) break;
      rows.push({ rowIndex: r, role: 'repeat-header' });
    }
  }
  for (let r = fragment.fromRow; r < fragment.toRow; r += 1) {
    if (!measure.rows[r]) break;
    rows.push({ rowIndex: r, role: 'body' });
  }
  return rows;
}

function shiftPmAttributes(root: Element, delta: number): void {
  const element = root as HTMLElement;
  const shift = (target: HTMLElement): void => {
    const start = target.dataset.pmStart;
    if (start !== undefined && start !== '') {
      const value = Number(start);
      if (Number.isFinite(value)) target.dataset.pmStart = String(value + delta);
    }
    const end = target.dataset.pmEnd;
    if (end !== undefined && end !== '') {
      const value = Number(end);
      if (Number.isFinite(value)) target.dataset.pmEnd = String(value + delta);
    }
  };
  shift(element);
  for (const descendant of Array.from(element.querySelectorAll<HTMLElement>('[data-pm-start], [data-pm-end]'))) {
    shift(descendant);
  }
}

/**
 * Decide whether `container` can be brought to `input`'s table without a
 * rebuild. Every unproven condition yields null; the plan names exactly the
 * cells to repaint. Pure: it mutates nothing.
 */
export function planTableFragmentPatch(input: TableFragmentPatchInput): TableFragmentPatchPlan | null {
  const { container, fragment, block, measure, effectiveColumnWidths, cellSpacingPx, context } = input;
  const previous = tablePaintLedgers.get(container);
  if (!previous || previous.fragment.blockId !== fragment.blockId || previous.block.id !== block.id) return null;
  if (previous.chrome !== input.chrome || previous.sdtChrome || previous.ghostCells > 0) return null;
  if (
    (fragment.width !== previous.fragment.width || fragment.height !== previous.fragment.height) &&
    (block.attrs?.borderCollapse ?? (block.attrs?.cellSpacing != null ? 'separate' : 'collapse')) === 'separate' &&
    (['top', 'right', 'bottom', 'left'] as const).some((side) => {
      const border = borderValueToSpec(block.attrs?.borders?.[side]);
      return border?.style === 'thinThickThinLargeGap' && (border.width ?? 1) > 0;
    })
  )
    return null;
  if (fragment.partialRow || previous.fragment.partialRow) return null;
  if (fragment.mergedCellContent?.length || previous.fragment.mergedCellContent?.length) return null;
  if (
    fragment.fromRow !== previous.fragment.fromRow ||
    fragment.toRow !== previous.fragment.toRow ||
    (fragment.repeatHeaderCount ?? 0) !== (previous.fragment.repeatHeaderCount ?? 0) ||
    (fragment.continuesFromPrev ?? false) !== (previous.fragment.continuesFromPrev ?? false) ||
    (fragment.continuesOnNext ?? false) !== (previous.fragment.continuesOnNext ?? false) ||
    (fragment.isAnchored ?? false) !== (previous.fragment.isAnchored ?? false) ||
    !sameJson(fragment.rowHeightOverrides, previous.fragment.rowHeightOverrides) ||
    !sameNumbers(fragment.columnWidths, previous.fragment.columnWidths)
  )
    return null;
  if (
    cellSpacingPx !== previous.cellSpacingPx ||
    !sameNumbers(effectiveColumnWidths, previous.effectiveColumnWidths) ||
    !sameNumbers(measure.columnWidths, previous.measure.columnWidths) ||
    measure.totalWidth !== previous.measure.totalWidth ||
    !sameJson(measure.tableBorderWidths, previous.measure.tableBorderWidths) ||
    measure.rows.length !== previous.measure.rows.length ||
    block.rows.length !== previous.block.rows.length
  )
    return null;
  for (let r = 0; r < measure.rows.length; r += 1) {
    if (measure.rows[r]!.height !== previous.measure.rows[r]!.height) return null;
  }
  if (!sameJson(block.attrs, previous.block.attrs)) return null;
  if (!sameRenderContext(previous.context, context)) return null;

  const identity = input.cellSourceIdentity ?? defaultCellSourceIdentity;
  const groupsByCell = new Map<string, TablePaintCellGroup>();
  for (const group of previous.groups) groupsByCell.set(`${group.rowIndex}:${group.cellIndex}`, group);
  const order = renderedRowOrder(fragment, measure);
  if (order.length !== renderedRowOrder(previous.fragment, previous.measure).length) return null;
  const rows: TableFragmentPatchPlan['rows'] = [];
  const reused: TableFragmentPatchPlan['reused'] = [];
  let cellsChanged = 0;
  let groupCount = 0;
  let y = cellSpacingPx;
  for (const { rowIndex, role } of order) {
    const row = block.rows[rowIndex];
    const previousRow = previous.block.rows[rowIndex];
    const rowMeasure = measure.rows[rowIndex]!;
    const previousRowMeasure = previous.measure.rows[rowIndex]!;
    if (!row || !previousRow || row.cells.length !== previousRow.cells.length) return null;
    if (rowMeasure.cells.length !== previousRowMeasure.cells.length) return null;
    if (!sameJson(row.attrs, previousRow.attrs)) return null;
    const changed = new Set<number>();
    for (let cellIndex = 0; cellIndex < rowMeasure.cells.length; cellIndex += 1) {
      const cellMeasure = rowMeasure.cells[cellIndex]!;
      const previousCellMeasure = previousRowMeasure.cells[cellIndex]!;
      if ((cellMeasure.rowSpan ?? 1) !== 1 || !sameCellMeasureGeometry(previousCellMeasure, cellMeasure)) return null;
      const cell = row.cells[cellIndex];
      const previousCell = previousRow.cells[cellIndex];
      if (!cell || !previousCell || (cell.rowSpan ?? 1) !== 1) return null;
      if ((cell.colSpan ?? 1) !== (previousCell.colSpan ?? 1) || (cell.rowSpan ?? 1) !== (previousCell.rowSpan ?? 1))
        return null;
      const group = groupsByCell.get(`${rowIndex}:${cellIndex}`);
      if (!group || group.role !== role || group.elements.some((element) => element.parentNode !== container))
        return null;
      groupCount += 1;
      const previousSource = identity(previous.block, rowIndex, cellIndex);
      const source = identity(block, rowIndex, cellIndex);
      const unchanged =
        previousSource != null && previousSource === source && sameCellMeasureContent(previousCellMeasure, cellMeasure);
      const pmDelta = unchanged ? uniformCellPmDelta(previousCell, cell) : null;
      if (pmDelta != null) {
        reused.push({ group, pmDelta });
        continue;
      }
      if (!sameJson(cell.attrs, previousCell.attrs)) return null;
      changed.add(cellIndex);
      cellsChanged += 1;
    }
    rows.push({ rowIndex, role, y, changed });
    y +=
      (role === 'body' ? (fragment.rowHeightOverrides?.[rowIndex] ?? rowMeasure.height) : rowMeasure.height) +
      cellSpacingPx;
  }
  if (groupCount !== previous.groups.length) return null;
  return { input, previous, rows, reused, cellsChanged };
}

/** Apply a plan from {@link planTableFragmentPatch}; the container stays the fragment element. */
export function* applyTableFragmentPatchWork(plan: TableFragmentPatchPlan): RenderWork<TableFragmentPatchResult> {
  const { input, previous } = plan;
  const {
    doc,
    container,
    fragment,
    block,
    measure,
    cellSpacingPx,
    effectiveColumnWidths,
    chrome,
    context,
    ancestorContainerKey,
    ancestorContainerSdt,
    ancestorContainerKeys,
    ancestorContainerSdts,
    onSdtContainerChrome,
    renderLine,
    captureLineSnapshot,
    renderDrawingContent,
    applySdtDataset,
    resolvePhysical,
  } = input;
  const tableBorders = block.attrs?.borders;
  const tableIndentValue = (block.attrs?.tableIndent as { width?: unknown } | null | undefined)?.width;
  const tableIndent = typeof tableIndentValue === 'number' && Number.isFinite(tableIndentValue) ? tableIndentValue : 0;
  const isRtl = getTableVisualDirection(block.attrs) === 'rtl';
  const tableContainerSdt = getSdtContainerMetadata(block.attrs?.sdt, block.attrs?.containerSdt);
  const tableContainerKey = getSdtContainerKey(block.attrs?.sdt, block.attrs?.containerSdt);
  const nextAncestorContainerKeys = [
    ...(ancestorContainerKeys ?? []),
    ancestorContainerKey,
    hasExplicitSdtContainerKey(block.attrs?.sdt, block.attrs?.containerSdt) ? tableContainerKey : null,
  ].filter((key): key is string => Boolean(key));
  const nextAncestorContainerSdts = [...(ancestorContainerSdts ?? []), ancestorContainerSdt, tableContainerSdt].filter(
    (sdt): sdt is SdtMetadata => Boolean(sdt),
  );
  const nextAncestorContainerKey = nextAncestorContainerKeys[nextAncestorContainerKeys.length - 1] ?? null;
  const nextAncestorContainerSdt = nextAncestorContainerSdts[nextAncestorContainerSdts.length - 1] ?? null;
  const allRowHeights: number[] = measure.rows.map((r, idx) => fragment.rowHeightOverrides?.[idx] ?? r?.height ?? 0);
  const rowOccupiedRightCols: number[] = new Array(measure.rows.length).fill(0);
  measure.rows.forEach((rowM, r) => {
    for (const c of rowM?.cells ?? []) {
      const right = (c.gridColumnStart ?? 0) + (c.colSpan ?? 1);
      const lastRow = Math.min(measure.rows.length - 1, r + (c.rowSpan ?? 1) - 1);
      for (let rr = r; rr <= lastRow; rr += 1) {
        if (right > rowOccupiedRightCols[rr]!) rowOccupiedRightCols[rr] = right;
      }
    }
  });
  let sdtChrome = false;
  const noteSdtContainerChrome = (): void => {
    sdtChrome = true;
    onSdtContainerChrome?.();
  };
  const groupsByCell = new Map<string, TablePaintCellGroup>();
  for (const group of previous.groups) groupsByCell.set(`${group.rowIndex}:${group.cellIndex}`, group);
  let cellsRendered = 0;
  for (const { rowIndex: r, role, y, changed } of plan.rows) {
    if (changed.size === 0) continue;
    yield;
    const staging = doc.createElement('div');
    const rendered: TablePaintCellGroup[] = [];
    const rowMeasure = measure.rows[r]!;
    const isFirstRenderedBodyRow = r === fragment.fromRow;
    const isLastRenderedBodyRow = r === fragment.toRow - 1;
    yield* renderTableRowWork({
      doc,
      container: staging,
      rowIndex: r,
      rowRole: role,
      y,
      rowMeasure:
        role === 'body' && fragment.rowHeightOverrides?.[r] !== undefined
          ? { ...rowMeasure, height: allRowHeights[r]! }
          : rowMeasure,
      row: block.rows[r],
      prevRow: r > 0 ? block.rows[r - 1] : undefined,
      prevRowMeasure: r > 0 ? measure.rows[r - 1] : undefined,
      nextRow: r < block.rows.length - 1 ? block.rows[r + 1] : undefined,
      nextRowMeasure: r < block.rows.length - 1 ? measure.rows[r + 1] : undefined,
      rowOccupiedRightCol: rowOccupiedRightCols[r],
      nextRowOccupiedRightCol: rowOccupiedRightCols[r + 1],
      totalRows: block.rows.length,
      tableBorders,
      columnWidths: effectiveColumnWidths,
      allRowHeights,
      ...(role === 'body' ? { fragmentEndRow: fragment.toRow, mergedCellContent: fragment.mergedCellContent } : {}),
      tableIndent,
      isRtl,
      context,
      renderLine,
      captureLineSnapshot,
      renderDrawingContent,
      applySdtDataset,
      ancestorContainerKey: nextAncestorContainerKey,
      ancestorContainerSdt: nextAncestorContainerSdt,
      ancestorContainerKeys: nextAncestorContainerKeys,
      ancestorContainerSdts: nextAncestorContainerSdts,
      onSdtContainerChrome: noteSdtContainerChrome,
      chrome,
      continuesFromPrev: role === 'body' && isFirstRenderedBodyRow && fragment.continuesFromPrev === true,
      continuesOnNext: role === 'body' && isLastRenderedBodyRow && fragment.continuesOnNext === true,
      cellSpacingPx,
      resolvePhysical,
      onlyCellIndices: changed,
      onCellRendered: (cellIndex, elements) => rendered.push({ rowIndex: r, cellIndex, role, elements }),
    });
    for (const group of rendered) {
      const stale = groupsByCell.get(`${group.rowIndex}:${group.cellIndex}`)!;
      const before = stale.elements[0]!;
      for (const element of group.elements) container.insertBefore(element, before);
      for (const element of stale.elements) element.remove();
      groupsByCell.set(`${group.rowIndex}:${group.cellIndex}`, group);
      cellsRendered += 1;
    }
  }
  for (const { group, pmDelta } of plan.reused) {
    if (pmDelta === 0) continue;
    for (const element of group.elements) shiftPmAttributes(element, pmDelta);
  }
  if (fragment.pmStart != null) container.dataset.pmStart = String(fragment.pmStart);
  else delete container.dataset.pmStart;
  if (fragment.pmEnd != null) container.dataset.pmEnd = String(fragment.pmEnd);
  else delete container.dataset.pmEnd;
  container.style.height = `${fragment.height}px`;
  const tableBorderWidths = measure.tableBorderWidths;
  applyTableBoundariesMetadata(container, {
    fragment,
    measure,
    effectiveColumnWidths,
    cellSpacingPx,
    isRtl,
    contentLeft: tableBorderWidths?.left ?? 0,
    contentTop: tableBorderWidths?.top ?? 0,
  });
  const groups: TablePaintCellGroup[] = [];
  for (const { rowIndex, role } of plan.rows) {
    const rowMeasure = measure.rows[rowIndex]!;
    for (let cellIndex = 0; cellIndex < rowMeasure.cells.length; cellIndex += 1) {
      const group = groupsByCell.get(`${rowIndex}:${cellIndex}`)!;
      groups.push({ rowIndex, cellIndex, role, elements: group.elements });
    }
  }
  tablePaintLedgers.set(container, {
    block,
    measure,
    fragment,
    context,
    effectiveColumnWidths,
    cellSpacingPx,
    chrome,
    groups,
    ghostCells: 0,
    sdtChrome,
  });
  return { cellsRendered, cellsReused: plan.reused.length };
}
