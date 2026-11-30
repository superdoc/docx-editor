import type {
  ImageBlock,
  ImageMeasure,
  ExclusionZone,
  DrawingBlock,
  DrawingMeasure,
  TableBlock,
  TableMeasure,
  TableWrap,
  ColumnLayoutForAnchor,
} from '@superdoc/contracts';
import { resolveAnchoredGraphicX, getColumnGeometry, getColumnX } from '@superdoc/contracts';

type FloatBlock = ImageBlock | DrawingBlock;
type FloatMeasure = ImageMeasure | DrawingMeasure;

export type FloatingObjectManager = {
  /**
   * Register an anchored drawing as an exclusion zone.
   * Should be called before laying out paragraphs.
   *
   * @param resolvedAnchorY — Fully resolved paint Y from {@link resolveAnchoredGraphicY}
   *   (already includes `offsetV`). Must not add vertical offset again.
   */
  registerDrawing(
    drawingBlock: FloatBlock,
    measure: FloatMeasure,
    resolvedAnchorY: number,
    columnIndex: number,
    pageNumber: number,
  ): void;

  /**
   * Register an anchored/floating table as an exclusion zone.
   * Should be called during Layout Pass 1 before laying out paragraphs.
   */
  /**
   * @param resolvedAnchorY — Fully resolved paint Y (already includes `offsetV`).
   */
  registerTable(
    tableBlock: TableBlock,
    measure: TableMeasure,
    resolvedAnchorY: number,
    columnIndex: number,
    pageNumber: number,
  ): void;

  /**
   * Get all exclusion zones that vertically overlap the given line.
   * Used during paragraph layout to detect affected lines.
   */
  getExclusionsForLine(lineY: number, lineHeight: number, columnIndex: number, pageNumber: number): ExclusionZone[];

  /**
   * Compute available width for a line considering exclusion zones.
   * Returns reduced width and horizontal offset if exclusions present.
   */
  computeAvailableWidth(
    lineY: number,
    lineHeight: number,
    baseWidth: number,
    columnIndex: number,
    pageNumber: number,
  ): { width: number; offsetX: number };

  /**
   * Compute every contiguous horizontal region available to a line.
   * Unlike computeAvailableWidth, this preserves both sides of a centered
   * `wrapText="bothSides"` object instead of collapsing them to one side.
   */
  computeAvailableRegions(
    lineY: number,
    lineHeight: number,
    baseWidth: number,
    columnIndex: number,
    pageNumber: number,
  ): Array<{ offsetX: number; width: number }>;

  /**
   * Return the first Y coordinate below every overlapping TopAndBottom float.
   */
  computeVerticalClearance(lineY: number, lineHeight: number, columnIndex: number, pageNumber: number): number | null;

  /**
   * Get all floating images for a page (for debugging/painting).
   */
  getAllFloatsForPage(pageNumber: number): ExclusionZone[];

  /**
   * Clear all registered exclusion zones.
   */
  clear(): void;

  /**
   * Update layout context used for positioning and wrapping (columns, margins, page width).
   */
  setLayoutContext(columns: ColumnLayout, margins?: { left?: number; right?: number }, pageWidth?: number): void;
};

type ColumnLayout = ColumnLayoutForAnchor;

export function createFloatingObjectManager(
  columns: ColumnLayout,
  margins?: { left?: number; right?: number },
  pageWidth?: number,
): FloatingObjectManager {
  const zones: ExclusionZone[] = [];
  let currentColumns = columns;
  let currentMargins = margins;
  let currentPageWidth = pageWidth;
  let marginLeft = Math.max(0, currentMargins?.left ?? 0);

  return {
    registerDrawing(drawingBlock, measure, resolvedAnchorY, columnIndex, pageNumber) {
      if (!drawingBlock.anchor?.isAnchored) {
        return;
      }

      const { wrap, anchor } = drawingBlock;
      const wrapType = wrap?.type ?? 'Inline';

      if (wrapType === 'Inline' || wrapType === 'None') {
        return;
      }

      const objectWidth = measure.width ?? 0;
      const objectHeight = measure.height ?? 0;

      const x = resolveAnchoredGraphicX(
        anchor,
        columnIndex,
        currentColumns,
        objectWidth,
        currentMargins,
        currentPageWidth,
        {
          pageNumber,
        },
      );

      const zone: ExclusionZone = {
        imageBlockId: drawingBlock.id,
        pageNumber,
        columnIndex,
        bounds: {
          x,
          y: resolvedAnchorY,
          width: objectWidth,
          height: objectHeight,
        },
        distances: {
          top: wrap?.distTop ?? 0,
          bottom: wrap?.distBottom ?? 0,
          left: wrap?.distLeft ?? 0,
          right: wrap?.distRight ?? 0,
        },
        wrapMode: computeWrapMode(wrap, anchor),
        polygon: wrap?.polygon,
      };

      zones.push(zone);
    },

    registerTable(tableBlock, measure, resolvedAnchorY, columnIndex, pageNumber) {
      if (!tableBlock.anchor?.isAnchored) {
        return;
      }

      for (let index = zones.length - 1; index >= 0; index -= 1) {
        if (zones[index].imageBlockId === tableBlock.id) zones.splice(index, 1);
      }

      const { wrap, anchor } = tableBlock;
      const wrapType = wrap?.type ?? 'None';

      if (wrapType === 'None') {
        return;
      }

      const tableWidth = measure.totalWidth ?? 0;
      const tableHeight = measure.totalHeight ?? 0;

      const x = resolveAnchoredGraphicX(
        anchor,
        columnIndex,
        currentColumns,
        tableWidth,
        currentMargins,
        currentPageWidth,
        { pageNumber },
      );

      const zone: ExclusionZone = {
        imageBlockId: tableBlock.id,
        pageNumber,
        columnIndex,
        bounds: {
          x,
          y: resolvedAnchorY,
          width: tableWidth,
          height: tableHeight,
        },
        distances: {
          top: wrap?.distTop ?? 0,
          bottom: wrap?.distBottom ?? 0,
          left: wrap?.distLeft ?? 0,
          right: wrap?.distRight ?? 0,
        },
        wrapMode: computeTableWrapMode(wrap),
      };

      zones.push(zone);
    },

    getExclusionsForLine(lineY, lineHeight, columnIndex, pageNumber) {
      const result = zones.filter((zone) => {
        if (zone.pageNumber !== pageNumber || zone.columnIndex !== columnIndex) {
          return false;
        }

        const lineTop = lineY;
        const lineBottom = lineY + lineHeight;
        const zoneTop = zone.bounds.y - zone.distances.top;
        const zoneBottom = zone.bounds.y + zone.bounds.height + zone.distances.bottom;

        const overlaps = lineBottom > zoneTop && lineTop < zoneBottom;

        return overlaps;
      });

      return result;
    },

    computeAvailableWidth(lineY, lineHeight, baseWidth, columnIndex, pageNumber) {
      const exclusions = this.getExclusionsForLine(lineY, lineHeight, columnIndex, pageNumber);

      if (exclusions.length === 0) {
        return { width: baseWidth, offsetX: 0 };
      }

      const wrappingZones = exclusions.filter((zone) => zone.wrapMode !== 'none');

      if (wrappingZones.length === 0) {
        return { width: baseWidth, offsetX: 0 };
      }

      const leftFloats: ExclusionZone[] = [];
      const rightFloats: ExclusionZone[] = [];

      const columnOrigin = getColumnX(getColumnGeometry(currentColumns), columnIndex, marginLeft);
      const columnCenter = columnOrigin + baseWidth / 2;

      for (const zone of wrappingZones) {
        if (zone.wrapMode === 'left') {
          leftFloats.push(zone);
        } else if (zone.wrapMode === 'right') {
          rightFloats.push(zone);
        } else if (zone.wrapMode === 'both' || zone.wrapMode === 'largest') {
          const zoneCenter = zone.bounds.x + zone.bounds.width / 2;
          if (zoneCenter < columnCenter) {
            leftFloats.push(zone);
          } else {
            rightFloats.push(zone);
          }
        }
      }

      let leftBoundary = 0;
      for (const zone of leftFloats) {
        const boundary = zone.bounds.x + zone.bounds.width + zone.distances.right;
        leftBoundary = Math.max(leftBoundary, boundary);
      }

      const columnRightEdge = columnOrigin + baseWidth;

      let rightBoundary = columnRightEdge;
      for (const zone of rightFloats) {
        const boundary = zone.bounds.x - zone.distances.left;
        rightBoundary = Math.min(rightBoundary, boundary);
      }

      const availableWidth = rightBoundary - leftBoundary;

      const offsetX = Math.max(0, leftBoundary - columnOrigin);

      if (availableWidth <= 0) {
        return { width: 1, offsetX: 0 };
      }

      return { width: availableWidth, offsetX };
    },

    computeAvailableRegions(lineY, lineHeight, baseWidth, columnIndex, pageNumber) {
      const exclusions = this.getExclusionsForLine(lineY, lineHeight, columnIndex, pageNumber).filter(
        (zone) => zone.wrapMode !== 'none' && zone.wrapMode !== 'topBottom',
      );
      if (exclusions.length === 0) return [{ offsetX: 0, width: baseWidth }];

      const columnOrigin = getColumnX(getColumnGeometry(currentColumns), columnIndex, marginLeft);
      const columnRight = columnOrigin + baseWidth;
      let regions = [{ left: columnOrigin, right: columnRight }];

      const subtractInterval = (left: number, right: number) => {
        if (right <= left) return;
        regions = regions.flatMap((region) => {
          if (right <= region.left || left >= region.right) return [region];
          const next: Array<{ left: number; right: number }> = [];
          if (left > region.left) next.push({ left: region.left, right: Math.min(left, region.right) });
          if (right < region.right) next.push({ left: Math.max(right, region.left), right: region.right });
          return next;
        });
      };

      for (const zone of exclusions) {
        const occupiedLeft = Math.max(columnOrigin, zone.bounds.x - zone.distances.left);
        const occupiedRight = Math.min(columnRight, zone.bounds.x + zone.bounds.width + zone.distances.right);

        if (zone.wrapMode === 'left') {
          subtractInterval(columnOrigin, occupiedRight);
        } else if (zone.wrapMode === 'right') {
          subtractInterval(occupiedLeft, columnRight);
        } else if (zone.wrapMode === 'largest') {
          const leftWidth = Math.max(0, occupiedLeft - columnOrigin);
          const rightWidth = Math.max(0, columnRight - occupiedRight);
          if (leftWidth >= rightWidth) subtractInterval(occupiedLeft, columnRight);
          else subtractInterval(columnOrigin, occupiedRight);
        } else {
          subtractInterval(occupiedLeft, occupiedRight);
        }
      }

      const availableRegions = regions
        .map((region) => ({ offsetX: region.left - columnOrigin, width: region.right - region.left }))
        .filter((region) => region.width > 0);

      return availableRegions.length > 0 ? availableRegions : [{ offsetX: 0, width: 1 }];
    },

    computeVerticalClearance(lineY, lineHeight, columnIndex, pageNumber) {
      const exclusions = this.getExclusionsForLine(lineY, lineHeight, columnIndex, pageNumber);
      const blockers = exclusions.filter((zone) => zone.wrapMode === 'topBottom');
      const horizontalWrapExclusions = exclusions.filter(
        (zone) => zone.wrapMode !== 'none' && zone.wrapMode !== 'topBottom',
      );

      if (horizontalWrapExclusions.length > 0) {
        const availableRegions = this.computeAvailableRegions(
          lineY,
          lineHeight,
          currentColumns.width,
          columnIndex,
          pageNumber,
        );
        const hasUsableSideRegion = availableRegions.some((region) => region.width > 1);
        if (!hasUsableSideRegion) blockers.push(...horizontalWrapExclusions);
      }

      if (blockers.length === 0) return null;
      return Math.max(...blockers.map((zone) => zone.bounds.y + zone.bounds.height + zone.distances.bottom));
    },

    getAllFloatsForPage(pageNumber) {
      return zones.filter((z) => z.pageNumber === pageNumber);
    },

    clear() {
      zones.length = 0;
    },
    setLayoutContext(nextColumns, nextMargins, nextPageWidth) {
      currentColumns = nextColumns;
      currentMargins = nextMargins;
      currentPageWidth = nextPageWidth;
      marginLeft = Math.max(0, currentMargins?.left ?? 0);
    },
  };
}

function computeWrapMode(wrap: ImageBlock['wrap'], _anchor: ImageBlock['anchor']): ExclusionZone['wrapMode'] {
  if (!wrap) return 'none';

  const wrapText = wrap.wrapText ?? 'bothSides';

  if (wrap.type === 'TopAndBottom') {
    return 'topBottom';
  }

  if (wrapText === 'left') return 'right';
  if (wrapText === 'right') return 'left';
  if (wrapText === 'largest') return 'largest';

  return 'both';
}

function computeTableWrapMode(wrap: TableWrap | undefined): ExclusionZone['wrapMode'] {
  if (!wrap) return 'none';

  if (wrap.type === 'None') {
    return 'none';
  }

  const wrapText = wrap.wrapText ?? 'bothSides';

  if (wrapText === 'left') return 'right';
  if (wrapText === 'right') return 'left';
  if (wrapText === 'largest') return 'largest';

  return 'both';
}
