#!/usr/bin/env node

import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isRecord } from './lib/object-guards.mts';

type FetchFn = (input: string | URL, init?: RequestInit) => Promise<Response>;

interface GithubUser {
  avatarUrl: string;
  databaseId: number | null;
  login: string;
}

interface HistoryCommit {
  oid: string;
  authors: { nodes: Array<{ user: GithubUser | null }>; pageInfo: { hasNextPage: boolean } };
}

interface CommitObject {
  oid: string;
  history: { nodes: HistoryCommit[]; pageInfo: { endCursor: string | null; hasNextPage: boolean } };
}

export interface Contributor {
  avatarUrl: string;
  contributions: number;
  id: number | string;
  login: string;
}

export interface RenderableContributor extends Contributor {
  avatarDataUrl?: string;
}

const publicRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const defaultOutput = path.join(publicRoot, 'assets', 'contributors.svg');
const defaultRepository = 'superdoc/docx-editor';
const defaultRefs = ['refs/heads/main', 'refs/heads/v1'];
const botLoginsReportedAsUsers = new Set(['claude', 'copilot', 'cursoragent', 'semantic-release-bot']);
const supportedAvatarTypes = new Set(['image/gif', 'image/jpeg', 'image/png', 'image/webp']);

const historyQuery = `
  query ContributorHistory($owner: String!, $name: String!, $expression: String!, $cursor: String) {
    repository(owner: $owner, name: $name) {
      object(expression: $expression) {
        ... on Commit {
          oid
          history(first: 100, after: $cursor) {
            nodes {
              oid
              authors(first: 20) {
                nodes {
                  user {
                    avatarUrl
                    databaseId
                    login
                  }
                }
                pageInfo {
                  hasNextPage
                }
              }
            }
            pageInfo {
              endCursor
              hasNextPage
            }
          }
        }
      }
    }
  }
`;

function parseRepository(repository: string): { owner: string; name: string } {
  const [owner, name, extra] = repository.split('/');
  if (!owner || !name || extra) throw new Error(`Expected repository in owner/name form, received '${repository}'.`);
  return { owner, name };
}

function isBot(login: string): boolean {
  const normalized = login.toLowerCase();
  return normalized.endsWith('[bot]') || botLoginsReportedAsUsers.has(normalized);
}

function field(value: unknown, ...keys: string[]): unknown {
  let current = value;
  for (const key of keys) {
    if (!isRecord(current)) return undefined;
    current = current[key];
  }
  return current;
}

function malformed(what: string): TypeError {
  return new TypeError(`GitHub GraphQL returned a malformed ${what}.`);
}

function parseUser(value: unknown): GithubUser | null {
  if (!value) return null;
  if (
    !isRecord(value) ||
    typeof value.avatarUrl !== 'string' ||
    (typeof value.databaseId !== 'number' && value.databaseId !== null) ||
    typeof value.login !== 'string'
  ) {
    throw malformed('commit author');
  }
  return { avatarUrl: value.avatarUrl, databaseId: value.databaseId, login: value.login };
}

function parseHistoryCommit(value: unknown): HistoryCommit {
  const authors = field(value, 'authors', 'nodes');
  if (!isRecord(value) || typeof value.oid !== 'string' || !Array.isArray(authors)) throw malformed('commit');
  return {
    oid: value.oid,
    authors: {
      nodes: authors.map((author: unknown) => ({ user: parseUser(field(author, 'user')) })),
      pageInfo: { hasNextPage: Boolean(field(value, 'authors', 'pageInfo', 'hasNextPage')) },
    },
  };
}

function parseCommitObject(value: unknown): CommitObject | null {
  if (!value) return null;
  const nodes = field(value, 'history', 'nodes');
  if (!isRecord(value) || typeof value.oid !== 'string' || !Array.isArray(nodes)) throw malformed('commit history');
  const endCursor = field(value, 'history', 'pageInfo', 'endCursor');
  return {
    oid: value.oid,
    history: {
      nodes: nodes.map(parseHistoryCommit),
      pageInfo: {
        endCursor: typeof endCursor === 'string' ? endCursor : null,
        hasNextPage: Boolean(field(value, 'history', 'pageInfo', 'hasNextPage')),
      },
    },
  };
}

async function githubGraphql({
  fetchFn,
  token,
  variables,
}: {
  fetchFn: FetchFn;
  token: string;
  variables: Record<string, string | null>;
}): Promise<CommitObject | null> {
  const response = await fetchFn('https://api.github.com/graphql', {
    method: 'POST',
    headers: {
      accept: 'application/vnd.github+json',
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
      'user-agent': 'superdoc-contributor-generator',
      'x-github-api-version': '2022-11-28',
    },
    body: JSON.stringify({ query: historyQuery, variables }),
  });

  if (!response.ok) throw new Error(`GitHub GraphQL request failed with HTTP ${response.status}.`);
  const body: unknown = await response.json();
  const errors = field(body, 'errors');
  if (Array.isArray(errors) && errors.length)
    throw new Error(
      `GitHub GraphQL request failed: ${errors.map((error: unknown) => field(error, 'message')).join('; ')}`,
    );
  return parseCommitObject(field(body, 'data', 'repository', 'object'));
}

export async function collectContributors({
  fetchFn = fetch,
  repository = defaultRepository,
  refs = defaultRefs,
  token,
}: { fetchFn?: FetchFn; repository?: string; refs?: readonly string[]; token?: string } = {}): Promise<Contributor[]> {
  if (!token) throw new Error('GITHUB_TOKEN or GH_TOKEN is required.');
  const { owner, name } = parseRepository(repository);
  const commits = new Set<string>();
  const contributors = new Map<number | string, Contributor>();

  for (const expression of refs) {
    let cursor: string | null = null;
    let resolvedExpression = expression;
    do {
      const commitObject = await githubGraphql({
        fetchFn,
        token,
        variables: { owner, name, expression: resolvedExpression, cursor },
      });
      if (!commitObject) throw new Error(`GitHub ref '${expression}' does not resolve to a commit.`);
      resolvedExpression = commitObject.oid;
      const { history } = commitObject;

      for (const commit of history.nodes) {
        if (commits.has(commit.oid)) continue;
        commits.add(commit.oid);
        if (commit.authors.pageInfo.hasNextPage) {
          throw new Error(
            `Commit '${commit.oid}' has more than 20 authors; pagination is required before it can be counted safely.`,
          );
        }

        const authors = new Set<number | string>();
        for (const { user } of commit.authors.nodes) {
          if (!user || isBot(user.login)) continue;
          const id = user.databaseId ?? `login-${user.login}`;
          if (authors.has(id)) continue;
          authors.add(id);
          const existing = contributors.get(id);
          contributors.set(id, {
            avatarUrl: user.avatarUrl,
            contributions: (existing?.contributions ?? 0) + 1,
            id,
            login: user.login,
          });
        }
      }

      cursor = history.pageInfo.hasNextPage ? history.pageInfo.endCursor : null;
    } while (cursor);
  }

  return [...contributors.values()].sort((left, right) => {
    if (left.contributions !== right.contributions) return right.contributions - left.contributions;
    const normalizedLeft = left.login.toLowerCase();
    const normalizedRight = right.login.toLowerCase();
    if (normalizedLeft !== normalizedRight) return normalizedLeft < normalizedRight ? -1 : 1;
    return left.login < right.login ? -1 : left.login > right.login ? 1 : 0;
  });
}

async function mapConcurrent<T, R>(
  items: readonly T[],
  limit: number,
  transform: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let nextIndex = 0;

  async function worker(): Promise<void> {
    while (nextIndex < items.length) {
      const index = nextIndex;
      nextIndex += 1;
      results[index] = await transform(items[index], index);
    }
  }

  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => worker()));
  return results;
}

export async function embedAvatars<T extends Contributor>(
  contributors: readonly T[],
  { fetchFn = fetch }: { fetchFn?: FetchFn } = {},
): Promise<Array<T & { avatarDataUrl: string }>> {
  return mapConcurrent(contributors, 8, async (contributor) => {
    const avatar = new URL(contributor.avatarUrl);
    avatar.searchParams.set('size', '128');
    const response = await fetchFn(avatar);
    if (!response.ok)
      throw new Error(`Could not download the avatar for ${contributor.login}: HTTP ${response.status}.`);
    const contentType = response.headers.get('content-type')?.split(';')[0];
    if (contentType === undefined || !supportedAvatarTypes.has(contentType)) {
      throw new Error(`Avatar for ${contributor.login} has unsupported content type '${contentType ?? 'missing'}'.`);
    }
    const encoded = Buffer.from(await response.arrayBuffer()).toString('base64');
    return {
      ...contributor,
      avatarDataUrl: `data:${contentType};base64,${encoded}`,
    };
  });
}

function escapeXml(value: unknown): string {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

export function renderContributorSvg(
  contributors: readonly RenderableContributor[],
  { columns = 12, itemSize = 64, gap = 4 }: { columns?: number; itemSize?: number; gap?: number } = {},
): string {
  if (contributors.length === 0) throw new Error('Cannot render an empty contributor list.');
  const usedColumns = Math.min(columns, contributors.length);
  const rows = Math.ceil(contributors.length / columns);
  const width = usedColumns * itemSize + Math.max(0, usedColumns - 1) * gap;
  const height = rows * itemSize + Math.max(0, rows - 1) * gap;
  const items = contributors.map((contributor, index) => {
    if (!contributor.avatarDataUrl) throw new Error(`Contributor '${contributor.login}' has no embedded avatar.`);
    const x = (index % columns) * (itemSize + gap);
    const y = Math.floor(index / columns) * (itemSize + gap);
    const clipId = `avatar-${contributor.id}`;
    return [
      `  <g transform="translate(${x} ${y})">`,
      `    <title>${escapeXml(contributor.login)} — ${contributor.contributions} contribution${contributor.contributions === 1 ? '' : 's'}</title>`,
      `    <clipPath id="${clipId}"><circle cx="${itemSize / 2}" cy="${itemSize / 2}" r="${itemSize / 2}" /></clipPath>`,
      `    <image width="${itemSize}" height="${itemSize}" clip-path="url(#${clipId})" href="${escapeXml(contributor.avatarDataUrl)}" />`,
      '  </g>',
    ].join('\n');
  });

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="SuperDoc contributors across V1 and V2">`,
    '  <title>SuperDoc contributors across V1 and V2</title>',
    ...items,
    '</svg>',
    '',
  ].join('\n');
}

export async function generateContributors({
  fetchFn = fetch,
  output = defaultOutput,
  repository = process.env.GITHUB_REPOSITORY || defaultRepository,
  refs = defaultRefs,
  token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN,
}: {
  fetchFn?: FetchFn;
  output?: string;
  repository?: string;
  refs?: readonly string[];
  token?: string;
} = {}): Promise<{ contributors: number; output: string }> {
  const contributors = await collectContributors({
    fetchFn,
    repository,
    refs,
    token,
  });
  const withAvatars = await embedAvatars(contributors, { fetchFn });
  await mkdir(path.dirname(output), { recursive: true });
  await writeFile(output, renderContributorSvg(withAvatars), 'utf8');
  return { contributors: withAvatars.length, output };
}

if (path.resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  const result = await generateContributors();
  console.log(`Wrote ${result.contributors} contributors to ${path.relative(publicRoot, result.output)}.`);
}
