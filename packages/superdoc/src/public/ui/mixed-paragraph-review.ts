import { isPlainObject } from '../../helpers/object-guards.js';
import type { TrackChangesItem } from './types.js';

type Source =
  | { kind: 'insert'; head: string; headLength: number; tail: string; mark: string; nativeOwnerBlockId?: string }
  | { kind: 'replace'; head: string; headLength: number; tail: string; removed?: string };
type MountedDecision = {
  target: { kind: 'ids'; ids: readonly string[] } | { kind: 'id'; id: string; side: 'deleted' };
  permissionIds: readonly string[];
};

const mountedDecisions = new WeakMap<TrackChangesItem, MountedDecision>();
export const mountedMixedParagraphDecision = (row: TrackChangesItem) => mountedDecisions.get(row);
const blockOf = (row: TrackChangesItem) =>
  row.navigationTarget?.kind === 'block' ? row.navigationTarget.blockId : undefined;
function metadata(row: TrackChangesItem): Source | undefined {
  if (!('mixedParagraphReviewSource' in row)) return undefined;
  const value = row.mixedParagraphReviewSource;
  if (
    !isPlainObject(value) ||
    typeof value.head !== 'string' ||
    typeof value.tail !== 'string' ||
    typeof value.headLength !== 'number'
  )
    return undefined;
  const common = { head: value.head, tail: value.tail, headLength: value.headLength };
  if (value.kind === 'insert' && typeof value.mark === 'string') {
    return {
      ...common,
      kind: 'insert',
      mark: value.mark,
      ...(typeof value.nativeOwnerBlockId === 'string' ? { nativeOwnerBlockId: value.nativeOwnerBlockId } : {}),
    };
  }
  if (value.kind === 'replace') {
    return { ...common, kind: 'replace', ...(typeof value.removed === 'string' ? { removed: value.removed } : {}) };
  }
}

function uniqueMatch<T>(items: readonly T[], matches: (item: T) => boolean): T | undefined {
  const matchesOnce = items.filter(matches);
  return matchesOnce.length === 1 ? matchesOnce[0] : undefined;
}

function displayInsertion(
  row: TrackChangesItem,
  text: string,
  memberIds: readonly string[],
  permissionIds: readonly string[],
): TrackChangesItem {
  const display = {
    type: 'insertion' as const,
    subtype: 'text-insertion' as const,
    insertedText: text,
    excerpt: text,
    deletedText: null,
  };
  const projected = {
    ...row,
    ...display,
    change: { ...row.change, ...display },
    presentationGroup: { kind: 'mixed-paragraph-insertion' as const, memberIds },
  };
  mountedDecisions.set(projected, { target: { kind: 'ids', ids: memberIds }, permissionIds });
  return projected;
}

export function groupMountedMixedParagraphReviewItems(items: readonly TrackChangesItem[]): readonly TrackChangesItem[] {
  if (!items.some(metadata)) return items;
  const groups = new Map<string, TrackChangesItem>();
  const children = new Set<string>();
  for (const row of items) {
    const source = metadata(row);
    if (
      !source ||
      row.subtype !== 'content-control-insertion' ||
      !row.insertedText ||
      !blockOf(row) ||
      !row.author ||
      !row.date
    )
      continue;
    const same = (item: TrackChangesItem, blockId = blockOf(row)) =>
      item.id !== row.id &&
      blockOf(item) === blockId &&
      item.author === row.author &&
      item.authorEmail === row.authorEmail &&
      item.date === row.date &&
      !groups.has(item.id) &&
      !children.has(item.id);
    if (source.kind === 'insert') {
      const owner = uniqueMatch(
        items,
        (item) =>
          same(item, source.nativeOwnerBlockId) &&
          item.subtype === 'text-insertion' &&
          item.sourceIds?.wordIdInsert === (source.nativeOwnerBlockId ? source.mark : source.head) &&
          item.sourceIds?.wordIdOther?.includes(source.tail) === true &&
          item.sourceIds.wordIdOther.includes(source.nativeOwnerBlockId ? source.head : source.mark),
      );
      const text = owner?.insertedText;
      if (!owner || !text || (source.nativeOwnerBlockId && !text.startsWith('\n'))) continue;
      const offset = source.headLength + (source.nativeOwnerBlockId ? 1 : 0);
      if (text.length <= offset) continue;
      const ids = [owner.id, row.id];
      groups.set(
        owner.id,
        displayInsertion(owner, text.slice(0, offset) + row.insertedText + text.slice(offset), ids, ids),
      );
      children.add(row.id);
      continue;
    }

    const head = uniqueMatch(
      items,
      (item) =>
        same(item) &&
        item.sourceIds?.wordIdInsert === source.head &&
        (item.subtype === 'text-insertion' ||
          (item.subtype === 'text-replacement' && !!source.removed && item.sourceIds.wordIdDelete === source.removed)),
    );
    const tail = uniqueMatch(
      items,
      (item) => same(item) && item.subtype === 'text-insertion' && item.sourceIds?.wordIdInsert === source.tail,
    );
    if (!head?.insertedText || !tail?.insertedText) continue;
    const paired = head.subtype === 'text-replacement';
    const insertId = paired
      ? uniqueMatch(head.sourceIds?.rsids ?? [], (id) => id.includes('|ins|') && id.endsWith('|' + source.head))
      : head.id;
    if (!insertId || (paired && !head.deletedText)) continue;
    const ids = [insertId, row.id, tail.id];
    groups.set(
      row.id,
      displayInsertion(row, head.insertedText + row.insertedText + tail.insertedText, ids, [head.id, row.id, tail.id]),
    );
    children.add(tail.id);
    if (paired && head.deletedText) {
      const deletion = {
        type: 'deletion' as const,
        subtype: 'text-deletion' as const,
        insertedText: null,
        excerpt: head.deletedText,
      };
      const projected = { ...head, ...deletion, change: { ...head.change, ...deletion } };
      mountedDecisions.set(projected, {
        target: { kind: 'id', id: head.id, side: 'deleted' },
        permissionIds: [head.id],
      });
      groups.set(head.id, projected);
    } else {
      children.add(head.id);
    }
  }
  return groups.size
    ? items.filter((item) => !children.has(item.id)).map((item) => groups.get(item.id) ?? item)
    : items;
}
