#!/usr/bin/env node

import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const defaultPublicRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const routePattern = /^[a-z0-9]+(?:-[a-z0-9]+)*(?:\/[a-z0-9]+(?:-[a-z0-9]+)*)*$/;
const reservedFirstSegments = new Set(['404', 'api', 'assets', 'docs', 'health', 'index', 'live', 'source']);
interface GitRefContext {
  commit: string;
  publishedPath: string;
  repoRoot: string;
}

export interface GoLinkOptions {
  baselineRef?: string | undefined;
  historyRef?: string | undefined;
}

const compatibilityAliases: Record<string, string> = {
  react: 'examples/react',
  vanilla: 'examples/vanilla',
};

function field(value: unknown, key: string): unknown {
  return typeof value === 'object' && value !== null ? Reflect.get(value, key) : undefined;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

function readJson(file: string, label: string, problems: string[]): unknown {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch (error) {
    problems.push(`${label}: invalid JSON (${errorMessage(error)})`);
    return null;
  }
}

function readJsonText(text: string, label: string, problems: string[]): unknown {
  try {
    return JSON.parse(text);
  } catch (error) {
    problems.push(`${label}: invalid JSON (${errorMessage(error)})`);
    return null;
  }
}

function runGit(cwd: string, args: string[]) {
  return spawnSync('git', args, { cwd, encoding: 'utf8' });
}

function resolveGitRef(publicRoot: string, ref: string, label: string, problems: string[]): GitRefContext | null {
  const resolvedPublicRoot = realpathSync(publicRoot);
  const repoRootResult = runGit(resolvedPublicRoot, ['rev-parse', '--show-toplevel']);
  if (repoRootResult.status !== 0) {
    problems.push(`go-links/published-routes.json: cannot find the Git repository for ${label} '${ref}'`);
    return null;
  }

  const repoRoot = realpathSync(repoRootResult.stdout.trim());
  const commitResult = runGit(repoRoot, ['rev-parse', '--verify', '--end-of-options', `${ref}^{commit}`]);
  if (commitResult.status !== 0) {
    problems.push(`go-links/published-routes.json: ${label} '${ref}' does not exist`);
    return null;
  }

  const publishedPath = path.relative(repoRoot, path.join(resolvedPublicRoot, 'go-links', 'published-routes.json'));
  return {
    commit: commitResult.stdout.trim(),
    publishedPath: publishedPath.split(path.sep).join('/'),
    repoRoot,
  };
}

function readPublishedRoutesAtObject(
  context: GitRefContext,
  commit: string,
  label: string,
  problems: string[],
): string[] | null {
  const { publishedPath, repoRoot } = context;
  const object = `${commit}:${publishedPath}`;
  const existsResult = runGit(repoRoot, ['cat-file', '-e', object]);
  if (existsResult.status !== 0) return null;

  const showResult = runGit(repoRoot, ['show', object]);
  if (showResult.status !== 0) {
    problems.push(`go-links/published-routes.json: cannot read permanent routes from ${label}`);
    return null;
  }

  const published = readJsonText(showResult.stdout, `go-links/published-routes.json at ${label}`, problems);
  if (!isStringArray(published)) {
    problems.push(`go-links/published-routes.json at ${label}: expected an array of route strings`);
    return null;
  }
  return published;
}

function readPublishedRoutesAtRef(publicRoot: string, baselineRef: string, problems: string[]): string[] | null {
  const context = resolveGitRef(publicRoot, baselineRef, 'baseline ref', problems);
  if (!context) return null;
  return readPublishedRoutesAtObject(context, context.commit, `baseline '${baselineRef}'`, problems);
}

function readPublishedRouteHistory(publicRoot: string, historyRef: string, problems: string[]): string[] | null {
  const context = resolveGitRef(publicRoot, historyRef, 'history ref', problems);
  if (!context) return null;

  const { commit, publishedPath, repoRoot } = context;
  const historyResult = runGit(repoRoot, ['rev-list', commit, '--', publishedPath]);
  if (historyResult.status !== 0) {
    problems.push(`go-links/published-routes.json: cannot read route history from '${historyRef}'`);
    return null;
  }

  const routes = new Set<string>();
  for (const historicalCommit of historyResult.stdout.trim().split('\n').filter(Boolean)) {
    const published = readPublishedRoutesAtObject(
      context,
      historicalCommit,
      `commit '${historicalCommit}' in history '${historyRef}'`,
      problems,
    );
    for (const route of published ?? []) routes.add(route);
  }
  return [...routes];
}

function effectiveDestination(entry: unknown, defaults: unknown): string {
  return JSON.stringify({
    repository: field(entry, 'repository') ?? field(defaults, 'repository'),
    ref: field(entry, 'ref') ?? field(defaults, 'ref'),
    path: field(entry, 'path'),
  });
}

export function findGoLinkProblems(
  publicRoot: string = defaultPublicRoot,
  { baselineRef, historyRef }: GoLinkOptions = {},
): string[] {
  const problems: string[] = [];
  const goLinksRoot = path.join(publicRoot, 'go-links');
  const config = readJson(path.join(goLinksRoot, 'linkkeeper.json'), 'go-links/linkkeeper.json', problems);
  const registry = readJson(path.join(goLinksRoot, 'links.json'), 'go-links/links.json', problems);
  const published = readJson(
    path.join(goLinksRoot, 'published-routes.json'),
    'go-links/published-routes.json',
    problems,
  );
  const retiredPath = path.join(goLinksRoot, 'retired-routes.json');
  const retired = existsSync(retiredPath) ? readJson(retiredPath, 'go-links/retired-routes.json', problems) : [];
  const retiredRoutes = new Set<string>();
  if (!isStringArray(retired) || retired.some((route) => !routePattern.test(route))) {
    problems.push('go-links/retired-routes.json: expected an array of valid route strings');
  } else if (
    new Set(retired).size !== retired.length ||
    JSON.stringify(retired) !== JSON.stringify([...retired].sort())
  ) {
    problems.push('go-links/retired-routes.json: routes must be unique and sorted');
  } else {
    for (const route of retired) retiredRoutes.add(route);
  }

  const configLinks = field(config, 'links');
  if (
    config &&
    (field(configLinks, 'repo') !== 'superdoc/docx-editor' || field(configLinks, 'file') !== 'go-links/links.json')
  ) {
    problems.push('go-links/linkkeeper.json: must read go-links/links.json from superdoc/docx-editor');
  }
  if (!registry || !published) return problems;
  if (!isStringArray(published)) {
    problems.push('go-links/published-routes.json: expected an array of route strings');
    return problems;
  }
  const links = field(registry, 'links');
  if (!links || typeof links !== 'object' || Array.isArray(links)) {
    problems.push('go-links/links.json: links must be an object');
    return problems;
  }

  const routes = Object.keys(links).sort();
  const recorded = [...published].sort();
  for (const route of retiredRoutes) {
    if (routes.includes(route) || recorded.includes(route)) {
      problems.push(`${route}: retired route must be absent from the live registry and published routes`);
    }
  }
  if (new Set(recorded).size !== recorded.length) {
    problems.push('go-links/published-routes.json: routes must be unique');
  }
  if (JSON.stringify(published) !== JSON.stringify(recorded)) {
    problems.push('go-links/published-routes.json: routes must be sorted');
  }

  for (const route of recorded.filter((route) => !routes.includes(route))) {
    problems.push(`${route}: published route is missing from go-links/links.json`);
  }
  for (const route of routes.filter((route) => !recorded.includes(route))) {
    problems.push(`${route}: add new route to go-links/published-routes.json before publishing it`);
  }

  if (baselineRef) {
    const baselineRoutes = readPublishedRoutesAtRef(publicRoot, baselineRef, problems);
    for (const route of baselineRoutes ?? []) {
      if (!recorded.includes(route) && !retiredRoutes.has(route)) {
        problems.push(`${route}: permanent route was removed from go-links/published-routes.json`);
      }
    }
  }
  if (historyRef) {
    const historicalRoutes = readPublishedRouteHistory(publicRoot, historyRef, problems);
    for (const route of historicalRoutes ?? []) {
      if (!recorded.includes(route) && !retiredRoutes.has(route)) {
        problems.push(`${route}: permanent route was removed from go-links/published-routes.json`);
      }
    }
  }

  const defaults = field(registry, 'defaults') ?? {};
  const linkEntries: [string, unknown][] = Object.entries(links);
  for (const [route, entry] of linkEntries) {
    if (!routePattern.test(route)) {
      problems.push(`${route}: route must contain lowercase kebab-case path segments`);
    } else if (reservedFirstSegments.has(route.split('/')[0])) {
      problems.push(`${route}: first segment is reserved for the link service`);
    }
    const entryPath = field(entry, 'path');
    if (!entry || typeof entry !== 'object' || Array.isArray(entry) || typeof entryPath !== 'string') {
      problems.push(`${route}: destination must be an object with a path`);
      continue;
    }

    const repository = field(entry, 'repository') ?? field(defaults, 'repository');
    if (repository !== 'superdoc/docx-editor') continue;

    const target = path.resolve(publicRoot, entryPath);
    const relative = path.relative(publicRoot, target);
    if (relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
      problems.push(`${route}: local path must stay inside the public repository`);
    } else if (!existsSync(target)) {
      problems.push(`${route}: local destination '${entryPath}' does not exist`);
    }
  }

  for (const [alias, canonical] of Object.entries(compatibilityAliases)) {
    const aliasEntry = field(links, alias);
    const canonicalEntry = field(links, canonical);
    if (!aliasEntry || !canonicalEntry) {
      problems.push(`${alias}: compatibility route and ${canonical} must both exist`);
      continue;
    }
    if (effectiveDestination(aliasEntry, defaults) !== effectiveDestination(canonicalEntry, defaults)) {
      problems.push(`${alias}: compatibility route must match ${canonical}`);
    }
  }

  return problems;
}

if (path.resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  const problems = findGoLinkProblems(defaultPublicRoot, {
    baselineRef: process.env.GO_LINKS_BASE_REF,
    historyRef: process.env.GO_LINKS_HISTORY_REF,
  });
  if (problems.length > 0) {
    console.error(problems.map((problem) => `- ${problem}`).join('\n'));
    process.exitCode = 1;
  } else {
    console.log('Go links: registry and permanent routes are valid.');
  }
}
