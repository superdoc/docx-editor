//@ts-check

/**
 * Elements removed with their content before parsed HTML is serialized again.
 * `noscript` parses differently with scripting on and off, so markup inside it
 * can change meaning when an inert parse is re-parsed in the live page. The
 * others embed or run content, or hold raw text with the same risk.
 */
const ACTIVE_ELEMENTS = [
  'script',
  'noscript',
  'noembed',
  'noframes',
  'template',
  'iframe',
  'frame',
  'frameset',
  'object',
  'embed',
  'math',
  'xmp',
  'plaintext',
  'textarea',
  'title',
].join(', ');

/**
 * Create a detached `<div>` owned by an inert document.
 *
 * Setting `innerHTML` on an element owned by the live page starts resource
 * loads, so `<img src=x onerror=...>` runs even while the element is detached.
 * An element owned by a document created with `createHTMLDocument` has no
 * browsing context: its markup is parsed but never loads or runs. ProseMirror
 * can parse the container directly.
 *
 * @param {Document} ownerDocument Document whose DOM implementation creates the inert document.
 * @returns {HTMLDivElement}
 */
export function createInertContainer(ownerDocument) {
  return ownerDocument.implementation.createHTMLDocument('').createElement('div');
}

/**
 * Remove scripting, embedded and raw-text elements and every `on*` attribute.
 *
 * Call this on an inert container before its markup is copied into the live
 * page through `innerHTML`.
 *
 * @param {Element} root
 */
export function removeActiveMarkup(root) {
  for (const element of nativeQueryAll(root, ACTIVE_ELEMENTS)) nativeCall(element, 'remove');
  for (const element of [root, ...nativeQueryAll(root, '*')]) {
    for (const attribute of [...nativeGet(element, 'attributes')]) {
      if (attribute.name.toLowerCase().startsWith('on')) nativeCall(element, 'removeAttribute', attribute.name);
    }
  }
}

/**
 * Find a DOM member on the node's prototype chain, skipping the node's own
 * properties. A `<form>` exposes its named controls as own properties that
 * shadow built-ins such as `querySelectorAll` or `attributes`. Starting at
 * the prototype also works for nodes from another realm, including headless
 * sessions with an injected document and no global `Element`.
 *
 * @param {object} node
 * @param {string} name
 * @returns {PropertyDescriptor}
 */
function nativeMember(node, name) {
  for (let proto = Object.getPrototypeOf(node); proto; proto = Object.getPrototypeOf(proto)) {
    const descriptor = Object.getOwnPropertyDescriptor(proto, name);
    if (descriptor) return descriptor;
  }
  throw new TypeError(`No DOM member ${name}`);
}

/**
 * @param {object} node
 * @param {string} name
 * @returns {any}
 */
function nativeGet(node, name) {
  const { get } = nativeMember(node, name);
  if (!get) throw new TypeError(`DOM member ${name} is not a getter`);
  return get.call(node);
}

/**
 * @param {object} node
 * @param {string} name
 * @param {...unknown} args
 * @returns {any}
 */
function nativeCall(node, name, ...args) {
  const { value } = nativeMember(node, name);
  if (typeof value !== 'function') throw new TypeError(`DOM member ${name} is not a method`);
  return value.apply(node, args);
}

/**
 * @param {Element} root
 * @param {string} selector
 * @returns {Element[]}
 */
function nativeQueryAll(root, selector) {
  return [...nativeCall(root, 'querySelectorAll', selector)];
}
