import type { SuperDocRestoredTrackedChange, SuperDocTrackedChangesRestoredPayload } from '../core/types/index.js';
import { isPlainObject } from './object-guards.js';

type StoryLocator = SuperDocRestoredTrackedChange['story'];

const BODY: StoryLocator = { kind: 'story', storyType: 'body' };

function isStoryLocator(value: unknown): value is StoryLocator {
  return isPlainObject(value) && value.kind === 'story' && typeof value.storyType === 'string';
}

export function toV2TrackedChangesRestoredEvent(
  documentId: string | null | undefined,
  event: unknown,
): SuperDocTrackedChangesRestoredPayload | null {
  if (!isPlainObject(event) || event.type !== 'mutation:committed' || event.origin !== 'history') return null;
  if (event.dryRun === true || (event.direction !== 'undo' && event.direction !== 'redo')) return null;
  const result = isPlainObject(event.result) ? event.result : null;
  if (!result || result.noop === true || !Array.isArray(result.inserted)) return null;

  const changes: SuperDocRestoredTrackedChange[] = [];
  for (const entry of result.inserted) {
    if (!isPlainObject(entry) || entry.kind !== 'entity' || entry.entityType !== 'trackedChange') continue;
    if (typeof entry.entityId !== 'string' || !entry.entityId) continue;
    changes.push({
      id: entry.entityId,
      story: isStoryLocator(entry.story) ? entry.story : BODY,
    });
  }
  if (!changes.length) return null;

  return {
    documentId: typeof documentId === 'string' ? documentId : null,
    cause: event.direction,
    changes,
  };
}
