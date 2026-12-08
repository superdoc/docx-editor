import { DEFAULT_UI_FONT_FAMILY } from '../../../core/theme/default-ui-font-family.js';

const TOOLBAR_LABEL_FONT = `15px ${DEFAULT_UI_FONT_FAMILY}`;

let measuringContext: OffscreenCanvasRenderingContext2D | null | undefined;

function labelMeasuringContext(): OffscreenCanvasRenderingContext2D | null {
  if (measuringContext === undefined) {
    measuringContext = typeof OffscreenCanvas === 'undefined' ? null : new OffscreenCanvas(0, 0).getContext('2d');
  }
  return measuringContext;
}

export function labelGrowthPx(label: string, englishLabel: string): number {
  const context = labelMeasuringContext();
  if (!context) return 0;
  context.font = TOOLBAR_LABEL_FONT;
  return Math.max(0, Math.ceil(context.measureText(label).width - context.measureText(englishLabel).width));
}
