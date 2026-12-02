import type { MathObjectConverter } from '../types.js';

const MATHML_NS = 'http://www.w3.org/1998/Math/MathML';

export const convertSuperscript: MathObjectConverter = (node, doc, convertChildren) => {
  const elements = node.elements ?? [];
  const base = elements.find((e) => e.name === 'm:e');
  const sup = elements.find((e) => e.name === 'm:sup');

  const msup = doc.createElementNS(MATHML_NS, 'msup');

  const baseRow = doc.createElementNS(MATHML_NS, 'mrow');
  baseRow.appendChild(convertChildren(base?.elements ?? []));
  msup.appendChild(baseRow);

  const supRow = doc.createElementNS(MATHML_NS, 'mrow');
  supRow.appendChild(convertChildren(sup?.elements ?? []));
  msup.appendChild(supRow);

  return msup;
};
