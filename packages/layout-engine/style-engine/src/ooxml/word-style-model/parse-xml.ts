export interface OoxmlElement {
  name?: string;
  type?: string;
  attributes?: Record<string, string | undefined>;
  elements?: OoxmlElement[];
  text?: string;
  cdata?: string;
  comment?: string;
  instruction?: string;
}

const DECODER = typeof TextDecoder !== 'undefined' ? new TextDecoder('utf-8') : null;

function bytesToString(input: Uint8Array | string): string {
  if (typeof input === 'string') return input;
  if (DECODER) return DECODER.decode(input);
  return Buffer.from(input).toString('utf-8');
}

const XML_ENTITIES = new Map([
  ['amp', '&'],
  ['lt', '<'],
  ['gt', '>'],
  ['quot', '"'],
  ['apos', "'"],
]);

function decodeEntities(raw: string): string {
  let amp = raw.indexOf('&');
  if (amp < 0) return raw;
  let out = '';
  let pos = 0;
  while (amp >= 0) {
    const semi = raw.indexOf(';', amp + 1);
    if (semi < 0) throw new Error(`Unterminated entity at ${amp}`);
    const entity = raw.slice(amp + 1, semi);
    const numeric = /^#(?:x([0-9a-fA-F]+)|([0-9]+))$/.exec(entity);
    const code = numeric ? (numeric[1] ? parseInt(numeric[1], 16) : parseInt(numeric[2], 10)) : 0;
    const decoded = XML_ENTITIES.get(entity) ?? (code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : null);
    if (decoded == null) throw new Error(`Invalid entity &${entity};`);
    out += raw.slice(pos, amp) + decoded;
    pos = semi + 1;
    amp = raw.indexOf('&', pos);
  }
  return out + raw.slice(pos);
}

function isXmlSpace(char: string | undefined): boolean {
  return char === ' ' || char === '\t' || char === '\n' || char === '\r';
}

function expectIndex(xml: string, token: string, from: number): number {
  const index = xml.indexOf(token, from);
  if (index < 0) throw new Error(`Expected ${token} after offset ${from}`);
  return index;
}

function readDocument(xml: string): OoxmlElement | null {
  const stack: OoxmlElement[] = [];
  let root: OoxmlElement | null = null;
  const append = (node: OoxmlElement) => {
    const parent = stack[stack.length - 1];
    if (parent) (parent.elements ??= []).push(node);
  };
  let pos = 0;
  while (pos < xml.length) {
    const open = xml.indexOf('<', pos);
    const textEnd = open < 0 ? xml.length : open;
    if (textEnd > pos) {
      const raw = xml.slice(pos, textEnd);
      if (stack.length === 0) {
        if (/[^ \t\n\r]/.test(raw)) throw new Error('Text data outside of root node.');
      } else {
        const text = decodeEntities(raw);
        if (text.trim()) append({ type: 'text', text });
      }
    }
    if (open < 0) break;
    if (xml.startsWith('<!--', open)) {
      const close = expectIndex(xml, '--', open + 4);
      if (xml[close + 2] !== '>') throw new Error('Malformed comment');
      if (close > open + 4) append({ type: 'comment', comment: xml.slice(open + 4, close) });
      pos = close + 3;
    } else if (xml.startsWith('<![CDATA[', open)) {
      const close = expectIndex(xml, ']]>', open + 9);
      if (close > open + 9) append({ type: 'cdata', cdata: xml.slice(open + 9, close) });
      pos = close + 3;
    } else if (xml.startsWith('<!', open)) {
      if (xml.startsWith('<!DOCTYPE', open) && (root || stack.length)) {
        throw new Error('Inappropriately located doctype declaration');
      }
      const close = expectIndex(xml, '>', open);
      const subset = xml.slice(open, close).includes('[');
      pos = (subset ? expectIndex(xml, '>', expectIndex(xml, ']', open)) : close) + 1;
    } else if (xml[open + 1] === '?') {
      const close = expectIndex(xml, '?>', open + 2);
      const content = xml.slice(open + 2, close);
      let nameEnd = 0;
      while (nameEnd < content.length && !isXmlSpace(content[nameEnd])) nameEnd += 1;
      let bodyStart = nameEnd;
      while (isXmlSpace(content[bodyStart])) bodyStart += 1;
      if (!nameEnd) throw new Error('Missing processing instruction name');
      append({ type: 'instruction', name: content.slice(0, nameEnd), instruction: content.slice(bodyStart) });
      pos = close + 2;
    } else if (xml[open + 1] === '/') {
      const close = expectIndex(xml, '>', open + 2);
      const name = xml.slice(open + 2, close).trim();
      const element = stack.pop();
      if (!element || element.name !== name) {
        const prefix = xml.slice(0, close + 1);
        const line = prefix.split('\n').length - 1;
        const column = close - prefix.lastIndexOf('\n');
        throw new Error(`Unexpected close tag\nLine: ${line}\nColumn: ${column}\nChar: >`);
      }
      pos = close + 1;
    } else {
      const tag = readStartTag(xml, open);
      if (stack.length) append(tag.element);
      else root ??= tag.element;
      if (!tag.selfClosing) stack.push(tag.element);
      pos = tag.end;
    }
  }
  if (stack.length) throw new Error(`Unclosed tag <${stack[stack.length - 1].name}>`);
  return root;
}

function readStartTag(xml: string, open: number): { element: OoxmlElement; end: number; selfClosing: boolean } {
  const readName = (from: number) => {
    let end = from;
    while (end < xml.length && !isXmlSpace(xml[end]) && !'/>=<'.includes(xml[end])) end += 1;
    if (end === from || /[\uD800-\uDFFF]/.test(xml.slice(from, end))) throw new Error(`Invalid name at offset ${from}`);
    return end;
  };
  const skipSpace = (from: number) => {
    let end = from;
    while (isXmlSpace(xml[end])) end += 1;
    return end;
  };
  let pos = readName(open + 1);
  const element: OoxmlElement = { type: 'element', name: xml.slice(open + 1, pos) };
  const attributes: Record<string, string> = {};
  let attributeCount = 0;
  for (;;) {
    const next = skipSpace(pos);
    if (xml[next] === '>' || xml.startsWith('/>', next)) {
      if (attributeCount) element.attributes = attributes;
      const selfClosing = xml[next] === '/';
      return { element, end: next + (selfClosing ? 2 : 1), selfClosing };
    }
    if (next >= xml.length) throw new Error(`Unclosed start tag <${element.name}>`);
    if (next === pos) throw new Error('No whitespace between attributes');
    const nameEnd = readName(next);
    const equals = skipSpace(nameEnd);
    if (xml[equals] !== '=') throw new Error('Attribute without value');
    const valueStart = skipSpace(equals + 1);
    const quote = xml[valueStart];
    if (quote !== '"' && quote !== "'") throw new Error('Unquoted attribute value');
    const valueEnd = expectIndex(xml, quote, valueStart + 1);
    const name = xml.slice(next, nameEnd);
    if (!Object.prototype.hasOwnProperty.call(attributes, name)) {
      attributes[name] = decodeEntities(xml.slice(valueStart + 1, valueEnd));
      attributeCount += 1;
    }
    pos = valueEnd + 1;
  }
}

export interface XmlParseResult {
  root: OoxmlElement | null;
  error?: string;
}

export function parseOoxml(input: Uint8Array | string | null | undefined): XmlParseResult {
  if (input == null) return { root: null };
  const text = bytesToString(input).trim();
  if (!text) return { root: null };
  try {
    return { root: readDocument(text) };
  } catch (err) {
    return { root: null, error: err instanceof Error ? err.message : String(err) };
  }
}

export function findChild(node: OoxmlElement | null | undefined, name: string): OoxmlElement | undefined {
  if (!node || !Array.isArray(node.elements)) return undefined;
  return node.elements.find((el) => el && el.name === name);
}

export function findChildren(node: OoxmlElement | null | undefined, name: string): OoxmlElement[] {
  if (!node || !Array.isArray(node.elements)) return [];
  return node.elements.filter((el) => el && el.name === name);
}

export function attr(node: OoxmlElement | null | undefined, name: string): string | undefined {
  const value = node?.attributes?.[name];
  return value == null ? undefined : String(value);
}

const ST_ON = new Set(['1', 'true', 'on']);
const ST_OFF = new Set(['0', 'false', 'off']);
export function parseOnOff(node: OoxmlElement | null | undefined): boolean | undefined {
  if (!node) return undefined;
  const raw = attr(node, 'w:val');
  if (raw == null) return true;
  const lower = raw.trim().toLowerCase();
  if (ST_ON.has(lower)) return true;
  if (ST_OFF.has(lower)) return false;
  return true;
}

export function parseNumberVal(node: OoxmlElement | null | undefined): number | undefined {
  const raw = attr(node, 'w:val');
  if (raw == null) return undefined;
  const num = Number(raw);
  return Number.isFinite(num) ? num : undefined;
}

export function parseStringVal(node: OoxmlElement | null | undefined): string | undefined {
  return attr(node, 'w:val');
}
