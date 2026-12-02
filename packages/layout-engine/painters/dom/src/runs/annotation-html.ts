import { isValidImageDataUrl, sanitizeHref } from '@superdoc/url-validation';

const HTML_NAMESPACE = 'http://www.w3.org/1999/xhtml';

const ELEMENTS_DROPPED_WITH_CONTENT: ReadonlySet<string> = new Set([
  'script',
  'style',
  'template',
  'iframe',
  'frame',
  'frameset',
  'object',
  'embed',
  'applet',
  'svg',
  'math',
  'noscript',
  'noembed',
  'noframes',
  'base',
  'link',
  'meta',
  'title',
  'form',
  'input',
  'button',
  'textarea',
  'select',
  'xmp',
  'plaintext',
]);

const ATTRIBUTES_ALWAYS_REMOVED: ReadonlySet<string> = new Set([
  'srcdoc',
  'srcset',
  'action',
  'formaction',
  'background',
  'poster',
  'ping',
  'lowsrc',
  'dynsrc',
]);

/** Rich-text elements kept in annotation content. Any other element is unwrapped and its children kept. */
const ALLOWED_ELEMENTS: ReadonlySet<string> = new Set([
  'p',
  'br',
  'span',
  'div',
  'b',
  'strong',
  'i',
  'em',
  'u',
  's',
  'strike',
  'del',
  'ins',
  'sub',
  'sup',
  'small',
  'mark',
  'code',
  'pre',
  'blockquote',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'ul',
  'ol',
  'li',
  'table',
  'caption',
  'colgroup',
  'col',
  'thead',
  'tbody',
  'tfoot',
  'tr',
  'td',
  'th',
  'a',
  'img',
  'hr',
  'font',
  'label',
  'abbr',
  'cite',
  'q',
]);

const UNSAFE_STYLE_VALUE = /url\s*\(|expression\s*\(|image-set\s*\(|javascript:/i;

/** True for a relative reference such as `logo.png`, `/a/b`, `?q` or `#x`: no scheme, so it cannot run script. */
function isSchemeLess(value: string): boolean {
  // `//host` and `/\host` are network references, not relative paths.
  if (/^[/\\]{2}/.test(value)) return false;
  const firstDelimiter = value.search(/[/?#]/);
  const colon = value.indexOf(':');
  return colon === -1 || (firstDelimiter !== -1 && firstDelimiter < colon);
}

function safeLink(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed || /[\u0000-\u001f\u007f]/.test(trimmed)) return null;
  if (isSchemeLess(trimmed)) return trimmed;
  return sanitizeHref(trimmed)?.href ?? null;
}

function safeImageSource(value: string): string | null {
  const trimmed = value.trim();
  if (isValidImageDataUrl(trimmed)) return trimmed;
  const link = safeLink(trimmed);
  return link && (isSchemeLess(link) || /^https?:/i.test(link)) ? link : null;
}

function cleanAttributes(element: Element): void {
  const remove = (name: string) => nativeCall(element, 'removeAttribute', name);
  for (const attribute of Array.from(nativeGet<NamedNodeMap>(element, 'attributes'))) {
    const name = attribute.name.toLowerCase();
    if (name.startsWith('on') || name === 'is' || ATTRIBUTES_ALWAYS_REMOVED.has(name)) {
      remove(attribute.name);
      continue;
    }
    if (name === 'style' && UNSAFE_STYLE_VALUE.test(attribute.value)) {
      remove(attribute.name);
      continue;
    }
    if (name === 'href' || name === 'xlink:href' || name === 'src') {
      const safe = name === 'src' ? safeImageSource(attribute.value) : safeLink(attribute.value);
      if (safe === null) remove(attribute.name);
      else element.setAttribute(attribute.name, safe);
    }
  }
  if (element.localName === 'a' && element.hasAttribute('href')) {
    element.setAttribute('rel', 'noopener noreferrer');
  }
}

function cleanChildren(parent: ParentNode): void {
  for (const child of Array.from(parent.childNodes)) {
    if (child.nodeType === 3) continue;
    if (child.nodeType !== 1) {
      child.remove();
      continue;
    }
    let element = child as Element;
    if (element.namespaceURI !== HTML_NAMESPACE || ELEMENTS_DROPPED_WITH_CONTENT.has(element.localName)) {
      element.remove();
      continue;
    }
    cleanChildren(element);
    if (!ALLOWED_ELEMENTS.has(element.localName)) {
      element.replaceWith(...Array.from(element.childNodes));
      continue;
    }
    if (element.hasAttribute('is')) element = withoutIsValue(element);
    cleanAttributes(element);
  }
}

/**
 * Replace an element parsed with an `is` attribute by a plain copy.
 *
 * The parser records `is` as the element's custom element name, and cloning or
 * importing the element keeps that name even after the attribute is removed,
 * so a host page that defines it would upgrade the imported element.
 */
function withoutIsValue(element: Element): Element {
  const copy = element.ownerDocument.createElement(element.localName);
  for (const attribute of Array.from(element.attributes)) {
    if (attribute.name !== 'is') copy.setAttribute(attribute.name, attribute.value);
  }
  copy.append(...Array.from(element.childNodes));
  element.replaceWith(copy);
  return copy;
}

/**
 * Build the content of an HTML field annotation without running anything in it.
 *
 * `rawHtml` is a node attribute, so it can come from the document, a paste, or
 * a collaborator. It is parsed in an inert document, scripting and embedded
 * content are removed along with event handlers and unsafe URLs, and the result
 * is imported into `doc`.
 */
export function sanitizeAnnotationHtml(rawHtml: string, doc: Document): DocumentFragment {
  const fragment = doc.createDocumentFragment();
  try {
    const inert = doc.implementation.createHTMLDocument('');
    const body = nativeGet<HTMLElement | null>(inert, 'body');
    if (!body) return fragment;
    body.innerHTML = rawHtml;
    removeForms(body);
    cleanChildren(body);
    if (!containsOnlySafeMarkup(body)) return fragment;
    for (const child of Array.from(body.childNodes)) fragment.appendChild(doc.importNode(child, true));
  } catch {
    return doc.createDocumentFragment();
  }
  return fragment;
}

/**
 * Find a DOM member on the node's prototype chain, skipping the node's own
 * properties. A `<form>` exposes its named controls, and a document its named
 * forms, as own properties that shadow built-ins such as `childNodes` or
 * `body`. Starting at the prototype also works for nodes from another realm,
 * where the global `Element` and `Document` may differ or not exist.
 */
function nativeMember(node: object, name: string): PropertyDescriptor {
  for (let proto = Object.getPrototypeOf(node); proto; proto = Object.getPrototypeOf(proto)) {
    const descriptor = Object.getOwnPropertyDescriptor(proto, name);
    if (descriptor) return descriptor;
  }
  throw new TypeError(`No DOM member ${name}`);
}

function nativeGet<T>(node: object, name: string): T {
  const { get } = nativeMember(node, name);
  if (!get) throw new TypeError(`DOM member ${name} is not a getter`);
  return get.call(node) as T;
}

function nativeCall<T>(node: object, name: string, ...args: unknown[]): T {
  const { value } = nativeMember(node, name);
  if (typeof value !== 'function') throw new TypeError(`DOM member ${name} is not a method`);
  return value.apply(node, args) as T;
}

function nativeQueryAll(root: Element, selector: string): Element[] {
  return Array.from(nativeCall<NodeListOf<Element>>(root, 'querySelectorAll', selector));
}

/**
 * A `<form>` exposes its named controls as properties that shadow DOM
 * built-ins (`<input name=childNodes>` changes `form.childNodes`), which can
 * hide children from the walk. Remove forms first through calls a form cannot shadow.
 */
function removeForms(root: Element): void {
  for (const form of nativeQueryAll(root, 'form')) nativeCall(form, 'remove');
}

/** Confirm the walk left only allowlisted HTML elements and no handler, `is`, or always-removed attribute. */
function containsOnlySafeMarkup(root: Element): boolean {
  for (const element of nativeQueryAll(root, '*')) {
    if (element.namespaceURI !== HTML_NAMESPACE || !ALLOWED_ELEMENTS.has(element.localName)) return false;
    for (const attribute of Array.from(nativeGet<NamedNodeMap>(element, 'attributes'))) {
      const name = attribute.name.toLowerCase();
      if (name.startsWith('on') || name === 'is' || ATTRIBUTES_ALWAYS_REMOVED.has(name)) return false;
    }
  }
  return true;
}
