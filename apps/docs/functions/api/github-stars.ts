import { repositoryApiUrl } from '../../lib/site-url';

interface Env {
  GITHUB_TOKEN?: string;
}

interface Context {
  request: Request;
  env: Env;
  waitUntil(promise: Promise<unknown>): void;
}

export async function onRequestGet(context: Context) {
  const cache = await caches.open('github-stars');
  const cacheKey = new Request(new URL('/api/github-stars', context.request.url));
  const cached = await cache.match(cacheKey);
  if (cached) {
    const body: unknown = await cached.clone().json();
    return typeof body === 'object' && body !== null && 'error' in body ? failureResponse(body.error) : cached;
  }

  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'superdoc-docs',
  };
  if (context.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${context.env.GITHUB_TOKEN}`;

  const upstream = await fetch(repositoryApiUrl, { headers });
  const data: unknown = upstream.ok ? await upstream.json() : null;
  if (
    typeof data !== 'object' ||
    data === null ||
    !('stargazers_count' in data) ||
    typeof data.stargazers_count !== 'number'
  ) {
    const error = `GitHub answered ${upstream.status}`;
    const retryMarker = Response.json(
      { error },
      { headers: { 'Cache-Control': `max-age=${retryDelaySeconds(upstream.headers)}` } },
    );
    context.waitUntil(cache.put(cacheKey, retryMarker));
    return failureResponse(error);
  }

  const response = Response.json(
    { stars: data.stargazers_count },
    { headers: { 'Cache-Control': 'public, max-age=3600' } },
  );
  context.waitUntil(cache.put(cacheKey, response.clone()));
  return response;
}

function retryDelaySeconds(headers: Headers) {
  const retryAfter = Number(headers.get('retry-after'));
  const reset = Number(headers.get('x-ratelimit-reset'));
  let seconds = 60;
  if (retryAfter > 0) seconds = retryAfter;
  else if (headers.get('x-ratelimit-remaining') === '0' && reset > 0) seconds = reset - Date.now() / 1000;
  return Math.ceil(Math.max(seconds, 60));
}

function failureResponse(error: unknown) {
  return Response.json({ error }, { status: 502, headers: { 'Cache-Control': 'no-store' } });
}
