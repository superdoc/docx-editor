import type { MathObjectConverter } from '../types.js';

const MATHML_NS = 'http://www.w3.org/1998/Math/MathML';

export const convertRadical: MathObjectConverter = (node, doc, convertChildren) => {
  const elements = node.elements ?? [];

  const radPr = elements.find((e) => e.name === 'm:radPr');
  const deg = elements.find((e) => e.name === 'm:deg');
  const radicand = elements.find((e) => e.name === 'm:e');

  const degHideEl = radPr?.elements?.find((e) => e.name === 'm:degHide');
  const degHideVal = degHideEl?.attributes?.['m:val'];
  const degreeHidden = degHideEl !== undefined && degHideVal !== '0' && degHideVal !== 'false' && degHideVal !== 'off';

  if (degreeHidden || !deg || (deg.elements ?? []).length === 0) {
    const msqrt = doc.createElementNS(MATHML_NS, 'msqrt');
    const radicandRow = doc.createElementNS(MATHML_NS, 'mrow');
    radicandRow.appendChild(convertChildren(radicand?.elements ?? []));
    msqrt.appendChild(radicandRow);
    return msqrt;
  }

  const mroot = doc.createElementNS(MATHML_NS, 'mroot');

  const radicandRow = doc.createElementNS(MATHML_NS, 'mrow');
  radicandRow.appendChild(convertChildren(radicand?.elements ?? []));
  mroot.appendChild(radicandRow);

  const degRow = doc.createElementNS(MATHML_NS, 'mrow');
  degRow.appendChild(convertChildren(deg?.elements ?? []));
  mroot.appendChild(degRow);

  return mroot;
};
