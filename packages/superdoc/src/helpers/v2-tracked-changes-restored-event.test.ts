import { describe, expect, it } from 'vite-plus/test';

import { toV2TrackedChangesRestoredEvent } from './v2-tracked-changes-restored-event.js';

const tracked = (entityId: string, story?: Record<string, unknown>) => ({
  kind: 'entity',
  entityType: 'trackedChange',
  entityId,
  ...(story ? { story } : {}),
});
const history = (direction: string, result: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({
  type: 'mutation:committed',
  origin: 'history',
  direction,
  result: { noop: false, ...result },
  ...extra,
});
const footnote = { kind: 'story', storyType: 'footnote', noteId: '2' };

describe('toV2TrackedChangesRestoredEvent', () => {
  it('maps the tracked changes an undo inserted, with the body story by default', () => {
    expect(
      toV2TrackedChangesRestoredEvent(
        'document-123',
        history('undo', {
          inserted: [tracked('tc-1'), { kind: 'entity', entityType: 'comment', entityId: 'c-1' }, tracked('tc-2', footnote)],
          removed: [tracked('tc-3')],
        }),
      ),
    ).toEqual({
      documentId: 'document-123',
      cause: 'undo',
      changes: [
        { id: 'tc-1', story: { kind: 'story', storyType: 'body' } },
        { id: 'tc-2', story: footnote },
      ],
    });
  });

  it('maps a redo and a missing document id', () => {
    expect(toV2TrackedChangesRestoredEvent(undefined, history('redo', { inserted: [tracked('tc-1')] }))).toEqual({
      documentId: null,
      cause: 'redo',
      changes: [{ id: 'tc-1', story: { kind: 'story', storyType: 'body' } }],
    });
  });

  it('returns null when a history step brings back no tracked change', () => {
    expect(toV2TrackedChangesRestoredEvent('d', history('undo', { inserted: [], removed: [tracked('tc-1')] }))).toBeNull();
    expect(toV2TrackedChangesRestoredEvent('d', history('undo', {}))).toBeNull();
    expect(toV2TrackedChangesRestoredEvent('d', history('undo', { noop: true, inserted: [tracked('tc-1')] }))).toBeNull();
  });

  it('returns null for commands, typing, dry runs, and other events', () => {
    const receipt = { success: true, inserted: [tracked('tc-1')] };
    expect(toV2TrackedChangesRestoredEvent('d', { type: 'mutation:committed', origin: 'command', cause: 'api', receipt })).toBeNull();
    expect(toV2TrackedChangesRestoredEvent('d', { type: 'mutation:committed', origin: 'command', cause: 'user', receipt })).toBeNull();
    expect(toV2TrackedChangesRestoredEvent('d', history('undo', { inserted: [tracked('tc-1')] }, { dryRun: true }))).toBeNull();
    expect(toV2TrackedChangesRestoredEvent('d', { type: 'collaboration:remote-changed', result: { inserted: [tracked('tc-1')] } })).toBeNull();
    expect(toV2TrackedChangesRestoredEvent('d', null)).toBeNull();
  });
});
