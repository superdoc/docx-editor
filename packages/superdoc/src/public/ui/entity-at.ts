import { isPlainObject } from '../../helpers/object-guards.js';
import type { ViewportEntityHit } from './types.js';

interface CollectedEntityHit extends ViewportEntityHit {
  storyKey?: string;
}

function readDecorationProviders(node: { getAttribute(name: string): string | null }): string[] {
  const encoded = node.getAttribute('data-superdoc-extension-decorations');
  if (encoded) {
    try {
      const parsed = JSON.parse(encoded) as unknown;
      if (Array.isArray(parsed)) return parsed.filter((id): id is string => typeof id === 'string');
    } catch {
      return [];
    }
  }
  const single = node.getAttribute('data-superdoc-extension-decoration');
  return single ? [single] : [];
}

export function collectDecorationProvidersFromChain(start: Element | null, stopAt: Element): string[] {
  const providers = new Set<string>();
  for (let element = start; element; element = element.parentElement) {
    for (const provider of readDecorationProviders(element)) providers.add(provider);
    if (element === stopAt) break;
  }
  return [...providers];
}

function readContentControlAncestry(value: string | null): Array<{ id: string; tag: string | null }> {
  if (!value) return [];
  try {
    const controls: unknown = JSON.parse(value);
    if (!Array.isArray(controls)) return [];
    return controls.flatMap((control) =>
      isPlainObject(control) && typeof control.id === 'string' && control.id && control.type !== 'docPartObj'
        ? [{ id: control.id, tag: typeof control.tag === 'string' ? control.tag : null }]
        : [],
    );
  } catch {
    return [];
  }
}

function parseCommaSeparatedIds(value: string): string[] {
  return value
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean);
}

function getTrackChangeIds(node: { getAttribute(name: string): string | null }): string[] {
  const out: string[] = [];
  const add = (id: string | null): void => {
    if (id && !out.includes(id)) out.push(id);
  };
  add(node.getAttribute('data-track-change-preferred-target-id'));
  const list = node.getAttribute('data-track-change-ids');
  if (list) for (const id of parseCommaSeparatedIds(list)) add(id);
  add(node.getAttribute('data-track-change-id'));
  return out;
}

export function collectEntityHitsFromChain(start: Element | null, stopAt?: Element | null): CollectedEntityHit[] {
  if (!start || typeof (start as { getAttribute?: unknown }).getAttribute !== 'function') {
    return [];
  }

  const hits: CollectedEntityHit[] = [];
  const seen = new Set<string>();
  let pendingStory: CollectedEntityHit[] = [];
  let nearestStoryKey: string | null = null;
  let nearestLayoutStory: string | null = null;
  const addContentControl = (id: string, scope: string | null, tag: string | null): void => {
    const key = `contentControl:${id}`;
    if (seen.has(key)) return;
    seen.add(key);
    const hit: CollectedEntityHit = { type: 'contentControl', id };
    if (nearestStoryKey) hit.storyKey = nearestStoryKey;
    if (nearestLayoutStory) hit.story = nearestLayoutStory;
    else pendingStory.push(hit);
    if (scope === 'block' || scope === 'inline') hit.scope = scope;
    if (tag) hit.tag = tag;
    hits.push(hit);
  };
  let el: Element | null = start;
  while (el) {
    const node = el as { getAttribute(name: string): string | null };
    nearestStoryKey ??= node.getAttribute('data-story-key');
    const trackChangeIds = getTrackChangeIds(node);
    const storyKey = trackChangeIds.length > 0 ? node.getAttribute('data-story-key') : null;
    for (const trackChangeId of trackChangeIds) {
      const key = `trackedChange:${trackChangeId}`;
      if (!seen.has(key)) {
        seen.add(key);
        const hit: CollectedEntityHit = { type: 'trackedChange', id: trackChangeId };
        if (storyKey) hit.storyKey = storyKey;
        hits.push(hit);
        pendingStory.push(hit);
      }
    }
    const layoutStory = node.getAttribute('data-layout-story');
    nearestLayoutStory ??= layoutStory;
    if (layoutStory && pendingStory.length > 0) {
      for (const hit of pendingStory) hit.story = layoutStory;
      pendingStory = [];
    }
    for (const decorationProvider of readDecorationProviders(node)) {
      const key = `decoration:${decorationProvider}`;
      if (!seen.has(key)) {
        seen.add(key);
        hits.push({ type: 'decoration', id: decorationProvider });
      }
    }
    const citationId = node.getAttribute('data-citation-id');
    if (citationId) {
      const key = `citation:${citationId}`;
      if (!seen.has(key)) {
        seen.add(key);
        hits.push({ type: 'citation', id: citationId });
      }
    }
    const commentIds = node.getAttribute('data-comment-ids');
    if (commentIds) {
      for (const id of parseCommaSeparatedIds(commentIds)) {
        const key = `comment:${id}`;
        if (!seen.has(key)) {
          seen.add(key);
          hits.push({ type: 'comment', id });
        }
      }
    }
    for (const control of readContentControlAncestry(node.getAttribute('data-sdt-ancestry'))) {
      addContentControl(control.id, 'block', control.tag);
    }
    const sdtType = node.getAttribute('data-sdt-type');
    const sdtId = node.getAttribute('data-sdt-id');
    if (sdtId && sdtType === 'structuredContent') {
      addContentControl(sdtId, node.getAttribute('data-sdt-scope'), node.getAttribute('data-sdt-tag'));
    }
    if (stopAt && el === stopAt) break;
    el = el.parentElement;
  }
  return hits;
}
