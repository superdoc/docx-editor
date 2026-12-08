import { execFileSync } from 'node:child_process';
import { readFile, readdir } from 'node:fs/promises';
import { relative, resolve, sep } from 'node:path';
import { buildContractSnapshot } from './lib/contract-snapshot.js';
import { runScript } from './lib/generation-utils.js';

const DOCS_APP = resolve(process.cwd(), 'apps/docs');
const REFERENCE_MODEL = resolve(DOCS_APP, 'generated/document-api-reference.json');
const REFERENCE_PAGES = resolve(DOCS_APP, 'content/docs/document-api/reference');

interface ReferenceModel {
  operations: Record<string, { path: string }>;
}

async function collectRenderedPages(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const pages = await Promise.all(
    entries.map(async (entry) => {
      const entryPath = resolve(directory, entry.name);
      if (entry.isDirectory()) return collectRenderedPages(entryPath);
      if (!entry.name.endsWith('.mdx')) return [];
      return [
        relative(REFERENCE_PAGES, entryPath)
          .split(sep)
          .join('/')
          .replace(/\.mdx$/u, ''),
      ];
    }),
  );
  return pages.flat();
}

runScript('documented operation coverage check', async () => {
  execFileSync('pnpm', ['run', 'generate:reference'], { cwd: DOCS_APP, stdio: 'pipe' });

  const model = JSON.parse(await readFile(REFERENCE_MODEL, 'utf8')) as ReferenceModel;
  const rendered = new Set(await collectRenderedPages(REFERENCE_PAGES));
  const defined = buildContractSnapshot().operations.map((operation) => operation.operationId);

  const pageFor = new Map(Object.entries(model.operations ?? {}).map(([id, entry]) => [id, entry.path]));
  const operationPages = new Set(pageFor.values());

  const problems: string[] = [];
  for (const id of defined) {
    const path = pageFor.get(id);
    if (path === undefined) problems.push(`in the contract but absent from the reference: ${id}`);
    else if (!rendered.has(path)) problems.push(`in the contract but no page was rendered: ${id} (${path}.mdx)`);
  }
  for (const id of pageFor.keys()) {
    if (!defined.includes(id)) problems.push(`documented but not in the contract: ${id}`);
  }
  for (const page of rendered) {
    if (!operationPages.has(page) && pageFor.has(page.split('/').at(-1) ?? '')) {
      problems.push(`a rendered page belongs to no documented operation: ${page}.mdx`);
    }
  }

  if (problems.length > 0) {
    console.error('documented operation coverage check failed');
    for (const problem of problems) console.error(`- ${problem}`);
    process.exitCode = 1;
    return;
  }

  console.log(`documented operation coverage check passed (${defined.length} operations, ${rendered.size} pages)`);
});
