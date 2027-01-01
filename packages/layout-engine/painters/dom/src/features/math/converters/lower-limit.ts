import type { MathObjectConverter } from '../types.js';

const MATHML_NS = 'http://www.w3.org/1998/Math/MathML';

export const convertLowerLimit: MathObjectConverter = (node, doc, convertChildren) => {
  const elements = node.elements ?? [];
  const base = elements.find((e) => e.name === 'm:e');
  const lim = elements.find((e) => e.name === 'm:lim');

  const munder = doc.createElementNS(MATHML_NS, 'munder');

  const baseRow = doc.createElementNS(MATHML_NS, 'mrow');
  baseRow.appendChild(convertChildren(base?.elements ?? []));
  munder.appendChild(baseRow);

  const limRow = doc.createElementNS(MATHML_NS, 'mrow');
  limRow.appendChild(convertChildren(lim?.elements ?? []));
  munder.appendChild(limRow);

  return munder;
};
