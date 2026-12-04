import { ContentAny, ContentJSON, createID, decodeUpdate, decodeUpdateV2, GC, Item, Skip, UpdateEncoderV1 } from 'yjs';

type Interval = { clock: number; len: number };
type Coverage = Map<number, Interval[]>;
type Decoded = ReturnType<typeof decodeUpdate>;
type Struct = Decoded['structs'][number];

function structCoverage(structs: Struct[]): Coverage {
  const clients: Coverage = new Map();
  for (const struct of structs) {
    if (struct instanceof Skip) continue;
    const { client, clock } = struct.id;
    const ranges = clients.get(client) ?? [];
    const last = ranges.at(-1);
    if (last && last.clock + last.len === clock) last.len += struct.length;
    else ranges.push({ clock, len: struct.length });
    clients.set(client, ranges);
  }
  return clients;
}

// SD-5723: A Yjs client's clocks are sorted but may have holes while an earlier update is missing.
function newRanges(coverage: Coverage | undefined) {
  const positions = new Map<number, number>();
  return (client: number, clock: number, end: number) => {
    const covered = coverage?.get(client) ?? [];
    let index = positions.get(client) ?? 0;
    while (index < covered.length && covered[index]!.clock + covered[index]!.len <= clock) index++;
    positions.set(client, index);
    const missing: Interval[] = [];
    for (; index < covered.length && covered[index]!.clock < end; index++) {
      const range = covered[index]!;
      if (clock < range.clock) missing.push({ clock, len: range.clock - clock });
      clock = Math.max(clock, range.clock + range.len);
    }
    if (clock < end) missing.push({ clock, len: end - clock });
    return missing;
  };
}

type Piece = { struct: Struct; offset: number };

function sliceContent(content: Item['content'], from: number, to: number) {
  if (content instanceof ContentAny) return new ContentAny(content.arr.slice(from, to));
  if (content instanceof ContentJSON) return new ContentJSON(content.arr.slice(from, to));
  const prefix = content.copy();
  prefix.splice(to);
  return from ? prefix.splice(from) : prefix;
}

// SD-5723: Keep the original left dependency when a previously persisted range cuts an item in two.
function pieceFor(struct: Struct, { clock, len }: Interval): Piece {
  const offset = clock - struct.id.clock;
  const end = offset + len;
  if (end === struct.length) return { struct, offset };
  const id = createID(struct.id.client, clock);
  if (!(struct instanceof Item)) return { struct: new GC(id, len), offset: 0 };
  const origin = offset ? createID(id.client, clock - 1) : struct.origin;
  const content = sliceContent(struct.content, offset, end);
  const piece = new Item(id, null, origin, null, struct.rightOrigin, struct.parent, struct.parentSub, content);
  return { struct: piece, offset: 0 };
}

function appendNew(
  decoded: Decoded,
  structs: Coverage | undefined,
  deletes: Coverage | undefined,
  queue: Uint8Array[],
  original?: Uint8Array,
) {
  const pieces = new Map<number, Piece[]>();
  const missingStructs = newRanges(structs);
  let unchanged = true;
  for (const struct of decoded.structs) {
    if (struct instanceof Skip) continue;
    const { client, clock } = struct.id;
    const missing = missingStructs(client, clock, clock + struct.length);
    if (missing.length !== 1 || missing[0]!.len !== struct.length) unchanged = false;
    for (const range of missing) {
      let group = pieces.get(client);
      if (!group) {
        group = [];
        pieces.set(client, group);
      }
      const previous = group.at(-1)?.struct;
      if (previous) {
        const end = previous.id.clock + previous.length;
        if (end < range.clock) group.push({ struct: new Skip(createID(client, end), range.clock - end), offset: 0 });
      }
      group.push(pieceFor(struct, range));
    }
  }

  const missingDeletes = newRanges(deletes);
  const deleteSet: Coverage = new Map();
  for (const [client, ranges] of decoded.ds.clients) {
    const remaining: Interval[] = [];
    for (const { clock, len } of ranges) {
      const missing = missingDeletes(client, clock, clock + len);
      if (missing.length !== 1 || missing[0]!.len !== len) unchanged = false;
      for (const range of missing) remaining.push(range);
    }
    if (remaining.length) deleteSet.set(client, remaining);
  }
  if (!pieces.size && !deleteSet.size) return;
  if (original && unchanged) {
    queue.push(original);
    return;
  }

  // SD-5723: Encode one update with Yjs skip structs for gaps, so a bulk edit is one journal input.
  const update = new UpdateEncoderV1();
  update.writeLen(pieces.size);
  for (const [client, group] of pieces) {
    const first = group[0]!;
    update.writeLen(group.length);
    update.writeClient(client);
    update.writeLen(first.struct.id.clock + first.offset);
    for (const { struct, offset } of group) struct.write(update, offset);
  }
  update.writeLen(deleteSet.size);
  for (const [client, ranges] of deleteSet) {
    update.resetDsCurVal();
    update.writeClient(client);
    update.writeLen(ranges.length);
    for (const { clock, len } of ranges) {
      update.writeDsClock(clock);
      update.writeDsLen(len);
    }
  }
  queue.push(update.toUint8Array());
}

export function bufferedCoverage(
  update: Uint8Array | null | undefined,
  kind: 'structs' | 'deletes',
  previous?: Coverage,
  queue?: Uint8Array[],
) {
  if (!update) return undefined;
  const decoded = decodeUpdateV2(update);
  const coverage = kind === 'structs' ? structCoverage(decoded.structs) : decoded.ds.clients;
  if (queue) appendNew(decoded, kind === 'structs' ? previous : undefined, kind === 'deletes' ? previous : undefined, queue);
  return coverage;
}

export function appendIntegrated(
  update: Uint8Array,
  structs: Coverage | undefined,
  deletes: Coverage | undefined,
  queue: Uint8Array[],
) {
  if (structs || deletes) appendNew(decodeUpdate(update), structs, deletes, queue, update);
  else queue.push(update);
}
