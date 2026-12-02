import type { MathRun } from '@superdoc/contracts';
import { convertOmmlToMathml } from '../features/math/index.js';
import type { RunRenderContext } from './types.js';
import { BROWSER_DEFAULT_FONT_SIZE } from './text-run.js';

/**
 * Render a math run as a MathML element wrapped in a span.
 * Follows the same pattern as renderImageRun — sets explicit dimensions.
 */
export const renderMathRun = (run: MathRun, context: RunRenderContext): HTMLElement | null => {
  const wrapper = context.doc.createElement('span');
  wrapper.className = 'sd-math';
  wrapper.style.display = 'inline-block';
  wrapper.style.verticalAlign = 'middle';
  wrapper.style.minWidth = `${run.width}px`;
  wrapper.style.minHeight = `${run.height}px`;
  wrapper.style.fontSize = BROWSER_DEFAULT_FONT_SIZE;
  wrapper.dataset.layoutEpoch = String(context.layoutEpoch ?? 0);

  const mathEl = convertOmmlToMathml(run.ommlJson, context.doc);
  if (mathEl) {
    wrapper.appendChild(mathEl);
  } else {
    wrapper.textContent = run.textContent || '';
  }

  if (run.pmStart != null) wrapper.dataset.pmStart = String(run.pmStart);
  if (run.pmEnd != null) wrapper.dataset.pmEnd = String(run.pmEnd);

  return wrapper;
};
