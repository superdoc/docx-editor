import { describe, expect, it } from 'vitest';
import { createCollaborationException } from './collaboration-exception.js';

describe('collaboration connection exceptions', () => {
  it.each(['access-denied', 'connection-failed', 'sync-timeout'] as const)(
    'adds a typed %s reason to the existing exception event',
    (collaborationReason) => {
      const code = `collaboration-${collaborationReason}`;
      expect(createCollaborationException(code, 'doc-1')).toMatchObject({
        error: expect.any(Error),
        code,
        collaborationReason,
        documentId: 'doc-1',
        editor: null,
      });
    },
  );

  it.each([
    ['writer-update-required', 'Update SuperDoc to 2.38.0-next.8 before editing this room.'],
    [
      'writer-upgrade-pending',
      'Ask your host when this room can upgrade. Wait for current writers to finish and save.',
    ],
  ])('preserves the %s action in the public exception', (reason, detail) => {
    const code = `collaboration-${reason}`;
    const failure = createCollaborationException(code, 'doc-1', detail);
    expect(failure).toMatchObject({
      code: 'collaboration-access-denied',
      collaborationReason: 'access-denied',
      writerCompatibility: { reason },
      documentId: 'doc-1',
      editor: null,
    });
    expect(failure?.error.message).toBe(detail);
    if (reason === 'writer-update-required')
      expect(failure?.writerCompatibility).toHaveProperty('requiredVersion', '2.38.0-next.8');
  });

  it.each(['worker-init-failed', 'open-failed', 'collaboration-room-corrupt'])(
    'does not classify %s as a collaboration connection failure',
    (reason) => expect(createCollaborationException(reason, null)).toBeNull(),
  );
});
