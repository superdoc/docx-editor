export type UiMessageParams = Readonly<Record<string, string | number>>;

export type UiMessagePart =
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'argument'; readonly name: string }
  | { readonly kind: 'count' }
  | {
      readonly kind: 'plural';
      readonly name: string;
      readonly source: string;
      readonly branches: ReadonlyMap<string, UiMessage>;
    };

export type UiMessage = readonly UiMessagePart[];

const PLACEHOLDER_START = /\{\s*(\w+)\s*(?:\}|,\s*(\w*)\s*(,?))/y;
const PLURAL_FORM = /\s*(zero|one|two|few|many|other|=(\d+(?:\.\d+)?))\s*\{/y;
const PLURAL_END = /\s*\}/y;

function readUiMessage(template: string): UiMessage | Error {
  let position = 0;
  const matchAt = (pattern: RegExp): RegExpExecArray | null => {
    pattern.lastIndex = position;
    const match = pattern.exec(template);
    if (match) position = pattern.lastIndex;
    return match;
  };
  const readParts = (inPlural: boolean): UiMessagePart[] => {
    const parts: UiMessagePart[] = [];
    let text = '';
    let openLiteralBraces = 0;
    const flushText = () => {
      if (text) parts.push({ kind: 'text', text });
      text = '';
    };
    while (position < template.length) {
      const char = template[position] ?? '';
      if (char === '}' && inPlural && openLiteralBraces === 0) break;
      const start = position;
      const placeholder = char === '{' ? matchAt(PLACEHOLDER_START) : null;
      if (char === '#' && inPlural) {
        flushText();
        parts.push({ kind: 'count' });
        position += 1;
      } else if (!placeholder) {
        if (char === '{') openLiteralBraces += 1;
        if (char === '}' && openLiteralBraces > 0) openLiteralBraces -= 1;
        text += char;
        position += 1;
      } else {
        flushText();
        const [, name = '', type, comma] = placeholder;
        if (type === undefined) parts.push({ kind: 'argument', name });
        else parts.push(readPlural(name, type, comma === ',', start));
      }
    }
    flushText();
    return parts;
  };
  const readPlural = (name: string, type: string, hasForms: boolean, start: number): UiMessagePart => {
    if (type !== 'plural') throw new Error(`{${name}, ${type}} is not supported; use plural`);
    if (!hasForms) throw new Error(`Invalid {${name}, plural} syntax`);
    const branches = new Map<string, UiMessage>();
    for (let form = matchAt(PLURAL_FORM); form; form = matchAt(PLURAL_FORM)) {
      const selector = form[2] === undefined ? (form[1] ?? '') : `=${Number(form[2])}`;
      if (branches.has(selector)) throw new Error(`{${name}, plural} has two "${selector}" forms`);
      branches.set(selector, readParts(true));
      if (template[position] !== '}') throw new Error(`Unclosed "${selector}" form in {${name}, plural}`);
      position += 1;
    }
    if (!matchAt(PLURAL_END)) throw new Error(`Invalid {${name}, plural} syntax`);
    if (!branches.has('other')) throw new Error(`{${name}, plural} needs an "other" form`);
    return { kind: 'plural', name, source: template.slice(start, position), branches };
  };
  try {
    return readParts(false);
  } catch (error) {
    return error instanceof Error ? error : new Error(String(error));
  }
}

const PARSED_TEMPLATE_LIMIT = 4096;
const parsedByTemplate = new Map<string, UiMessage | Error>();

export function parseUiMessage(template: string): UiMessage | Error {
  const cached = parsedByTemplate.get(template);
  if (cached) return cached;
  const parsed = readUiMessage(template);
  if (parsedByTemplate.size >= PARSED_TEMPLATE_LIMIT) parsedByTemplate.clear();
  parsedByTemplate.set(template, parsed);
  return parsed;
}

const formattersByLocale = new Map<string, readonly [Intl.PluralRules, Intl.NumberFormat]>();

function formatters(locale: string): readonly [Intl.PluralRules, Intl.NumberFormat] {
  const cached = formattersByLocale.get(locale);
  if (cached) return cached;
  const created: readonly [Intl.PluralRules, Intl.NumberFormat] = [
    new Intl.PluralRules(locale),
    new Intl.NumberFormat(locale),
  ];
  formattersByLocale.set(locale, created);
  return created;
}

type MessageLocales = { readonly plural: string; readonly number: string };

function render(message: UiMessage, params: UiMessageParams, locales: MessageLocales, count: number): string {
  let output = '';
  for (const part of message) {
    const has = 'name' in part && Object.prototype.hasOwnProperty.call(params, part.name);
    if (part.kind === 'text') output += part.text;
    else if (part.kind === 'count') output += formatters(locales.number)[1].format(count);
    else if (part.kind === 'argument') output += has ? String(params[part.name]) : `{${part.name}}`;
    else {
      const value = has ? Number(params[part.name]) : NaN;
      const branch = Number.isFinite(value)
        ? (part.branches.get(`=${value}`) ?? part.branches.get(formatters(locales.plural)[0].select(value)))
        : undefined;
      output += Number.isFinite(value)
        ? render(branch ?? part.branches.get('other') ?? [], params, locales, value)
        : part.source;
    }
  }
  return output;
}

export function formatUiMessage(
  template: string,
  params: UiMessageParams | undefined,
  locale: string,
  numberLocale: string = locale,
): string {
  const message = parseUiMessage(template);
  return message instanceof Error
    ? template
    : render(message, params ?? {}, { plural: locale, number: numberLocale }, NaN);
}
