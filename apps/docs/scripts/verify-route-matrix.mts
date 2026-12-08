import { existsSync, statSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { archiveHost, parseDispositions } from './v1-routes.mts';

type ProbeResponse = { status: number; url: string; body: { cancel(): Promise<void> } | null };
type ProbeFetch = (input: string, init: RequestInit) => Promise<ProbeResponse>;
type ProbeTarget = { source: string; kind: string; destination?: string };
export type Reprobe = { afterMs: number; failure?: string };
export type ProbeResult = { source: string; kind: string; landed?: string; failure?: string; reprobes?: Reprobe[] };

const here = fileURLToPath(new URL('.', import.meta.url));
const dispositionsPath = `${here}../config/v1-dispositions.json`;
const shippedDirectory = `${here}../out`;
const origin = new URL(process.argv[2] ?? 'https://superdoc-docs-next.pages.dev').origin;

const concurrency = 12;
const requestTimeoutMs = 25_000;
const maxAttempts = 3;
const defaultRetryDelayMs = 2_000;
export const REPROBE_DELAYS_MS = [5_000, 10_000, 20_000, 45_000];

export const isShippedPage = (path: string, directory = shippedDirectory) => {
  const file = join(directory, path);
  return existsSync(join(file, 'index.html')) || (!path.endsWith('/') && existsSync(file) && statSync(file).isFile());
};

const isTransientStatus = (status: number) => status >= 500;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const messageOf = (error: unknown) =>
  typeof error === 'object' && error !== null && 'message' in error ? error.message : undefined;

async function cancelBody(response: ProbeResponse) {
  try {
    await response.body?.cancel();
  } catch {}
}

function stripTrailingSlash(value: string) {
  return value.length > 1 ? value.replace(/\/$/u, '') : value;
}

function samePath(left: string, right: string) {
  return stripTrailingSlash(left) === stripTrailingSlash(right);
}

async function fetchFollowingRetries(
  requested: string,
  fetchImpl: ProbeFetch,
  retryDelayMs: number,
): Promise<{ error: unknown } | { response: ProbeResponse }> {
  for (let attempt = 1; ; attempt++) {
    const isLastAttempt = attempt === maxAttempts;
    let response: ProbeResponse;
    try {
      response = await fetchImpl(requested, {
        redirect: 'follow',
        signal: AbortSignal.timeout(requestTimeoutMs),
      });
    } catch (error) {
      if (isLastAttempt) return { error };
      await wait(retryDelayMs);
      continue;
    }
    if (isLastAttempt || !isTransientStatus(response.status)) return { response };
    await cancelBody(response);
    await wait(retryDelayMs);
  }
}

type ProbeOptions = { probeOrigin?: string; fetchImpl?: ProbeFetch; retryDelayMs?: number };
type ProbeAllOptions = ProbeOptions & {
  reprobeDelaysMs?: number[];
  isShipped?: (path: string) => boolean;
  sleep?: (ms: number) => Promise<unknown>;
};

export async function probe(
  { source, kind, destination }: ProbeTarget,
  { probeOrigin = origin, fetchImpl = fetch, retryDelayMs = defaultRetryDelayMs }: ProbeOptions = {},
): Promise<ProbeResult> {
  const requested = `${probeOrigin}${source}`;
  const outcome = await fetchFollowingRetries(requested, fetchImpl, retryDelayMs);
  if ('error' in outcome) return { source, kind, failure: `request failed: ${messageOf(outcome.error)}` };
  const { response } = outcome;

  const final = new URL(response.url);
  const status = response.status;
  await cancelBody(response);
  const landed = `${final.origin}${final.pathname}`;

  if (kind === 'retired') {
    if (status !== 404) return { source, kind, landed, failure: `expected 404, got ${status}` };
    if (final.origin !== probeOrigin) return { source, kind, landed, failure: `a retired route left ${probeOrigin}` };
    return { source, kind, landed };
  }

  if (status !== 200) {
    return { source, kind, landed, failure: `final status ${status}` };
  }

  const expectedOrigin = kind === 'archive' ? archiveHost : probeOrigin;
  if (final.origin !== expectedOrigin) {
    return { source, kind, landed, failure: `a ${kind} route left ${expectedOrigin}` };
  }

  if (kind === 'v2' && destination && !samePath(final.pathname, destination)) {
    return { source, kind, landed, failure: `expected ${destination}` };
  }

  return { source, kind, landed };
}

async function inBatches<T, R>(items: T[], task: (item: T) => Promise<R>) {
  const results: R[] = [];
  for (let index = 0; index < items.length; index += concurrency) {
    results.push(...(await Promise.all(items.slice(index, index + concurrency).map(task))));
  }
  return results;
}

export async function reprobeRounds<T, R extends { failure?: string; reprobes?: Reprobe[] }>(
  items: T[],
  results: R[],
  eligible: number[],
  probeBatch: (items: T[]) => Promise<R[]>,
  {
    reprobeDelaysMs = REPROBE_DELAYS_MS,
    sleep = wait,
  }: { reprobeDelaysMs?: number[]; sleep?: (ms: number) => Promise<unknown> } = {},
) {
  let pending = eligible;
  for (const index of pending) results[index] = { ...results[index], reprobes: [] };
  for (const afterMs of reprobeDelaysMs) {
    if (pending.length === 0) break;
    await sleep(afterMs);
    const round = await probeBatch(pending.map((index) => items[index]));
    pending = pending.filter((index, position) => {
      const next = round[position];
      const reprobes: Reprobe[] = [...(results[index].reprobes ?? []), { afterMs, failure: next.failure }];
      results[index] = next.failure ? { ...results[index], reprobes } : { ...next, reprobes };
      return Boolean(next.failure);
    });
  }
  return results;
}

export const reprobeLines = (results: { source: string; reprobes?: Reprobe[] }[]) =>
  results.flatMap(({ source, reprobes = [] }) =>
    reprobes.map(({ afterMs, failure }) => `  re-probed ${source} after ${afterMs / 1000} s: ${failure ?? 'passed'}\n`),
  );

export async function probeAll(targets: ProbeTarget[], options: ProbeAllOptions = {}) {
  const { isShipped = isShippedPage } = options;
  const probeBatch = (items: ProbeTarget[]) => inBatches(items, (target) => probe(target, options));
  const results = await probeBatch(targets);
  const eligible = targets.flatMap((target, index) =>
    results[index].failure?.startsWith('final status ') &&
    target.kind === 'v2' &&
    target.destination !== undefined &&
    isShipped(target.destination)
      ? [index]
      : [],
  );
  return reprobeRounds(targets, results, eligible, probeBatch, options);
}

export const INTENDED_MERGES = new Map([
  ['/resources/security', ['/guides/general/security', '/resources/security']],
  ['/editor/custom-ui/controller-setup', ['/editor/custom-ui/controller-setup', '/editor/custom-ui/react-setup']],
]);

export function collapsedRoutes(results: ProbeResult[]) {
  const byLanding = new Map<string, string[]>();
  for (const { landed, source, kind } of results) {
    if (!landed || kind !== 'v2') continue;
    byLanding.set(landed, [...(byLanding.get(landed) ?? []), source]);
  }
  return [...byLanding.entries()].filter(([landing, sources]) => {
    if (sources.length <= 1) return false;
    const intended = INTENDED_MERGES.get(stripTrailingSlash(new URL(landing).pathname));
    if (!intended) return true;
    return [...sources].sort().join() !== [...intended].sort().join();
  });
}

async function run() {
  const dispositions = [...parseDispositions(JSON.parse(await readFile(dispositionsPath, 'utf8'))).values()];

  process.stdout.write(`Probing ${dispositions.length} V1 routes against ${origin}\n`);

  const results = await probeAll(dispositions);
  const failures = results.filter((result) => result.failure);
  const collapsed = collapsedRoutes(results);

  for (const { source, kind, landed, failure } of failures) {
    process.stdout.write(`  ${kind} ${source} -> ${landed ?? 'no response'}: ${failure}\n`);
  }
  const reprobed = results.filter((result) => result.reprobes);
  for (const line of reprobeLines(reprobed)) process.stdout.write(line);
  for (const [landing, sources] of collapsed) {
    process.stdout.write(`  ${sources.length} routes collapse onto ${landing}: ${sources.join(', ')}\n`);
  }

  const archived = results.filter((result) => result.kind === 'archive').length;
  const retired = results.filter((result) => result.kind === 'retired').length;
  process.stdout.write(
    `\n${results.length - failures.length}/${results.length} routes land where the registry says ` +
      `(${archived} on the archive, ${retired} retired, ${results.length - archived - retired} here); ` +
      `${reprobed.length} shipped route(s) needed a re-probe\n`,
  );

  if (failures.length > 0 || collapsed.length > 0) process.exit(1);
}

const invokedScript = process.argv[1] ? resolve(process.argv[1]) : undefined;
if (invokedScript === fileURLToPath(import.meta.url)) await run();
