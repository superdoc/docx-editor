import { readdir, readFile, writeFile } from 'node:fs/promises';
import { relative } from 'node:path';
import { fileURLToPath } from 'node:url';

type FunctionRoutes = { version: number; description?: string; include: string[]; exclude: string[] };

const maximumRouteRules = 100;
const pageRoutesUrl = new URL('../config/routes.json', import.meta.url);
const functionRoutesUrl = new URL('../out/_routes.json', import.meta.url);
const functionsDirectoryUrl = new URL('../functions/', import.meta.url);
const catchAllRule = '/*';
const outputDirectoryUrl = new URL('../out/', import.meta.url);
const pageDocumentName = 'index.html';

export function pageSectionRules(pageRoutes: string[]): string[] {
  const sections = new Set(
    pageRoutes
      .map((route) => route.split('/').filter(Boolean)[0])
      .filter((section): section is string => Boolean(section)),
  );
  return ['/', ...[...sections].sort().map((section) => `/${section}/*`)];
}

export function endpointRule(functionFile: string): string | undefined {
  const withoutExtension = functionFile.replace(/\.[cm]?[jt]s$/u, '');
  const segments = withoutExtension.split('/');
  if (segments.some((segment) => segment.startsWith('_'))) return undefined;
  const route = segments.at(-1) === 'index' ? segments.slice(0, -1) : segments;
  return `/${route.join('/')}`;
}

export function staticFileRules(sectionFileNames: string[]): string[] {
  const extensions = sectionFileNames
    .filter((name) => name !== pageDocumentName && name.includes('.'))
    .map((name) => name.slice(name.lastIndexOf('.') + 1).toLowerCase())
    .filter((extension) => extension.length > 0 && extension !== 'html');
  return [...new Set(extensions)].sort().map((extension) => `/*.${extension}`);
}

export function withPageSections(
  routes: FunctionRoutes,
  pageRoutes: string[],
  functionFiles: string[],
  sectionFileNames: string[] = [],
): FunctionRoutes {
  const endpoints = functionFiles.map(endpointRule).filter((rule): rule is string => Boolean(rule));
  const explicitRules = routes.include.filter((rule) => rule !== catchAllRule);
  const include = [...new Set([...explicitRules, ...endpoints, ...pageSectionRules(pageRoutes)])];
  const exclude = [...new Set([...routes.exclude, ...staticFileRules(sectionFileNames)])];
  if (include.length + exclude.length > maximumRouteRules) {
    throw new Error(
      `out/_routes.json would have ${include.length + exclude.length} rules; Cloudflare Pages allows ${maximumRouteRules}.`,
    );
  }
  return { ...routes, include, exclude };
}

async function functionFiles(): Promise<string[]> {
  const entries = await readdir(functionsDirectoryUrl, { recursive: true, withFileTypes: true });
  const directory = functionsDirectoryUrl.pathname;
  return entries
    .filter((entry) => entry.isFile() && /\.[cm]?[jt]s$/u.test(entry.name))
    .map((entry) => relative(directory, `${entry.parentPath}/${entry.name}`).split('\\').join('/'));
}

async function sectionFileNames(sections: string[]): Promise<string[]> {
  const names = await Promise.all(
    sections.map(async (section) => {
      const entries = await readdir(new URL(`${section}/`, outputDirectoryUrl), {
        recursive: true,
        withFileTypes: true,
      }).catch(() => []);
      return entries.filter((entry) => entry.isFile()).map((entry) => entry.name);
    }),
  );
  return names.flat();
}

async function main() {
  const { routes: pageRoutes } = JSON.parse(await readFile(pageRoutesUrl, 'utf8')) as { routes: string[] };
  const functionRoutes = JSON.parse(await readFile(functionRoutesUrl, 'utf8')) as FunctionRoutes;
  const sections = pageSectionRules(pageRoutes)
    .filter((rule) => rule !== '/')
    .map((rule) => rule.slice(1, -2));
  const updated = withPageSections(functionRoutes, pageRoutes, await functionFiles(), await sectionFileNames(sections));
  await writeFile(functionRoutesUrl, `${JSON.stringify(updated, null, 2)}\n`);
  process.stdout.write(`Functions run on ${updated.include.join(', ')}; skip ${updated.exclude.join(', ')}\n`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
