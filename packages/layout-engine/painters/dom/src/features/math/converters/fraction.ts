import type { MathObjectConverter } from '../types.js';

const MATHML_NS = 'http://www.w3.org/1998/Math/MathML';

export const convertFraction: MathObjectConverter = (node, doc, convertChildren) => {
  const elements = node.elements ?? [];
  const num = elements.find((e) => e.name === 'm:num');
  const den = elements.find((e) => e.name === 'm:den');

  const frac = doc.createElementNS(MATHML_NS, 'mfrac');

  const numRow = doc.createElementNS(MATHML_NS, 'mrow');
  numRow.appendChild(convertChildren(num?.elements ?? []));
  frac.appendChild(numRow);

  const denRow = doc.createElementNS(MATHML_NS, 'mrow');
  denRow.appendChild(convertChildren(den?.elements ?? []));
  frac.appendChild(denRow);

  return frac;
};
