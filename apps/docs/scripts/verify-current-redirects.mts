#!/usr/bin/env node

import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { REPROBE_DELAYS_MS, isShippedPage, reprobeLines, reprobeRounds, type Reprobe } from './verify-route-matrix.mts';

const scriptPath = fileURLToPath(import.meta.url);
const scriptDirectory = dirname(scriptPath);
const defaultRedirectsPath = resolve(scriptDirectory, '../out/_redirects');
const v1SectionMarker = '# V1 route dispositions';
const defaultConcurrency = 12;
const defaultRequestTimeoutMs = 25_000;
const maxAttempts = 3;
const defaultRetryDelayMs = 2_000;

export type RedirectRule = { source: string; destination: string; status: number };
export type RedirectProbeResult = RedirectRule & { failure?: string; reprobes?: Reprobe[] };
type FetchLike = (input: URL, init: RequestInit) => Promise<Response>;
type FetchOutcome = { error: unknown } | { response: Response };
type ProbeOptions = { origin: string; fetchImpl: FetchLike; requestTimeoutMs: number; retryDelayMs: number };

const isTransientStatus = (status: number) => status >= 500;
const isMissingAnswer = (failure: string | undefined) =>
  failure !== undefined && /^(got status (404|5\d\d)|destination returned (404|5\d\d) )/u.test(failure);
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const messageOf = (error: unknown) =>
  typeof error === 'object' && error !== null && 'message' in error ? error.message : undefined;

export function parseCurrentRedirectRules(contents: string) {
  const rules: RedirectRule[] = [];
  let reachedV1Section = false;

  for (const [index, rawLine] of contents.split(/\r?\n/u).entries()) {
    const line = rawLine.trim();
    if (line.startsWith(v1SectionMarker)) {
      reachedV1Section = true;
      break;
    }
    if (!line || line.startsWith('#')) continue;

    const fields = line.split(/\s+/u);
    if (fields.length !== 3) {
      throw new Error(`Invalid redirect rule on line ${index + 1}: ${line}`);
    }

    const [source, destination, statusText] = fields;
    const status = Number(statusText);
    if (!source.startsWith('/') || !destination.startsWith('/')) {
      throw new Error(`Redirect on line ${index + 1} must use paths on this deployment: ${line}`);
    }
    if (status !== 301 && status !== 302) {
      throw new Error(`Redirect status must be 301 or 302 on line ${index + 1}: ${line}`);
    }

    rules.push({ source, destination, status });
  }

  if (!reachedV1Section) {
    throw new Error(`Missing "${v1SectionMarker}" marker; cannot separate current redirects from V1 redirects.`);
  }

  return rules;
}

async function cancelBody(response: Response) {
  try {
    await response.body?.cancel();
  } catch {}
}

async function fetchWithRetry(
  url: URL,
  redirect: RequestRedirect,
  { fetchImpl, requestTimeoutMs, retryDelayMs }: ProbeOptions,
): Promise<FetchOutcome> {
  for (let attempt = 1; ; attempt++) {
    const isLastAttempt = attempt === maxAttempts;
    let response: Response;
    try {
      response = await fetchImpl(url, { redirect, signal: AbortSignal.timeout(requestTimeoutMs) });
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

async function probeRedirect(rule: RedirectRule, options: ProbeOptions): Promise<RedirectProbeResult> {
  const requested = new URL(rule.source, options.origin);
  const expected = new URL(rule.destination, options.origin);

  const manual = await fetchWithRetry(requested, 'manual', options);
  if ('error' in manual) {
    return { ...rule, failure: `request failed: ${messageOf(manual.error)}` };
  }
  let response = manual.response;

  const location = response.headers.get('location');
  const receivedStatus = response.status;
  await cancelBody(response);

  if (receivedStatus !== rule.status) {
    return { ...rule, failure: `got status ${receivedStatus}` };
  }
  if (!location) {
    return { ...rule, failure: 'response has no Location header' };
  }

  const receivedDestination = new URL(location, requested);
  if (receivedDestination.href !== expected.href) {
    return { ...rule, failure: `got Location ${receivedDestination.href}` };
  }

  const followed = await fetchWithRetry(requested, 'follow', options);
  if ('error' in followed) {
    return { ...rule, failure: `redirect failed: ${messageOf(followed.error)}` };
  }
  response = followed.response;

  const finalStatus = response.status;
  const finalUrl = response.url;
  await cancelBody(response);

  if (finalStatus !== 200) {
    return { ...rule, failure: `destination returned ${finalStatus} at ${finalUrl}` };
  }
  if (finalUrl !== expected.href) {
    return { ...rule, failure: `finished at ${finalUrl}` };
  }

  return { ...rule };
}

export async function probeCurrentRedirects(
  rules: RedirectRule[],
  {
    origin,
    fetchImpl = fetch,
    concurrency = defaultConcurrency,
    requestTimeoutMs = defaultRequestTimeoutMs,
    retryDelayMs = defaultRetryDelayMs,
    reprobeDelaysMs = REPROBE_DELAYS_MS,
    isShipped = isShippedPage,
    sleep = wait,
  }: {
    origin: string;
    fetchImpl?: FetchLike;
    concurrency?: number;
    requestTimeoutMs?: number;
    retryDelayMs?: number;
    reprobeDelaysMs?: number[];
    isShipped?: (path: string) => boolean;
    sleep?: (ms: number) => Promise<unknown>;
  },
) {
  const options = { origin: new URL(origin).origin, fetchImpl, requestTimeoutMs, retryDelayMs };
  const inBatches = async (items: RedirectRule[]) => {
    const probed: RedirectProbeResult[] = [];
    for (let index = 0; index < items.length; index += concurrency) {
      probed.push(
        ...(await Promise.all(items.slice(index, index + concurrency).map((rule) => probeRedirect(rule, options)))),
      );
    }
    return probed;
  };

  const results = await inBatches(rules);
  const eligible = results.flatMap((result, index) =>
    isMissingAnswer(result.failure) && isShipped(result.destination) ? [index] : [],
  );
  return reprobeRounds(rules, results, eligible, inBatches, { reprobeDelaysMs, sleep });
}

async function main() {
  const origin = new URL(process.argv[2] ?? 'https://superdoc-docs-next.pages.dev').origin;
  const redirectsPath = resolve(process.argv[3] ?? defaultRedirectsPath);
  const rules = parseCurrentRedirectRules(await readFile(redirectsPath, 'utf8'));

  process.stdout.write(`Probing ${rules.length} redirects from ${redirectsPath} against ${origin}\n`);
  const results = await probeCurrentRedirects(rules, { origin });
  const failures = results.filter((result) => result.failure);

  for (const { source, destination, status, failure } of failures) {
    process.stdout.write(`  ${source}: expected ${status} -> ${destination}; ${failure}\n`);
  }
  const reprobed = results.filter((result) => result.reprobes);
  for (const line of reprobeLines(reprobed)) process.stdout.write(line);

  process.stdout.write(
    `\n${results.length - failures.length}/${results.length} deployed redirects passed; ` +
      `${reprobed.length} redirect(s) to a shipped page needed a re-probe\n`,
  );
  if (failures.length > 0) process.exitCode = 1;
}

const invokedScript = process.argv[1] ? resolve(process.argv[1]) : undefined;
if (invokedScript === scriptPath) {
  main().catch((error: unknown) => {
    process.stderr.write(`Redirect verification failed: ${messageOf(error)}\n`);

    process.exitCode = 1;
  });
}
