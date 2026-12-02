import {
  isConfigurableSemanticColorKey,
  type ParagraphAttrs,
  type Run,
  type TextRun,
  type TrackedChangeKind,
  type TrackedChangeMeta,
  type TrackedChangeSemanticColorKey,
  type TrackedChangesMode,
} from '@superdoc/contracts';
import type { TrackedChangesRenderConfig } from './types.js';

export const TRACK_CHANGE_BASE_CLASS: Record<TrackedChangeKind, string> = {
  insert: 'track-insert-dec',
  delete: 'track-delete-dec',
  format: 'track-format-dec',
};
const TRACK_CHANGE_OVERLAP_INSERT_DELETE_CLASS = 'track-overlap-insert-delete-dec';

const TRACK_CHANGE_BACKGROUND_ALPHA = 0x22;
const TRACK_CHANGE_BACKGROUND_FOCUSED_ALPHA = 0x44;

const expandHexColor = (hex: string): string | null => {
  const normalized = hex.replace('#', '');
  if (normalized.length === 3) {
    return normalized
      .split('')
      .map((char) => char + char)
      .join('');
  }
  if (normalized.length === 6 || normalized.length === 8) {
    return normalized.slice(0, 6);
  }
  return null;
};

const colorWithAlpha = (color: string, alpha: number): string | null => {
  const expanded = color.trim().startsWith('#') ? expandHexColor(color.trim()) : null;
  if (!expanded) return null;
  const alphaHex = Math.max(0, Math.min(255, alpha)).toString(16).padStart(2, '0');
  return `#${expanded}${alphaHex}`;
};

/**
 * Resolve the color used for the kind-level tracked-change CSS variable family.
 *
 * Plain insertion/deletion semantic colors are the default change-kind palette.
 * When an author color is present it remains the visible insert/delete/format
 * highlight color. Side/structural semantic categories (`move-from`,
 * `table-insertion`, `table-cell-insertion`, `cell-merge`, etc.) are explicit
 * semantic paint roles and keep semantic precedence.
 */
export const resolveTrackedChangeVisualColor = (layer: TrackedChangeMeta): string | undefined => {
  const key = layer.semanticColorKey;
  const semanticOwnsVisual = Boolean(key && key !== 'insertion' && key !== 'deletion');
  if (semanticOwnsVisual) return layer.semanticColor ?? layer.color;
  return layer.color ?? layer.semanticColor;
};

/**
 * Stamps the element-scoped CSS variable family for a single tracked-change
 * layer from its resolved visual color. `meta.color` remains the per-author
 * color and is still surfaced separately as `data-track-change-author-color`.
 * The painter reads only paint-ready metadata; color resolution (overrides /
 * resolver / fallback) happened upstream in layout-adapter. Focused backgrounds
 * are derived from the visual color with alpha and only when it is a hex string
 * `colorWithAlpha` can safely extend (named/non-hex visual colors still set
 * border/text but never fabricate a derived background).
 */
export const resolveTrackedChangeColorVariables = (layer: TrackedChangeMeta): Record<string, string> => {
  const styles: Record<string, string> = {};
  if (layer.semanticColorKey && !isConfigurableSemanticColorKey(layer.semanticColorKey)) return styles;
  const color = resolveTrackedChangeVisualColor(layer);
  if (!color) return styles;
  const background = colorWithAlpha(color, TRACK_CHANGE_BACKGROUND_ALPHA);
  const backgroundFocused = colorWithAlpha(color, TRACK_CHANGE_BACKGROUND_FOCUSED_ALPHA);
  const semanticColor = layer.semanticColor;
  const semanticBackground = semanticColor ? colorWithAlpha(semanticColor, TRACK_CHANGE_BACKGROUND_ALPHA) : null;
  const semanticBackgroundFocused = semanticColor
    ? colorWithAlpha(semanticColor, TRACK_CHANGE_BACKGROUND_FOCUSED_ALPHA)
    : null;
  const semanticOwnsVisual = Boolean(semanticColor && color === semanticColor);
  if (semanticColor) {
    styles['--sd-tracked-changes-semantic-color'] = semanticColor;
    if (semanticBackground) {
      styles['--sd-tracked-changes-semantic-background'] = semanticBackground;
    }
    if (semanticBackgroundFocused) {
      styles['--sd-tracked-changes-semantic-background-focused'] = semanticBackgroundFocused;
    }
  }
  switch (layer.kind) {
    case 'insert':
      styles['--sd-tracked-changes-insert-border'] = color;
      if (semanticOwnsVisual) {
        styles['--sd-tracked-changes-insert-text'] = color;
        if (background) {
          styles['--sd-tracked-changes-insert-background'] = background;
        }
      }
      if (backgroundFocused) {
        styles['--sd-tracked-changes-insert-background-focused'] = backgroundFocused;
      }
      break;
    case 'delete':
      styles['--sd-tracked-changes-delete-border'] = color;
      if (semanticOwnsVisual && background) {
        styles['--sd-tracked-changes-delete-background'] = background;
      }
      if (backgroundFocused) {
        styles['--sd-tracked-changes-delete-background-focused'] = backgroundFocused;
      }
      styles['--sd-tracked-changes-delete-text'] = color;
      break;
    case 'format':
      styles['--sd-tracked-changes-format-border'] = color;
      if (backgroundFocused) {
        styles['--sd-tracked-changes-format-background-focused'] = backgroundFocused;
      }
      break;
    default:
      break;
  }
  return styles;
};

export const applyTrackedChangeColorVariables = (elem: HTMLElement, layer: TrackedChangeMeta): void => {
  for (const [name, value] of Object.entries(resolveTrackedChangeColorVariables(layer)))
    elem.style.setProperty(name, value);
};

export const TRACK_CHANGE_MODIFIER_CLASS: Record<TrackedChangeKind, Record<TrackedChangesMode, string | undefined>> = {
  insert: {
    review: 'highlighted',
    original: 'hidden',
    final: 'normal',
    off: undefined,
  },
  delete: {
    review: 'highlighted',
    original: 'normal',
    final: 'hidden',
    off: undefined,
  },
  format: {
    review: 'highlighted',
    original: 'before',
    final: 'normal',
    off: undefined,
  },
};

const TRACK_CHANGE_SEMANTIC_CLASS: Partial<Record<TrackedChangeSemanticColorKey, string>> = {
  insertion: 'insertion',
  deletion: 'deletion',
  move: 'move',
  'move-from': 'move-from',
  'move-to': 'move-to',
  'table-insertion': 'table-insertion',
  'table-deletion': 'table-deletion',
  'table-row-insertion': 'table-row-insertion',
  'table-row-deletion': 'table-row-deletion',
  'table-cell-insertion': 'table-cell-insertion',
  'table-cell-deletion': 'table-cell-deletion',
  'table-split': 'table-split',
  'cell-merge': 'cell-merge',
  'cell-split': 'cell-split',
  'image-insertion': 'image-insertion',
  'image-deletion': 'image-deletion',
  'image-property-change': 'image-property-change',
};

const resolveSemanticTrackedChangeMetadata = (
  meta: TrackedChangeMeta,
): { classes: string[]; attributes: Record<string, string> } => {
  const classes: string[] = [];
  const attributes: Record<string, string> = {};
  const key = meta.semanticColorKey;
  if (key) {
    const semanticClass = TRACK_CHANGE_SEMANTIC_CLASS[key];
    if (semanticClass) {
      classes.push(semanticClass);
    }
    attributes['data-track-change-semantic-color-key'] = key;
  }
  if (meta.semanticColor) {
    attributes['data-track-change-semantic-color'] = meta.semanticColor;
  }
  if (meta.type) {
    attributes['data-track-change-type'] = meta.type;
  }
  if (meta.subtype) {
    attributes['data-track-change-subtype'] = meta.subtype;
  }
  if (meta.targetKind) {
    attributes['data-track-change-target-kind'] = meta.targetKind;
  }
  if (meta.semanticAnchorScope) {
    attributes['data-track-change-semantic-anchor-scope'] = meta.semanticAnchorScope;
  }
  return { classes, attributes };
};

export const applySemanticTrackedChangeMetadata = (elem: HTMLElement, meta: TrackedChangeMeta): void => {
  const facts = resolveSemanticTrackedChangeMetadata(meta);
  for (const name of facts.classes) elem.classList.add(name);
  for (const [name, value] of Object.entries(facts.attributes)) elem.setAttribute(name, value);
};

type InsertDeleteOverlap = {
  parentInsert: TrackedChangeMeta;
  childDelete: TrackedChangeMeta;
};

type TrackedChangeCarrier = Partial<Pick<TextRun, 'trackedChange' | 'trackedChanges'>>;
type TrackedChangeDecoratable = Run | TrackedChangeCarrier;

export const getTrackedChangeLayers = (carrier: TrackedChangeDecoratable): TrackedChangeMeta[] => {
  const trackedCarrier = carrier as TrackedChangeCarrier;
  if (Array.isArray(trackedCarrier.trackedChanges) && trackedCarrier.trackedChanges.length > 0) {
    return trackedCarrier.trackedChanges;
  }
  return trackedCarrier.trackedChange ? [trackedCarrier.trackedChange] : [];
};

const resolveInsertDeleteOverlap = (layers: TrackedChangeMeta[]): InsertDeleteOverlap | undefined => {
  for (const parentInsert of layers) {
    if (parentInsert.kind !== 'insert') {
      continue;
    }
    const childDelete = layers.find((layer) => layer.kind === 'delete' && layer.overlapParentId === parentInsert.id);
    if (childDelete) {
      return { parentInsert, childDelete };
    }
  }
  return undefined;
};

export const resolveTrackedChangesConfig = (block: { attrs?: unknown }): TrackedChangesRenderConfig => {
  const attrs = (block.attrs as ParagraphAttrs | undefined) ?? {};
  const mode = (attrs.trackedChangesMode as TrackedChangesMode | undefined) ?? 'review';
  const enabled = attrs.trackedChangesEnabled !== false;
  return { mode, enabled };
};

const TRACK_CHANGE_ROW_CELL_CLASS = 'track-row-cell-dec';

const TRACK_CHANGE_CELL_CLASS = 'track-cell-dec';

/**
 * Applies a structural row-level tracked change (inserted/deleted whole row) to
 * a single table cell element, reusing the exact same machinery as inline runs:
 * the shared {@link TrackedChangeMeta}, the `TRACK_CHANGE_BASE_CLASS`
 * (`track-insert-dec` / `track-delete-dec`), the `TRACK_CHANGE_MODIFIER_CLASS`
 * mode map (insert → review:highlighted / original:hidden / final:normal;
 * delete → review:highlighted / original:normal / final:hidden), and
 * `applyTrackedChangeColorVariables` for the tracked-change CSS variable family
 * (author colors own plain insert/delete highlights; semantic categories own
 * move/table/cell visuals).
 *
 * The painter renders a row as cells appended to a container (there is no
 * `<tr>` element), so the row's tracked-change visual is applied to each cell.
 * Boundary-safe: this lives in the painter and only reads paint-ready
 * `TrackedChangeMeta` from contracts.
 *
 * @param elem - The cell element to decorate.
 * @param meta - The row's resolved tracked-change metadata.
 * @param config - Tracked-changes mode/enabled (same source inline runs use).
 */
export const applyRowTrackedChangeToCell = (
  elem: HTMLElement,
  meta: TrackedChangeMeta,
  config: TrackedChangesRenderConfig,
): void => {
  if (!config.enabled || config.mode === 'off') {
    return;
  }
  if (meta.kind !== 'insert' && meta.kind !== 'delete') {
    return;
  }

  const baseClass = TRACK_CHANGE_BASE_CLASS[meta.kind];
  if (baseClass) {
    elem.classList.add(baseClass);
  }
  elem.classList.add(TRACK_CHANGE_ROW_CELL_CLASS);

  const modifier = TRACK_CHANGE_MODIFIER_CLASS[meta.kind]?.[config.mode];
  if (modifier) {
    elem.classList.add(modifier);
  }

  applyTrackedChangeColorVariables(elem, meta);

  elem.dataset.trackChangeId = meta.id;
  elem.dataset.trackChangeKind = meta.kind;
  elem.dataset.trackChangeStructural = 'row';
  if (meta.storyKey) {
    elem.dataset.storyKey = meta.storyKey;
  }
  if (meta.author) {
    elem.dataset.trackChangeAuthor = meta.author;
  }
  if (meta.authorEmail) {
    elem.dataset.trackChangeAuthorEmail = meta.authorEmail;
  }
  if (meta.color) {
    elem.dataset.trackChangeAuthorColor = meta.color;
  }
  if (meta.date) {
    elem.dataset.trackChangeDate = meta.date;
  }
  applySemanticTrackedChangeMetadata(elem, meta);
};

/**
 * Applies a cell-level structural tracked change (SD-3481
 * `TableCellAttrs.trackedChange`: cell insertion/deletion, merge, or split) to a
 * single table cell element. Mirrors {@link applyRowTrackedChangeToCell} but
 * carries its own marker class {@link TRACK_CHANGE_CELL_CLASS} so cell-level CSS
 * never affects inline spans or row-level decorations, and supports the
 * `format` kind (merge/split paint through the `--sd-tracked-changes-format-*`
 * family).
 *
 * Visual color uses {@link resolveTrackedChangeVisualColor} via
 * {@link applyTrackedChangeColorVariables}; semantic class/datasets come from
 * {@link applySemanticTrackedChangeMetadata}.
 *
 * Coexistence with a row-level tracked change: when this cell already carries a
 * row-level decoration (`track-row-cell-dec`), the row keeps ownership of the
 * shared single-value datasets and same-kind color variable family (row
 * precedence). Different-kind cell metadata still stamps its own independent
 * variable family (for example format vars for a cell merge inside an inserted
 * row), and the semantic datasets/classes are always added so neither
 * structural marker is dropped.
 *
 * @param elem - The cell element to decorate.
 * @param meta - The cell's resolved tracked-change metadata.
 * @param config - Tracked-changes mode/enabled (same source inline runs use).
 */
export const applyCellTrackedChangeToCell = (
  elem: HTMLElement,
  meta: TrackedChangeMeta,
  config: TrackedChangesRenderConfig,
): void => {
  if (!config.enabled || config.mode === 'off') {
    return;
  }

  const hasRowDecoration = elem.classList.contains(TRACK_CHANGE_ROW_CELL_CLASS);

  const baseClass = TRACK_CHANGE_BASE_CLASS[meta.kind];
  if (baseClass) {
    elem.classList.add(baseClass);
  }
  elem.classList.add(TRACK_CHANGE_CELL_CLASS);

  const modifier = TRACK_CHANGE_MODIFIER_CLASS[meta.kind]?.[config.mode];
  if (modifier) {
    elem.classList.add(modifier);
  }

  const rowOwnsSameColorFamily = hasRowDecoration && elem.dataset.trackChangeKind === meta.kind;

  if (!rowOwnsSameColorFamily) {
    applyTrackedChangeColorVariables(elem, meta);
  }
  applySemanticTrackedChangeMetadata(elem, meta);

  const existingStructural = elem.dataset.trackChangeStructural;
  elem.dataset.trackChangeStructural =
    existingStructural && existingStructural !== 'cell' ? `${existingStructural} cell` : 'cell';
  if (!elem.dataset.trackChangeId) {
    elem.dataset.trackChangeId = meta.id;
  }
  if (!elem.dataset.trackChangeKind) {
    elem.dataset.trackChangeKind = meta.kind;
  }
  if (!elem.dataset.storyKey && meta.storyKey) {
    elem.dataset.storyKey = meta.storyKey;
  }
  if (meta.author && !elem.dataset.trackChangeAuthor) {
    elem.dataset.trackChangeAuthor = meta.author;
  }
  if (meta.authorEmail && !elem.dataset.trackChangeAuthorEmail) {
    elem.dataset.trackChangeAuthorEmail = meta.authorEmail;
  }
  if (meta.color && !elem.dataset.trackChangeAuthorColor) {
    elem.dataset.trackChangeAuthorColor = meta.color;
  }
  if (meta.date && !elem.dataset.trackChangeDate) {
    elem.dataset.trackChangeDate = meta.date;
  }
};

export const resolveTrackedChangeDecorationFacts = (
  run: TrackedChangeDecoratable,
  config: TrackedChangesRenderConfig,
): { classes: string[]; style: Record<string, string>; attributes: Record<string, string> } => {
  const classes = new Set<string>();
  const style: Record<string, string> = {};
  const attributes: Record<string, string> = {};
  const facts = () => ({ classes: [...classes], style, attributes });
  if (!config.enabled || config.mode === 'off') {
    return facts();
  }

  const layers = getTrackedChangeLayers(run);
  if (layers.length === 0) {
    return facts();
  }
  const overlap = resolveInsertDeleteOverlap(layers);
  const trackedCarrier = run as TrackedChangeCarrier;
  const meta = overlap?.parentInsert ?? trackedCarrier.trackedChange ?? layers[0]!;

  layers.forEach((layer) => {
    const baseClass = TRACK_CHANGE_BASE_CLASS[layer.kind];
    if (baseClass) {
      classes.add(baseClass);
    }

    const modifier = TRACK_CHANGE_MODIFIER_CLASS[layer.kind]?.[config.mode];
    if (modifier) {
      classes.add(modifier);
    }

    Object.assign(style, resolveTrackedChangeColorVariables(layer));
  });

  if (overlap) {
    classes.add(TRACK_CHANGE_OVERLAP_INSERT_DELETE_CLASS);
    attributes['data-track-change-preferred-target-id'] = overlap.childDelete.id;
  }

  attributes['data-track-change-id'] = meta.id;
  attributes['data-track-change-kind'] = meta.kind;
  attributes['data-track-change-ids'] = layers.map((layer) => layer.id).join(',');
  attributes['data-track-change-kinds'] = layers.map((layer) => layer.kind).join(',');
  if (meta.storyKey) {
    attributes['data-story-key'] = meta.storyKey;
  }
  if (meta.author) {
    attributes['data-track-change-author'] = meta.author;
  }
  if (meta.authorEmail) {
    attributes['data-track-change-author-email'] = meta.authorEmail;
  }
  if (meta.authorImage) {
    attributes['data-track-change-author-image'] = meta.authorImage;
  }
  if (meta.color) {
    attributes['data-track-change-author-color'] = meta.color;
  }
  if (meta.date) {
    attributes['data-track-change-date'] = meta.date;
  }
  const semantic = resolveSemanticTrackedChangeMetadata(meta);
  semantic.classes.forEach((name) => classes.add(name));
  Object.assign(attributes, semantic.attributes);
  return facts();
};

export const applyTrackedChangeDecorations = (
  elem: HTMLElement,
  run: TrackedChangeDecoratable,
  config: TrackedChangesRenderConfig,
): void => {
  const facts = resolveTrackedChangeDecorationFacts(run, config);
  for (const name of facts.classes) elem.classList.add(name);
  for (const [name, value] of Object.entries(facts.style)) elem.style.setProperty(name, value);
  for (const [name, value] of Object.entries(facts.attributes)) elem.setAttribute(name, value);
};

const bandClass = 'superdoc-tracked-change-band';
const styleNames = (style: CSSStyleDeclaration): string[] =>
  Array.from({ length: style.length }, (_, index) => style.item(index));
const deletionColorNames = (style: CSSStyleDeclaration): string[] =>
  styleNames(style).filter((name) => name.startsWith('--sd-tracked-changes-delete-'));

const isNeutralBookmarkMarker = (element: HTMLElement): boolean =>
  element.tagName === 'SPAN' &&
  element.classList.contains('superdoc-text-run') &&
  element.hasAttribute('data-bookmark-marker') &&
  element.textContent === '\u200B' &&
  element.dataset.pmStart !== undefined &&
  element.dataset.pmStart === element.dataset.pmEnd &&
  (!element.style.position || element.style.position === 'static') &&
  !element.style.transform;

const deletionBandKey = (element: HTMLElement): string | undefined => {
  if (
    (element.tagName !== 'SPAN' && !(element.tagName === 'A' && element.classList.contains('superdoc-link'))) ||
    !element.classList.contains('superdoc-text-run') ||
    !element.classList.contains('track-delete-dec') ||
    !element.classList.contains('highlighted') ||
    element.dataset.trackChangeKind !== 'delete' ||
    !element.dataset.trackChangeId ||
    element.dataset.trackChangeKinds !== 'delete' ||
    (element.dataset.trackChangeSemanticColorKey && element.dataset.trackChangeSemanticColorKey !== 'deletion') ||
    (element.style.position && element.style.position !== 'static') ||
    (element.style.verticalAlign && element.style.verticalAlign !== 'baseline') ||
    element.style.transform ||
    !element.style.fontSize
  ) {
    return undefined;
  }
  const colors = deletionColorNames(element.style)
    .sort()
    .map((name) => [name, element.style.getPropertyValue(name)]);
  return JSON.stringify([element.dataset.trackChangeId, element.style.fontSize, colors]);
};

export const syncTrackedDeletionBand = (band: HTMLElement, config: Partial<TrackedChangesRenderConfig> = {}): void => {
  const leaves = (Array.from(band.children) as HTMLElement[]).filter((element) => !isNeutralBookmarkMarker(element));
  const first = leaves[0];
  const key = first && deletionBandKey(first);
  const highlighted = Boolean(
    config.enabled !== false &&
    (config.mode === undefined || config.mode === 'review') &&
    key &&
    leaves.every((leaf) => deletionBandKey(leaf) === key),
  );
  band.classList.toggle('superdoc-tracked-change-band-highlighted', highlighted);
  for (const name of deletionColorNames(band.style)) band.style.removeProperty(name);
  if (highlighted && first) {
    for (const name of deletionColorNames(first.style)) {
      band.style.setProperty(name, first.style.getPropertyValue(name));
    }
  }
};

export const groupTrackedDeletionBands = (line: HTMLElement): void => {
  let group: HTMLElement[] = [];
  let key: string | undefined;
  const flush = () => {
    const leaves = group.filter((element) => !isNeutralBookmarkMarker(element));
    if (leaves.length > 1 && new Set(leaves.map((element) => element.style.fontFamily)).size > 1) {
      const first = leaves[0]!;
      const band = line.ownerDocument.createElement('span');
      band.className = bandClass;
      band.style.fontFamily = first.style.fontFamily;
      band.style.fontSize = first.style.fontSize;
      line.insertBefore(band, first);
      band.append(...group);
      syncTrackedDeletionBand(band);
    }
    group = [];
  };
  for (const node of Array.from(line.childNodes)) {
    const element = node.nodeType === 1 ? (node as HTMLElement) : undefined;
    if (element && isNeutralBookmarkMarker(element)) {
      if (group.length) group.push(element);
      continue;
    }
    const nextKey = element ? deletionBandKey(element) : undefined;
    if (!nextKey || nextKey !== key) flush();
    key = nextKey;
    if (nextKey && element) group.push(element);
  }
  flush();
};
