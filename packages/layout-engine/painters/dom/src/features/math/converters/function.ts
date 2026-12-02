import type { MathObjectConverter } from '../types.js';
import { convertMathRunAsFunctionName } from './math-run.js';

const MATHML_NS = 'http://www.w3.org/1998/Math/MathML';
const FUNCTION_APPLY_OPERATOR = '\u2061';

const MATH_VARIANT_BOUNDARY_ELEMENTS = new Set([
  'munder',
  'mover',
  'munderover',
  'msub',
  'msup',
  'msubsup',
  'mmultiscripts',
  'mfrac',
  'msqrt',
  'mroot',
  'mtable',
  'mtr',
  'mtd',
]);

function forceNormalMathVariant(root: ParentNode): void {
  for (const child of Array.from(root.children)) {
    if (MATH_VARIANT_BOUNDARY_ELEMENTS.has(child.localName)) continue;
    if (child.localName === 'mi' && !child.hasAttribute('mathvariant')) {
      child.setAttribute('mathvariant', 'normal');
    }
    forceNormalMathVariant(child);
  }
}

const BASE_BEARING_ELEMENTS = new Set(['munder', 'mover', 'munderover', 'msub', 'msup', 'msubsup', 'mmultiscripts']);

function collapseFunctionNameBases(root: ParentNode): void {
  for (const child of Array.from(root.children)) {
    if (BASE_BEARING_ELEMENTS.has(child.localName)) {
      const base = child.children[0];
      if (base) {
        collapseMrowToSingleMi(base);
        collapseFunctionNameBases(base);
      }
    } else {
      collapseFunctionNameBases(child);
    }
  }
}

function collapseMrowToSingleMi(container: Element): void {
  const children = Array.from(container.children);
  if (children.length < 2) return;
  if (!children.every((c) => c.localName === 'mi')) return;
  const variant = children[0]!.getAttribute('mathvariant');
  if (!children.every((c) => c.getAttribute('mathvariant') === variant)) return;

  const merged = container.ownerDocument!.createElementNS(MATHML_NS, 'mi');
  merged.textContent = children.map((c) => c.textContent ?? '').join('');
  if (variant) merged.setAttribute('mathvariant', variant);
  container.insertBefore(merged, children[0]!);
  for (const c of children) c.remove();
}

export const convertFunction: MathObjectConverter = (node, doc, convertChildren) => {
  const elements = node.elements ?? [];
  const functionName = elements.find((element) => element.name === 'm:fName');
  const argument = elements.find((element) => element.name === 'm:e');

  const wrapper = doc.createElementNS(MATHML_NS, 'mrow');

  const functionNameRow = doc.createElementNS(MATHML_NS, 'mrow');
  for (const child of functionName?.elements ?? []) {
    if (child.name === 'm:r') {
      const atom = convertMathRunAsFunctionName(child, doc);
      if (atom) functionNameRow.appendChild(atom);
    } else {
      const converted = convertChildren([child]);
      if (converted.childNodes.length > 0) functionNameRow.appendChild(converted);
    }
  }
  collapseFunctionNameBases(functionNameRow);
  forceNormalMathVariant(functionNameRow);

  if (functionNameRow.childNodes.length > 0) {
    wrapper.appendChild(functionNameRow);
  }

  const argumentRow = doc.createElementNS(MATHML_NS, 'mrow');
  argumentRow.appendChild(convertChildren(argument?.elements ?? []));

  if (functionNameRow.childNodes.length > 0 && argumentRow.childNodes.length > 0) {
    const applyOperator = doc.createElementNS(MATHML_NS, 'mo');
    applyOperator.textContent = FUNCTION_APPLY_OPERATOR;
    wrapper.appendChild(applyOperator);
  }

  if (argumentRow.childNodes.length > 0) {
    wrapper.appendChild(argumentRow);
  }

  return wrapper.childNodes.length > 0 ? wrapper : null;
};
