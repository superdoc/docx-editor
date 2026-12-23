type NumId = string | number;
type Level = number;
type Position = number;
type CounterValue = number;

type CounterLevelMap = Record<Position, CounterValue>;
type CounterMap = Record<string, Record<Level, CounterLevelMap>>;

type StartSettings = {
  start: number;
  restart?: number;
  startOverridden?: boolean;
};

type StartsMap = Record<string, Record<Level, StartSettings>>;
type PathCache = Record<string, Record<Level, Record<Position, number[]>>>;
type LastSeenMap = Record<string, Record<Level, { pos: number; count: number }>>;

const NUMBERING_CURSOR_BRAND = Symbol('word-layout/numbering-cursor');

export interface NumberingCursor {
  readonly __wordLayoutNumberingCursor: true;
}

interface NumberingCursorPayload {
  readonly state: CompactNumberingState;
}

type PersistentTrieNode<Value> =
  | PersistentTrieBranch<Value>
  | PersistentTrieLeaf<Value>
  | PersistentTrieCollision<Value>;

interface PersistentTrieBranch<Value> {
  readonly kind: 'branch';
  readonly bitmap: number;
  readonly children: ReadonlyArray<PersistentTrieNode<Value>>;
}

interface PersistentTrieLeaf<Value> {
  readonly kind: 'leaf';
  readonly hash: number;
  readonly key: string;
  readonly value: Value;
}

interface PersistentTrieCollision<Value> {
  readonly kind: 'collision';
  readonly hash: number;
  readonly entries: ReadonlyArray<readonly [string, Value]>;
}

interface PersistentTrieUpdate<Value> {
  readonly root: PersistentTrieNode<Value>;
  readonly allocatedNodes: number;
}

const PERSISTENT_TRIE_BITS = 4;
const PERSISTENT_TRIE_MASK = (1 << PERSISTENT_TRIE_BITS) - 1;

function persistentTrieHash(key: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < key.length; index += 1) {
    hash ^= key.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

function persistentTrieBit(hash: number, depth: number): number {
  return 1 << ((hash >>> (depth * PERSISTENT_TRIE_BITS)) & PERSISTENT_TRIE_MASK);
}

function persistentTrieIndex(bitmap: number, bit: number): number {
  let bits = bitmap & (bit - 1);
  bits -= (bits >>> 1) & 0x55555555;
  bits = (bits & 0x33333333) + ((bits >>> 2) & 0x33333333);
  return (((bits + (bits >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
}

function persistentTrieGet<Value>(root: PersistentTrieNode<Value> | null, key: string): Value | undefined {
  if (!root) return undefined;
  const hash = persistentTrieHash(key);
  let node: PersistentTrieNode<Value> = root;
  for (let depth = 0; ; depth += 1) {
    if (node.kind === 'leaf') return node.hash === hash && node.key === key ? node.value : undefined;
    if (node.kind === 'collision') {
      return node.hash === hash ? node.entries.find(([entryKey]) => entryKey === key)?.[1] : undefined;
    }
    const bit = persistentTrieBit(hash, depth);
    const child = (node.bitmap & bit) === 0 ? undefined : node.children[persistentTrieIndex(node.bitmap, bit)];
    if (!child) return undefined;
    node = child;
  }
}

function persistentTrieSplit<Value>(
  existing: PersistentTrieLeaf<Value> | PersistentTrieCollision<Value>,
  added: PersistentTrieLeaf<Value>,
  depth: number,
): PersistentTrieUpdate<Value> {
  const existingBit = persistentTrieBit(existing.hash, depth);
  const addedBit = persistentTrieBit(added.hash, depth);
  if (existingBit === addedBit) {
    const child = persistentTrieSplit(existing, added, depth + 1);
    return {
      root: { kind: 'branch', bitmap: existingBit, children: [child.root] },
      allocatedNodes: child.allocatedNodes + 1,
    };
  }
  return {
    root: {
      kind: 'branch',
      bitmap: existingBit | addedBit,
      children: existingBit < addedBit ? [existing, added] : [added, existing],
    },
    allocatedNodes: 1,
  };
}

function persistentTrieSet<Value>(
  root: PersistentTrieNode<Value> | null,
  key: string,
  value: Value,
): PersistentTrieUpdate<Value> {
  const hash = persistentTrieHash(key);
  const leaf = (): PersistentTrieLeaf<Value> => ({ kind: 'leaf', hash, key, value });

  function update(node: PersistentTrieNode<Value> | undefined, depth: number): PersistentTrieUpdate<Value> {
    if (!node) return { root: leaf(), allocatedNodes: 1 };
    if (node.kind === 'branch') {
      const bit = persistentTrieBit(hash, depth);
      const index = persistentTrieIndex(node.bitmap, bit);
      const children = node.children.slice();
      if (node.bitmap & bit) {
        const child = update(children[index], depth + 1);
        children[index] = child.root;
        return { root: { kind: 'branch', bitmap: node.bitmap, children }, allocatedNodes: child.allocatedNodes + 1 };
      }
      children.splice(index, 0, leaf());
      return { root: { kind: 'branch', bitmap: node.bitmap | bit, children }, allocatedNodes: 2 };
    }
    if (node.hash !== hash) {
      const split = persistentTrieSplit(node, leaf(), depth);
      return { root: split.root, allocatedNodes: split.allocatedNodes + 1 };
    }
    if (node.kind === 'leaf') {
      const storedKey = node.key;
      if (storedKey === key) return { root: { kind: 'leaf', hash, key: storedKey, value }, allocatedNodes: 1 };
      return {
        root: {
          kind: 'collision',
          hash,
          entries: [
            [node.key, node.value],
            [key, value],
          ],
        },
        allocatedNodes: 1,
      };
    }
    let replaced = false;
    const entries = node.entries.map((entry): readonly [string, Value] => {
      const [storedKey] = entry;
      if (storedKey !== key) return entry;
      replaced = true;
      return [storedKey, value];
    });
    if (!replaced) entries.push([key, value]);
    return { root: { kind: 'collision', hash, entries }, allocatedNodes: 1 };
  }

  return update(root ?? undefined, 0);
}

function* persistentTrieEntries<Value>(
  root: PersistentTrieNode<Value> | null,
): IterableIterator<readonly [string, Value]> {
  if (!root) return;
  if (root.kind === 'leaf') {
    yield [root.key, root.value];
    return;
  }
  if (root.kind === 'collision') {
    yield* root.entries;
    return;
  }
  for (const child of root.children) yield* persistentTrieEntries(child);
}

interface CompactNumberingState {
  readonly starts: PersistentTrieNode<StartSettings> | null;
  readonly abstractIds: PersistentTrieNode<string> | null;
  readonly lastSeenByAbstractId: PersistentTrieNode<{ pos: number; count: number }> | null;
  readonly lastSeenByNumId: PersistentTrieNode<{ pos: number; count: number }> | null;
  readonly allocatedNodes: number;
}

const EMPTY_COMPACT_STATE: CompactNumberingState = Object.freeze({
  starts: null,
  abstractIds: null,
  lastSeenByAbstractId: null,
  lastSeenByNumId: null,
  allocatedNodes: 0,
});

function compactScopedLevelKey(scope: string, level: number): string {
  return JSON.stringify([scope, level]);
}

const validateNumId = (numId: NumId): void => {
  if (typeof numId === 'string') {
    if (numId.trim().length === 0) {
      throw new Error('Invalid numId: empty string. NumId must be a non-empty string or number.');
    }
    return;
  }
  if (typeof numId === 'number') {
    if (!Number.isFinite(numId)) {
      throw new Error(`Invalid numId: ${String(numId)}. NumId must be a finite number.`);
    }
    return;
  }
  throw new Error('Invalid numId. NumId must be a non-empty string or number.');
};

const validateLevel = (level: number): void => {
  if (!Number.isFinite(level) || level < 0) {
    throw new Error(`Invalid level: ${String(level)}. Level must be a non-negative finite number.`);
  }
};

const validatePosition = (pos: number): void => {
  if (!Number.isFinite(pos) || pos < 0) {
    throw new Error(`Invalid position: ${String(pos)}. Position must be a non-negative finite number.`);
  }
};

const validateStartValue = (value: number): void => {
  if (!Number.isFinite(value)) {
    throw new Error(`Invalid startValue: ${String(value)}. Start value must be a finite number.`);
  }
};

const validateRestartValue = (value: number): void => {
  if (!Number.isFinite(value)) {
    throw new Error(`Invalid restartValue: ${String(value)}. Restart value must be a finite number.`);
  }
};

const validateCounterValue = (value: number): void => {
  if (!Number.isFinite(value)) {
    throw new Error(`Invalid value: ${String(value)}. Value must be a finite number.`);
  }
};

const RESERVED_ID_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

const toKey = (id: NumId | string | number | undefined): string => {
  const key = String(id);
  if (RESERVED_ID_KEYS.has(key) || key in Object.prototype) {
    throw new Error(`Invalid numbering id: ${key}. Reserved object keys cannot be used as numbering ids.`);
  }
  return key;
};

const safeIncrement = (value: number): number => {
  const next = value + 1;
  if (!Number.isSafeInteger(next)) {
    throw new Error('Counter overflow');
  }
  return next;
};

interface ImplicitAncestorChanges {
  initializedLevels?: number[];
  restartedLevel?: number;
}

export interface NumberingManager {
  setStartSettings(
    numId: NumId,
    level: number,
    startValue: number,
    restartValue?: number,
    startOverridden?: boolean,
  ): void;
  ensureStartSettings(
    numId: NumId,
    level: number,
    startValue: number,
    restartValue?: number,
    startOverridden?: boolean,
  ): void;
  setCounter(numId: NumId, level: number, pos: number, value: number, abstractId?: string | number): boolean;
  recordImplicitAncestors(numId: NumId, level: number, pos: number): ImplicitAncestorChanges | undefined;
  getCounter(numId: NumId, level: number, pos: number): number | null;
  calculateCounter(numId: NumId, level: number, pos: number, abstractId?: string | number): number;
  getAncestorsPath(numId: NumId, level: number, pos: number): number[];
  calculatePath(numId: NumId, level: number, pos: number): number[];
  getCountersMap(): CounterMap;
  exportSnapshot(): NumberingManagerSnapshot;
  restoreSnapshot(snapshot: NumberingManagerSnapshot | null): void;
  captureCursor(): NumberingCursor;
  restoreCursor(cursor: NumberingCursor | null): void;
  _clearCache(): void;
  enableCache(): void;
  disableCache(): void;
  enableCompactMode(): void;
  clearAllState(): void;
}

export interface NumberingManagerSnapshot {
  startsMap: StartsMap;
  countersMap: CounterMap;
  abstractCountersMap: CounterMap;
  abstractIdMap: Record<string, string | undefined>;
  lastSeenByAbstractIdMap: LastSeenMap;
  lastSeenByNumIdMap: LastSeenMap;
}

export function createNumberingManager(): NumberingManager {
  let countersMap: CounterMap = {};
  let abstractCountersMap: CounterMap = {};
  let abstractIdMap: Record<string, string | undefined> = {};

  let startsMap: StartsMap = {};

  let lastSeenByAbstractIdMap: LastSeenMap = {};
  let lastSeenByNumIdMap: LastSeenMap = {};
  let pathCache: PathCache = {};
  let cacheEnabled = false;
  let compact = false;
  let compactState = EMPTY_COMPACT_STATE;

  function compactStartSettings(numId: NumId, level: number): StartSettings | undefined {
    return persistentTrieGet(compactState.starts, compactScopedLevelKey(toKey(numId), level));
  }

  function compactAbstractId(numId: NumId): string | undefined {
    return persistentTrieGet(compactState.abstractIds, toKey(numId));
  }

  function compactLastSeen(
    root: CompactNumberingState['lastSeenByAbstractId'] | CompactNumberingState['lastSeenByNumId'],
    scope: string,
    level: number,
  ): { pos: number; count: number } | undefined {
    return persistentTrieGet(root, compactScopedLevelKey(scope, level));
  }

  function updateCompactState<
    Key extends keyof Pick<
      CompactNumberingState,
      'starts' | 'abstractIds' | 'lastSeenByAbstractId' | 'lastSeenByNumId'
    >,
  >(
    key: Key,
    update: PersistentTrieUpdate<
      NonNullable<CompactNumberingState[Key]> extends PersistentTrieNode<infer Value> ? Value : never
    >,
  ): void {
    compactState = {
      ...compactState,
      [key]: update.root,
      allocatedNodes: compactState.allocatedNodes + update.allocatedNodes,
    };
  }

  function setCompactStartSettings(numId: NumId, level: number, value: StartSettings): void {
    const existing = compactStartSettings(numId, level);
    if (
      existing?.start === value.start &&
      existing.restart === value.restart &&
      existing.startOverridden === value.startOverridden
    ) {
      return;
    }
    updateCompactState(
      'starts',
      persistentTrieSet(compactState.starts, compactScopedLevelKey(toKey(numId), level), value),
    );
  }

  function setCompactAbstractId(numId: NumId, abstractId: string): void {
    const key = toKey(numId);
    if (compactAbstractId(key) === abstractId) return;
    updateCompactState('abstractIds', persistentTrieSet(compactState.abstractIds, key, abstractId));
  }

  function setCompactLastSeen(
    key: 'lastSeenByAbstractId' | 'lastSeenByNumId',
    scope: string,
    level: number,
    value: { pos: number; count: number },
  ): void {
    updateCompactState(key, persistentTrieSet(compactState[key], compactScopedLevelKey(scope, level), value));
  }

  function materializeCompactState(): Pick<
    NumberingManagerSnapshot,
    'startsMap' | 'abstractIdMap' | 'lastSeenByAbstractIdMap' | 'lastSeenByNumIdMap'
  > {
    const materializedStarts: StartsMap = {};
    for (const [encodedKey, settings] of persistentTrieEntries(compactState.starts)) {
      const [scope, level] = JSON.parse(encodedKey) as [string, number];
      if (!materializedStarts[scope]) materializedStarts[scope] = {};
      materializedStarts[scope][level] = { ...settings };
    }
    const materializedAbstractIds: Record<string, string | undefined> = {};
    for (const [scope, abstractId] of persistentTrieEntries(compactState.abstractIds)) {
      materializedAbstractIds[scope] = abstractId;
    }
    const materializeLastSeen = (
      root: CompactNumberingState['lastSeenByAbstractId'] | CompactNumberingState['lastSeenByNumId'],
    ): LastSeenMap => {
      const result: LastSeenMap = {};
      for (const [encodedKey, fact] of persistentTrieEntries(root)) {
        const [scope, level] = JSON.parse(encodedKey) as [string, number];
        if (!result[scope]) result[scope] = {};
        result[scope][level] = { ...fact };
      }
      return result;
    };
    return {
      startsMap: materializedStarts,
      abstractIdMap: materializedAbstractIds,
      lastSeenByAbstractIdMap: materializeLastSeen(compactState.lastSeenByAbstractId),
      lastSeenByNumIdMap: materializeLastSeen(compactState.lastSeenByNumId),
    };
  }

  function restoreCompactState(snapshot: NumberingManagerSnapshot): void {
    compactState = EMPTY_COMPACT_STATE;
    for (const [scope, levels] of Object.entries(snapshot.startsMap)) {
      for (const [level, settings] of Object.entries(levels)) {
        setCompactStartSettings(scope, Number(level), { ...settings });
      }
    }
    for (const [scope, abstractId] of Object.entries(snapshot.abstractIdMap)) {
      if (abstractId != null) setCompactAbstractId(scope, abstractId);
    }
    for (const [scope, levels] of Object.entries(snapshot.lastSeenByAbstractIdMap)) {
      for (const [level, fact] of Object.entries(levels)) {
        setCompactLastSeen('lastSeenByAbstractId', scope, Number(level), { ...fact });
      }
    }
    for (const [scope, levels] of Object.entries(snapshot.lastSeenByNumIdMap)) {
      for (const [level, fact] of Object.entries(levels)) {
        setCompactLastSeen('lastSeenByNumId', scope, Number(level), { ...fact });
      }
    }
  }

  const clearRuntimeState = (): void => {
    countersMap = {};
    abstractCountersMap = {};
    abstractIdMap = {};
    lastSeenByAbstractIdMap = {};
    lastSeenByNumIdMap = {};
    pathCache = {};
    if (compact) {
      compactState = {
        starts: compactState.starts,
        abstractIds: null,
        lastSeenByAbstractId: null,
        lastSeenByNumId: null,
        allocatedNodes: compactState.allocatedNodes,
      };
    }
  };

  function effectiveLevelData(numId: NumId, level: number): CounterLevelMap {
    const key = toKey(numId);
    const startOverridden = startsMap?.[key]?.[level]?.startOverridden ?? false;
    if (startOverridden) {
      return countersMap[key]?.[level] ?? {};
    }
    const abstractKey = toKey(abstractIdMap[key]);
    return abstractCountersMap[abstractKey]?.[level] ?? {};
  }

  function effectiveAncestorLevelData(numId: NumId, level: number): CounterLevelMap {
    const key = toKey(numId);
    const startOverridden = startsMap?.[key]?.[level]?.startOverridden ?? false;
    if (startOverridden) {
      return countersMap[key]?.[level] ?? {};
    }
    const abstractKey = toKey(abstractIdMap[key]);
    return abstractCountersMap[abstractKey]?.[level] ?? {};
  }

  function ancestorLastSeen(numId: NumId, lvl: number): { pos: number; count: number } | undefined {
    const key = toKey(numId);
    const startOverridden = compact
      ? (compactStartSettings(key, lvl)?.startOverridden ?? false)
      : (startsMap?.[key]?.[lvl]?.startOverridden ?? false);
    if (startOverridden) {
      if (compact) return compactLastSeen(compactState.lastSeenByNumId, key, lvl);
      return lastSeenByNumIdMap[key]?.[lvl];
    }
    const abstractKey = compact ? toKey(compactAbstractId(key)) : toKey(abstractIdMap[key]);
    if (compact) return compactLastSeen(compactState.lastSeenByAbstractId, abstractKey, lvl);
    return lastSeenByAbstractIdMap[abstractKey]?.[lvl];
  }

  function getPreviousFromMap(
    levelData: CounterLevelMap,
    pos: number,
  ): { previousPos: number | null; previousCount: number } {
    let previousPos: number | null = null;
    for (const key of Object.keys(levelData)) {
      const candidate = Number(key);
      if (!Number.isFinite(candidate) || candidate >= pos) continue;
      if (previousPos == null || candidate > previousPos) {
        previousPos = candidate;
      }
    }
    if (previousPos == null) return { previousPos: null, previousCount: 0 };
    return { previousPos, previousCount: levelData[previousPos] ?? 0 };
  }

  function wasRestarted(numId: NumId, level: number, previousPos: number, pos: number, restart?: number): boolean {
    const ancestorLimit = restart != null && restart >= 0 && restart <= level ? restart : level;
    for (let ancestor = 0; ancestor < ancestorLimit; ancestor++) {
      const ancestorPos = compact
        ? ancestorLastSeen(numId, ancestor)?.pos
        : getPreviousFromMap(effectiveAncestorLevelData(numId, ancestor), pos).previousPos;
      if (ancestorPos != null && ancestorPos > previousPos && ancestorPos < pos) return true;
    }
    return false;
  }

  return {
    setStartSettings(numId, level, startValue, restartValue, startOverridden = false): void {
      validateNumId(numId);
      validateLevel(level);
      validateStartValue(startValue);
      if (restartValue != null) {
        validateRestartValue(restartValue);
      }
      const key = toKey(numId);
      const settings: StartSettings = {
        start: startValue,
        ...(restartValue != null ? { restart: restartValue } : {}),
        startOverridden,
      };
      if (compact) {
        setCompactStartSettings(key, level, settings);
        return;
      }
      if (!startsMap[key]) startsMap[key] = {};
      startsMap[key][level] = settings;
    },

    ensureStartSettings(numId, level, startValue, restartValue, startOverridden = false): void {
      validateNumId(numId);
      validateLevel(level);
      validateStartValue(startValue);
      if (restartValue != null) {
        validateRestartValue(restartValue);
      }
      const key = toKey(numId);
      const settings: StartSettings = {
        start: startValue,
        ...(restartValue != null ? { restart: restartValue } : {}),
        startOverridden,
      };
      if (compact) {
        if (compactStartSettings(key, level) != null) return;
        setCompactStartSettings(key, level, settings);
        return;
      }
      if (startsMap[key]?.[level] != null) return;
      if (!startsMap[key]) startsMap[key] = {};
      startsMap[key][level] = settings;
    },

    setCounter(numId, level, pos, value, abstractId): boolean {
      validateNumId(numId);
      validateLevel(level);
      validatePosition(pos);
      validateCounterValue(value);

      const key = toKey(numId);
      const abstractKey =
        abstractId != null
          ? toKey(abstractId)
          : compact
            ? toKey(compactAbstractId(key) ?? key)
            : toKey(abstractIdMap[key] ?? key);
      if (compact) setCompactAbstractId(key, abstractKey);
      else abstractIdMap[key] = abstractKey;

      const compactAbstractCounter = compact
        ? compactLastSeen(compactState.lastSeenByAbstractId, abstractKey, level)
        : undefined;
      const initializesSharedCounter = compact
        ? compactAbstractCounter == null
        : abstractCountersMap[abstractKey]?.[level] == null;

      if (!compact) {
        if (!countersMap[key]) countersMap[key] = {};
        if (!countersMap[key][level]) countersMap[key][level] = {};
        countersMap[key][level][pos] = value;

        if (!abstractCountersMap[abstractKey]) abstractCountersMap[abstractKey] = {};
        if (!abstractCountersMap[abstractKey][level]) abstractCountersMap[abstractKey][level] = {};
        abstractCountersMap[abstractKey][level][pos] = value;

        delete pathCache[key];
      }

      if (!cacheEnabled) return initializesSharedCounter;
      if (compact) {
        if (!compactAbstractCounter || pos > compactAbstractCounter.pos) {
          setCompactLastSeen('lastSeenByAbstractId', abstractKey, level, { pos, count: value });
        }
        const lastSeenNum = compactLastSeen(compactState.lastSeenByNumId, key, level);
        if (!lastSeenNum || pos > lastSeenNum.pos) {
          setCompactLastSeen('lastSeenByNumId', key, level, { pos, count: value });
        }
        return initializesSharedCounter;
      }
      if (!lastSeenByAbstractIdMap[abstractKey]) lastSeenByAbstractIdMap[abstractKey] = {};
      const lastSeenAbs = lastSeenByAbstractIdMap[abstractKey][level];
      if (!lastSeenAbs || pos > lastSeenAbs.pos) {
        lastSeenByAbstractIdMap[abstractKey][level] = { pos, count: value };
      }
      if (!lastSeenByNumIdMap[key]) lastSeenByNumIdMap[key] = {};
      const lastSeenNum = lastSeenByNumIdMap[key][level];
      if (!lastSeenNum || pos > lastSeenNum.pos) {
        lastSeenByNumIdMap[key][level] = { pos, count: value };
      }
      return initializesSharedCounter;
    },

    recordImplicitAncestors(numId, level, pos) {
      const key = toKey(numId);
      let changes: ImplicitAncestorChanges | undefined;
      for (let ancestor = 0; ancestor < level; ancestor++) {
        const settings = compact ? compactStartSettings(key, ancestor) : startsMap[key]?.[ancestor];
        if (!settings || settings.startOverridden) continue;

        let previousPos: number | null;
        if (cacheEnabled) {
          previousPos = ancestorLastSeen(numId, ancestor)?.pos ?? null;
          if (previousPos != null && previousPos >= pos) continue;
        } else {
          const counters = effectiveAncestorLevelData(numId, ancestor);
          if (counters[pos] != null) continue;
          previousPos = getPreviousFromMap(counters, pos).previousPos;
        }
        if (previousPos != null && !wasRestarted(numId, ancestor, previousPos, pos, settings.restart)) continue;

        const initialized = this.setCounter(numId, ancestor, pos, settings.start);
        if (initialized || previousPos != null) {
          changes ??= {};
          if (initialized) (changes.initializedLevels ??= []).push(ancestor);
          if (previousPos != null) changes.restartedLevel ??= ancestor;
        }
      }
      return changes;
    },

    getCounter(numId, level, pos): number | null {
      validateNumId(numId);
      validateLevel(level);
      validatePosition(pos);
      const key = toKey(numId);
      if (compact) {
        const lsNum = compactLastSeen(compactState.lastSeenByNumId, key, level);
        if (lsNum && lsNum.pos === pos) return lsNum.count;
        const abstractKey = toKey(compactAbstractId(key));
        const lsAbs = compactLastSeen(compactState.lastSeenByAbstractId, abstractKey, level);
        if (lsAbs && lsAbs.pos === pos) return lsAbs.count;
        return null;
      }
      return countersMap[key]?.[level]?.[pos] ?? null;
    },

    calculateCounter(numId, level, pos, abstractId): number {
      validateNumId(numId);
      validateLevel(level);
      validatePosition(pos);

      const key = toKey(numId);
      const abstractKey =
        abstractId != null
          ? toKey(abstractId)
          : compact
            ? toKey(compactAbstractId(key) ?? key)
            : toKey(abstractIdMap[key] ?? key);
      if (compact) setCompactAbstractId(key, abstractKey);
      else abstractIdMap[key] = abstractKey;

      const startSettings = compact ? compactStartSettings(key, level) : startsMap?.[key]?.[level];
      const startValue = startSettings?.start ?? 1;
      const restartSetting = startSettings?.restart;
      const startOverridden = startSettings?.startOverridden ?? false;

      let previousPos: number | null = null;
      let previousCount = startValue - 1;

      if (cacheEnabled) {
        const cachedLast = compact
          ? startOverridden
            ? compactLastSeen(compactState.lastSeenByNumId, key, level)
            : compactLastSeen(compactState.lastSeenByAbstractId, abstractKey, level)
          : startOverridden
            ? lastSeenByNumIdMap?.[key]?.[level]
            : lastSeenByAbstractIdMap?.[abstractKey]?.[level];
        if (cachedLast && cachedLast.pos < pos) {
          previousPos = cachedLast.pos;
          previousCount = cachedLast.count;
        }
      }

      if (previousPos == null && !cacheEnabled) {
        const levelData = effectiveLevelData(numId, level);
        const prev = getPreviousFromMap(levelData, pos);
        if (prev.previousPos != null) {
          previousPos = prev.previousPos;
          previousCount = prev.previousCount;
        }
      }

      if (restartSetting === 0) {
        return safeIncrement(previousCount);
      }

      if (previousPos == null) {
        return startValue;
      }

      return wasRestarted(numId, level, previousPos, pos, restartSetting) ? startValue : safeIncrement(previousCount);
    },

    getAncestorsPath(numId, level, pos): number[] {
      validateNumId(numId);
      validateLevel(level);
      validatePosition(pos);

      const key = toKey(numId);

      if (compact) {
        const path: number[] = [];
        for (let lvl = 0; lvl < level; lvl++) {
          const settings = compactStartSettings(key, lvl);
          const last = ancestorLastSeen(numId, lvl);
          path.push(
            last && last.pos < pos && !wasRestarted(numId, lvl, last.pos, pos, settings?.restart)
              ? last.count
              : (settings?.start ?? 1),
          );
        }
        return path;
      }

      if (cacheEnabled) {
        const cached = pathCache[key]?.[level]?.[pos];
        if (cached) return [...cached];
      }

      const path: number[] = [];
      for (let lvl = 0; lvl < level; lvl++) {
        const settings = startsMap[key]?.[lvl];
        const { previousCount, previousPos } = getPreviousFromMap(effectiveAncestorLevelData(numId, lvl), pos);
        path.push(
          previousPos != null && !wasRestarted(numId, lvl, previousPos, pos, settings?.restart)
            ? previousCount
            : (settings?.start ?? 1),
        );
      }

      if (cacheEnabled) {
        if (!pathCache[key]) pathCache[key] = {};
        if (!pathCache[key][level]) pathCache[key][level] = {};
        pathCache[key][level][pos] = [...path];
      }
      return path;
    },

    calculatePath(numId, level, pos): number[] {
      validateNumId(numId);
      validateLevel(level);
      validatePosition(pos);
      const path = this.getAncestorsPath(numId, level, pos);
      const myCounter = this.getCounter(numId, level, pos);
      if (myCounter != null) {
        path.push(myCounter);
      }
      return path;
    },

    getCountersMap(): CounterMap {
      return countersMap;
    },

    exportSnapshot(): NumberingManagerSnapshot {
      if (compact) {
        const materialized = materializeCompactState();
        return structuredClone({
          ...materialized,
          countersMap: {},
          abstractCountersMap: {},
        });
      }
      return structuredClone({
        startsMap,
        countersMap,
        abstractCountersMap,
        abstractIdMap,
        lastSeenByAbstractIdMap,
        lastSeenByNumIdMap,
      });
    },

    restoreSnapshot(snapshot: NumberingManagerSnapshot | null): void {
      if (!snapshot) {
        startsMap = {};
        compactState = EMPTY_COMPACT_STATE;
        clearRuntimeState();
        return;
      }
      if (compact) {
        restoreCompactState(snapshot);
        startsMap = {};
        countersMap = {};
        abstractCountersMap = {};
        abstractIdMap = {};
        lastSeenByAbstractIdMap = {};
        lastSeenByNumIdMap = {};
        pathCache = {};
        return;
      }
      startsMap = structuredClone(snapshot.startsMap);
      countersMap = structuredClone(snapshot.countersMap);
      abstractCountersMap = structuredClone(snapshot.abstractCountersMap);
      abstractIdMap = structuredClone(snapshot.abstractIdMap);
      lastSeenByAbstractIdMap = structuredClone(snapshot.lastSeenByAbstractIdMap);
      lastSeenByNumIdMap = structuredClone(snapshot.lastSeenByNumIdMap);
      pathCache = {};
    },

    captureCursor(): NumberingCursor {
      if (!compact) {
        throw new Error('captureCursor: compact mode is required; call enableCompactMode() first');
      }
      const payload = {} as NumberingCursorPayload;
      Object.defineProperty(payload, 'state', {
        value: compactState,
        enumerable: false,
        configurable: false,
        writable: false,
      });
      Object.defineProperty(payload, NUMBERING_CURSOR_BRAND, {
        value: true,
        enumerable: false,
        configurable: false,
        writable: false,
      });
      return Object.freeze(payload) as unknown as NumberingCursor;
    },

    restoreCursor(cursor): void {
      if (!compact) {
        throw new Error('restoreCursor: compact mode is required; call enableCompactMode() first');
      }
      if (!cursor) {
        startsMap = {};
        compactState = EMPTY_COMPACT_STATE;
        clearRuntimeState();
        return;
      }
      if (!(cursor as unknown as Record<symbol, unknown>)[NUMBERING_CURSOR_BRAND]) {
        throw new Error('restoreCursor: foreign or serialized numbering cursor rejected (missing same-realm brand)');
      }
      const payload = cursor as unknown as NumberingCursorPayload;
      compactState = payload.state;
      countersMap = {};
      abstractCountersMap = {};
      pathCache = {};
    },

    _clearCache(): void {
      clearRuntimeState();
    },

    enableCache(): void {
      if (compact) {
        startsMap = materializeCompactState().startsMap;
      }
      cacheEnabled = true;
      compact = false;
      compactState = EMPTY_COMPACT_STATE;
      clearRuntimeState();
    },

    disableCache(): void {
      if (compact) {
        startsMap = materializeCompactState().startsMap;
      }
      cacheEnabled = false;
      compact = false;
      compactState = EMPTY_COMPACT_STATE;
      clearRuntimeState();
    },

    enableCompactMode(): void {
      const startsToCarry = compact ? materializeCompactState().startsMap : structuredClone(startsMap);
      cacheEnabled = true;
      compact = true;
      compactState = EMPTY_COMPACT_STATE;
      clearRuntimeState();
      startsMap = {};
      for (const [scope, levels] of Object.entries(startsToCarry)) {
        for (const [level, settings] of Object.entries(levels)) {
          setCompactStartSettings(scope, Number(level), { ...settings });
        }
      }
    },

    clearAllState(): void {
      startsMap = {};
      compactState = EMPTY_COMPACT_STATE;
      clearRuntimeState();
    },
  };
}
