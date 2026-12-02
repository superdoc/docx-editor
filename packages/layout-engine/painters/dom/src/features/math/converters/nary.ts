import type { MathObjectConverter, OmmlJsonNode } from '../types.js';

const MATHML_NS = 'http://www.w3.org/1998/Math/MathML';

const DEFAULT_NARY_CHAR = '\u222B';

const INTEGRAL_CHARS = /^[\u222B-\u2233]$/;

export const convertNary: MathObjectConverter = (node, doc, convertChildren) => {
  const elements = node.elements ?? [];
  const naryPr = elements.find((e) => e.name === 'm:naryPr');
  const sub = elements.find((e) => e.name === 'm:sub');
  const sup = elements.find((e) => e.name === 'm:sup');
  const body = elements.find((e) => e.name === 'm:e');

  const chr = naryPr?.elements?.find((e) => e.name === 'm:chr');
  const limLoc = naryPr?.elements?.find((e) => e.name === 'm:limLoc');
  const subHide = naryPr?.elements?.find((e) => e.name === 'm:subHide');
  const supHide = naryPr?.elements?.find((e) => e.name === 'm:supHide');
  const grow = naryPr?.elements?.find((e) => e.name === 'm:grow');

  const opChar = chr === undefined ? DEFAULT_NARY_CHAR : (chr.attributes?.['m:val'] ?? '');

  const limLocVal = limLoc?.attributes?.['m:val'];
  const isUndOvr =
    limLocVal === 'undOvr' ||
    (limLoc !== undefined && limLocVal === undefined) ||
    (limLoc === undefined && opChar !== '' && !INTEGRAL_CHARS.test(opChar));

  const isStOnOffTrue = (el?: OmmlJsonNode) =>
    el !== undefined &&
    (el.attributes?.['m:val'] === '1' ||
      el.attributes?.['m:val'] === 'on' ||
      el.attributes?.['m:val'] === 'true' ||
      !el.attributes);

  const subHidden = isStOnOffTrue(subHide);
  const supHidden = isStOnOffTrue(supHide);

  const stripCtrl = (el?: OmmlJsonNode) => (el?.elements ?? []).filter((e) => e.name !== 'm:ctrlPr');
  const subChildren = stripCtrl(sub);
  const supChildren = stripCtrl(sup);

  const promotedToSup = subHidden && !supHidden ? subChildren : [];
  const promotedToSub = supHidden && !subHidden ? supChildren : [];
  const renderSubChildren = subHidden ? [] : [...subChildren, ...promotedToSub];
  const renderSupChildren = supHidden ? [] : [...promotedToSup, ...supChildren];

  const hasSub = renderSubChildren.length > 0 || (sub !== undefined && !subHidden);
  const hasSup = renderSupChildren.length > 0 || (sup !== undefined && !supHidden);

  const growOff = grow !== undefined && !isStOnOffTrue(grow);

  const mo = doc.createElementNS(MATHML_NS, 'mo');
  mo.textContent = opChar;
  if (growOff) {
    mo.setAttribute('largeop', 'false');
    mo.setAttribute('stretchy', 'false');
  }

  let operatorEl: Element;

  if (hasSub && hasSup) {
    const tag = isUndOvr ? 'munderover' : 'msubsup';
    operatorEl = doc.createElementNS(MATHML_NS, tag);
    operatorEl.appendChild(mo);

    const subRow = doc.createElementNS(MATHML_NS, 'mrow');
    subRow.appendChild(convertChildren(renderSubChildren));
    operatorEl.appendChild(subRow);

    const supRow = doc.createElementNS(MATHML_NS, 'mrow');
    supRow.appendChild(convertChildren(renderSupChildren));
    operatorEl.appendChild(supRow);
  } else if (hasSub) {
    const tag = isUndOvr ? 'munder' : 'msub';
    operatorEl = doc.createElementNS(MATHML_NS, tag);
    operatorEl.appendChild(mo);

    const subRow = doc.createElementNS(MATHML_NS, 'mrow');
    subRow.appendChild(convertChildren(renderSubChildren));
    operatorEl.appendChild(subRow);
  } else if (hasSup) {
    const tag = isUndOvr ? 'mover' : 'msup';
    operatorEl = doc.createElementNS(MATHML_NS, tag);
    operatorEl.appendChild(mo);

    const supRow = doc.createElementNS(MATHML_NS, 'mrow');
    supRow.appendChild(convertChildren(renderSupChildren));
    operatorEl.appendChild(supRow);
  } else {
    operatorEl = mo;
  }

  const wrapper = doc.createElementNS(MATHML_NS, 'mrow');
  wrapper.appendChild(operatorEl);

  const bodyRow = doc.createElementNS(MATHML_NS, 'mrow');
  bodyRow.appendChild(convertChildren(body?.elements ?? []));
  if (bodyRow.childNodes.length > 0) {
    wrapper.appendChild(bodyRow);
  }

  return wrapper;
};
