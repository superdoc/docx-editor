import type {
  BorderSpec,
  BorderStyle,
  CellBorders,
  TableBorderValue,
  TableBorders,
  TableFragment,
} from '@superdoc/contracts';
import {
  getRenderedTableBorderWidthPx,
  isExplicitNoneBorder as isExplicitNoneBorderContract,
  isPresentBorder as isPresentBorderContract,
  resolveBorderConflict as resolveBorderConflictContract,
} from '@superdoc/contracts';
import { getTableCellGridBounds, type TableCellGridPosition } from './grid-geometry.js';

const ALLOWED_BORDER_STYLES = new Set<BorderStyle>([
  'none',
  'single',
  'double',
  'dashed',
  'dashSmallGap',
  'dotted',
  'thick',
  'triple',
  'thinThickThinLargeGap',
  'dotDash',
  'dotDotDash',
  'wave',
  'doubleWave',
  'dashDotStroked',
]);

const borderStyleToCSS = (style?: BorderStyle): string => {
  if (!style || style === 'none') return 'none';

  if (!ALLOWED_BORDER_STYLES.has(style)) {
    console.warn(`Invalid border style: ${style}, using 'solid' fallback`);
    return 'solid';
  }

  const styleMap: Record<BorderStyle, string> = {
    none: 'none',
    single: 'solid',
    double: 'double',
    dashed: 'dashed',
    dashSmallGap: 'dashed',
    dotted: 'dotted',
    thick: 'solid',
    triple: 'solid',
    thinThickThinLargeGap: 'solid',
    dotDash: 'dashed',
    dotDotDash: 'dashed',
    wave: 'solid',
    doubleWave: 'solid',
    dashDotStroked: 'solid',
  };

  return styleMap[style];
};

const isValidHexColor = (color: string): boolean => /^#[0-9A-Fa-f]{6}$/.test(color);

type BorderSide = 'Top' | 'Right' | 'Bottom' | 'Left';

const BORDER_SIDES: readonly BorderSide[] = ['Top', 'Right', 'Bottom', 'Left'];
const NATIVE_DOUBLE_BORDER_MIN_WIDTH_PX = 3;
const THIN_DOUBLE_BORDER_DATASET_KEY = 'superdocThinDoubleBorder';
const THIN_DOUBLE_BORDER_CLASS_NAME = 'superdoc-thin-double-border';
const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';
const SVG_CELL_BORDER_STYLES = new Set<BorderStyle>([
  'dotDash',
  'triple',
  'thinThickThinLargeGap',
  'wave',
  'dashDotStroked',
]);
const needsCellBorderOverlay = (border?: BorderSpec): boolean => {
  if (!border?.style || (border.width !== undefined && border.width <= 0)) return false;
  const width = border.width ?? 1;
  return SVG_CELL_BORDER_STYLES.has(border.style) || (border.style === 'single' && width > 0 && width < 1);
};
const RENDER_ZOOM_INVERSE_PROPERTY = '--sd-render-zoom-inverse';

const cssPixels = (value: number): string => `${Number(value.toFixed(6))}px`;

type DoubleBorderProperty = 'color' | 'stroke' | 'offset' | 'paint-stroke' | 'paint-offset';

const doubleBorderProperty = (side: BorderSide, suffix: DoubleBorderProperty): string =>
  `--sd-table-double-${side.toLowerCase()}-${suffix}`;

const hasThinDoubleBorder = (element: HTMLElement): boolean =>
  BORDER_SIDES.some((side) => element.style.getPropertyValue(doubleBorderProperty(side, 'color')) !== '');

const syncThinDoubleBorderRaster = (element: HTMLElement): void => {
  if (hasThinDoubleBorder(element)) {
    element.dataset[THIN_DOUBLE_BORDER_DATASET_KEY] = 'true';
    element.classList.add(THIN_DOUBLE_BORDER_CLASS_NAME);
    return;
  }

  delete element.dataset[THIN_DOUBLE_BORDER_DATASET_KEY];
  element.classList.remove(THIN_DOUBLE_BORDER_CLASS_NAME);
};

const clearThinDoubleBorderRasterSide = (element: HTMLElement, side: BorderSide): void => {
  element.style.removeProperty(doubleBorderProperty(side, 'color'));
  element.style.removeProperty(doubleBorderProperty(side, 'stroke'));
  element.style.removeProperty(doubleBorderProperty(side, 'offset'));
};

const applyThinDoubleBorderRasterSide = (
  element: HTMLElement,
  side: BorderSide,
  width: number,
  color: string,
): void => {
  const authoredStrokeWidth = width / 3;
  element.style.setProperty(doubleBorderProperty(side, 'color'), color);
  element.style.setProperty(doubleBorderProperty(side, 'stroke'), cssPixels(authoredStrokeWidth));
  element.style.setProperty(doubleBorderProperty(side, 'offset'), cssPixels(authoredStrokeWidth * 2));
};

type ThinDoubleBorderOverlayGeometry = {
  left: string;
  top: string;
  width: string;
  height: string;
};

type SvgRectGeometry = {
  x: string;
  y: string;
  width: string;
  height: string;
};

export const createThinDoubleBorderOverlay = (
  doc: Document,
  source: HTMLElement,
  geometry: ThinDoubleBorderOverlayGeometry,
): SVGSVGElement | null => {
  const activeSides = BORDER_SIDES.filter(
    (side) => source.style.getPropertyValue(doubleBorderProperty(side, 'color')) !== '',
  );
  if (activeSides.length === 0) return null;

  const active = new Set(activeSides);
  const overlay = doc.createElementNS(SVG_NAMESPACE, 'svg');
  overlay.classList.add('superdoc-thin-double-border-overlay');
  overlay.dataset.superdocThinDoubleBorderOverlay = 'true';
  overlay.setAttribute('aria-hidden', 'true');
  overlay.style.position = 'absolute';
  overlay.style.left = geometry.left;
  overlay.style.top = geometry.top;
  overlay.style.width = geometry.width;
  overlay.style.height = geometry.height;
  overlay.style.overflow = 'visible';
  overlay.style.pointerEvents = 'none';
  overlay.style.zIndex = '1';

  for (const side of activeSides) {
    for (const suffix of ['color', 'stroke', 'offset'] as const) {
      overlay.style.setProperty(
        doubleBorderProperty(side, suffix),
        source.style.getPropertyValue(doubleBorderProperty(side, suffix)),
      );
    }
    overlay.style.setProperty(
      doubleBorderProperty(side, 'paint-stroke'),
      `max(var(${doubleBorderProperty(side, 'stroke')}), calc(1px * var(${RENDER_ZOOM_INVERSE_PROPERTY}, 1)))`,
    );
    overlay.style.setProperty(
      doubleBorderProperty(side, 'paint-offset'),
      `max(var(${doubleBorderProperty(side, 'offset')}), calc(2px * var(${RENDER_ZOOM_INVERSE_PROPERTY}, 1)))`,
    );
  }

  const stroke = (side: BorderSide): string => `var(${doubleBorderProperty(side, 'paint-stroke')})`;
  const offset = (side: BorderSide): string => `var(${doubleBorderProperty(side, 'paint-offset')})`;
  const perpendicularInset = (side: BorderSide): string => (active.has(side) ? offset(side) : '0px');
  const horizontalInnerWidth = `calc(100% - ${perpendicularInset('Left')} - ${perpendicularInset('Right')})`;
  const verticalInnerHeight = `calc(100% - ${perpendicularInset('Top')} - ${perpendicularInset('Bottom')})`;
  const geometries: Record<BorderSide, { outer: SvgRectGeometry; inner: SvgRectGeometry }> = {
    Top: {
      outer: { x: '0px', y: '0px', width: '100%', height: stroke('Top') },
      inner: {
        x: perpendicularInset('Left'),
        y: offset('Top'),
        width: horizontalInnerWidth,
        height: stroke('Top'),
      },
    },
    Right: {
      outer: { x: `calc(100% - ${stroke('Right')})`, y: '0px', width: stroke('Right'), height: '100%' },
      inner: {
        x: `calc(100% - ${offset('Right')} - ${stroke('Right')})`,
        y: perpendicularInset('Top'),
        width: stroke('Right'),
        height: verticalInnerHeight,
      },
    },
    Bottom: {
      outer: { x: '0px', y: `calc(100% - ${stroke('Bottom')})`, width: '100%', height: stroke('Bottom') },
      inner: {
        x: perpendicularInset('Left'),
        y: `calc(100% - ${offset('Bottom')} - ${stroke('Bottom')})`,
        width: horizontalInnerWidth,
        height: stroke('Bottom'),
      },
    },
    Left: {
      outer: { x: '0px', y: '0px', width: stroke('Left'), height: '100%' },
      inner: {
        x: offset('Left'),
        y: perpendicularInset('Top'),
        width: stroke('Left'),
        height: verticalInnerHeight,
      },
    },
  };

  for (const layer of ['outer', 'inner'] as const) {
    for (const side of activeSides) {
      const rect = doc.createElementNS(SVG_NAMESPACE, 'rect');
      rect.dataset.side = side.toLowerCase();
      rect.dataset.layer = layer;
      rect.setAttribute('shape-rendering', 'crispEdges');
      rect.style.fill = `var(${doubleBorderProperty(side, 'color')}, transparent)`;
      const rectGeometry = geometries[side][layer];
      rect.style.setProperty('x', rectGeometry.x);
      rect.style.setProperty('y', rectGeometry.y);
      rect.style.setProperty('width', rectGeometry.width);
      rect.style.setProperty('height', rectGeometry.height);
      overlay.append(rect);
    }
  }

  return overlay;
};

export const applyBorder = (element: HTMLElement, side: BorderSide, border?: BorderSpec): void => {
  if (!border) return;
  clearThinDoubleBorderRasterSide(element, side);
  if (border.style === 'none' || (border.width !== undefined && border.width <= 0)) {
    element.style[`border${side}`] = 'none';
    syncThinDoubleBorderRaster(element);
    return;
  }

  const style = borderStyleToCSS(border.style);
  const width = border.width ?? 1;
  const color = border.color ?? '#000000';
  const safeColor = isValidHexColor(color) ? color : '#000000';
  const actualWidth = getRenderedTableBorderWidthPx({ style: border.style, width }, 1);
  const needsThinDoubleRaster = border.style === 'double' && actualWidth < NATIVE_DOUBLE_BORDER_MIN_WIDTH_PX;
  element.style[`border${side}`] = `${actualWidth}px ${style} ${needsThinDoubleRaster ? 'transparent' : safeColor}`;
  if (needsThinDoubleRaster) {
    applyThinDoubleBorderRasterSide(element, side, actualWidth, safeColor);
  }
  syncThinDoubleBorderRaster(element);
};

export const applyCellBorders = (element: HTMLElement, borders?: CellBorders, useSvgOverlay = false): void => {
  if (!borders) return;
  applyBorder(element, 'Top', borders.top);
  applyBorder(element, 'Right', borders.right);
  applyBorder(element, 'Bottom', borders.bottom);
  applyBorder(element, 'Left', borders.left);
  if (useSvgOverlay) {
    for (const side of BORDER_SIDES) {
      const border = borders[side.toLowerCase() as Lowercase<BorderSide>];
      if (needsCellBorderOverlay(border)) {
        element.style[`border${side}Color`] = 'transparent';
      }
    }
  }
};

export const createCellBorderOverlay = (
  doc: Document,
  borders: CellBorders | undefined,
  geometry: { left: string; top: string; width: number; height: number },
): SVGSVGElement | null => {
  const { width, height } = geometry;
  if (!borders || width <= 0 || height <= 0) return null;
  const sides = BORDER_SIDES.filter((side) => {
    const border = borders[side.toLowerCase() as Lowercase<BorderSide>];
    return needsCellBorderOverlay(border);
  });
  const diagonals = (['tl2br', 'tr2bl'] as const).filter((side) => isPresentBorderContract(borders[side]));
  if (sides.length === 0 && diagonals.length === 0) return null;

  const svg = doc.createElementNS(SVG_NAMESPACE, 'svg');
  svg.dataset.superdocCellBorderOverlay = 'true';
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  svg.style.position = 'absolute';
  svg.style.left = geometry.left;
  svg.style.top = geometry.top;
  svg.style.width = `${width}px`;
  svg.style.height = `${height}px`;
  svg.style.overflow = 'visible';
  svg.style.pointerEvents = 'none';
  svg.style.zIndex = '1';

  const appendPath = (parent: SVGElement, d: string, color: string, strokeWidth: number, pattern?: string): void => {
    const path = doc.createElementNS(SVG_NAMESPACE, 'path');
    path.setAttribute('d', d);
    path.setAttribute('fill', 'none');
    path.setAttribute('stroke', color);
    path.setAttribute('stroke-width', String(strokeWidth));
    if (pattern) path.setAttribute('stroke-dasharray', pattern);
    parent.append(path);
  };

  for (const side of sides) {
    const border = borders[side.toLowerCase() as Lowercase<BorderSide>]!;
    const size = Math.max(0, border.width ?? 1);
    if (border.style === 'thinThickThinLargeGap') {
      const group = doc.createElementNS(SVG_NAMESPACE, 'g');
      group.dataset.side = side.toLowerCase();
      svg.append(group);
      const color = border.color && isValidHexColor(border.color) ? border.color : '#000000';
      const layers = [
        { inset: 0.5, stroke: 1 },
        { inset: size + 2, stroke: 2 },
        { inset: 2 * size + 3.5, stroke: 1 },
      ];
      for (const [index, layer] of layers.entries()) {
        const inset = (edge: BorderSide): number => {
          const adjacent = borders[edge.toLowerCase() as Lowercase<BorderSide>];
          if (adjacent?.style !== 'thinThickThinLargeGap' || !needsCellBorderOverlay(adjacent)) return 0;
          const gap = adjacent.width ?? 1;
          return index === 0 ? 0.5 : index === 1 ? gap + 2 : 2 * gap + 3.5;
        };
        const d =
          side === 'Top'
            ? `M ${inset('Left')} ${layer.inset} H ${width - inset('Right')}`
            : side === 'Bottom'
              ? `M ${inset('Left')} ${height - layer.inset} H ${width - inset('Right')}`
              : side === 'Left'
                ? `M ${layer.inset} ${inset('Top')} V ${height - inset('Bottom')}`
                : `M ${width - layer.inset} ${inset('Top')} V ${height - inset('Bottom')}`;
        appendPath(group, d, color, layer.stroke);
        group.setAttribute('stroke-linecap', 'square');
      }
      continue;
    }
    const paintBand =
      border.style === 'triple'
        ? Math.max(size, 5)
        : border.style === 'wave'
          ? Math.max(size, 4)
          : border.style === 'dashDotStroked'
            ? Math.max(size, 4)
            : size;
    const color = border.color && isValidHexColor(border.color) ? border.color : '#000000';
    const horizontal = side === 'Top' || side === 'Bottom';
    const length = horizontal ? width : height;
    const group = doc.createElementNS(SVG_NAMESPACE, 'g');
    group.dataset.side = side.toLowerCase();
    const x = side === 'Right' ? width - paintBand / 2 : side === 'Left' ? paintBand / 2 : 0;
    const y = side === 'Bottom' ? height - paintBand / 2 : side === 'Top' ? paintBand / 2 : 0;
    group.setAttribute('transform', `translate(${x} ${y})${horizontal ? '' : ' rotate(90)'}`);
    svg.append(group);

    if (border.style === 'single') {
      group.setAttribute('stroke-linecap', 'square');
      appendPath(group, `M 0 0 H ${length}`, color, size);
    } else if (border.style === 'triple') {
      for (const offset of [-paintBand * 0.4, 0, paintBand * 0.4]) {
        appendPath(group, `M 0 ${offset} H ${length}`, color, Math.max(size / 5, 1));
      }
    } else if (border.style === 'dotDash') {
      const stroke = Math.max(size, 0.5);
      appendPath(
        group,
        `M 0 0 H ${length}`,
        color,
        stroke,
        `${stroke * 0.1} ${stroke * 2} ${stroke * 4} ${stroke * 2}`,
      );
      group.setAttribute('stroke-linecap', 'round');
    } else if (border.style === 'wave') {
      const period = Math.max(8, size * 6);
      const amplitude = Math.max(1.25, size / 2);
      let d = 'M 0 0';
      for (let at = 0; at < length; at += period) {
        const end = Math.min(length, at + period);
        const mid = (at + end) / 2;
        d += ` Q ${(at + mid) / 2} ${-amplitude} ${mid} 0 Q ${(mid + end) / 2} ${amplitude} ${end} 0`;
      }
      appendPath(group, d, color, Math.max(0.5, size / 2));
    } else if (border.style === 'dashDotStroked') {
      const step = Math.max(6, paintBand * 2);
      let d = '';
      const clipAt = (
        points: Array<[number, number]>,
        bound: number,
        keepGreater: boolean,
      ): Array<[number, number]> => {
        const clipped: Array<[number, number]> = [];
        for (let i = 0; i < points.length; i++) {
          const from = points[i];
          const to = points[(i + 1) % points.length];
          const fromInside = keepGreater ? from[0] >= bound : from[0] <= bound;
          const toInside = keepGreater ? to[0] >= bound : to[0] <= bound;
          if (fromInside !== toInside) {
            const ratio = (bound - from[0]) / (to[0] - from[0]);
            clipped.push([bound, from[1] + ratio * (to[1] - from[1])]);
          }
          if (toInside) clipped.push(to);
        }
        return clipped;
      };
      for (let at = -paintBand; at < length; at += step) {
        const polygon: Array<[number, number]> = [
          [at, -paintBand / 2],
          [at + step * 0.6, -paintBand / 2],
          [at + step * 0.6 + paintBand, paintBand / 2],
          [at + paintBand, paintBand / 2],
        ];
        const trimmed = clipAt(clipAt(polygon, 0, true), length, false);
        if (trimmed.length < 3) continue;
        d += ` M ${trimmed[0][0]} ${trimmed[0][1]}`;
        for (const [x, y] of trimmed.slice(1)) d += ` L ${x} ${y}`;
        d += ' Z';
      }
      const stripes = doc.createElementNS(SVG_NAMESPACE, 'path');
      stripes.setAttribute('d', d);
      stripes.setAttribute('fill', color);
      group.append(stripes);
    }
  }

  for (const side of diagonals) {
    const border = borders[side]!;
    const color = border.color && isValidHexColor(border.color) ? border.color : '#000000';
    const size = border.width ?? 1;
    const startX = side === 'tl2br' ? 0 : width;
    const dx = side === 'tl2br' ? width : -width;
    const length = Math.hypot(width, height);
    const normalX = -height / length;
    const normalY = dx / length;
    const line = (offset: number): string =>
      `M ${startX + normalX * offset} ${normalY * offset} L ${startX + dx + normalX * offset} ${height + normalY * offset}`;
    const appendDiagonal = (d: string, strokeWidth: number, dashArray?: string, roundCaps = false): void => {
      const path = doc.createElementNS(SVG_NAMESPACE, 'path');
      path.dataset.side = side;
      path.setAttribute('d', d);
      path.setAttribute('fill', 'none');
      path.setAttribute('stroke', color);
      path.setAttribute('stroke-width', String(strokeWidth));
      if (dashArray) path.setAttribute('stroke-dasharray', dashArray);
      if (roundCaps) path.setAttribute('stroke-linecap', 'round');
      svg.append(path);
    };
    const wave = (offset: number): string => {
      const amplitude = Math.max(1.25, size / 2);
      const period = Math.max(8, size * 6);
      const point = (distance: number, displacement = 0): [number, number] => [
        startX + (dx * distance) / length + normalX * (offset + displacement),
        (height * distance) / length + normalY * (offset + displacement),
      ];
      const [startWaveX, startWaveY] = point(0);
      let d = `M ${startWaveX} ${startWaveY}`;
      for (let at = 0; at < length; at += period) {
        const end = Math.min(length, at + period);
        const mid = (at + end) / 2;
        const firstControl = point((at + mid) / 2, -amplitude);
        const midpoint = point(mid);
        const secondControl = point((mid + end) / 2, amplitude);
        const endpoint = point(end);
        d += ` Q ${firstControl[0]} ${firstControl[1]} ${midpoint[0]} ${midpoint[1]}`;
        d += ` Q ${secondControl[0]} ${secondControl[1]} ${endpoint[0]} ${endpoint[1]}`;
      }
      return d;
    };
    switch (border.style) {
      case 'thinThickThinLargeGap':
        appendDiagonal(line(-size - 1.5), 1);
        appendDiagonal(line(0), 2);
        appendDiagonal(line(size + 1.5), 1);
        break;
      case 'double':
      case 'triple': {
        const offsets = border.style === 'double' ? [-size / 3, size / 3] : [-size * 0.4, 0, size * 0.4];
        for (const offset of offsets)
          appendDiagonal(line(offset), Math.max(size / (border.style === 'double' ? 3 : 5), 0.5));
        break;
      }
      case 'wave':
        appendDiagonal(wave(0), Math.max(0.5, size / 2));
        break;
      case 'doubleWave':
        for (const offset of [-size / 3, size / 3]) appendDiagonal(wave(offset), Math.max(0.5, size / 3));
        break;
      case 'dashed':
      case 'dashSmallGap':
        appendDiagonal(line(0), size, `${size * 4} ${size * 2}`);
        break;
      case 'dotted':
        appendDiagonal(line(0), size, `${size * 0.1} ${size * 2}`, true);
        break;
      case 'dotDash':
        appendDiagonal(line(0), size, `${size * 0.1} ${size * 2} ${size * 4} ${size * 2}`, true);
        break;
      case 'dotDotDash':
        appendDiagonal(
          line(0),
          size,
          `${size * 0.1} ${size * 2} ${size * 0.1} ${size * 2} ${size * 4} ${size * 2}`,
          true,
        );
        break;
      case 'dashDotStroked':
        appendDiagonal(line(0), size, `${size * 5} ${size * 1.5} ${size * 0.5} ${size * 1.5}`);
        break;
      default:
        appendDiagonal(line(0), size);
    }
  }
  return svg;
};

export const borderValueToSpec = (value?: TableBorderValue | null): BorderSpec | undefined => {
  if (!value) return undefined;
  if (typeof value === 'object' && 'none' in value && value.none) {
    return { style: 'none', width: 0 };
  }
  if (typeof value === 'object') {
    const raw = value as Record<string, unknown>;
    const width = typeof raw.width === 'number' ? raw.width : typeof raw.size === 'number' ? raw.size : undefined;
    const color = typeof raw.color === 'string' ? raw.color : undefined;
    const space = typeof raw.space === 'number' ? raw.space : undefined;
    const style = (raw.style as BorderStyle | undefined) ?? 'single';
    const spec: BorderSpec = { style };
    if (width != null) spec.width = width;
    if (color) spec.color = color;
    if (space != null) spec.space = space;
    return spec;
  }
  return undefined;
};

export const resolveTableBorderValue = (
  explicit: TableBorderValue | undefined | null,
  fallback?: TableBorderValue | undefined | null,
): BorderSpec | undefined => {
  const explicitSpec = borderValueToSpec(explicit);
  if (explicitSpec) {
    return explicitSpec;
  }
  return borderValueToSpec(fallback);
};

export const isPresentBorder = isPresentBorderContract;
export const isExplicitNoneBorder = isExplicitNoneBorderContract;
export const resolveBorderConflict = resolveBorderConflictContract;

export const createTableBorderOverlay = (
  doc: Document,
  fragment: TableFragment,
  tableBorders: TableBorders,
): HTMLElement | null => {
  const top = borderValueToSpec(tableBorders.top ?? null);
  const right = borderValueToSpec(tableBorders.right ?? null);
  const bottom = borderValueToSpec(tableBorders.bottom ?? null);
  const left = borderValueToSpec(tableBorders.left ?? null);

  if (!top && !right && !bottom && !left) {
    return null;
  }

  const overlay = doc.createElement('div');
  overlay.classList.add('superdoc-table-border');
  overlay.style.position = 'absolute';
  overlay.style.left = '0';
  overlay.style.top = '0';
  overlay.style.width = `${fragment.width}px`;
  overlay.style.height = `${fragment.height}px`;
  overlay.style.boxSizing = 'border-box';
  overlay.style.pointerEvents = 'none';
  overlay.style.zIndex = '1';

  applyBorder(overlay, 'Top', top);
  applyBorder(overlay, 'Right', right);
  applyBorder(overlay, 'Bottom', bottom);
  applyBorder(overlay, 'Left', left);

  return overlay;
};

export const hasExplicitCellBorders = (cellBorders?: CellBorders): cellBorders is CellBorders =>
  Boolean(
    cellBorders &&
    (cellBorders.top !== undefined ||
      cellBorders.right !== undefined ||
      cellBorders.bottom !== undefined ||
      cellBorders.left !== undefined),
  );

export const resolveTableCellBorders = (
  tableBorders: {
    top?: TableBorderValue;
    bottom?: TableBorderValue;
    left?: TableBorderValue;
    right?: TableBorderValue;
    insideH?: TableBorderValue;
    insideV?: TableBorderValue;
  },
  cellPosition: TableCellGridPosition,
): CellBorders => {
  const cellBounds = getTableCellGridBounds(cellPosition);

  return {
    top: borderValueToSpec(cellBounds.touchesTopEdge ? tableBorders?.top : tableBorders?.insideH),
    bottom: borderValueToSpec(cellBounds.touchesBottomEdge ? tableBorders?.bottom : null),
    left: borderValueToSpec(cellBounds.touchesLeftEdge ? tableBorders?.left : tableBorders?.insideV),
    right: borderValueToSpec(cellBounds.touchesRightEdge ? tableBorders?.right : null),
  };
};

export const swapTableBordersLR = (borders: TableBorders | undefined): TableBorders | undefined => {
  if (!borders) return undefined;
  return {
    ...borders,
    left: borders.right,
    right: borders.left,
  };
};

export const swapCellBordersLR = (borders: CellBorders | undefined): CellBorders | undefined => {
  if (!borders) return undefined;
  return {
    ...borders,
    left: borders.right,
    right: borders.left,
    tl2br: borders.tr2bl,
    tr2bl: borders.tl2br,
  };
};
