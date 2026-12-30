export type PageSize = {
  width: number;
  height: number;
};

export type PageMargins = {
  left: number;
  right: number;
  top: number;
  bottom: number;
};

export type RulerTick = {
  size: 'main' | 'half' | 'eighth';
  height: string;
  label?: number;
  x: number;
};

export type RulerUnit = 'in' | 'cm';

export type RulerDefinition = {
  widthPx: number;
  heightPx: number;
  ticks: RulerTick[];
  leftMarginPx: number;
  rightMarginPx: number;
  pageWidthInches: number;
};

export type RulerConfig = {
  pageSize: PageSize;
  pageMargins: PageMargins;
  ppi?: number;
  heightPx?: number;
  unit?: RulerUnit;
};

const DEFAULT_PPI = 96;

const DEFAULT_RULER_HEIGHT = 25;

const CM_PER_INCH = 2.54;

function buildRulerTicks(pageWidthInInches: number, unit: RulerUnit, ppi: number): RulerTick[] {
  const ticks: RulerTick[] = [];

  if (unit === 'cm') {
    const cmPx = ppi / CM_PER_INCH;
    const totalCm = pageWidthInInches * CM_PER_INCH;
    for (let cm = 0; cm < totalCm; cm++) {
      const x = cm * cmPx;
      ticks.push({ size: 'main', height: '20%', label: cm, x });
      if (totalCm - cm > 0.5) {
        ticks.push({ size: 'half', height: '40%', x: x + cmPx / 2 });
      }
    }
    return ticks;
  }

  const eighthPx = ppi / 8;

  let currentX = 0;
  for (let inch = 0; inch < pageWidthInInches; inch++) {
    const remaining = pageWidthInInches - inch;

    ticks.push({ size: 'main', height: '20%', label: inch, x: currentX });
    currentX += eighthPx;

    for (let i = 0; i < 3; i++) {
      ticks.push({ size: 'eighth', height: '10%', x: currentX });
      currentX += eighthPx;
    }

    ticks.push({ size: 'half', height: '40%', x: currentX });
    currentX += eighthPx;

    if (remaining <= 0.5) break;

    for (let i = 0; i < 3; i++) {
      ticks.push({ size: 'eighth', height: '10%', x: currentX });
      currentX += eighthPx;
    }
  }

  return ticks;
}

export function generateRulerDefinition(config: RulerConfig): RulerDefinition {
  const ppi = config.ppi ?? DEFAULT_PPI;
  const heightPx = config.heightPx ?? DEFAULT_RULER_HEIGHT;
  const { pageSize, pageMargins } = config;

  if (!Number.isFinite(ppi) || ppi <= 0) {
    throw new Error(`Invalid PPI: ${ppi}. Must be a positive finite number.`);
  }
  if (!Number.isFinite(pageSize.width) || pageSize.width <= 0) {
    throw new Error(`Invalid page width: ${pageSize.width}. Must be a positive finite number.`);
  }
  if (!Number.isFinite(pageSize.height) || pageSize.height <= 0) {
    throw new Error(`Invalid page height: ${pageSize.height}. Must be a positive finite number.`);
  }
  if (!Number.isFinite(pageMargins.left) || pageMargins.left < 0) {
    throw new Error(`Invalid left margin: ${pageMargins.left}. Must be a non-negative finite number.`);
  }
  if (!Number.isFinite(pageMargins.right) || pageMargins.right < 0) {
    throw new Error(`Invalid right margin: ${pageMargins.right}. Must be a non-negative finite number.`);
  }
  if (pageMargins.left + pageMargins.right >= pageSize.width) {
    throw new Error(
      `Invalid margins: left (${pageMargins.left}) + right (${pageMargins.right}) must be less than page width (${pageSize.width}).`,
    );
  }

  const widthPx = pageSize.width * ppi;
  const ticks = buildRulerTicks(pageSize.width, config.unit ?? 'in', ppi);

  return {
    widthPx,
    heightPx,
    ticks,
    leftMarginPx: pageMargins.left * ppi,
    rightMarginPx: widthPx - pageMargins.right * ppi,
    pageWidthInches: pageSize.width,
  };
}

export function pxToInches(px: number, ppi: number = DEFAULT_PPI): number {
  return px / ppi;
}

export function inchesToPx(inches: number, ppi: number = DEFAULT_PPI): number {
  return inches * ppi;
}

export function calculateMarginFromHandle(
  handleX: number,
  side: 'left' | 'right',
  pageWidthPx: number,
  ppi: number = DEFAULT_PPI,
): number {
  if (side === 'left') {
    return handleX / ppi;
  } else {
    return (pageWidthPx - handleX) / ppi;
  }
}

export function clampHandlePosition(
  handleX: number,
  side: 'left' | 'right',
  otherHandleX: number,
  pageWidthPx: number,
  minContentWidthPx: number = 200,
): number {
  if (!Number.isFinite(handleX)) {
    throw new Error(`Invalid handleX: ${handleX}. Must be a finite number.`);
  }
  if (!Number.isFinite(otherHandleX)) {
    throw new Error(`Invalid otherHandleX: ${otherHandleX}. Must be a finite number.`);
  }
  if (!Number.isFinite(pageWidthPx)) {
    throw new Error(`Invalid pageWidthPx: ${pageWidthPx}. Must be a finite number.`);
  }
  if (!Number.isFinite(minContentWidthPx)) {
    throw new Error(`Invalid minContentWidthPx: ${minContentWidthPx}. Must be a finite number.`);
  }

  if (side === 'left') {
    const min = 0;
    const max = otherHandleX - minContentWidthPx;
    return Math.max(min, Math.min(max, handleX));
  } else {
    const min = otherHandleX + minContentWidthPx;
    const max = pageWidthPx;
    return Math.max(min, Math.min(max, handleX));
  }
}

export type RulerHandleState = {
  side: 'left' | 'right';
  x: number;
  isDragging: boolean;
  initialX: number;
};

export function createHandleStates(definition: RulerDefinition): {
  left: RulerHandleState;
  right: RulerHandleState;
} {
  return {
    left: {
      side: 'left',
      x: definition.leftMarginPx,
      isDragging: false,
      initialX: definition.leftMarginPx,
    },
    right: {
      side: 'right',
      x: definition.rightMarginPx,
      isDragging: false,
      initialX: definition.rightMarginPx,
    },
  };
}

export type RulerConfigPx = {
  pageWidthPx: number;
  pageHeightPx: number;
  leftMarginPx: number;
  rightMarginPx: number;
  ppi?: number;
  heightPx?: number;
  unit?: RulerUnit;
};

export function generateRulerDefinitionFromPx(config: RulerConfigPx): RulerDefinition {
  const ppi = config.ppi ?? DEFAULT_PPI;
  const heightPx = config.heightPx ?? DEFAULT_RULER_HEIGHT;
  const { pageWidthPx, leftMarginPx, rightMarginPx } = config;

  if (!Number.isFinite(ppi) || ppi <= 0) {
    throw new Error(`Invalid PPI: ${ppi}. Must be a positive finite number.`);
  }
  if (!Number.isFinite(pageWidthPx) || pageWidthPx <= 0) {
    throw new Error(`Invalid page width: ${pageWidthPx}px. Must be a positive finite number.`);
  }
  if (!Number.isFinite(config.pageHeightPx) || config.pageHeightPx <= 0) {
    throw new Error(`Invalid page height: ${config.pageHeightPx}px. Must be a positive finite number.`);
  }
  if (!Number.isFinite(leftMarginPx) || leftMarginPx < 0) {
    throw new Error(`Invalid left margin: ${leftMarginPx}px. Must be a non-negative finite number.`);
  }
  if (!Number.isFinite(rightMarginPx) || rightMarginPx < 0) {
    throw new Error(`Invalid right margin: ${rightMarginPx}px. Must be a non-negative finite number.`);
  }
  if (leftMarginPx + rightMarginPx >= pageWidthPx) {
    throw new Error(
      `Invalid margins: left (${leftMarginPx}px) + right (${rightMarginPx}px) must be less than page width (${pageWidthPx}px).`,
    );
  }

  const pageWidthInches = pageWidthPx / ppi;
  const ticks = buildRulerTicks(pageWidthInches, config.unit ?? 'in', ppi);

  return {
    widthPx: pageWidthPx,
    heightPx,
    ticks,
    leftMarginPx,
    rightMarginPx: pageWidthPx - rightMarginPx,
    pageWidthInches,
  };
}
