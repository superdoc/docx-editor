import type { SuperDocDocument } from '../../../packages/sdk/langs/node/dist/index.js';

declare const document: SuperDocDocument;

const paragraph: { kind: 'block'; nodeType: 'paragraph'; nodeId: string } = {
  kind: 'block',
  nodeType: 'paragraph',
  nodeId: 'paragraph-1',
};

const node = await document.getNode(paragraph);
node.node satisfies Record<string, unknown>;
(await document.getNode({ address: node.address })).node satisfies Record<string, unknown>;
// @ts-expect-error A getNode address is a node address object, not a node id.
await document.getNode({ address: 'paragraph-1' });
// @ts-expect-error An address is required.
await document.getNode({});
// @ts-expect-error A flat block address requires its ID.
await document.getNode({ kind: 'block', nodeType: 'paragraph' });
const inlineRun: {
  kind: 'inline';
  nodeType: 'run';
  anchor: { start: { blockId: string; offset: number }; end: { blockId: string; offset: number } };
} = {
  kind: 'inline',
  nodeType: 'run',
  anchor: { start: { blockId: 'paragraph-1', offset: 0 }, end: { blockId: 'paragraph-1', offset: 1 } },
};
// @ts-expect-error Inline run lookups are not supported by this SDK host.
await document.getNode({ address: inlineRun });

const continued = await document.lists.continuePrevious({
  target: { kind: 'block', nodeType: 'listItem', nodeId: 'item-1' },
});
continued.success satisfies boolean;
// @ts-expect-error A refused continuation has no item, so callers check success first.
continued.item.nodeId;
if (continued.success) {
  continued.item.nodeId satisfies string;
} else {
  if (
    continued.failure.code === 'INVALID_CONTEXT' ||
    continued.failure.code === 'PERMISSION_DENIED' ||
    continued.failure.code === 'REVISION_MISMATCH'
  ) {
    continued.failure.message satisfies string;
  }
}

const style = await document.lists.getStyle({ target: { kind: 'block', nodeType: 'listItem', nodeId: 'item-1' } });
if (!style.success && style.failure.code === 'TARGET_NOT_FOUND') style.failure.message satisfies string;

const inserted = await document.insert({
  target: paragraph,
  type: 'text',
  value: 'Hello',
});
if (inserted.receipt.success) {
  inserted.receipt.success satisfies true;
} else {
  inserted.receipt.failure.code satisfies 'REVISION_MISMATCH';
}
const replaced = await document.replace({
  target: { kind: 'story', storyType: 'body' },
  type: 'html',
  value: '<p>Hello</p>',
  expectedRevision: '0',
});
if (!replaced.receipt.success) {
  replaced.receipt.failure.code satisfies 'REVISION_MISMATCH';
  replaced.receipt.failure.message satisfies string;
}

const cleared = await document.lists.clearLevelOverrides({
  target: { kind: 'block', nodeType: 'listItem', nodeId: 'item-1' },
  level: 0,
});
if (!cleared.success && (cleared.failure.code === 'TARGET_NOT_FOUND' || cleared.failure.code === 'PERMISSION_DENIED')) {
  cleared.failure.message satisfies string;
}
const section = await document.create.sectionBreak({ breakType: 'nextPage' });
if (
  !section.success &&
  (section.failure.code === 'PERMISSION_DENIED' ||
    section.failure.code === 'PRECONDITION_FAILED' ||
    section.failure.code === 'INTERNAL_ERROR')
) {
  section.failure.message satisfies string;
}

const selection = {
  kind: 'selection',
  start: { kind: 'text', blockId: 'paragraph-1', offset: 0 },
  end: { kind: 'text', blockId: 'paragraph-1', offset: 1 },
} as const;
const deleted = await document.delete({ target: selection, expectedRevision: '0' });
if (!deleted.receipt.success) deleted.receipt.failure.code satisfies 'REVISION_MISMATCH';
const bold = await document.format.bold({ target: selection, value: true, expectedRevision: '0' });
if (!bold.receipt.success) bold.receipt.failure.code satisfies 'REVISION_MISMATCH';

const normalized = await document.contentControls.normalizeWordCompatibility({
  target: { kind: 'block', nodeType: 'sdt', nodeId: 'control-1' },
  expectedRevision: '0',
});
if (!normalized.success && normalized.failure.code === 'REVISION_MISMATCH') normalized.failure.message satisfies string;
