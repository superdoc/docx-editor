// @ts-check
import { isBrowserRuntime } from '../../../utils/isBrowserRuntime.js';

const DATA_URI_PATTERN = /^\s*data:/i;
const PACKAGE_MEDIA_PREFIX = 'word/media/';
const URL_SCHEME_PATTERN = /^([a-z][a-z0-9+.-]{0,31}):/i;

/**
 * Whether an image source from imported HTML or Markdown is kept.
 *
 * Data URIs and paths to media already in the DOCX package are always kept,
 * because they are used without a request. Every other source (http, https,
 * file, blob, relative or protocol-relative URLs) would be fetched to embed the
 * image, so it is kept only in a real browser page.
 *
 * @param {string} src
 * @param {boolean} [inBrowser] - Whether the code runs in a real browser page.
 * @returns {boolean}
 */
export const canImportImageSource = (src, inBrowser = isBrowserRuntime()) => {
  if (inBrowser) return true;
  const trimmed = src.trim();
  return DATA_URI_PATTERN.test(trimmed) || trimmed.startsWith(PACKAGE_MEDIA_PREFIX);
};

/**
 * Writes the `data:` scheme of an imported image source in lowercase, as image
 * registration and DOCX export expect. Other sources are returned unchanged.
 *
 * @template {string | null} T
 * @param {T} src
 * @returns {T}
 */
export const normalizeImportedImageSource = (src) =>
  typeof src === 'string' && DATA_URI_PATTERN.test(src)
    ? /** @type {T} */ (src.replace(DATA_URI_PATTERN, 'data:'))
    : src;

/**
 * Names the kind of an image source without its contents, which can hold
 * signed query parameters, credentials, or a long payload.
 *
 * @param {string} src
 * @returns {string}
 */
const describeImageSource = (src) => {
  const trimmed = src.trim();
  const scheme = URL_SCHEME_PATTERN.exec(trimmed)?.[1];
  if (scheme) return `a URL with the ${scheme.toLowerCase()}: scheme`;
  if (trimmed.startsWith('//')) return 'a protocol-relative URL';
  return 'a relative URL';
};

/**
 * Reason given for an image dropped by {@link canImportImageSource}, shared by
 * the HTML import warning and the Markdown diagnostic. It omits the source.
 *
 * @param {string} src
 * @returns {string}
 */
export const skippedImageSourceReason = (src) =>
  `Skipped an image whose source is ${describeImageSource(src)}: outside the browser, only images embedded as data URIs are imported.`;
