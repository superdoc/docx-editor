import type { MathObjectConverter } from '../types.js';

const MATHML_NS = 'http://www.w3.org/1998/Math/MathML';

export const convertBox: MathObjectConverter = (node, doc, convertChildren) => {
  const elements = node.elements ?? [];
  const base = elements.find((e) => e.name === 'm:e');

  const mrow = doc.createElementNS(MATHML_NS, 'mrow');
  mrow.appendChild(convertChildren(base?.elements ?? []));

  return mrow.childNodes.length > 0 ? mrow : null;
};

export const convertBorderBox: MathObjectConverter = (node, doc, convertChildren) => {
  const elements = node.elements ?? [];
  const props = elements.find((e) => e.name === 'm:borderBoxPr');
  const base = elements.find((e) => e.name === 'm:e');

  const isOn = (el?: { attributes?: Record<string, string> }) => {
    if (!el) return false;
    const val = el.attributes?.['m:val'];
    if (val === undefined) return true;
    return val === '1' || val === 'true' || val === 'on';
  };

  const hideTop = props?.elements?.find((e) => e.name === 'm:hideTop');
  const hideBot = props?.elements?.find((e) => e.name === 'm:hideBot');
  const hideLeft = props?.elements?.find((e) => e.name === 'm:hideLeft');
  const hideRight = props?.elements?.find((e) => e.name === 'm:hideRight');
  const strikeBLTR = props?.elements?.find((e) => e.name === 'm:strikeBLTR');
  const strikeH = props?.elements?.find((e) => e.name === 'm:strikeH');
  const strikeTLBR = props?.elements?.find((e) => e.name === 'm:strikeTLBR');
  const strikeV = props?.elements?.find((e) => e.name === 'm:strikeV');

  const notations: string[] = [];

  const allHidden = isOn(hideTop) && isOn(hideBot) && isOn(hideLeft) && isOn(hideRight);

  if (!allHidden) {
    if (!isOn(hideTop) && !isOn(hideBot) && !isOn(hideLeft) && !isOn(hideRight)) {
      notations.push('box');
    } else {
      if (!isOn(hideTop)) notations.push('top');
      if (!isOn(hideBot)) notations.push('bottom');
      if (!isOn(hideLeft)) notations.push('left');
      if (!isOn(hideRight)) notations.push('right');
    }
  }

  if (isOn(strikeBLTR)) notations.push('updiagonalstrike');
  if (isOn(strikeH)) notations.push('horizontalstrike');
  if (isOn(strikeTLBR)) notations.push('downdiagonalstrike');
  if (isOn(strikeV)) notations.push('verticalstrike');

  const content = convertChildren(base?.elements ?? []);

  if (content.childNodes.length === 0) return null;

  if (notations.length === 0) {
    const mrow = doc.createElementNS(MATHML_NS, 'mrow');
    mrow.appendChild(content);
    return mrow;
  }

  const innerMrow = doc.createElementNS(MATHML_NS, 'mrow');
  innerMrow.appendChild(content);

  const menclose = doc.createElementNS(MATHML_NS, 'menclose');
  menclose.setAttribute('notation', notations.join(' '));
  menclose.appendChild(innerMrow);

  return menclose;
};
