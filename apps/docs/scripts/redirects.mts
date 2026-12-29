#!/usr/bin/env node

import { execFile } from 'node:child_process';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { dirname, relative, resolve, sep } from 'node:path';
import process from 'node:process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { getSlugs } from 'fumadocs-core/source/plugins/slugs';
import { isDraftPageSource } from '../lib/draft-pages.ts';
import { isRecord } from '../lib/object-guards.ts';

const scriptDirectory = dirname(fileURLToPath(import.meta.url));
const defaultOutputDirectory = resolve(scriptDirectory, '../out');
const defaultRedirectsPath = resolve(scriptDirectory, '../config/redirects.json');
const defaultRoutesPath = resolve(scriptDirectory, '../config/routes.json');
const defaultContentRoot = resolve(scriptDirectory, '../content/docs');
const regenerateRoutesCommand = 'pnpm --filter @superdoc/docs generate:routes';
const defaultDocumentationRoot = '.';
const allowedStatuses = new Set([301, 302]);
const execFileAsync = promisify(execFile);

export type Redirect = { source: string; destination: string; status: number; reason: string };
export type PageMove = { source: string; destination: string; reason: string };
export type RetiredRoute = { path: string; reason: string };
export type LaunchEpoch = { retiredPrefix: string; reason: string };
export type RedirectState = {
  redirectSources?: Set<string>;
  retiredPaths?: Set<string>;
  supersededPaths?: Set<string>;
};
type BaseReaders = {
  routes: (routesPath: string, baseRef: string) => Promise<Set<string>>;
  supersededPaths: (redirectsPath: string, baseRef: string) => Promise<Set<string>>;
};

function isArray(value: unknown): value is unknown[] {
  return Array.isArray(value);
}

function isString(value: unknown): value is string {
  return typeof value === 'string';
}

async function readJson(path: string, label: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(path, 'utf8'));
  } catch (error) {
    throw new Error(`Could not read ${label} at ${path}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

function validatePath(path: unknown, label: string): asserts path is string {
  if (typeof path !== 'string' || !path.startsWith('/')) {
    throw new Error(`${label} must be a root-relative path.`);
  }
  if (path.length > 1 && path.includes('//')) {
    throw new Error(`${label} must not contain repeated slashes: ${path}`);
  }
  if (/[\s?#*:]/u.test(path)) {
    throw new Error(`${label} must be a static path without whitespace, parameters, queries, or fragments: ${path}`);
  }
  if (path.split('/').some((segment) => segment === '.' || segment === '..')) {
    throw new Error(`${label} must not contain relative path segments: ${path}`);
  }
}

const reservedRootSegments = new Set([
  'api',
  'md',
  'llms.txt',
  'llms-full.txt',
  'llms-reference.txt',
  'robots.txt',
  'sitemap.xml',
]);

const generatedRootRoutes = new Set(['/404/', '/_not-found/']);

function validateDocumentationPageRoute(
  path: unknown,
  label: string,
  documentationRoot = defaultDocumentationRoot,
): asserts path is string {
  validatePath(path, label);
  if (!path.endsWith('/')) {
    throw new Error(`${label} must be a canonical documentation page route ending in a slash: ${path}`);
  }
  if (path === '/') {
    if (documentationRoot !== '.') {
      throw new Error(`${label} is not a documentation page route while the pages live under /${documentationRoot}/.`);
    }
    return;
  }
  const [firstSegment] = path.slice(1).split('/');
  if (reservedRootSegments.has(firstSegment)) {
    throw new Error(`${label} uses a reserved root namespace (${firstSegment}): ${path}`);
  }
}

export function markdownPathForDocumentationRoute(route: string, namespacePrefixes: string[]) {
  const prefix = namespacePrefixes.find((candidate) => route.startsWith(candidate)) ?? '/';
  const slug = route.slice(prefix.length, -1);
  return slug.length === 0 ? undefined : `/md/${slug}.md`;
}

function namespacePrefixesFor(documentationRoot: string, launchEpoch: LaunchEpoch | undefined) {
  const configured = documentationRoot === '.' ? '/' : `/${documentationRoot}/`;
  const candidates = [launchEpoch?.retiredPrefix, configured, '/'].filter((prefix): prefix is string =>
    Boolean(prefix),
  );
  return [...new Set(candidates)].sort((left, right) => right.length - left.length);
}

function parseLaunchEpoch(value: unknown, label: string): LaunchEpoch | undefined {
  if (value === undefined) return undefined;
  if (!isRecord(value)) {
    throw new Error(`${label} must be an object.`);
  }

  const { retiredPrefix, reason } = value;
  validatePath(retiredPrefix, `${label}.retiredPrefix`);
  if (!/^\/[^/]+\/$/u.test(retiredPrefix)) {
    throw new Error(`${label}.retiredPrefix must be a single top-level namespace, such as /docs/: ${retiredPrefix}`);
  }
  if (reservedRootSegments.has(retiredPrefix.slice(1, -1))) {
    throw new Error(`${label}.retiredPrefix must not name a reserved root namespace: ${retiredPrefix}`);
  }
  if (typeof reason !== 'string' || reason.trim().length === 0) {
    throw new Error(`${label}.reason must explain why the namespace was retired before launch.`);
  }

  return { retiredPrefix, reason };
}

function parseRedirectConfig(value: unknown, documentationRoot = defaultDocumentationRoot) {
  if (!isRecord(value)) {
    throw new Error('Redirect configuration must be an object.');
  }

  const launchEpoch = parseLaunchEpoch(value.launchEpoch, 'launchEpoch');
  const namespacePrefixes = namespacePrefixesFor(documentationRoot, launchEpoch);
  const pageMoves = value.pageMoves;
  const configuredRedirects = value.redirects;
  const retiredRoutes = value.retiredRoutes;
  if (!isArray(pageMoves)) throw new Error('Redirect configuration must contain a pageMoves array.');
  if (!isArray(configuredRedirects)) {
    throw new Error('Redirect configuration must contain a redirects array.');
  }
  if (!isArray(retiredRoutes)) {
    throw new Error('Redirect configuration must contain a retiredRoutes array.');
  }

  const parsedPageMoves = pageMoves.map((pageMove, index): PageMove => {
    if (!isRecord(pageMove)) {
      throw new Error(`pageMoves[${index}] must be an object.`);
    }

    const { source, destination, reason } = pageMove;
    validateDocumentationPageRoute(source, `pageMoves[${index}].source`, documentationRoot);
    validateDocumentationPageRoute(destination, `pageMoves[${index}].destination`, documentationRoot);
    if (typeof reason !== 'string' || reason.trim().length === 0) {
      throw new Error(`pageMoves[${index}].reason must explain why the page moved.`);
    }
    if (source === destination) {
      throw new Error(`Page move source and destination must differ: ${source}`);
    }

    return { source, destination, reason };
  });

  const redirects: unknown[] = [
    ...configuredRedirects,
    ...parsedPageMoves.flatMap(({ source, destination, reason }) => {
      const markdownSource = markdownPathForDocumentationRoute(source, namespacePrefixes);
      const markdownDestination = markdownPathForDocumentationRoute(destination, namespacePrefixes);
      return [
        ...(source === '/' ? [] : [{ source: source.slice(0, -1), destination, status: 301, reason }]),
        { source, destination, status: 301, reason },
        ...(markdownSource === undefined || markdownDestination === undefined || markdownSource === markdownDestination
          ? []
          : [{ source: markdownSource, destination: markdownDestination, status: 301, reason }]),
      ];
    }),
  ];

  if (redirects.length > 2000) {
    throw new Error('Redirect configuration exceeds the Cloudflare Pages limit of 2,000 static redirects.');
  }

  const sources = new Set<string>();
  const parsedRedirects = redirects.map((redirect, index): Redirect => {
    if (!isRecord(redirect)) {
      throw new Error(`redirects[${index}] must be an object.`);
    }

    const { source, destination, status, reason } = redirect;
    validatePath(source, `redirects[${index}].source`);
    validatePath(destination, `redirects[${index}].destination`);
    if (typeof status !== 'number' || !allowedStatuses.has(status)) {
      throw new Error(`redirects[${index}].status must be 301 or 302.`);
    }
    if (typeof reason !== 'string' || reason.trim().length === 0) {
      throw new Error(`redirects[${index}].reason must explain why the redirect exists.`);
    }
    if (source === destination) {
      throw new Error(`Redirect source and destination must differ: ${source}`);
    }
    if (`${source} ${destination} ${status}`.length > 1000) {
      throw new Error(`Redirect exceeds the Cloudflare Pages limit of 1,000 characters: ${source}`);
    }
    if (sources.has(source)) throw new Error(`Redirect source is duplicated: ${source}`);
    sources.add(source);

    return { source, destination, status, reason };
  });

  const retiredPaths = new Set<string>();
  const parsedRetiredRoutes = retiredRoutes.map((retiredRoute, index): RetiredRoute => {
    if (!isRecord(retiredRoute)) {
      throw new Error(`retiredRoutes[${index}] must be an object.`);
    }

    const { path, reason } = retiredRoute;
    validatePath(path, `retiredRoutes[${index}].path`);
    if (typeof reason !== 'string' || reason.trim().length === 0) {
      throw new Error(`retiredRoutes[${index}].reason must explain why the route was retired.`);
    }
    if (retiredPaths.has(path)) throw new Error(`Retired route is duplicated: ${path}`);
    if (sources.has(path)) throw new Error(`Route cannot be both redirected and retired: ${path}`);
    retiredPaths.add(path);

    return { path, reason };
  });

  for (const redirect of parsedRedirects) {
    if (sources.has(redirect.destination)) {
      throw new Error(
        `Redirect chains are not allowed: ${redirect.source} points to redirect source ${redirect.destination}. Update the earlier entry to point directly to the final destination.`,
      );
    }
  }

  return {
    launchEpoch,
    pageMoves: parsedPageMoves,
    redirects: parsedRedirects,
    retiredRoutes: parsedRetiredRoutes,
  };
}

function parseRouteManifest(value: unknown) {
  if (!isRecord(value) || !isArray(value.routes)) {
    throw new Error('Route manifest must be an object with a routes array.');
  }

  const routes = new Set<string>();
  for (const [index, route] of value.routes.entries()) {
    validatePath(route, `routes[${index}]`);
    if (!route.endsWith('/')) {
      throw new Error(`routes[${index}] must be a canonical documentation page route: ${route}`);
    }
    if (routes.has(route)) throw new Error(`Route manifest contains a duplicate route: ${route}`);
    routes.add(route);
  }
  return routes;
}

export function validateRouteHistory(
  knownRoutes: Set<string>,
  baseRoutes: Set<string>,
  launchEpoch?: LaunchEpoch,
  redirectState: RedirectState = {},
) {
  if (launchEpoch) {
    const retained = [...knownRoutes].filter((route) => route.startsWith(launchEpoch.retiredPrefix)).sort();
    if (retained.length > 0) {
      throw new Error(
        [
          `The ${launchEpoch.retiredPrefix} launch epoch retires the whole namespace, but these routes remain:`,
          ...retained.map((route) => `- ${route}`),
          '',
          'Migrate them too, or remove the launchEpoch declaration.',
        ].join('\n'),
      );
    }

    const baseCarriesPrefix = [...baseRoutes].some((route) => route.startsWith(launchEpoch.retiredPrefix));
    if (!baseCarriesPrefix) {
      throw new Error(
        [
          `The ${launchEpoch.retiredPrefix} launch epoch has already been applied: the previous manifest`,
          'no longer records that namespace.',
          '',
          'Remove the launchEpoch declaration from config/redirects.json.',
        ].join('\n'),
      );
    }
  }

  const removedRoutes = [...baseRoutes].filter((route) => !knownRoutes.has(route)).sort();
  if (removedRoutes.length === 0) return;

  if (launchEpoch) {
    const {
      redirectSources = new Set<string>(),
      retiredPaths = new Set<string>(),
      supersededPaths = new Set<string>(),
    } = redirectState;
    const stranded = removedRoutes.filter((route) => {
      if (!route.startsWith(launchEpoch.retiredPrefix)) return false;
      if (supersededPaths.has(route)) return false;
      const migrated = `/${route.slice(launchEpoch.retiredPrefix.length)}`;
      const arrived = knownRoutes.has(migrated) && !baseRoutes.has(migrated);
      return !arrived && !redirectSources.has(route) && !retiredPaths.has(route);
    });
    const unexplained = removedRoutes.filter((route) => !route.startsWith(launchEpoch.retiredPrefix));
    if (unexplained.length === 0 && stranded.length === 0) return;

    throw new Error(
      [
        ...(unexplained.length > 0
          ? [
              `config/routes.json is append-only outside the ${launchEpoch.retiredPrefix} launch epoch.`,
              'Restore these removed routes:',
              ...unexplained.map((route) => `- ${route}`),
            ]
          : []),
        ...(stranded.length > 0
          ? [
              `The ${launchEpoch.retiredPrefix} launch epoch moves routes; it does not delete them.`,
              'These routes left the retired namespace without arriving anywhere.',
              'Record the new route, redirect it, or retire it explicitly:',
              ...stranded.map((route) => `- ${route}`),
            ]
          : []),
      ].join('\n'),
    );
  }

  throw new Error(
    [
      'config/routes.json is append-only. Restore these removed routes:',
      ...removedRoutes.map((route) => `- ${route}`),
    ].join('\n'),
  );
}

async function readFileAtRef(filePath: string, baseRef: string): Promise<unknown> {
  const { stdout: repositoryRoot } = await execFileAsync('git', ['rev-parse', '--show-toplevel'], {
    cwd: scriptDirectory,
  });
  const root = repositoryRoot.trim();
  const repositoryPath = relative(root, filePath).split(sep).join('/');
  await execFileAsync('git', ['cat-file', '-e', `${baseRef}^{commit}`], { cwd: root });
  const { stdout: listed } = await execFileAsync('git', ['ls-tree', '--name-only', baseRef, '--', repositoryPath], {
    cwd: root,
  });
  if (listed.trim().length === 0) return undefined;

  const { stdout } = await execFileAsync('git', ['show', `${baseRef}:${repositoryPath}`], { cwd: root });
  return JSON.parse(stdout);
}

async function readBaseRoutes(routesPath: string, baseRef: string) {
  const manifest = await readFileAtRef(routesPath, baseRef);
  return manifest === undefined ? new Set<string>() : parseRouteManifest(manifest);
}

async function readBaseSupersededPaths(redirectsPath: string, baseRef: string) {
  const config = await readFileAtRef(redirectsPath, baseRef);
  if (!isRecord(config)) return new Set<string>();
  const pageMoves = isArray(config.pageMoves) ? config.pageMoves : [];
  const retiredRoutes = isArray(config.retiredRoutes) ? config.retiredRoutes : [];
  return new Set([
    ...pageMoves.map((pageMove) => (isRecord(pageMove) ? pageMove.source : undefined)).filter(isString),
    ...retiredRoutes.map((retiredRoute) => (isRecord(retiredRoute) ? retiredRoute.path : undefined)).filter(isString),
  ]);
}

async function collectIndexFiles(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = await Promise.all(
    entries.map(async (entry) => {
      const entryPath = resolve(directory, entry.name);
      if (entry.isDirectory()) return collectIndexFiles(entryPath);
      return entry.name === 'index.html' ? [entryPath] : [];
    }),
  );
  return files.flat();
}

async function collectOutputFiles(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = await Promise.all(
    entries.map(async (entry) => {
      const entryPath = resolve(directory, entry.name);
      return entry.isDirectory() ? collectOutputFiles(entryPath) : [entryPath];
    }),
  );
  return files.flat();
}

export async function collectBuiltPaths(outputDirectory = defaultOutputDirectory) {
  let files: string[];
  try {
    files = await collectOutputFiles(outputDirectory);
  } catch {
    throw new Error(`Built documentation output is missing: ${outputDirectory}`);
  }

  return new Set(
    files.map((file) => {
      const path = `/${relative(outputDirectory, file).split(sep).join('/')}`;
      return path.endsWith('/index.html') ? path.slice(0, -'index.html'.length) : path;
    }),
  );
}

export async function collectDocumentationRoutes(
  outputDirectory = defaultOutputDirectory,
  documentationRoot = defaultDocumentationRoot,
) {
  const rootDirectory = resolve(outputDirectory, documentationRoot);
  let indexFiles: string[];
  try {
    indexFiles = await collectIndexFiles(rootDirectory);
  } catch {
    throw new Error(`Built documentation routes are missing: ${rootDirectory}`);
  }

  const routePrefix = documentationRoot === '.' ? '' : `/${documentationRoot}`;
  const routes = indexFiles
    .map((file) => {
      const routeSuffix = relative(rootDirectory, dirname(file)).split(sep).join('/');
      return routeSuffix.length === 0 ? `${routePrefix}/` : `${routePrefix}/${routeSuffix}/`;
    })
    .filter((route) => !generatedRootRoutes.has(route));

  const colliding = routes.filter((route) => reservedRootSegments.has(route.slice(1).split('/')[0])).sort();
  if (colliding.length > 0) {
    throw new Error(
      [
        'These exported pages occupy a reserved root namespace:',
        ...colliding.map((route) => `- ${route}`),
        '',
        `Reserved segments: ${[...reservedRootSegments].sort().join(', ')}. Move the pages, or the export will`,
        'overwrite the search endpoint or the machine-readable routes.',
      ].join('\n'),
    );
  }

  return new Set(routes);
}

async function collectPageFiles(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = await Promise.all(
    entries
      .filter((entry) => !entry.name.startsWith('.'))
      .map(async (entry) => {
        const entryPath = resolve(directory, entry.name);
        if (entry.isDirectory()) return collectPageFiles(entryPath);
        return /\.mdx?$/u.test(entry.name) ? [entryPath] : [];
      }),
  );
  return files.flat();
}

function isIndexPage(pagePath: string) {
  return /(^|\/)index\.mdx?$/u.test(pagePath);
}

export function routesForSourcePages(pagePaths: string[], documentationRoot = defaultDocumentationRoot) {
  const routePrefix = documentationRoot === '.' ? '' : `/${documentationRoot}`;
  const taken = new Set(
    pagePaths.filter((pagePath) => !isIndexPage(pagePath)).map((pagePath) => getSlugs(pagePath).join('/')),
  );
  const indexSlugs = pagePaths.filter(isIndexPage).map((pagePath) => {
    const slugs = getSlugs(pagePath);
    return taken.has(slugs.join('/')) ? [...slugs, 'index'] : slugs;
  });
  return new Set(
    [...[...taken].map((slug) => slug.split('/')), ...indexSlugs].map((slugs) =>
      slugs.length === 0 ? `${routePrefix}/` : `${routePrefix}/${slugs.join('/')}/`,
    ),
  );
}

export async function collectSourceRoutes(
  contentRoot = defaultContentRoot,
  documentationRoot = defaultDocumentationRoot,
) {
  let pageFiles: string[];
  try {
    pageFiles = await collectPageFiles(contentRoot);
  } catch {
    throw new Error(`Documentation source pages are missing: ${contentRoot}`);
  }
  const drafts = await Promise.all(pageFiles.map(async (file) => isDraftPageSource(await readFile(file, 'utf8'))));
  return routesForSourcePages(
    pageFiles.filter((_, index) => !drafts[index]).map((file) => relative(contentRoot, file).split(sep).join('/')),
    documentationRoot,
  );
}

export async function checkSourceRoutes({
  routesPath = defaultRoutesPath,
  contentRoot = defaultContentRoot,
  documentationRoot = defaultDocumentationRoot,
} = {}) {
  const [routeManifest, sourceRoutes] = await Promise.all([
    readJson(routesPath, 'route manifest'),
    collectSourceRoutes(contentRoot, documentationRoot),
  ]);
  const knownRoutes = parseRouteManifest(routeManifest);
  const unrecordedRoutes = [...sourceRoutes].filter((route) => !knownRoutes.has(route)).sort();
  if (unrecordedRoutes.length > 0) {
    throw new Error(
      [
        'Documentation source pages are missing from config/routes.json:',
        ...unrecordedRoutes.map((route) => `- ${route}`),
        '',
        `Run ${regenerateRoutesCommand}.`,
      ].join('\n'),
    );
  }
  return { sourceRouteCount: sourceRoutes.size };
}

export function validateRedirectState({
  redirectConfig,
  knownRoutes,
  activeRoutes,
  builtPaths = activeRoutes,
  documentationRoot = defaultDocumentationRoot,
  requireCurrentManifest = false,
}: {
  redirectConfig: unknown;
  knownRoutes: Iterable<string>;
  activeRoutes: Set<string>;
  builtPaths?: Set<string>;
  documentationRoot?: string;
  requireCurrentManifest?: boolean;
}) {
  const { launchEpoch, pageMoves, redirects, retiredRoutes } = parseRedirectConfig(redirectConfig, documentationRoot);
  const manifestRoutes = parseRouteManifest({ routes: [...knownRoutes] });
  const currentRoutes = new Set(activeRoutes);
  const redirectSources = new Set(redirects.map((redirect) => redirect.source));
  const retiredPaths = new Set(retiredRoutes.map((retiredRoute) => retiredRoute.path));

  for (const pageMove of pageMoves) {
    if (launchEpoch && pageMove.source.startsWith(launchEpoch.retiredPrefix)) {
      throw new Error(
        `Page move source belongs to the retired ${launchEpoch.retiredPrefix} namespace: ${pageMove.source}. ` +
          'Remove the move with the namespace, or record its destination as a route.',
      );
    }
    if (!manifestRoutes.has(pageMove.source)) {
      throw new Error(`Page move source was never recorded in the route manifest: ${pageMove.source}`);
    }
  }

  for (const redirect of redirects) {
    if (currentRoutes.has(redirect.source)) {
      throw new Error(`Redirect source is still an active documentation route: ${redirect.source}`);
    }
    if (!builtPaths.has(redirect.destination)) {
      throw new Error(`Redirect destination does not exist in the built documentation: ${redirect.destination}`);
    }
  }

  for (const retiredRoute of retiredRoutes) {
    if (launchEpoch && retiredRoute.path.startsWith(launchEpoch.retiredPrefix)) {
      throw new Error(
        `Retired route belongs to the retired ${launchEpoch.retiredPrefix} namespace: ${retiredRoute.path}. ` +
          'The namespace already retires it; remove the entry with the namespace.',
      );
    }
    if (!manifestRoutes.has(retiredRoute.path)) {
      throw new Error(`Retired route was never recorded in the route manifest: ${retiredRoute.path}`);
    }
    if (currentRoutes.has(retiredRoute.path)) {
      throw new Error(`Retired route is still active: ${retiredRoute.path}`);
    }
  }

  for (const route of manifestRoutes) {
    if (currentRoutes.has(route) || redirectSources.has(route) || retiredPaths.has(route)) continue;
    if (launchEpoch && route.startsWith(launchEpoch.retiredPrefix)) continue;
    throw new Error(`Known documentation route disappeared without a redirect or retirement: ${route}`);
  }

  if (requireCurrentManifest) {
    const unrecordedRoutes = [...currentRoutes].filter((route) => !manifestRoutes.has(route)).sort();
    if (unrecordedRoutes.length > 0) {
      throw new Error(
        [
          'Built documentation routes are missing from config/routes.json:',
          ...unrecordedRoutes.map((route) => `- ${route}`),
          '',
          `Run ${regenerateRoutesCommand}.`,
        ].join('\n'),
      );
    }
  }

  return { pageMoves, redirects, retiredRoutes };
}

export function renderRedirects(redirects: Iterable<Pick<Redirect, 'source' | 'destination' | 'status'>>) {
  return `${[...redirects]
    .sort((left, right) => (left.source < right.source ? -1 : left.source > right.source ? 1 : 0))
    .map(({ source, destination, status }) => `${source} ${destination} ${status}`)
    .join('\n')}\n`;
}

async function loadState({
  redirectsPath,
  routesPath,
  outputDirectory,
  documentationRoot,
}: {
  redirectsPath: string;
  routesPath: string;
  outputDirectory: string;
  documentationRoot: string;
}) {
  const [redirectConfig, routeManifest, activeRoutes, builtPaths] = await Promise.all([
    readJson(redirectsPath, 'redirect configuration'),
    readJson(routesPath, 'route manifest'),
    collectDocumentationRoutes(outputDirectory, documentationRoot),
    collectBuiltPaths(outputDirectory),
  ]);

  return {
    activeRoutes,
    builtPaths,
    documentationRoot,
    knownRoutes: parseRouteManifest(routeManifest),
    redirectConfig,
  };
}

export async function generateRedirects({
  redirectsPath = defaultRedirectsPath,
  routesPath = defaultRoutesPath,
  outputDirectory = defaultOutputDirectory,
  documentationRoot = defaultDocumentationRoot,
} = {}) {
  const state = await loadState({ redirectsPath, routesPath, outputDirectory, documentationRoot });
  const { redirects } = validateRedirectState(state);
  const outputPath = resolve(outputDirectory, '_redirects');
  const contents = renderRedirects(redirects);
  await writeFile(outputPath, contents);
  return { outputPath, redirectCount: redirects.length };
}

export async function checkRedirects({
  redirectsPath = defaultRedirectsPath,
  routesPath = defaultRoutesPath,
  outputDirectory = defaultOutputDirectory,
  documentationRoot = defaultDocumentationRoot,
  baseRef = process.env.DOCS_REDIRECT_BASE_REF,
  readBase = { routes: readBaseRoutes, supersededPaths: readBaseSupersededPaths },
}: {
  redirectsPath?: string;
  routesPath?: string;
  outputDirectory?: string;
  documentationRoot?: string;
  baseRef?: string;
  readBase?: BaseReaders;
} = {}) {
  const state = await loadState({ redirectsPath, routesPath, outputDirectory, documentationRoot });
  if (baseRef) {
    const { launchEpoch, redirects, retiredRoutes } = parseRedirectConfig(
      state.redirectConfig,
      state.documentationRoot,
    );
    validateRouteHistory(state.knownRoutes, await readBase.routes(routesPath, baseRef), launchEpoch, {
      redirectSources: new Set(redirects.map((redirect) => redirect.source)),
      retiredPaths: new Set(retiredRoutes.map((retiredRoute) => retiredRoute.path)),
      supersededPaths: launchEpoch ? await readBase.supersededPaths(redirectsPath, baseRef) : new Set<string>(),
    });
  }
  const { redirects } = validateRedirectState({ ...state, requireCurrentManifest: true });
  const outputPath = resolve(outputDirectory, '_redirects');
  const expected = renderRedirects(redirects);
  const actual = await readFile(outputPath, 'utf8').catch(() => '');
  if (!actual.startsWith(expected)) {
    throw new Error(`Generated redirect output is missing or stale: ${outputPath}`);
  }

  return {
    activeRouteCount: state.activeRoutes.size,
    redirectCount: redirects.length,
  };
}

export async function generateRouteManifest({
  redirectsPath = defaultRedirectsPath,
  routesPath = defaultRoutesPath,
  documentationRoot = defaultDocumentationRoot,
  contentRoot = defaultContentRoot,
} = {}) {
  const [redirectConfig, routeManifest, sourceRoutes] = await Promise.all([
    readJson(redirectsPath, 'redirect configuration'),
    readJson(routesPath, 'route manifest'),
    collectSourceRoutes(contentRoot, documentationRoot),
  ]);
  const knownRoutes = parseRouteManifest(routeManifest);
  const { launchEpoch } = parseRedirectConfig(redirectConfig, documentationRoot);
  const retained = launchEpoch
    ? [...knownRoutes].filter((route) => !route.startsWith(launchEpoch.retiredPrefix))
    : [...knownRoutes];
  const routes = [...new Set([...retained, ...sourceRoutes])].sort();
  await writeFile(routesPath, `${JSON.stringify({ routes }, null, 2)}\n`);
  return {
    addedRouteCount: routes.filter((route) => !knownRoutes.has(route)).length,
    retiredRouteCount: knownRoutes.size - retained.length,
    routeCount: routes.length,
  };
}

async function run() {
  const command = process.argv[2];
  if (command === 'generate') {
    const result = await generateRedirects();
    console.log(
      `Generated ${result.redirectCount} documentation redirect rule${result.redirectCount === 1 ? '' : 's'}.`,
    );
    return;
  }
  if (command === 'check') {
    const result = await checkRedirects();
    console.log(
      `Checked ${result.activeRouteCount} documentation routes and ${result.redirectCount} redirect rule${result.redirectCount === 1 ? '' : 's'}.`,
    );
    return;
  }
  if (command === 'check-source') {
    const result = await checkSourceRoutes();
    console.log(`Checked ${result.sourceRouteCount} documentation source pages against config/routes.json.`);
    return;
  }
  if (command === 'routes') {
    const result = await generateRouteManifest();
    console.log(`Recorded ${result.routeCount} documentation routes (${result.addedRouteCount} new).`);
    return;
  }
  throw new Error('Usage: redirects.mts <generate|check|check-source|routes>');
}

const invokedScript = process.argv[1] ? resolve(process.argv[1]) : undefined;
if (invokedScript === fileURLToPath(import.meta.url)) {
  try {
    await run();
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
