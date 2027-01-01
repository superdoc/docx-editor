import { SuperDoc } from 'superdoc';

declare const sd: SuperDoc;

sd.canPerformPermission({
  permission: 'edit',
  trackedChange: {
    id: 'tc-1',
    type: 'insert',
    attrs: { color: 'red' },
    from: 0,
    to: 5,
    segments: [],
    comment: { id: 'c-1', body: 'note' },
  },
});

sd.canPerformPermission({
  permission: 'edit',
  comment: { id: 'c-1', body: 'note', author: { name: 'A' } },
});

sd.canPerformPermission();
sd.canPerformPermission({});

sd.canPerformPermission({ permission: 'comment' });
