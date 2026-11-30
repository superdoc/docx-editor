import type { TrackedChangeMeta } from '@superdoc/contracts';
import {
  TRACK_CHANGE_BASE_CLASS,
  TRACK_CHANGE_MODIFIER_CLASS,
  applySemanticTrackedChangeMetadata,
  applyTrackedChangeColorVariables,
} from '../runs/tracked-changes.js';
import type { TrackedChangesRenderConfig } from '../runs/types.js';

/**
 * Permissive view over both marker tracked-change shapes — the contracts
 * `MarkerTrackedChange` (resolved path) and the `@superdoc/common`
 * `MinimalMarkerTrackedChange` (legacy `wordLayout.marker` path). Both are
 * structurally assignable to this view, so neither paint path needs a cast.
 */
export interface MarkerTrackedChangeView {
  id: string;
  kind: 'insert' | 'delete' | 'format';
  groupedIds?: readonly string[];
  type?: string;
  subtype?: string;
  targetKind?: string;
  semanticColorKey?: string;
  semanticColor?: string;
  color?: string;
  author?: string;
  authorEmail?: string;
  date?: string;
  storyKey?: string;
}

/** Marker-specific marker class so CSS can target marker review chrome only. */
export const TRACK_CHANGE_MARKER_CLASS = 'track-list-marker-dec';

const toTrackedChangeMeta = (tc: MarkerTrackedChangeView): TrackedChangeMeta =>
  ({
    kind: tc.kind,
    id: tc.id,
    ...(tc.storyKey ? { storyKey: tc.storyKey } : {}),
    ...(tc.author ? { author: tc.author } : {}),
    ...(tc.authorEmail ? { authorEmail: tc.authorEmail } : {}),
    ...(tc.color ? { color: tc.color } : {}),
    ...(tc.semanticColor ? { semanticColor: tc.semanticColor } : {}),
    ...(tc.semanticColorKey ? { semanticColorKey: tc.semanticColorKey } : {}),
    ...(tc.type ? { type: tc.type } : {}),
    ...(tc.subtype ? { subtype: tc.subtype } : {}),
    ...(tc.targetKind ? { targetKind: tc.targetKind } : {}),
    ...(tc.date ? { date: tc.date } : {}),
  }) as TrackedChangeMeta;

/**
 * Stamp a marker glyph span with tracked-change review metadata + Word-like
 * styling. Shares the run vocabulary (`track-insert-dec` / `track-delete-dec` /
 * `track-format-dec`, the `--sd-tracked-changes-*` variable family, and the
 * semantic datasets) so marker and run review decorations stay consistent.
 *
 * @param markerEl - The `.superdoc-paragraph-marker` glyph span.
 * @param tc - The marker tracked-change metadata (resolved or legacy shape).
 */
export const applyMarkerTrackedChange = (
  markerEl: HTMLElement,
  tc: MarkerTrackedChangeView | undefined,
  config: TrackedChangesRenderConfig = { mode: 'review', enabled: true },
): void => {
  if (!tc) return;
  if (!config.enabled || config.mode === 'off') return;

  const meta = toTrackedChangeMeta(tc);

  const baseClass = TRACK_CHANGE_BASE_CLASS[tc.kind];
  if (baseClass) markerEl.classList.add(baseClass);
  markerEl.classList.add(TRACK_CHANGE_MARKER_CLASS);
  const modifier = TRACK_CHANGE_MODIFIER_CLASS[tc.kind]?.[config.mode];
  if (modifier) markerEl.classList.add(modifier);

  applyTrackedChangeColorVariables(markerEl, meta);
  applySemanticTrackedChangeMetadata(markerEl, meta);

  markerEl.dataset.trackChangeId = tc.id;
  markerEl.dataset.trackChangeKind = tc.kind;
  const ids = tc.groupedIds && tc.groupedIds.length > 0 ? tc.groupedIds : [tc.id];
  markerEl.dataset.trackChangeIds = ids.join(',');
  if (tc.storyKey) {
    markerEl.dataset.storyKey = tc.storyKey;
  }
  if (tc.author) markerEl.dataset.trackChangeAuthor = tc.author;
  if (tc.authorEmail) markerEl.dataset.trackChangeAuthorEmail = tc.authorEmail;
  if (tc.color) markerEl.dataset.trackChangeAuthorColor = tc.color;
  if (tc.date) markerEl.dataset.trackChangeDate = tc.date;
  markerEl.dataset.trackChangeMarker = 'list';

  if (modifier === 'highlighted') {
    markerEl.style.textDecorationColor = 'currentColor';
    markerEl.style.textDecorationLine = tc.kind === 'delete' ? 'line-through' : 'underline';
  }
};
