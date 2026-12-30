import { readFileSync } from 'node:fs';
import { SuperDocClient } from '@superdoc/sdk';

type HistoryManifest = {
  version: 1;
  records: Array<{ recordId: string; detailRef: string; action: string }>;
  anchor?: { id: string; text: string; recordIds: string[] };
};
function isManifest(value: unknown): value is HistoryManifest {
  if (
    typeof value !== 'object' ||
    value === null ||
    Array.isArray(value) ||
    !('version' in value) ||
    value.version !== 1 ||
    !('records' in value) ||
    !Array.isArray(value.records)
  )
    return false;
  if (
    !value.records.every(
      (entry: unknown) =>
        typeof entry === 'object' &&
        entry !== null &&
        !Array.isArray(entry) &&
        'recordId' in entry &&
        'detailRef' in entry &&
        'action' in entry &&
        typeof entry.recordId === 'string' &&
        typeof entry.detailRef === 'string' &&
        typeof entry.action === 'string',
    )
  )
    return false;
  const anchor = 'anchor' in value ? value.anchor : undefined;
  return (
    anchor === undefined ||
    (typeof anchor === 'object' &&
      anchor !== null &&
      !Array.isArray(anchor) &&
      'id' in anchor &&
      'text' in anchor &&
      'recordIds' in anchor &&
      typeof anchor.id === 'string' &&
      typeof anchor.text === 'string' &&
      Array.isArray(anchor.recordIds) &&
      anchor.recordIds.every((id: unknown) => typeof id === 'string'))
  );
}
function partTarget(value: unknown): { partName: string } | null {
  if (value === undefined) return null;
  if (
    typeof value !== 'object' ||
    value === null ||
    Array.isArray(value) ||
    !('partName' in value) ||
    typeof value.partName !== 'string'
  )
    throw new Error('Invalid custom XML part');
  return { partName: value.partName };
}

const [input, manifestFile, output] = process.argv.slice(2);
if (!input || !manifestFile || !output) {
  throw new Error('Usage: export-review-history.mts current.docx history.json exported.docx');
}
const manifest: unknown = JSON.parse(readFileSync(manifestFile, 'utf8'));
if (!isManifest(manifest)) throw new Error('Invalid history manifest');
const ids = new Set(manifest.records.map((record) => record.recordId));
if (manifest.anchor?.recordIds.some((id) => !ids.has(id))) throw new Error('Anchor refers to a missing record');
const xmlText = (text: string) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const namespace = 'urn:example:review-history:1';
const linkNamespace = 'urn:example:review-history-links:1';
const selectedManifest: HistoryManifest = {
  version: 1,
  records: manifest.records.map(({ recordId, detailRef, action }) => ({ recordId, detailRef, action })),
  ...(manifest.anchor
    ? { anchor: { id: manifest.anchor.id, text: manifest.anchor.text, recordIds: [...manifest.anchor.recordIds] } }
    : {}),
};
const content = `<history xmlns="${namespace}" encoding="json">${xmlText(JSON.stringify(selectedManifest))}</history>`;
const client = new SuperDocClient();
try {
  await client.connect();
  const doc = await client.open({ doc: input });
  try {
    const parts = await doc.customXml.parts.list({ rootNamespace: namespace });
    if (typeof parts.total !== 'number' || !Array.isArray(parts.items)) throw new Error('Invalid part listing');
    if (parts.total > 1) throw new Error('Expected one application-owned history part');
    const existing = partTarget(parts.items[0]);
    const written = existing
      ? await doc.customXml.parts.patch({ target: existing, content })
      : await doc.customXml.parts.create({ content, schemaRefs: [namespace] });
    if (!written.success) throw new Error('Writing review history failed');

    const ownedIds: string[] = [];
    let offset = 0;
    for (;;) {
      const page = await doc.metadata.list({ namespace: linkNamespace, offset, limit: 100 });
      if (typeof page.total !== 'number' || !Array.isArray(page.items)) throw new Error('Invalid metadata listing');
      for (const item of page.items) {
        if (
          typeof item !== 'object' ||
          item === null ||
          Array.isArray(item) ||
          !('id' in item) ||
          typeof item.id !== 'string'
        )
          throw new Error('Invalid metadata entry');
        ownedIds.push(item.id);
      }
      offset += page.items.length;
      if (offset >= page.total) break;
      if (page.items.length === 0) throw new Error('Incomplete metadata listing');
    }
    for (const id of ownedIds) {
      if (id === manifest.anchor?.id) continue;
      const removed = await doc.metadata.remove({ id });
      if (!removed.success) throw new Error('Removing a stale history reference failed');
    }

    if (manifest.anchor) {
      const payload = { recordIds: manifest.anchor.recordIds, historyNamespace: namespace };
      const existingAnchor = await doc.metadata.get({ id: manifest.anchor.id });
      if (existingAnchor && existingAnchor.namespace !== linkNamespace)
        throw new Error('Metadata ID belongs to another namespace');
      let attached;
      if (existingAnchor) {
        attached = await doc.metadata.update({ id: manifest.anchor.id, payload });
      } else {
        const matches = await doc.query.match({
          select: { type: 'text', pattern: manifest.anchor.text, caseSensitive: true },
          in: { kind: 'story', storyType: 'body' },
          require: 'exactlyOne',
        });
        const match = matches.items[0];
        if (!match || match.matchKind !== 'text') throw new Error('Current anchor text was not found');
        attached = await doc.metadata.attach({
          id: manifest.anchor.id,
          namespace: linkNamespace,
          target: match.target,
          payload,
        });
      }
      if (!attached.success) throw new Error('Attaching history reference failed');
    }
    await doc.save({ out: output, force: true });
  } finally {
    await doc.close({ discard: true });
  }
} finally {
  await client.dispose();
}
