import { uiStrings } from '@superdoc/common/ui-strings';
import { loadSuperDocI18n, type SuperDocI18n } from '../core/i18n/create-i18n.js';
import type { CommentDateFormatter } from '../core/i18n/format-comment-date.js';
import { TOOLBAR_FONTS } from '../internal/toolbar/built-in/constants.js';

const PLAIN = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
const ACCENTED = 'àƀçðéƒĝĥîĵķļɱñöþǫŕšţûṽŵẋýžÅƁÇÐÉƑĜĤÎĴĶĻṀÑÖÞǪŔŠŢÛṼŴẊÝŽ';
const ACCENTED_LETTERS = new Set(ACCENTED);
const ACCENT = new Map([...PLAIN].map((letter, index) => [letter, [...ACCENTED][index] ?? letter]));

const PSEUDO_OPEN = '⟦';
const PSEUDO_CLOSE = '⟧';
const LENGTHENING = '·';

function closingBrace(text: string, open: number): number {
  let depth = 0;
  for (let index = open; index < text.length; index += 1) {
    if (text[index] === '{') depth += 1;
    if (text[index] === '}') depth -= 1;
    if (depth === 0) return index;
  }
  return -1;
}

function mapBraced(text: string, outside: (part: string) => string, braced: (inner: string) => string): string {
  let result = '';
  let start = 0;
  let open = text.indexOf('{');
  while (open !== -1) {
    const close = closingBrace(text, open);
    if (close === -1) break;
    result += outside(text.slice(start, open)) + braced(text.slice(open + 1, close));
    start = close + 1;
    open = text.indexOf('{', start);
  }
  return result + outside(text.slice(start));
}

function accentLetters(text: string): string {
  return [...text].map((character) => ACCENT.get(character) ?? character).join('');
}

function keepArgument(argument: string): string {
  return `{${mapBraced(
    argument,
    (part) => part,
    (subMessage) => `{${accentMessage(subMessage)}}`,
  )}}`;
}

function accentMessage(message: string): string {
  return mapBraced(message, accentLetters, keepArgument);
}

export function pseudoLocalize(english: string): string {
  const accented = accentMessage(english);
  const rewritten = [...accented].filter((character) => ACCENTED_LETTERS.has(character)).length;
  return `${PSEUDO_OPEN}${accented}${LENGTHENING.repeat(Math.ceil(rewritten * 0.4))}${PSEUDO_CLOSE}`;
}

export const PSEUDO_STRINGS: Readonly<Record<string, string>> = Object.fromEntries(
  Object.entries(uiStrings).flatMap(([area, strings]) =>
    Object.entries(strings).map(([name, english]) => [`${area}.${name}`, pseudoLocalize(english)]),
  ),
);

export async function loadPseudoI18n(): Promise<SuperDocI18n> {
  const i18n = await loadSuperDocI18n({ locale: 'en', translations: { en: PSEUDO_STRINGS } });
  const formatCommentDate: CommentDateFormatter = (timestamp) => pseudoLocalize(i18n.formatCommentDate(timestamp));
  return Object.freeze({ ...i18n, formatCommentDate });
}

export interface AllowedText {
  readonly text: string;
  readonly reason: string;
}

export const ALLOWED_TEXT: readonly AllowedText[] = [
  ...TOOLBAR_FONTS.map(({ label }) => ({ text: label, reason: 'font name, shown as the font is named' })),
  { text: 'I. II. III.', reason: 'numbering format sample, the same in every language' },
  { text: 'i. ii. iii.', reason: 'numbering format sample, the same in every language' },
  { text: 'I, II, III', reason: 'page number format sample, the same in every language' },
  { text: 'i, ii, iii', reason: 'page number format sample, the same in every language' },
  { text: 'cm', reason: 'metric unit symbol, the same in every language' },
  { text: 'Ctrl', reason: 'keyboard key name, as printed on the key' },
  { text: 'Alt', reason: 'keyboard key name, as printed on the key' },
  { text: 'Shift', reason: 'keyboard key name, as printed on the key' },
];

const CHECKED_ATTRIBUTES = [
  'aria-label',
  'aria-roledescription',
  'aria-description',
  'aria-placeholder',
  'aria-valuetext',
  'title',
  'placeholder',
  'alt',
] as const;

const UNCHECKED_ELEMENTS = new Set(['svg', 'script', 'style', 'template']);
const PSEUDO_SEGMENT = /⟦[^⟦⟧]*⟧/g;
const READABLE = /\p{L}{2,}/u;

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function withoutAllowed(text: string, allowed: readonly AllowedText[]): string {
  return [...allowed]
    .sort((left, right) => right.text.length - left.text.length)
    .reduce(
      (remaining, { text: phrase }) =>
        remaining.replace(new RegExp(`(?<!\\p{L})${escapeRegExp(phrase)}(?!\\p{L})`, 'gu'), ' '),
      text,
    );
}

function withoutPseudoText(text: string): string {
  const stripped = text.replace(PSEUDO_SEGMENT, ' ');
  return stripped === text ? text : withoutPseudoText(stripped);
}

export function isUnlocalized(text: string, allowed: readonly AllowedText[] = ALLOWED_TEXT): boolean {
  return READABLE.test(withoutAllowed(withoutPseudoText(text), allowed));
}

function ownText(element: Element): string {
  return [...element.childNodes]
    .filter((node) => node.nodeType === Node.TEXT_NODE)
    .map((node) => node.textContent ?? '')
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function elementName(element: Element): string {
  const tag = element.tagName.toLowerCase();
  const className = element.classList[0];
  return className ? `${tag}.${className}` : tag;
}

function elementPath(element: Element, root: Element): string {
  const names: string[] = [];
  for (let current: Element | null = element; current && current !== root; current = current.parentElement) {
    names.unshift(elementName(current));
  }
  return names.slice(-3).join(' > ') || elementName(root);
}

export function findUnlocalizedText(root: Element, allowed: readonly AllowedText[] = ALLOWED_TEXT): string[] {
  const findings: string[] = [];
  const visit = (element: Element) => {
    if (UNCHECKED_ELEMENTS.has(element.tagName.toLowerCase())) return;
    if (element.getAttribute('lang') === '') return;
    const texts: [string, string][] = [
      ['text', ownText(element)],
      ...CHECKED_ATTRIBUTES.map((name): [string, string] => [name, element.getAttribute(name) ?? '']),
    ];
    for (const [where, text] of texts) {
      if (isUnlocalized(text, allowed)) findings.push(`${elementPath(element, root)} ${where}=${JSON.stringify(text)}`);
    }
    for (const child of element.children) visit(child);
  };
  visit(root);
  return findings;
}
