import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { isRecord } from './lib/object-guards.mts';

export const BUILD_TIMING_SCHEMA = 'superdoc-build-timing.v1';
export const BUILD_TIMING_CLOCK_METHOD = 'node:perf_hooks/performance.now';
export const BUILD_TIMING_FILE_ENV = 'SUPERDOC_BUILD_TIMING_FILE';

export const BUILD_TIMING_TARGETS = Object.freeze([
  'engine',
  'public',
  'candidate',
  'protection',
  'pack',
  'release',
  'verify',
  'benchmark',
] as const);

export const CACHE_DISPOSITIONS = Object.freeze(['recomputed', 'hit', 'miss', 'bypassed', 'not-applicable'] as const);

export const STAGE_VERDICTS = Object.freeze(['ok', 'failed', 'incomplete'] as const);

export type BuildTimingTarget = (typeof BUILD_TIMING_TARGETS)[number];
export type CacheDisposition = (typeof CACHE_DISPOSITIONS)[number];
export type StageVerdict = (typeof STAGE_VERDICTS)[number];

export type CacheInfo = Record<string, unknown> & { disposition: CacheDisposition };

export interface StageRecord {
  id: string;
  parentId: string | null;
  label: string;
  ordinal: number;
  startOffsetMs: number;
  durationMs: number | null;
  verdict: StageVerdict;
  command: string | null;
  cache: CacheInfo;
  io: unknown;
  error: string | null;
}

export interface TransformRecord {
  path: string;
  target: string;
  queuedAtOffsetMs: number;
  startedAtOffsetMs: number;
  finishedAtOffsetMs: number;
  durationMs: number;
  schedulerDelayMs: number;
  inputBytes: number | null | undefined;
  outputBytes: number | null | undefined;
  inputSha256: string | null;
  cache: CacheInfo;
  destinations: number;
}

export interface StageOptions {
  parentId?: string | null;
  label?: string;
  command?: string | null;
  cache?: unknown;
}

export interface StageEndOptions {
  verdict?: string;
  io?: unknown;
  cache?: unknown;
  error?: unknown;
}

export interface StageHandle {
  end(options?: StageEndOptions): StageRecord;
}

export interface TransformInput {
  path: string;
  target: string;
  queuedAtOffsetMs: number;
  startedAtOffsetMs: number;
  finishedAtOffsetMs: number;
  inputBytes?: number | null;
  outputBytes?: number | null;
  inputSha256?: string | null;
  cache?: unknown;
  destinations?: number;
}

export interface TransformStage {
  concurrency?: number | null;
  stageWallMs?: number | null;
}

export interface FinalizeOptions {
  status?: string;
  transformStage?: TransformStage | null;
  resources?: unknown;
}

export interface ObfuscationSummary {
  transformCount: number;
  concurrency: number | null;
  stageWallMs: number | null;
  sumTransformDurationsMs: number;
  idealizedLowerBoundMs: number | null;
  maxSchedulerDelayMs: number;
  sumSchedulerDelayMs: number;
  totalInputBytes: number;
  totalOutputBytes: number;
  longestTransform: {
    path: string;
    durationMs: number;
    inputBytes: number | null | undefined;
    note: string;
  };
}

export interface TimingSummary {
  stageCount: number;
  topStagesByDuration: { id: string; durationMs: number }[];
  explainedTopLevelMs: number;
  unexplainedResidualMs: number;
  obfuscation?: ObfuscationSummary;
}

export interface BuildTimingPayload {
  schema: typeof BUILD_TIMING_SCHEMA;
  clock: { method: typeof BUILD_TIMING_CLOCK_METHOD; unit: 'ms' };
  target: BuildTimingTarget;
  command: string;
  argv: readonly string[];
  meta: unknown;
  startedAtIso: string;
  finishedAtIso: string;
  outerDurationMs: number;
  status: StageVerdict;
  stages: StageRecord[];
  transforms: TransformRecord[];
  resources: unknown;
  summary: TimingSummary;
}

export interface BuildTimingWriteResult {
  payload: BuildTimingPayload;
  filePath: string | null;
  sha256: string;
}

interface TimedSpan {
  startOffsetMs: number | null;
  durationMs: number | null;
}

type StageWork<T> = () => T | Promise<T>;

const TASK_PARTITION_NOTE =
  'current task-partition lower bound for the observed schedule; not an irreducible algorithmic floor';

function assertOneOf<T extends string>(value: unknown, allowed: readonly T[], label: string): asserts value is T {
  if (!allowed.some((item) => item === value)) {
    throw new Error(`${label} must be one of ${allowed.join(', ')}; got ${JSON.stringify(value)}`);
  }
}

function readCache(value: unknown, label: string): CacheInfo {
  const fields: Record<string, unknown> = isRecord(value) ? value : {};
  const disposition = fields.disposition;
  assertOneOf(disposition, CACHE_DISPOSITIONS, label);
  return { ...fields, disposition };
}

function finiteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function errorText(error: unknown): string {
  return String(isRecord(error) ? (error.message ?? error) : error);
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}

export function intervalUnionMs(spans: readonly TimedSpan[]): number {
  const sorted = spans
    .flatMap(({ startOffsetMs, durationMs }): [number, number][] =>
      finiteNumber(startOffsetMs) && finiteNumber(durationMs) ? [[startOffsetMs, startOffsetMs + durationMs]] : [],
    )
    .sort((a, b) => a[0] - b[0]);
  let total = 0;
  let cursorEnd = -Infinity;
  for (const [start, end] of sorted) {
    if (end <= cursorEnd) continue;
    total += end - Math.max(start, cursorEnd);
    cursorEnd = end;
  }
  return total;
}

export function startBuildTiming({
  target,
  command,
  argv = [],
  meta = {},
}: {
  target: string;
  command: string;
  argv?: readonly string[];
  meta?: unknown;
}) {
  assertOneOf(target, BUILD_TIMING_TARGETS, 'timing target');
  const timingTarget = target;
  if (typeof command !== 'string' || command.length === 0) {
    throw new Error('timing command identity is required');
  }

  const startedAtIso = new Date().toISOString();
  const originMs = performance.now();
  const stages: StageRecord[] = [];
  const openStages = new Map<string, StageRecord>();
  const transforms: TransformRecord[] = [];
  let nextStageOrdinal = 0;
  let finalized: BuildTimingPayload | null = null;

  function now(): number {
    return performance.now() - originMs;
  }

  function toOffset(absolutePerfMs: number): number {
    return absolutePerfMs - originMs;
  }

  function startStage(
    id: string,
    { parentId = null, label = id, command: stageCommand = null, cache = null }: StageOptions = {},
  ): StageHandle {
    if (finalized) throw new Error(`cannot start stage ${id} after finalize`);
    if (openStages.has(id)) throw new Error(`stage id already open: ${id}`);
    if (stages.some((stage) => stage.id === id)) throw new Error(`stage id already used: ${id}`);
    const startCache = cache ? readCache(cache, `stage ${id} cache disposition`) : null;
    const record: StageRecord = {
      id,
      parentId,
      label,
      ordinal: nextStageOrdinal++,
      startOffsetMs: round(now()),
      durationMs: null,
      verdict: 'incomplete',
      command: stageCommand,
      cache: startCache ?? { disposition: 'not-applicable' },
      io: null,
      error: null,
    };
    stages.push(record);
    openStages.set(id, record);
    return {
      end({ verdict = 'ok', io = null, cache: endCache = null, error = null }: StageEndOptions = {}) {
        assertOneOf(verdict, STAGE_VERDICTS, `stage ${id} verdict`);
        if (!openStages.delete(id)) throw new Error(`stage not open: ${id}`);
        record.durationMs = round(now() - record.startOffsetMs);
        record.verdict = verdict;
        if (io) record.io = io;
        if (endCache) {
          record.cache = readCache(endCache, `stage ${id} cache disposition`);
        }
        if (error) record.error = errorText(error);
        return record;
      },
    };
  }

  async function stage<T>(id: string, options: StageOptions | StageWork<T>, fn?: StageWork<T>): Promise<T> {
    const work = typeof options === 'function' ? options : fn;
    const handle = startStage(id, typeof options === 'function' ? {} : options);
    try {
      if (!work) throw new TypeError('fn is not a function');
      const result = await work();
      const fields: Record<string, unknown> = isRecord(result) ? result : {};
      handle.end({ verdict: 'ok', io: fields.timingIo ?? null, cache: fields.timingCache ?? null });
      return result;
    } catch (error) {
      handle.end({ verdict: 'failed', error });
      throw error;
    }
  }

  function addTransform({
    path: relativePath,
    target: transformTarget,
    queuedAtOffsetMs,
    startedAtOffsetMs,
    finishedAtOffsetMs,
    inputBytes,
    outputBytes,
    inputSha256 = null,
    cache = { disposition: 'recomputed' },
    destinations = 1,
  }: TransformInput): void {
    const transformCache = readCache(cache, `transform ${relativePath} cache disposition`);
    transforms.push({
      path: relativePath,
      target: transformTarget,
      queuedAtOffsetMs: round(queuedAtOffsetMs),
      startedAtOffsetMs: round(startedAtOffsetMs),
      finishedAtOffsetMs: round(finishedAtOffsetMs),
      durationMs: round(finishedAtOffsetMs - startedAtOffsetMs),
      schedulerDelayMs: round(startedAtOffsetMs - queuedAtOffsetMs),
      inputBytes,
      outputBytes,
      inputSha256,
      cache: transformCache,
      destinations,
    });
  }

  function summarize(outerDurationMs: number, transformStage: TransformStage | null): TimingSummary {
    const topLevel = stages.filter((stageRecord) => stageRecord.parentId === null && stageRecord.durationMs !== null);
    const explainedMs = intervalUnionMs(topLevel);
    const summary: TimingSummary = {
      stageCount: stages.length,
      topStagesByDuration: [...stages]
        .filter((stageRecord): stageRecord is StageRecord & { durationMs: number } => stageRecord.durationMs !== null)
        .sort((a, b) => b.durationMs - a.durationMs)
        .slice(0, 5)
        .map(({ id, durationMs }) => ({ id, durationMs })),
      explainedTopLevelMs: round(explainedMs),
      unexplainedResidualMs: round(Math.max(0, outerDurationMs - explainedMs)),
    };
    if (transforms.length > 0) {
      const durations = transforms.map((transform) => transform.durationMs);
      const longest = transforms.reduce((best, transform) =>
        transform.durationMs > best.durationMs ? transform : best,
      );
      const sumDurations = durations.reduce((total, duration) => total + duration, 0);
      const concurrency = transformStage?.concurrency ?? null;
      summary.obfuscation = {
        transformCount: transforms.length,
        concurrency,
        stageWallMs: transformStage?.stageWallMs ?? null,
        sumTransformDurationsMs: round(sumDurations),
        idealizedLowerBoundMs:
          concurrency && concurrency > 0 ? round(Math.max(longest.durationMs, sumDurations / concurrency)) : null,
        maxSchedulerDelayMs: round(Math.max(...transforms.map((transform) => transform.schedulerDelayMs))),
        sumSchedulerDelayMs: round(transforms.reduce((total, transform) => total + transform.schedulerDelayMs, 0)),
        totalInputBytes: transforms.reduce((total, transform) => total + (transform.inputBytes ?? 0), 0),
        totalOutputBytes: transforms.reduce((total, transform) => total + (transform.outputBytes ?? 0), 0),
        longestTransform: {
          path: longest.path,
          durationMs: longest.durationMs,
          inputBytes: longest.inputBytes,
          note: TASK_PARTITION_NOTE,
        },
      };
    }
    return summary;
  }

  function finalize({
    status = 'ok',
    transformStage = null,
    resources = null,
  }: FinalizeOptions = {}): BuildTimingPayload {
    assertOneOf(
      status,
      STAGE_VERDICTS.map((verdict) => (verdict === 'incomplete' ? 'incomplete' : verdict)),
      'payload status',
    );
    if (finalized) return finalized;
    const outerDurationMs = round(now());
    for (const record of openStages.values()) {
      record.durationMs = round(now() - record.startOffsetMs);
      record.verdict = 'incomplete';
    }
    openStages.clear();
    finalized = {
      schema: BUILD_TIMING_SCHEMA,
      clock: { method: BUILD_TIMING_CLOCK_METHOD, unit: 'ms' },
      target: timingTarget,
      command,
      argv,
      meta,
      startedAtIso,
      finishedAtIso: new Date().toISOString(),
      outerDurationMs,
      status,
      stages,
      transforms,
      resources: resources ?? { cpu: 'unavailable', peakRss: 'unavailable' },
      summary: summarize(outerDurationMs, transformStage),
    };
    return finalized;
  }

  function write(filePath?: string | null, options: FinalizeOptions = {}): BuildTimingWriteResult {
    const payload = finalized ?? finalize(options);
    const resolved = filePath ?? process.env[BUILD_TIMING_FILE_ENV];
    if (!resolved) return { payload, filePath: null, sha256: sha256Json(payload) };
    mkdirSync(path.dirname(resolved), { recursive: true });
    const rendered = `${JSON.stringify(payload, null, 2)}\n`;
    writeFileSync(resolved, rendered);
    return { payload, filePath: resolved, sha256: createHash('sha256').update(rendered).digest('hex') };
  }

  return { startStage, stage, addTransform, finalize, write, now, toOffset };
}

export function sha256Json(payload: unknown): string {
  return createHash('sha256')
    .update(`${JSON.stringify(payload, null, 2)}\n`)
    .digest('hex');
}

export function validateBuildTimingPayload(payload: unknown): true {
  if (!isRecord(payload) || payload.schema !== BUILD_TIMING_SCHEMA) {
    throw new Error(`timing payload schema must be ${BUILD_TIMING_SCHEMA}`);
  }
  const clock: Record<string, unknown> = isRecord(payload.clock) ? payload.clock : {};
  if (clock.method !== BUILD_TIMING_CLOCK_METHOD || clock.unit !== 'ms') {
    throw new Error('timing payload clock method/unit is not the supported monotonic clock');
  }
  assertOneOf(payload.target, BUILD_TIMING_TARGETS, 'timing target');
  assertOneOf(payload.status, STAGE_VERDICTS, 'timing status');
  if (typeof payload.command !== 'string' || payload.command.length === 0) {
    throw new Error('timing payload command identity missing');
  }
  if (!finiteNumber(payload.outerDurationMs) || payload.outerDurationMs < 0) {
    throw new Error('timing payload outerDurationMs must be a non-negative number');
  }
  if (!Array.isArray(payload.stages)) throw new Error('timing payload stages must be an array');
  const ids = new Set<unknown>();
  for (const entry of payload.stages) {
    const stage: Record<string, unknown> = isRecord(entry) ? entry : {};
    if (typeof stage.id !== 'string' || stage.id.length === 0) throw new Error('stage id missing');
    if (ids.has(stage.id)) throw new Error(`duplicate stage id: ${stage.id}`);
    ids.add(stage.id);
    if (stage.parentId !== null && !ids.has(stage.parentId)) {
      throw new Error(`stage ${stage.id} references unknown parent ${String(stage.parentId)}`);
    }
    assertOneOf(stage.verdict, STAGE_VERDICTS, `stage ${stage.id} verdict`);
    const stageCache: Record<string, unknown> = isRecord(stage.cache) ? stage.cache : {};
    assertOneOf(stageCache.disposition, CACHE_DISPOSITIONS, `stage ${stage.id} cache disposition`);
    if (!finiteNumber(stage.startOffsetMs) || stage.startOffsetMs < 0) {
      throw new Error(`stage ${stage.id} startOffsetMs invalid`);
    }
    if (stage.durationMs !== null && (!finiteNumber(stage.durationMs) || stage.durationMs < 0)) {
      throw new Error(`stage ${stage.id} durationMs invalid`);
    }
  }
  if (!Array.isArray(payload.transforms)) throw new Error('timing payload transforms must be an array');
  for (const entry of payload.transforms) {
    const transform: Record<string, unknown> = isRecord(entry) ? entry : {};
    if (typeof transform.path !== 'string') throw new Error('transform path missing');
    const transformCache: Record<string, unknown> = isRecord(transform.cache) ? transform.cache : {};
    assertOneOf(transformCache.disposition, CACHE_DISPOSITIONS, `transform ${transform.path} cache disposition`);
    for (const field of ['queuedAtOffsetMs', 'startedAtOffsetMs', 'finishedAtOffsetMs', 'durationMs']) {
      if (!finiteNumber(transform[field])) throw new Error(`transform ${transform.path} ${field} invalid`);
    }
  }
  const summary: Record<string, unknown> = isRecord(payload.summary) ? payload.summary : {};
  const obfuscation = isRecord(summary.obfuscation) ? summary.obfuscation : null;
  const longestTransform: Record<string, unknown> =
    obfuscation && isRecord(obfuscation.longestTransform) ? obfuscation.longestTransform : {};
  if (summary.obfuscation && longestTransform.note !== TASK_PARTITION_NOTE) {
    throw new Error('obfuscation summary must label the longest transform as the current task-partition lower bound');
  }
  return true;
}
