import type { MathObjectConverter } from '../types.js';

const MATHML_NS = 'http://www.w3.org/1998/Math/MathML';

export const convertPreSubSuperscript: MathObjectConverter = (node, doc, convertChildren) => {
  const elements = node.elements ?? [];
  const base = elements.find((e) => e.name === 'm:e');
  const sub = elements.find((e) => e.name === 'm:sub');
  const sup = elements.find((e) => e.name === 'm:sup');

  const mmultiscripts = doc.createElementNS(MATHML_NS, 'mmultiscripts');

  const baseRow = doc.createElementNS(MATHML_NS, 'mrow');
  baseRow.appendChild(convertChildren(base?.elements ?? []));
  mmultiscripts.appendChild(baseRow);

  mmultiscripts.appendChild(doc.createElementNS(MATHML_NS, 'mprescripts'));

  const subRow = doc.createElementNS(MATHML_NS, 'mrow');
  subRow.appendChild(convertChildren(sub?.elements ?? []));
  mmultiscripts.appendChild(subRow);

  const supRow = doc.createElementNS(MATHML_NS, 'mrow');
  supRow.appendChild(convertChildren(sup?.elements ?? []));
  mmultiscripts.appendChild(supRow);

  return mmultiscripts;
};
