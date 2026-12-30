import type { MathObjectConverter, OmmlJsonNode } from '../types.js';

const MATHML_NS = 'http://www.w3.org/1998/Math/MathML';

const EMPTY_CELL_PLACEHOLDER = '\u25A1';

function isPlaceholderHidden(plcHide: OmmlJsonNode | undefined): boolean {
  if (!plcHide) return false;
  const val = plcHide.attributes?.['m:val'];
  if (val === undefined) return true;
  return val === '1' || val === 'true';
}

export const convertMatrix: MathObjectConverter = (node, doc, convertChildren) => {
  const elements = node.elements ?? [];
  const rows = elements.filter((e) => e.name === 'm:mr');

  const matrixProps = elements.find((e) => e.name === 'm:mPr');
  const plcHide = matrixProps?.elements?.find((e) => e.name === 'm:plcHide');
  const hidePlaceholders = isPlaceholderHidden(plcHide);

  const mtable = doc.createElementNS(MATHML_NS, 'mtable');

  for (const row of rows) {
    const mtr = doc.createElementNS(MATHML_NS, 'mtr');
    const cells = row.elements?.filter((e) => e.name === 'm:e') ?? [];

    for (const cell of cells) {
      const mtd = doc.createElementNS(MATHML_NS, 'mtd');
      const mrow = doc.createElementNS(MATHML_NS, 'mrow');
      const fragment = convertChildren(cell.elements ?? []);

      if (fragment.childNodes.length === 0 && !hidePlaceholders) {
        const placeholder = doc.createElementNS(MATHML_NS, 'mi');
        placeholder.textContent = EMPTY_CELL_PLACEHOLDER;
        mrow.appendChild(placeholder);
      } else {
        mrow.appendChild(fragment);
      }

      mtd.appendChild(mrow);
      mtr.appendChild(mtd);
    }

    mtable.appendChild(mtr);
  }

  return mtable.childNodes.length > 0 ? mtable : null;
};
