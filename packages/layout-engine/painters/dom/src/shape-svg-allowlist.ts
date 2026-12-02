const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';

/** Elements the shape SVG generators emit. Anything else is removed with its content. */
const SHAPE_ELEMENTS: ReadonlySet<string> = new Set([
  'svg',
  'g',
  'path',
  'line',
  'rect',
  'circle',
  'ellipse',
  'polygon',
  'polyline',
]);

/** Presentation and geometry attributes the shape SVG generators emit. */
const SHAPE_ATTRIBUTES: ReadonlySet<string> = new Set([
  'xmlns',
  'viewBox',
  'preserveAspectRatio',
  'width',
  'height',
  'd',
  'x',
  'y',
  'x1',
  'y1',
  'x2',
  'y2',
  'cx',
  'cy',
  'r',
  'rx',
  'ry',
  'points',
  'transform',
  'fill',
  'fill-rule',
  'fill-opacity',
  'clip-rule',
  'stroke',
  'stroke-width',
  'stroke-opacity',
  'stroke-linecap',
  'stroke-linejoin',
  'stroke-miterlimit',
  'stroke-dasharray',
  'opacity',
  'vector-effect',
]);

/** Paint may reference an in-document gradient (`url(#id)`) but nothing external. */
const EXTERNAL_REFERENCE = /url\s*\(\s*(?!['"]?#)|\\/i;

function cleanElement(element: Element): void {
  for (const attribute of Array.from(element.attributes)) {
    if (!SHAPE_ATTRIBUTES.has(attribute.name) || EXTERNAL_REFERENCE.test(attribute.value)) {
      element.removeAttributeNode(attribute);
    }
  }
  for (const child of Array.from(element.children)) {
    if (child.namespaceURI !== SVG_NAMESPACE || !SHAPE_ELEMENTS.has(child.localName)) {
      // Remove through the (allowlisted) parent: a foreign child such as an XHTML
      // <form> can shadow its own remove().
      element.removeChild(child);
      continue;
    }
    cleanElement(child);
  }
}

/**
 * Reduce generated shape SVG to the shape vocabulary, in place.
 *
 * Shape markup interpolates document-supplied colors and sizes, so a crafted
 * value can add elements such as `<foreignObject><iframe src="javascript:...">`.
 * Only shape elements and their presentation attributes are kept.
 *
 * @returns false when the root is not an SVG element.
 */
export function restrictToShapeSvg(root: Element): boolean {
  if (root.namespaceURI !== SVG_NAMESPACE || root.localName !== 'svg') return false;
  cleanElement(root);
  return true;
}
