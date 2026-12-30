import type { MathObjectConverter } from '../types.js';

const MATHML_NS = 'http://www.w3.org/1998/Math/MathML';

export const convertBar: MathObjectConverter = (node, doc, convertChildren) => {
  const elements = node.elements ?? [];

  const barPr = elements.find((e) => e.name === 'm:barPr');
  const pos = barPr?.elements?.find((e) => e.name === 'm:pos');
  const posVal = pos?.attributes?.['m:val'];
  const isUnder = posVal !== 'top';

  const base = elements.find((e) => e.name === 'm:e');

  const wrapper = doc.createElementNS(MATHML_NS, isUnder ? 'munder' : 'mover');

  const baseContent = convertChildren(base?.elements ?? []);
  const mrow = doc.createElementNS(MATHML_NS, 'mrow');
  mrow.appendChild(baseContent);
  wrapper.appendChild(mrow);

  const accent = doc.createElementNS(MATHML_NS, 'mo');
  accent.setAttribute('stretchy', 'true');
  accent.textContent = '\u203E';
  wrapper.appendChild(accent);

  return wrapper;
};
