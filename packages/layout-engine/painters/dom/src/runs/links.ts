import type { FlowRunLink } from '@superdoc/contracts';
import { encodeTooltip, sanitizeHref } from '@superdoc/url-validation';
import type { LinkRenderData, RunRenderContext } from './types.js';

const LINK_DATASET_KEYS = {
  blocked: 'linkBlocked',
  docLocation: 'linkDocLocation',
  history: 'linkHistory',
  rId: 'linkRid',
  truncated: 'linkTooltipTruncated',
} as const;

const MAX_HREF_LENGTH = 2048;
const SAFE_ANCHOR_PATTERN = /^[A-Za-z0-9._=-]+$/;
const SAFE_WORD_BOOKMARK_ANCHOR_PATTERN = /^[A-Za-z0-9._=\-[\]]+$/;
const VALID_BOOKMARK_ANCHOR_PATTERN = /^[\p{L}_][\p{L}\p{Mn}\p{Mc}\p{Nd}_]*$/u;
const AMBIGUOUS_LINK_PATTERNS = /^(click here|read more|more|link|here|this|download|view)$/i;
const INVALID_TARGET_CHARS = /[\u0000-\u001F\u007F]/;

/**
 * Hyperlink rendering metrics for observability.
 * Tracks sanitization, blocking, and security-related events.
 */
export const linkMetrics = {
  sanitized: 0,
  blocked: 0,
  invalidProtocol: 0,
  homographWarnings: 0,

  reset() {
    this.sanitized = 0;
    this.blocked = 0;
    this.invalidProtocol = 0;
    this.homographWarnings = 0;
  },

  getMetrics() {
    return {
      'hyperlink.sanitized.count': this.sanitized,
      'hyperlink.blocked.count': this.blocked,
      'hyperlink.invalid_protocol.count': this.invalidProtocol,
      'hyperlink.homograph_warnings.count': this.homographWarnings,
    };
  },
};

/**
 * Sanitize a URL to prevent XSS attacks.
 * Only allows http, https, mailto, tel, and internal anchors.
 *
 * @param href - The URL to sanitize
 * @returns Sanitized URL or null if blocked
 */
export function sanitizeUrl(href: string): string | null {
  if (typeof href !== 'string') return null;
  const sanitized = sanitizeHref(href);
  return sanitized?.href ?? null;
}

const normalizeAnchor = (value: string | null | undefined): string | null => {
  if (typeof value !== 'string' || !value) return null;

  const legacyValue = value.trim();
  const legacyAnchor = legacyValue.startsWith('#') ? legacyValue.slice(1) : legacyValue;
  if (SAFE_ANCHOR_PATTERN.test(legacyAnchor)) return `#${legacyAnchor}`;
  if (SAFE_WORD_BOOKMARK_ANCHOR_PATTERN.test(legacyAnchor)) {
    const encoded = encodeFragment(legacyAnchor);
    return encoded ? `#${encoded}` : null;
  }

  const anchor = value.startsWith('#') ? value.slice(1) : value;
  if (anchor.length <= 40 && VALID_BOOKMARK_ANCHOR_PATTERN.test(anchor)) {
    const encoded = encodeFragment(anchor);
    return encoded ? `#${encoded}` : null;
  }

  return null;
};

const isValidSafeFragment = (fragment: string): boolean => {
  return SAFE_ANCHOR_PATTERN.test(fragment);
};

const encodeFragment = (fragment: string): string | null => {
  try {
    return encodeURIComponent(fragment);
  } catch {
    return null;
  }
};

const appendDocLocation = (href: string | null, docLocation?: string | null): string | null => {
  if (!docLocation?.trim()) return href;

  const fragment = docLocation.trim();
  if (href?.includes('#')) return href;

  const encoded = isValidSafeFragment(fragment) ? fragment : encodeFragment(fragment);

  if (!encoded) return href;
  return href ? `${href}#${encoded}` : `#${encoded}`;
};

const buildLinkDataset = (link: FlowRunLink): Record<string, string> => {
  const dataset: Record<string, string> = {};
  if (link.version === 2) {
    if (link.rId) dataset[LINK_DATASET_KEYS.rId] = link.rId;
    if (link.docLocation) dataset[LINK_DATASET_KEYS.docLocation] = link.docLocation;
    if (typeof link.history === 'boolean') dataset[LINK_DATASET_KEYS.history] = String(link.history);
  }
  return dataset;
};

const resolveLinkTarget = (
  link: FlowRunLink,
  sanitized?: ReturnType<typeof sanitizeHref> | null,
): string | undefined => {
  if (typeof link.target === 'string') {
    const target = link.target.trim();
    if (target && !INVALID_TARGET_CHARS.test(target)) return target;
  }
  if (sanitized && (sanitized.protocol === 'http' || sanitized.protocol === 'https')) {
    return '_blank';
  }
  return undefined;
};

const resolveLinkRel = (link: FlowRunLink, target?: string): string | undefined => {
  const relValues = new Set<string>();
  if (typeof link.rel === 'string' && link.rel.trim()) {
    link.rel
      .trim()
      .split(/\s+/)
      .forEach((value) => {
        if (value) relValues.add(value);
      });
  }
  if (target === '_blank') {
    relValues.add('noopener');
    relValues.add('noreferrer');
  }
  if (relValues.size === 0) {
    return undefined;
  }
  return Array.from(relValues).join(' ');
};

/**
 * Apply data-* attributes to an HTML element from a dataset object.
 * Safely assigns dataset properties while filtering out null/undefined values.
 *
 * @param element - Target HTML element to receive data attributes
 * @param dataset - Object mapping data attribute keys to string values
 */
export const applyLinkDataset = (element: HTMLElement, dataset?: Record<string, string>): void => {
  if (!dataset) return;
  Object.entries(dataset).forEach(([key, value]) => {
    if (value != null) {
      element.dataset[key] = value;
    }
  });
};

export const buildLinkRenderData = (link: FlowRunLink): LinkRenderData | null => {
  const dataset = buildLinkDataset(link);
  const sanitized = typeof link.href === 'string' ? sanitizeHref(link.href) : null;
  const anchorHref = normalizeAnchor(link.anchor ?? link.name ?? '');
  let href: string | null = sanitized?.href ?? anchorHref;
  if (link.version === 2) {
    href = appendDocLocation(href, link.docLocation ?? null);
  }

  if (sanitized) {
    linkMetrics.sanitized++;

    if (sanitized.href && typeof link.href === 'string') {
      const hostStartIndex = link.href.indexOf('://') + 3;
      let hostEndIndex = link.href.indexOf('/', hostStartIndex);
      if (hostEndIndex === -1) {
        hostEndIndex = link.href.indexOf('?', hostStartIndex);
      }
      if (hostEndIndex === -1) {
        hostEndIndex = link.href.indexOf('#', hostStartIndex);
      }
      if (hostEndIndex === -1) {
        hostEndIndex = link.href.length;
      }
      const rawHostname = link.href.slice(hostStartIndex, hostEndIndex);
      if (rawHostname && /[^\x00-\x7F]/.test(rawHostname)) {
        linkMetrics.homographWarnings++;
      }
    }
  }

  if (sanitized && sanitized.href.length > MAX_HREF_LENGTH) {
    console.warn(`[DomPainter] Rejecting URL exceeding ${MAX_HREF_LENGTH} characters`);
    linkMetrics.blocked++;
    return { blocked: true, dataset: { [LINK_DATASET_KEYS.blocked]: 'true' } };
  }

  if (!href) {
    if (typeof link.href === 'string' && link.href.trim()) {
      dataset[LINK_DATASET_KEYS.blocked] = 'true';
      console.warn(`[DomPainter] Blocked potentially unsafe URL: ${link.href.slice(0, 50)}`);
      linkMetrics.blocked++;
      if (!sanitized) {
        linkMetrics.invalidProtocol++;
      }
      return { blocked: true, dataset };
    }
    const hadAnchor = (link.anchor ?? link.name ?? null) != null;
    if (Object.keys(dataset).length > 0 || hadAnchor) {
      dataset[LINK_DATASET_KEYS.blocked] = 'true';
      linkMetrics.blocked++;
      return { blocked: true, dataset };
    }
    return null;
  }

  const target = resolveLinkTarget(link, sanitized);
  const rel = resolveLinkRel(link, target);
  const tooltipSource = link.version === 2 ? (link.tooltip ?? link.title) : link.title;
  const tooltipResult = tooltipSource ? encodeTooltip(tooltipSource) : null;
  const tooltip = tooltipResult?.text ?? null;

  if (tooltipResult?.wasTruncated) {
    dataset[LINK_DATASET_KEYS.truncated] = 'true';
  }

  return {
    href,
    target,
    rel,
    tooltip,
    dataset: Object.keys(dataset).length > 0 ? dataset : undefined,
    blocked: false,
  };
};

/**
 * Apply tooltip accessibility using aria-describedby for better screen reader support.
 * Creates a visually-hidden element containing the tooltip text and links it to the anchor.
 *
 * @param elem - The anchor element to enhance
 * @param tooltip - The tooltip text to make accessible
 * @returns The unique ID generated for this link
 */
export const applyTooltipAccessibility = (
  elem: HTMLAnchorElement,
  tooltip: string | null,
  context: RunRenderContext,
): string => {
  const linkId = context.getNextLinkId();
  elem.id = linkId;

  if (!tooltip) return linkId;

  elem.setAttribute('title', tooltip);

  const descId = `link-desc-${linkId}`;
  const descElem = context.doc.createElement('span');
  descElem.id = descId;
  descElem.className = 'superdoc-sr-only';
  descElem.textContent = tooltip;

  if (elem.parentElement) {
    elem.parentElement.appendChild(descElem);
    elem.setAttribute('aria-describedby', descId);
  } else {
    console.warn('[DomPainter] Unable to add aria-describedby for tooltip (element not in DOM)');
  }

  return linkId;
};

/**
 * Enhance accessibility of a link element with ARIA labels and attributes.
 * Adds descriptive ARIA labels for ambiguous text and target=_blank links (WCAG 2.4.4).
 *
 * @param elem - The anchor element to enhance
 * @param linkData - Link metadata including href and target
 * @param textContent - The visible link text to analyze for ambiguity
 */
export const enhanceAccessibility = (elem: HTMLAnchorElement, linkData: LinkRenderData, textContent: string): void => {
  if (!linkData.href) return;

  const trimmedText = textContent.trim().toLowerCase();

  if (AMBIGUOUS_LINK_PATTERNS.test(trimmedText)) {
    try {
      const url = new URL(linkData.href);
      const hostname = url.hostname.replace(/^www\./, '');

      const ariaLabel = `${textContent.trim()} - ${hostname}`;
      elem.setAttribute('aria-label', ariaLabel);
      return;
    } catch {
      elem.setAttribute('aria-label', `${textContent.trim()} - external link`);
      return;
    }
  }

  if (linkData.target === '_blank' && !elem.getAttribute('aria-label')) {
    elem.setAttribute('aria-label', `${textContent.trim()} (opens in new tab)`);
  }
};

/**
 * Apply link attributes to an anchor element.
 */
export const applyLinkAttributes = (elem: HTMLAnchorElement, linkData: LinkRenderData): void => {
  if (!linkData.href) return;
  elem.href = linkData.href;
  elem.classList.add('superdoc-link');

  if (linkData.target) {
    elem.target = linkData.target;
  } else {
    elem.removeAttribute('target');
  }
  if (linkData.rel) {
    elem.rel = linkData.rel;
  } else {
    elem.removeAttribute('rel');
  }
  if (linkData.tooltip) {
    elem.title = linkData.tooltip;
  } else {
    elem.removeAttribute('title');
  }

  elem.setAttribute('role', 'link');

  elem.setAttribute('tabindex', '0');
};
