import type { MathObjectConverter } from '../types.js';

const MATHML_NS = 'http://www.w3.org/1998/Math/MathML';

const DEFAULT_GROUP_CHAR = '\u23DF';

const VERT_JC_SHIFT_EM = 1;

export const convertGroupCharacter: MathObjectConverter = (node, doc, convertChildren) => {
  const elements = node.elements ?? [];
  const groupChrPr = elements.find((e) => e.name === 'm:groupChrPr');
  const base = elements.find((e) => e.name === 'm:e');

  const chr = groupChrPr?.elements?.find((e) => e.name === 'm:chr');
  const pos = groupChrPr?.elements?.find((e) => e.name === 'm:pos');
  const vertJc = groupChrPr?.elements?.find((e) => e.name === 'm:vertJc');

  const groupChar = chr ? (chr.attributes?.['m:val'] ?? '') : DEFAULT_GROUP_CHAR;
  const position = pos?.attributes?.['m:val'] ?? 'bot';
  const vertJustify = vertJc ? (vertJc.attributes?.['m:val'] ?? 'bot') : null;

  const wrapper = doc.createElementNS(MATHML_NS, position === 'top' ? 'mover' : 'munder');

  const baseRow = doc.createElementNS(MATHML_NS, 'mrow');
  baseRow.appendChild(convertChildren(base?.elements ?? []));
  wrapper.appendChild(baseRow);

  const mo = doc.createElementNS(MATHML_NS, 'mo');
  mo.setAttribute('stretchy', 'true');
  mo.textContent = groupChar;
  wrapper.appendChild(mo);

  if (vertJustify) {
    wrapper.setAttribute('data-vert-jc', vertJustify);
    const naturalVertJc = position === 'top' ? 'bot' : 'top';
    if (vertJustify !== naturalVertJc) {
      const direction = position === 'top' ? 1 : -1;
      wrapper.setAttribute('style', `position: relative; top: ${direction * VERT_JC_SHIFT_EM}em;`);
    }
  }

  return wrapper;
};
