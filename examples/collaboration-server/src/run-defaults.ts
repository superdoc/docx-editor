import { MessageType, type Connection } from '@hocuspocus/server';
import { createDecoder, readVarString, readVarUint, readVarUint8Array } from 'lib0/decoding';
import { Doc, ID, Item, Map as YMap, applyUpdate, decodeUpdate, encodeStateAsUpdate, getItem, getState, mergeUpdates } from 'yjs';

const RUN_PROPERTY_ORDER = `rStyle rFonts b bCs i iCs caps smallCaps strike dstrike outline shadow emboss imprint
  noProof snapToGrid vanish webHidden color spacing w kern position sz szCs highlight u effect bdr shd fitText
  vertAlign rtl cs em lang eastAsianLayout specVanish`.split(/\s+/).map(name => `w:${name}`);

interface Part { name: string; space: string; xml: string }

function topLevelParts(xml: string): Map<string, Part> | null {
  const parts = new Map<string, Part>();
  const token = /<!--[^]*?-->|<!\[CDATA\[[^]*?\]\]>|<\?[^]*?\?>|<(\/?)([^\s<>/=!?'"]+)(?:\s+[^\s<>/='"]+\s*=\s*(?:"[^"<]*"|'[^'<]*'))*\s*(\/?)>|[^<]+/gy;
  const open: string[] = [];
  let space = '', start = 0;
  while (token.lastIndex < xml.length) {
    const at = token.lastIndex;
    const match = token.exec(xml);
    if (!match) return null;
    const [source, closing, tag, empty] = match;
    if (!open.length) start = at;
    if (closing) {
      if (empty || open.pop() !== tag) return null;
    } else if (tag && !empty) open.push(tag);
    if (open.length) continue;
    const value = xml.slice(start, token.lastIndex);
    const content = value.trimStart();
    space += value.slice(0, value.length - content.length);
    if (!content) continue;
    const name = tag ?? `#${source.trimStart()}`;
    let key = name;
    for (let copy = 2; parts.has(key); copy++) key = `${name} ${copy}`;
    parts.set(key, { name, space, xml: content });
    space = '';
  }
  if (open.length) return null;
  if (space) parts.set('', { name: '', space, xml: '' });
  return parts;
}

function addToOrder(order: string[], key: string) {
  const rank = RUN_PROPERTY_ORDER.indexOf(key);
  const next = rank < 0 ? -1 : order.findIndex(other => other.startsWith('w14:') || RUN_PROPERTY_ORDER.indexOf(other) > rank);
  order.splice(next < 0 ? order.length : next, 0, key);
}

function mergeProperties(base: string, proposed: string, current: string): string | null {
  if (proposed === current || proposed === base) return current;
  const before = topLevelParts(base), after = topLevelParts(proposed), live = topLevelParts(current);
  if (!before || !after || !live) return null;
  const kept = (left: Map<string, Part>, right: Map<string, Part>) =>
    [...left.keys()].filter(key => key && right.has(key)).join('|');
  if (kept(before, after) !== kept(after, before) || kept(before, live) !== kept(live, before)) return null;
  const named = (parts: Map<string, Part>, name: string) =>
    [...parts.values()].filter(part => part.name === name).map(part => part.xml).join('');
  const changed = new Set<string>();
  for (const { name } of [...before.values(), ...after.values()]) {
    const old = named(before, name), next = named(after, name), peer = named(live, name);
    if (next === old) continue;
    if (peer !== old && peer !== next) return null;
    changed.add(name);
  }
  const added = (parts: Map<string, Part>) => [...parts.keys()].filter(key => key && !before.has(key));
  let order = [...live.keys()];
  if (!added(live).length) order = [...after.keys(), ...order.filter(key => !after.has(key))];
  else for (const key of added(after)) if (!live.has(key)) addToOrder(order, key);
  return order.map(key => {
    const existing = live.get(key), wanted = after.get(key);
    const part = changed.has((existing ?? wanted)!.name) ? wanted : existing;
    return part ? (existing ?? part).space + part.xml : '';
  }).join('');
}

function isDefaults(map: unknown): map is YMap<unknown> {
  if (!(map instanceof YMap) || map._item?.parentSub !== 'rPrDefault') return false;
  const defaults = map.parent;
  const records = defaults?.parent;
  const scope = records?.parent;
  return defaults instanceof YMap && defaults.get('rPrDefault') === map &&
    records instanceof YMap && records.get('documentDefaults') === defaults &&
    scope instanceof YMap && scope.get('records') === records &&
    scope.get('meta') instanceof YMap && scope.get('meta').get('shardKind') === 'styles' &&
    scope.parent === map.doc?.share.get('content');
}

export function retainRunDefaultBases(doc: Doc) {
  const previous = doc.gcFilter;
  doc.gcFilter = item => !(item.parentSub === 'raw' && isDefaults(item.parent)) && previous(item);
}

function field(doc: Doc, id: ID) {
  if (id.clock >= getState(doc.store, id.client)) return;
  const item = getItem(doc.store, id);
  return item instanceof Item ? item : undefined;
}

function valueAt(doc: Doc, id: ID) {
  const item = field(doc, id);
  return item?.content.getContent()[id.clock - item.id.clock];
}

function conflict(): never {
  throw Object.assign(new Error('Cannot reconcile document font changes.'), {
    code: 4403, reason: 'Document formatting changed. Reopen before changing the defaults again.',
  });
}

function run(records: unknown) {
  if (!(records instanceof YMap)) return;
  const defaults = records.get('documentDefaults');
  if (!(defaults instanceof YMap)) return;
  const result = defaults.get('rPrDefault');
  return result instanceof YMap ? result : undefined;
}

function mayChangeDefaults(doc: Doc, structs: ReturnType<typeof decodeUpdate>['structs']) {
  return structs.some(item => {
    if (!(item instanceof Item) || item.id.clock + item.length <= getState(doc.store, item.id.client)) return false;
    const prior = item.origin && field(doc, item.origin);
    if (prior?.parentSub === 'raw') return isDefaults(prior.parent);
    return item.parentSub === 'raw' || item.parentSub === 'rPrDefault' || prior?.parentSub === 'rPrDefault';
  });
}

export function composeRunDefaults(doc: Doc, bytes: Uint8Array): Uint8Array | undefined {
  if (!doc.share.has('content')) return;
  const { structs } = decodeUpdate(bytes);
  if (!mayChangeDefaults(doc, structs)) return;
  const staged = new Doc({ gc: false });
  try {
    staged.getMap('content');
    applyUpdate(staged, encodeStateAsUpdate(doc));
    applyUpdate(staged, bytes);
    const pending = structs.flatMap(incoming => {
      if (!(incoming instanceof Item) || incoming.id.clock + incoming.length <= getState(doc.store, incoming.id.client)) return [];
      const id = new ID(incoming.id.client, incoming.id.clock + incoming.length - 1);
      const item = field(staged, id);
      return item?.parentSub === 'raw' && item.parent instanceof YMap ? [{ incoming, id, item }] : [];
    });
    const superseded = new Set<string>();
    for (const { incoming, item } of pending) {
      const origin = incoming.origin;
      const previous = origin && field(staged, origin);
      if (origin && previous?.parent === item.parent && previous.parentSub === 'raw') {
        superseded.add(`${origin.client}:${origin.clock}`);
      }
    }
    const edits = new Map<YMap<unknown>, string>();
    for (const { incoming, id, item } of pending) {
      if (!(item.parent instanceof YMap)) continue;
      if (superseded.has(`${id.client}:${id.clock}`)) continue;
      const proposed = valueAt(staged, id);
      const defaults = item.parent.parent;
      const records = defaults?.parent;
      const scope = records?.parent;
      if (item.parent._item?.parentSub !== 'rPrDefault' || defaults?._item?.parentSub !== 'documentDefaults' ||
          !(records instanceof YMap) || !(scope instanceof YMap) || scope.get('records') !== records ||
          scope.parent !== staged.share.get('content') || scope.get('meta')?.get('shardKind') !== 'styles') continue;
      if (staged.store.pendingStructs || staged.store.pendingDs) conflict();
      const live = valueAt(doc, records._item!.id);
      const target = run(records);
      if (!target || !isDefaults(target)) conflict();
      if (typeof proposed !== 'string') conflict();
      if (edits.has(target)) conflict();
      const seen = getState(doc.store, incoming.id.client);
      let origin = incoming.id.clock < seen ? new ID(incoming.id.client, seen - 1) : incoming.origin;
      while (origin && !field(doc, origin)) {
        const previous = field(staged, origin);
        if (!previous || previous.parent !== item.parent) conflict();
        const known = getState(doc.store, origin.client);
        origin = previous.id.clock < known ? new ID(origin.client, known - 1) : previous.origin;
      }
      const base = origin ? valueAt(doc, origin) : '';
      const current = run(live)?.get('raw') ?? '';
      if (typeof base !== 'string' || typeof current !== 'string') conflict();
      const result = base === current ? proposed : mergeProperties(base, proposed, current);
      if (result === null) conflict();
      edits.set(target, result);
    }
    if (!edits.size) return;
    const updates = [bytes];
    staged.on('update', (update: Uint8Array) => updates.push(update));
    staged.transact(() => {
      for (const [map, result] of edits) if (map.get('raw') !== result) map.set('raw', result);
    });
    return updates.length === 1 ? bytes : mergeUpdates(updates);
  } finally {
    staged.destroy();
  }
}

export function isDefaultsRoom(connection: Connection) {
  const doc = connection.document;
  if (connection.readOnly || !doc.share.has('content') || !doc.share.has('meta')) return;
  const meta = doc.getMap('meta');
  const schema = meta.get('roomSchemaVersion') as { major?: number; minor?: number } | undefined;
  if (meta.get('product') !== 'superdoc-v2' || meta.get('bootstrapState') !== 'committed' ||
      schema?.major !== 2 || schema.minor !== 0 || doc.name !== `sd2/v2.1/${meta.get('roomDocumentId')}`) return;
  return true;
}

export function runDefaultsInput(connection: Connection, frame: Uint8Array) {
  if (!isDefaultsRoom(connection)) return;
  const doc = connection.document;
  const decoder = createDecoder(frame);
  if (readVarString(decoder) !== doc.name) return;
  const message = readVarUint(decoder);
  if (message !== MessageType.Sync && message !== MessageType.SyncReply) return;
  const kind = readVarUint(decoder);
  if (kind !== 1 && kind !== 2) return;
  const bytes = readVarUint8Array(decoder);
  return composeRunDefaults(doc, bytes);
}
