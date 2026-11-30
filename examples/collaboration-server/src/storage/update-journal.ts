import { Doc, applyUpdate, encodeStateAsUpdate, mergeUpdates } from 'yjs';

export const MAX_TAIL_ENTRIES = 256;
export function needsCheckpoint(bytes: number, checkpointBytes: number): boolean {
  return bytes >= 8 * 1024 * 1024 && bytes >= checkpointBytes / 2;
}

export function joinedUpdates(updates: Uint8Array[]): Uint8Array | null {
  if (!updates.length) return null;
  return updates.length === 1 ? updates[0]! : mergeUpdates(updates);
}

export function compactUpdates(updates: Uint8Array[]): Uint8Array {
  if (updates.length === 1) return updates[0]!;
  const document = new Doc();
  try {
    for (const update of updates) applyUpdate(document, update);
    return encodeStateAsUpdate(document);
  } finally {
    document.destroy();
  }
}
