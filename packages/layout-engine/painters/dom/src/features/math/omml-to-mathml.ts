import type { OmmlJsonNode, MathObjectConverter } from './types.js';
import {
  convertMathRun,
  convertFraction,
  convertBar,
  convertFunction,
  convertDelimiter,
  convertSubscript,
  convertSuperscript,
  convertSubSuperscript,
  convertAccent,
  convertPreSubSuperscript,
  convertEquationArray,
  convertRadical,
  convertLowerLimit,
  convertUpperLimit,
  convertNary,
  convertPhantom,
  convertGroupCharacter,
  convertMatrix,
  convertBox,
  convertBorderBox,
} from './converters/index.js';

export const MATHML_NS = 'http://www.w3.org/1998/Math/MathML';

const MATH_OBJECT_REGISTRY: Record<string, MathObjectConverter | null> = {
  'm:r': convertMathRun,
  'm:acc': convertAccent,
  'm:bar': convertBar,
  'm:d': convertDelimiter,
  'm:eqArr': convertEquationArray,
  'm:f': convertFraction,
  'm:func': convertFunction,
  'm:limLow': convertLowerLimit,
  'm:limUpp': convertUpperLimit,
  'm:m': convertMatrix,
  'm:nary': convertNary,
  'm:phant': convertPhantom,
  'm:rad': convertRadical,
  'm:sSub': convertSubscript,
  'm:sSup': convertSuperscript,
  'm:sSubSup': convertSubSuperscript,
  'm:sPre': convertPreSubSuperscript,

  'm:borderBox': convertBorderBox,
  'm:box': convertBox,
  'm:groupChr': convertGroupCharacter,
};

const ARGUMENT_ELEMENTS = new Set(['m:e', 'm:num', 'm:den', 'm:sub', 'm:sup', 'm:deg', 'm:lim', 'm:fName', 'm:oMath']);

function convertChildNodes(children: OmmlJsonNode[], doc: Document): DocumentFragment {
  const fragment = doc.createDocumentFragment();
  for (const child of children) {
    const result = convertNode(child, doc);
    if (result) {
      fragment.appendChild(result);
    }
  }
  return fragment;
}

function convertNode(node: OmmlJsonNode, doc: Document): Node | null {
  if (!node) return null;

  if (node.type === 'text' && typeof node.text === 'string') {
    return doc.createTextNode(node.text);
  }

  const name = node.name;
  if (!name) return null;

  if (name.endsWith('Pr')) return null;

  const converter = MATH_OBJECT_REGISTRY[name];
  if (converter) {
    return converter(node, doc, (children) => convertChildNodes(children, doc));
  }

  if (ARGUMENT_ELEMENTS.has(name)) {
    const children = node.elements ?? [];
    if (children.length === 1) {
      return convertNode(children[0]!, doc);
    }
    const mrow = doc.createElementNS(MATHML_NS, 'mrow');
    for (const child of children) {
      const result = convertNode(child, doc);
      if (result) mrow.appendChild(result);
    }
    return mrow.childNodes.length > 0 ? mrow : null;
  }

  if (name === 'm:mr') {
    const fragment = doc.createDocumentFragment();
    for (const child of node.elements ?? []) {
      const result = convertNode(child, doc);
      if (result) fragment.appendChild(result);
    }
    return fragment.childNodes.length > 0 ? fragment : null;
  }

  if (name in MATH_OBJECT_REGISTRY && MATH_OBJECT_REGISTRY[name] === null) {
    const mrow = doc.createElementNS(MATHML_NS, 'mrow');
    for (const child of node.elements ?? []) {
      const result = convertNode(child, doc);
      if (result) mrow.appendChild(result);
    }
    return mrow.childNodes.length > 0 ? mrow : null;
  }

  const fragment = doc.createDocumentFragment();
  for (const child of node.elements ?? []) {
    const result = convertNode(child, doc);
    if (result) fragment.appendChild(result);
  }
  return fragment.childNodes.length > 0 ? fragment : null;
}

/**
 * Convert an OMML JSON tree to a MathML <math> DOM element.
 *
 * @param ommlJson - The OMML JSON tree (from a mathInline or mathBlock node's originalXml)
 * @param doc - The document object for creating DOM elements
 * @returns A <math> element ready to be inserted into the DOM, or null if conversion fails
 */
export function convertOmmlToMathml(ommlJson: unknown, doc: Document): Element | null {
  if (!ommlJson || typeof ommlJson !== 'object') return null;

  const root = ommlJson as OmmlJsonNode;
  const mathEl = doc.createElementNS(MATHML_NS, 'math');
  mathEl.setAttribute('style', 'font-family: "Cambria Math", math');

  if (root.name === 'm:oMathPara') {
    mathEl.setAttribute('display', 'block');
    mathEl.setAttribute('displaystyle', 'true');
  }

  const children = root.elements ?? [];
  for (const child of children) {
    const result = convertNode(child, doc);
    if (result) mathEl.appendChild(result);
  }

  return mathEl.childNodes.length > 0 ? mathEl : null;
}

/**
 * Register a converter for an OMML math object type.
 * Used by community contributors to add support for individual math objects.
 *
 * @param elementName - The OMML element name (e.g., 'm:f', 'm:rad')
 * @param converter - The converter function
 */
export function registerMathObjectConverter(elementName: string, converter: MathObjectConverter): void {
  MATH_OBJECT_REGISTRY[elementName] = converter;
}
