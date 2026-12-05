export {
  generateRulerDefinition,
  generateRulerDefinitionFromPx,
  pxToInches,
  inchesToPx,
  calculateMarginFromHandle,
  clampHandlePosition,
  createHandleStates,
  type PageSize,
  type PageMargins,
  type RulerTick,
  type RulerDefinition,
  type RulerConfig,
  type RulerConfigPx,
  type RulerHandleState,
} from '@superdoc/common/helpers/ruler-core';

export {
  createRulerElement,
  updateHandlePosition,
  createIndicatorElement,
  updateIndicator,
  RULER_CLASS_NAMES,
  type CreateRulerElementOptions,
} from './ruler-renderer.js';

export { ensureRulerStyles, _resetRulerStylesInjection } from './ruler-styles.js';
