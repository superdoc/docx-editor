import type { MathObjectConverter, OmmlJsonNode } from '../types.js';

const MATHML_NS = 'http://www.w3.org/1998/Math/MathML';

const stripAlignmentMarkers = (nodes: OmmlJsonNode[]): OmmlJsonNode[] =>
  nodes.map((node) => {
    if (node?.type === 'text' && typeof node.text === 'string' && node.text.includes('&')) {
      return { ...node, text: node.text.replace(/&/g, '') };
    }
    if (node?.elements) {
      return { ...node, elements: stripAlignmentMarkers(node.elements) };
    }
    return node;
  });

export const convertEquationArray: MathObjectConverter = (node, doc, convertChildren) => {
  const elements = node.elements ?? [];
  const rows = elements.filter((e) => e.name === 'm:e');

  const mtable = doc.createElementNS(MATHML_NS, 'mtable');
  mtable.setAttribute('columnalign', 'left');

  for (const row of rows) {
    const mtr = doc.createElementNS(MATHML_NS, 'mtr');
    const mtd = doc.createElementNS(MATHML_NS, 'mtd');
    const mrow = doc.createElementNS(MATHML_NS, 'mrow');
    const cleanedChildren = stripAlignmentMarkers(row.elements ?? []);
    mrow.appendChild(convertChildren(cleanedChildren));
    mtd.appendChild(mrow);
    mtr.appendChild(mtd);
    mtable.appendChild(mtr);
  }

  return mtable.childNodes.length > 0 ? mtable : null;
};
