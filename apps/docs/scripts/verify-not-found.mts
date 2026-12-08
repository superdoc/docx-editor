import { archiveHost } from './v1-routes.mts';

const origin = new URL(process.argv[2] ?? 'https://superdoc-docs-next.pages.dev').origin;

const unknownPaths = [
  '/this/does/not/exist/',
  '/ai/agents/architecture-xyz/',
  '/getting-started/nope/',
  '/docs/editor/quickstart-gone/',
];

const navigationPatterns = [
  /location\.href\s*=/u,
  /location\.replace\(/u,
  /location\.assign\(/u,
  /<meta[^>]+http-equiv=["']?refresh/iu,
];

const failures: string[] = [];
const messageOf = (error: unknown) =>
  typeof error === 'object' && error !== null && 'message' in error ? error.message : undefined;

for (const path of unknownPaths) {
  const url = `${origin}${path}`;
  let response;
  try {
    response = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(20_000) });
  } catch (error) {
    failures.push(`${path}: request failed: ${messageOf(error)}`);

    continue;
  }

  if (response.status !== 404) {
    failures.push(`${path}: expected 404, got ${response.status} at ${response.url}`);
    continue;
  }

  const body = await response.text();

  for (const pattern of navigationPatterns) {
    if (pattern.test(body)) failures.push(`${path}: the document navigates away (${pattern})`);
  }
  if (!/noindex/iu.test(body)) failures.push(`${path}: missing noindex`);
  if (!body.includes(archiveHost)) failures.push(`${path}: no ${archiveHost} recovery link`);
  if (!/_next\/static/u.test(body)) failures.push(`${path}: no client bundle, so suggestions cannot run`);
}

const searchIndexPath = '/api/search.json';
const searchIndex = await fetch(`${origin}${searchIndexPath}`, {
  headers: { 'Accept-Encoding': 'br, gzip' },
  signal: AbortSignal.timeout(30_000),
});
if (!searchIndex.ok) {
  failures.push(`${searchIndexPath}: expected 200, got ${searchIndex.status}`);
} else {
  const contentType = searchIndex.headers.get('content-type') ?? '';
  const contentEncoding = searchIndex.headers.get('content-encoding') ?? '';
  if (!contentType.startsWith('application/json')) {
    failures.push(`${searchIndexPath}: expected application/json, got ${contentType || 'no content type'}`);
  }
  if (!/^(br|gzip)$/u.test(contentEncoding)) {
    failures.push(
      `${searchIndexPath}: expected a compressed response, got ${contentEncoding || 'no content encoding'}`,
    );
  }
  if ((await searchIndex.text()).length < 1000) {
    failures.push(`${searchIndexPath}: the index is too small to contain the documentation`);
  }
}

const pageList = await fetch(`${origin}/api/pages.json`, { signal: AbortSignal.timeout(20_000) });
if (!pageList.ok) {
  failures.push(`/api/pages.json: expected 200, got ${pageList.status}`);
} else {
  const pages: unknown = await pageList.json();
  if (!Array.isArray(pages) || pages.length < 10) {
    failures.push('/api/pages.json: the page list is too small to contain the documentation');
  }
}

for (const failure of failures) process.stdout.write(`  ${failure}\n`);
process.stdout.write(
  failures.length === 0
    ? `${unknownPaths.length}/${unknownPaths.length} unknown URLs return 404 with recovery and no redirect\n`
    : `\n${failures.length} problems across ${unknownPaths.length} unknown URLs\n`,
);

if (failures.length > 0) process.exit(1);
