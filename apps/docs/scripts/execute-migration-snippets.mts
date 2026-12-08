import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, resolve } from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import type { SuperDocClient as SdkClient } from '@superdoc/sdk';

type Snippet = { heading: string; source: string; test: string; testCase: string | undefined };
type SnippetFunction = (...args: unknown[]) => unknown;
type SnippetCase = (exports: unknown) => Promise<unknown>;
type SdkDocument = Awaited<ReturnType<SdkClient['open']>>;

function isSnippetFunction(value: unknown): value is SnippetFunction {
  return typeof value === 'function';
}

function isSdkModule(value: unknown): value is { SuperDocClient: typeof SdkClient } {
  return typeof value === 'object' && value !== null && typeof Reflect.get(value, 'SuperDocClient') === 'function';
}

function readProperty(value: unknown, key: string): unknown {
  return typeof value === 'object' && value !== null ? Reflect.get(value, key) : undefined;
}

function exportedFunction(exports: unknown, name: string): SnippetFunction {
  const value = readProperty(exports, name);
  if (!isSnippetFunction(value)) throw new TypeError(`${name} is not a function`);
  return value;
}

function expectString(value: unknown): string {
  if (typeof value !== 'string') throw new TypeError(`Expected a string, received ${typeof value}`);
  return value;
}

function caseFor(table: Record<string, SnippetCase>, testCase: string | undefined): SnippetCase {
  const run = testCase === undefined ? undefined : table[testCase];
  if (run === undefined) throw new TypeError(`No execution case for ${testCase}`);
  return run;
}

const appRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const migrationDir = resolve(appRoot, 'content/docs/editor/migrate-from-v1');
const pages = (await readdir(migrationDir)).filter((name) => name.endsWith('.mdx')).sort();
const lines: string[] = [];
for (const page of pages) {
  lines.push(...(await readFile(resolve(migrationDir, page), 'utf8')).split(/\r?\n/));
}
const snippets: Snippet[] = [];
let heading = '';

for (let index = 0; index < lines.length; index += 1) {
  const headingMatch = /^#{3,4}\s+(.+)$/.exec(lines[index]);
  if (headingMatch) heading = headingMatch[1];

  const opening = lines[index].trim();
  if (!/^<MigrationExample\s+version=['"]V2['"][^>]*>$/.test(opening)) continue;
  const test = /\stest=['"]([^'"]+)['"]/.exec(opening)?.[1] ?? 'compile';
  const testCase = /\stestCase=['"]([^'"]+)['"]/.exec(opening)?.[1];

  const body: string[] = [];
  for (index += 1; index < lines.length && lines[index].trim() !== '</MigrationExample>'; index += 1) {
    body.push(lines[index]);
  }

  const fenced = body.join('\n').match(/```ts\s*\n([\s\S]*?)\n\s*```/);
  if (!fenced) throw new Error(`Missing TypeScript fence for V2 example: ${heading}`);
  snippets.push({ heading, source: fenced[1].replace(/^ {4}/gm, ''), test, testCase });
}

const nodeSnippets = snippets.filter(({ test }) => test === 'node');
const headlessSnippets = snippets.filter(({ test }) => test === 'headless');
const executableSnippets = [...nodeSnippets, ...headlessSnippets];
const duplicateCases = executableSnippets
  .map(({ testCase }) => testCase)
  .filter((testCase, index, all) => !testCase || all.indexOf(testCase) !== index);
assert.deepEqual(duplicateCases, [], 'Every Node snippet must have a unique testCase.');

function compileSnippet(snippet: Snippet): unknown {
  const output = ts.transpileModule(snippet.source, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      esModuleInterop: true,
    },
    fileName: `${snippet.testCase}.ts`,
  }).outputText;
  const module: { exports: unknown } = { exports: {} };
  vm.runInNewContext(
    output,
    { module, exports: module.exports, console, Map, Error },
    { filename: `${snippet.testCase}.js` },
  );
  return module.exports;
}

function createHarness(doc: unknown): { activeEditor: { doc: unknown } } {
  return { activeEditor: { doc } };
}

function assertJson(actual: unknown, expected: unknown): void {
  assert.equal(JSON.stringify(actual), JSON.stringify(expected));
}

const selectionTarget = {
  kind: 'text',
  segments: [{ blockId: 'paragraph-1', range: { start: 0, end: 5 } }],
};

const cases: Record<string, SnippetCase> = {
  'selection-current': async (exports) => {
    const currentSelection = exportedFunction(exports, 'currentSelection');
    const calls: unknown[] = [];
    const expected = { text: 'Hello', selectionTarget };
    const result = await currentSelection(
      createHarness({ selection: { current: async (input: unknown) => (calls.push(input), expected) } }),
    );
    assert.equal(result, expected);
    assertJson(calls, [{ includeText: true }]);
  },
  'selection-target': async (exports) => {
    const readSelectionTarget = exportedFunction(exports, 'selectionTarget');
    const calls: unknown[] = [];
    const result = await readSelectionTarget(
      createHarness({
        selection: { current: async (input: unknown) => (calls.push(input), { selectionTarget }) },
      }),
    );
    assert.equal(result, selectionTarget);
    assertJson(calls, [{}]);
  },
};

assert.deepEqual(
  nodeSnippets.map(({ testCase }) => testCase).sort(),
  Object.keys(cases).sort(),
  'Every Node snippet must have exactly one execution case.',
);

for (const snippet of nodeSnippets) {
  try {
    await caseFor(cases, snippet.testCase)(compileSnippet(snippet));
    console.log(`PASS ${snippet.heading}`);
  } catch (error) {
    console.error(`FAIL ${snippet.heading} (${snippet.testCase})`);
    throw error;
  }
}

console.log(`Executed ${nodeSnippets.length} documented V2 snippets in the Node contract harness.`);

if (headlessSnippets.length > 0 && process.env.MIGRATION_SNIPPETS_CONTRACT_ONLY !== '1') {
  const sdkPath = resolve(appRoot, '../../packages/sdk/langs/node/dist/index.js');
  const cliPath = resolve(appRoot, '../../apps/cli/dist/index.js');
  const fixturePath = resolve(appRoot, 'public/fixtures/tracked-changes.docx');
  const sdk: unknown = await import(sdkPath);
  if (!isSdkModule(sdk)) throw new TypeError(`${sdkPath} does not export SuperDocClient`);
  const { SuperDocClient } = sdk;
  const client = new SuperDocClient({ env: { SUPERDOC_CLI_BIN: cliPath } });
  const tempRoot = await mkdtemp(resolve(tmpdir(), 'superdoc-migration-snippets-'));

  async function withDocument<T>(run: (doc: SdkDocument) => Promise<T>): Promise<T> {
    const doc = await client.open({ doc: fixturePath });
    try {
      return await run(doc);
    } finally {
      await doc.close({ discard: true });
    }
  }

  const headlessCases: Record<string, SnippetCase> = {
    'get-text': async (exports) =>
      withDocument(async (doc) => {
        const text = expectString(await exportedFunction(exports, 'readText')(createHarness(doc)));
        assert.match(text, /MUTUAL NON-DISCLOSURE AGREEMENT/);
        return text;
      }),
    'insert-text': async (exports) => {
      const insertText = exportedFunction(exports, 'insertText');
      const outputPath = resolve(tempRoot, 'inserted.docx');
      const insertedText = 'Migration snippet insertion';
      const doc = await client.open({ doc: fixturePath });
      try {
        const receipt = await insertText(createHarness(doc), insertedText);
        assert.equal(
          readProperty(readProperty(receipt, 'receipt'), 'success') ?? readProperty(receipt, 'success'),
          true,
        );
        assert.match(await doc.getText({}), new RegExp(insertedText));
        await doc.save({ out: outputPath, force: true });
      } finally {
        await doc.close({ discard: true });
      }

      const reopened = await client.open({ doc: outputPath });
      try {
        assert.match(await reopened.getText({}), new RegExp(insertedText));
      } finally {
        await reopened.close({ discard: true });
      }
    },
    'get-markdown': async (exports) =>
      withDocument(async (doc) => {
        const result = expectString(await exportedFunction(exports, 'markdown')(createHarness(doc)));
        assert.match(result, /MUTUAL NON-DISCLOSURE AGREEMENT/);
      }),
  };

  assert.deepEqual(
    headlessSnippets.map(({ testCase }) => testCase).sort(),
    Object.keys(headlessCases).sort(),
    'Every headless snippet must have exactly one execution case.',
  );

  try {
    await client.connect();
    for (const snippet of headlessSnippets) {
      try {
        await caseFor(headlessCases, snippet.testCase)(compileSnippet(snippet));
        console.log(`PASS ${snippet.heading} (headless)`);
      } catch (error) {
        console.error(`FAIL ${snippet.heading} (${snippet.testCase}, headless)`);
        throw error;
      }
    }
  } finally {
    await client.dispose();
    await rm(tempRoot, { recursive: true, force: true });
  }

  console.log(`Executed ${headlessSnippets.length} documented V2 snippets against a real DOCX in headless SuperDoc.`);
}
