import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { onRequestGet } from '../functions/api/github-stars.ts';
import { repositoryApiUrl } from '../lib/site-url.ts';

const realFetch = globalThis.fetch;
type CachedEntry = { response: Response; maxAge: number; expires: number };
type UpstreamCall = { url: RequestInfo | URL; headers: Headers };
let cached = new Map<string, CachedEntry>();
let upstreamCalls: UpstreamCall[] = [];
let clock = 0;

function requestKey(request: RequestInfo | URL): string {
  return request instanceof Request ? request.url : request.toString();
}

function unsupported(): never {
  throw new Error('The GitHub stars function does not use this cache method');
}

class FakeCache implements Cache {
  async match(request: RequestInfo | URL): Promise<Response | undefined> {
    const entry = cached.get(requestKey(request));
    return entry && clock < entry.expires ? entry.response.clone() : undefined;
  }

  async put(request: RequestInfo | URL, response: Response): Promise<void> {
    if (response.status >= 400) return;
    const maxAge = Number(/max-age=(\d+)/.exec(response.headers.get('Cache-Control') ?? '')?.[1]);
    cached.set(requestKey(request), { response, maxAge, expires: clock + maxAge });
  }

  add(): Promise<void> {
    return unsupported();
  }

  addAll(): Promise<void> {
    return unsupported();
  }

  delete(): Promise<boolean> {
    return unsupported();
  }

  keys(): Promise<ReadonlyArray<Request>> {
    return unsupported();
  }

  matchAll(): Promise<ReadonlyArray<Response>> {
    return unsupported();
  }
}

class FakeCacheStorage implements CacheStorage {
  async open(): Promise<Cache> {
    return new FakeCache();
  }

  delete(): Promise<boolean> {
    return unsupported();
  }

  has(): Promise<boolean> {
    return unsupported();
  }

  keys(): Promise<string[]> {
    return unsupported();
  }

  match(): Promise<Response | undefined> {
    return unsupported();
  }
}

function cachedMaxAge(url: string): number {
  const entry = cached.get(url);
  assert.ok(entry, `expected a cached entry for ${url}`);
  return entry.maxAge;
}

beforeEach(() => {
  cached = new Map();
  upstreamCalls = [];
  clock = 0;
  globalThis.caches = new FakeCacheStorage();
});

afterEach(() => {
  globalThis.fetch = realFetch;
  Reflect.deleteProperty(globalThis, 'caches');
});

function githubAnswers(...responses: Array<() => Response>): void {
  globalThis.fetch = async (url, init) => {
    upstreamCalls.push({ url, headers: new Headers(init?.headers) });
    const next = responses.shift();
    if (!next) throw new TypeError('No GitHub answer is queued');
    return next();
  };
}

async function request(path = '/api/github-stars', env: { GITHUB_TOKEN?: string } = {}): Promise<Response> {
  const pending: Promise<unknown>[] = [];
  const response = await onRequestGet({
    request: new Request(`https://docs.example${path}`),
    env,
    waitUntil: (promise) => pending.push(promise),
  });
  await Promise.all(pending);
  return response;
}

test('serves the star count and answers repeat requests from the cache', async () => {
  githubAnswers(() => Response.json({ stargazers_count: 1105 }));

  const first = await request('/api/github-stars', { GITHUB_TOKEN: 'abc' });
  assert.equal(first.status, 200);
  assert.deepEqual(await first.json(), { stars: 1105 });
  assert.equal(first.headers.get('Cache-Control'), 'public, max-age=3600');
  assert.equal(upstreamCalls[0].url, repositoryApiUrl);
  assert.equal(upstreamCalls[0].headers.get('Authorization'), 'Bearer abc');
  assert.ok(upstreamCalls[0].headers.get('User-Agent'), 'GitHub rejects API requests without a User-Agent');

  const second = await request();
  assert.deepEqual(await second.json(), { stars: 1105 });
  assert.equal(upstreamCalls.length, 1);
});

test('omits Authorization when no token is configured', async () => {
  githubAnswers(() => Response.json({ stargazers_count: 1105 }));
  await request();
  assert.equal(upstreamCalls[0].headers.get('Authorization'), null);
});

test('a rate limit is honored: GitHub is not asked again until its retry window passes', async () => {
  githubAnswers(
    () => Response.json({ message: 'API rate limit exceeded' }, { status: 403, headers: { 'retry-after': '120' } }),
    () => Response.json({ stargazers_count: 1105 }),
  );

  const limited = await request();
  assert.equal(limited.status, 502);
  const limitedBody: unknown = await limited.json();
  assert.ok(
    typeof limitedBody === 'object' &&
      limitedBody !== null &&
      'error' in limitedBody &&
      typeof limitedBody.error === 'string',
  );
  assert.match(limitedBody.error, /403/);
  assert.equal(limited.headers.get('Cache-Control'), 'no-store');

  clock = 119;
  const stillLimited = await request();
  assert.equal(stillLimited.status, 502);
  assert.equal(stillLimited.headers.get('Cache-Control'), 'no-store');
  assert.equal(upstreamCalls.length, 1);

  clock = 120;
  const recovered = await request();
  assert.deepEqual(await recovered.json(), { stars: 1105 });
  assert.equal(upstreamCalls.length, 2);
});

test('waits for x-ratelimit-reset once the limit is spent', async () => {
  githubAnswers(
    () =>
      new Response(null, {
        status: 403,
        headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(Math.floor(Date.now() / 1000) + 600) },
      }),
  );
  await request();
  assert.ok(Math.abs(cachedMaxAge('https://docs.example/api/github-stars') - 600) <= 1);
});

test('a retry window longer than the success lifetime is waited out in full', async () => {
  githubAnswers(
    () => new Response(null, { status: 429, headers: { 'retry-after': '7200' } }),
    () => Response.json({ stargazers_count: 1105 }),
  );
  await request();

  clock = 7199;
  assert.equal((await request()).status, 502);
  assert.equal(upstreamCalls.length, 1);

  clock = 7200;
  assert.deepEqual(await (await request()).json(), { stars: 1105 });
  assert.equal(upstreamCalls.length, 2);
});

test('any other failure waits at least a minute before asking again', async () => {
  githubAnswers(
    () => Response.json({ message: 'unexpected shape' }),
    () => new Response(null, { status: 500 }),
  );

  const malformed = await request();
  assert.equal(malformed.status, 502);
  assert.equal(cachedMaxAge('https://docs.example/api/github-stars'), 60);

  clock = 60;
  const serverError = await request();
  const failure: unknown = await serverError.json();
  assert.ok(typeof failure === 'object' && failure !== null && 'error' in failure && typeof failure.error === 'string');
  assert.match(failure.error, /500/);
  assert.equal(upstreamCalls.length, 2);
});

test('a query string cannot bypass the cache and force a GitHub call', async () => {
  githubAnswers(() => Response.json({ stargazers_count: 1105 }));
  await request();

  for (const path of ['/api/github-stars?bust=1', '/api/github-stars?bust=2']) {
    const response = await request(path);
    assert.deepEqual(await response.json(), { stars: 1105 });
  }
  assert.equal(upstreamCalls.length, 1);
});
