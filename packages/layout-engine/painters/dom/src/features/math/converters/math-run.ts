import type { OmmlJsonNode, MathObjectConverter } from '../types.js';

const MATHML_NS = 'http://www.w3.org/1998/Math/MathML';

const OPERATOR_CHARS = new Set([
  '+',
  '-',
  '=',
  '<',
  '>',
  '(',
  ')',
  '[',
  ']',
  '{',
  '}',
  '|',
  '/',
  '\\',
  ',',
  '.',
  ';',
  ':',
  '!',
  '~',
  '^',
  '_',
  '\u00B1',
  '\u00D7',
  '\u00F7',
  '\u2190',
  '\u2191',
  '\u2192',
  '\u2193',
  '\u2194',
  '\u2200',
  '\u2201',
  '\u2202',
  '\u2203',
  '\u2204',
  '\u2205',
  '\u2208',
  '\u2209',
  '\u220B',
  '\u220C',
  '\u2211',
  '\u220F',
  '\u221A',
  '\u2227',
  '\u2228',
  '\u2229',
  '\u222A',
  '\u222B',
  '\u222C',
  '\u222D',
  '\u2260',
  '\u2261',
  '\u2264',
  '\u2265',
  '\u2282',
  '\u2283',
  '\u2286',
  '\u2287',
]);

type MathAtomTag = 'mi' | 'mo' | 'mn';

function isDigit(ch: string): boolean {
  return ch >= '0' && ch <= '9';
}

function codePointUnitLength(text: string, i: number): number {
  const hi = text.charCodeAt(i);
  if (hi >= 0xd800 && hi <= 0xdbff && i + 1 < text.length) {
    const lo = text.charCodeAt(i + 1);
    if (lo >= 0xdc00 && lo <= 0xdfff) return 2;
  }
  return 1;
}

export function tokenizeMathText(text: string): Array<{ tag: MathAtomTag; content: string }> {
  const atoms: Array<{ tag: MathAtomTag; content: string }> = [];
  let i = 0;
  while (i < text.length) {
    const step = codePointUnitLength(text, i);
    const ch = text.slice(i, i + step);
    if (step === 1 && isDigit(ch)) {
      let end = i + 1;
      let sawDot = false;
      while (end < text.length) {
        const c = text[end]!;
        if (isDigit(c)) {
          end++;
          continue;
        }
        if (c === '.' && !sawDot && end + 1 < text.length && isDigit(text[end + 1]!)) {
          sawDot = true;
          end++;
          continue;
        }
        break;
      }
      atoms.push({ tag: 'mn', content: text.slice(i, end) });
      i = end;
    } else if (step === 1 && OPERATOR_CHARS.has(ch)) {
      atoms.push({ tag: 'mo', content: ch });
      i++;
    } else {
      atoms.push({ tag: 'mi', content: ch });
      i += step;
    }
  }
  return atoms;
}

const STY_TO_VARIANT: Record<string, string> = {
  p: 'normal',
  b: 'bold',
  i: 'italic',
  bi: 'bold-italic',
};

const SCR_TO_VARIANT: Record<string, string> = {
  roman: 'normal',
  script: 'script',
  fraktur: 'fraktur',
  'double-struck': 'double-struck',
  'sans-serif': 'sans-serif',
  monospace: 'monospace',
};

function resolveMathVariant(rPr: OmmlJsonNode | undefined): string | null {
  const elements = rPr?.elements ?? [];
  const sty = elements.find((el) => el.name === 'm:sty')?.attributes?.['m:val'];
  if (sty && STY_TO_VARIANT[sty]) return STY_TO_VARIANT[sty]!;

  const scr = elements.find((el) => el.name === 'm:scr')?.attributes?.['m:val'];
  if (scr && SCR_TO_VARIANT[scr]) return SCR_TO_VARIANT[scr]!;

  if (elements.some((el) => el.name === 'm:nor')) return 'normal';

  return null;
}

type MathRunSegment = { text: string; revision?: OmmlJsonNode };

function extractTextSegments(node: OmmlJsonNode): MathRunSegment[] {
  const segments: MathRunSegment[] = [];
  const textOf = (element: OmmlJsonNode): string =>
    (element.elements ?? [])
      .filter((child) => child.type === 'text' && typeof child.text === 'string')
      .map((child) => child.text)
      .join('');
  for (const child of node.elements ?? []) {
    if (child.name === 'm:t') {
      const text = textOf(child);
      const previous = segments[segments.length - 1];
      if (previous && !previous.revision) previous.text += text;
      else if (text) segments.push({ text });
    } else if (child.name === 'w:ins' || child.name === 'w:del') {
      const text = (child.elements ?? [])
        .filter((element) => element.name === 'm:t')
        .map(textOf)
        .join('');
      if (text) segments.push({ text, revision: child });
    }
  }
  return segments;
}

function convertRunSegments(
  node: OmmlJsonNode,
  doc: Document,
  tokenize: (text: string) => Array<{ tag: MathAtomTag; content: string }>,
): Node | null {
  const rPr = (node.elements ?? []).find((element) => element.name === 'm:rPr');
  const variant = resolveMathVariant(rPr);
  const fragment = doc.createDocumentFragment();
  for (const segment of extractTextSegments(node)) {
    let parent: Node = fragment;
    if (segment.revision) {
      const wrapper = doc.createElementNS(MATHML_NS, 'mrow');
      const kind = segment.revision.name === 'w:ins' ? 'insert' : 'delete';
      wrapper.setAttribute('class', `track-${kind}-dec highlighted`);
      wrapper.setAttribute('data-track-change-kind', kind);
      for (const attribute of ['id', 'author', 'date']) {
        const value = segment.revision.attributes?.[`w:${attribute}`];
        if (value) wrapper.setAttribute(`data-track-change-${attribute}`, value);
      }
      fragment.appendChild(wrapper);
      parent = wrapper;
    }
    for (const atom of tokenize(segment.text)) {
      const element = doc.createElementNS(MATHML_NS, atom.tag);
      element.textContent = atom.content;
      if (variant) element.setAttribute('mathvariant', variant);
      parent.appendChild(element);
    }
  }
  if (!fragment.firstChild) return null;
  return fragment.childNodes.length === 1 ? fragment.firstChild : fragment;
}

export const convertMathRun: MathObjectConverter = (node, doc) => convertRunSegments(node, doc, tokenizeMathText);

function tokenizeFunctionNameText(text: string): Array<{ tag: MathAtomTag; content: string }> {
  const atoms: Array<{ tag: MathAtomTag; content: string }> = [];
  let i = 0;
  while (i < text.length) {
    const step = codePointUnitLength(text, i);
    const ch = text.slice(i, i + step);
    if (step === 1 && isDigit(ch)) {
      let end = i + 1;
      let sawDot = false;
      while (end < text.length) {
        const c = text[end]!;
        if (isDigit(c)) {
          end++;
          continue;
        }
        if (c === '.' && !sawDot && end + 1 < text.length && isDigit(text[end + 1]!)) {
          sawDot = true;
          end++;
          continue;
        }
        break;
      }
      atoms.push({ tag: 'mn', content: text.slice(i, end) });
      i = end;
    } else if (step === 1 && OPERATOR_CHARS.has(ch)) {
      atoms.push({ tag: 'mo', content: ch });
      i++;
    } else {
      let end = i + step;
      while (end < text.length) {
        const s = codePointUnitLength(text, end);
        const c = text.slice(end, end + s);
        if (s === 1 && (isDigit(c) || OPERATOR_CHARS.has(c))) break;
        end += s;
      }
      atoms.push({ tag: 'mi', content: text.slice(i, end) });
      i = end;
    }
  }
  return atoms;
}

export function convertMathRunAsFunctionName(node: OmmlJsonNode, doc: Document): Node | null {
  return convertRunSegments(node, doc, tokenizeFunctionNameText);
}
