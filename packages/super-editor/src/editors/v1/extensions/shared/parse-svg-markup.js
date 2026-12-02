import { restrictToShapeSvg } from '@superdoc/painter-dom';

/**
 * Parse generated shape SVG markup without creating live elements from it.
 *
 * The markup is parsed into a separate DOMParser document, which has no
 * browsing context, so nothing in it loads or runs. Only the first SVG element
 * is kept and it is reduced to shape elements and presentation attributes
 * before it is imported into `targetDocument`.
 *
 * @param {string} markup SVG markup, for example from `getPresetShapeSvg`.
 * @param {Document} [targetDocument] Document that will own the returned element.
 * @returns {SVGSVGElement | null} The imported SVG element, or null when the markup has no SVG element.
 */
export function parseSvgMarkup(markup, targetDocument = document) {
  if (typeof markup !== 'string' || !markup) return null;
  const DOMParserCtor = targetDocument.defaultView?.DOMParser ?? globalThis.DOMParser;
  if (!DOMParserCtor) return null;

  const root = new DOMParserCtor().parseFromString(markup, 'text/html').body.querySelector('svg');
  if (!root || !restrictToShapeSvg(root)) return null;
  return /** @type {SVGSVGElement} */ (targetDocument.importNode(root, true));
}
