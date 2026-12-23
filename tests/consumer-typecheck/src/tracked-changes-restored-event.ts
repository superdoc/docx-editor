import type { Config, SuperDoc } from 'superdoc';

type RestoredPayload = Parameters<NonNullable<Config['onTrackedChangesRestored']>>[0];

declare const superdoc: SuperDoc;

superdoc.on('tracked-changes:restored', (event) => {
  const payload: RestoredPayload = event;
  const documentId: string | null = payload.documentId;
  const cause: 'undo' | 'redo' = payload.cause;
  for (const change of payload.changes) {
    const id: string = change.id;
    void superdoc.ui.trackChanges.acceptAsync({ id, story: change.story });
  }
  void [documentId, cause];
});

const config = {
  selector: '#editor',
  onTrackedChangesRestored(event) {
    const payload: RestoredPayload = event;
    void payload;
  },
} satisfies Config;

void config;
