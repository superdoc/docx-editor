import type { MathObjectConverter } from '../types.js';

const MATHML_NS = 'http://www.w3.org/1998/Math/MathML';

const DEFAULT_ACCENT_CHAR = '\u0302';

const COMBINING_TO_SPACING: Record<string, string> = {
  '\u0300': '\u0060',
  '\u0301': '\u00B4',
  '\u0302': '\u005E',
  '\u0303': '\u007E',
  '\u0304': '\u00AF',
  '\u0306': '\u02D8',
  '\u0307': '\u02D9',
  '\u0308': '\u00A8',
  '\u030A': '\u02DA',
  '\u030B': '\u02DD',
  '\u030C': '\u02C7',
  '\u20D6': '\u2190',
  '\u20D7': '\u2192',
};

export const convertAccent: MathObjectConverter = (node, doc, convertChildren) => {
  const elements = node.elements ?? [];
  const base = elements.find((e) => e.name === 'm:e');

  if (!base) return null;

  const accPr = elements.find((e) => e.name === 'm:accPr');
  const chr = accPr?.elements?.find((e) => e.name === 'm:chr');
  const rawVal = chr?.attributes?.['m:val'];

  const accentChar = chr === undefined ? DEFAULT_ACCENT_CHAR : rawVal && rawVal.length > 0 ? rawVal : '';

  const baseRow = doc.createElementNS(MATHML_NS, 'mrow');
  baseRow.appendChild(convertChildren(base.elements ?? []));

  if (!accentChar) {
    return baseRow;
  }

  const renderChar = COMBINING_TO_SPACING[accentChar] ?? accentChar;

  const mover = doc.createElementNS(MATHML_NS, 'mover');
  mover.setAttribute('accent', 'true');
  mover.appendChild(baseRow);

  const mo = doc.createElementNS(MATHML_NS, 'mo');
  mo.setAttribute('stretchy', 'true');
  mo.textContent = renderChar;
  mover.appendChild(mo);

  return mover;
};
