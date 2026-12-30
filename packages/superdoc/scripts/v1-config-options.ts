import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { MIGRATION_CATALOG } from '@superdoc/common/migration/catalog';
import type { MigrationEntry } from '@superdoc/common/migration/types';

const PACKAGE_ROOT = path.resolve(import.meta.dirname, '..');

export const V1_CONFIG_OPTIONS_MODULE = path.join(PACKAGE_ROOT, 'src/core/migration/v1-config-options.generated.ts');

export const DOCS_ORIGIN = 'https://docs.superdoc.dev';
export const FALLBACK_DOCS_PATH = '/editor/migrate-from-v1/removed-apis';

export const OPTIONS_NOT_WARNED: ReadonlyMap<string, string> = new Map([
  [
    'runtime.onTransaction',
    'The React and Vue wrappers pass an onTransaction callback on every mount, so its presence does not show that the application set it.',
  ],
]);

const CONFIG_PATH = /^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*$/u;

export type V1ConfigOption = {
  option: string;
  path: string[];
  message: string;
};

function replacementSentence(entry: MigrationEntry): string {
  if (entry.v2 === null) return 'There is no v2 equivalent.';
  if (entry.disposition === 'mechanical') return `Use "${entry.v2}" instead.`;
  return `The v2 replacement is "${entry.v2}", which works differently.`;
}

export function v1ConfigOptionMessage(entry: MigrationEntry): string {
  const url = `${DOCS_ORIGIN}${entry.docsPath ?? FALLBACK_DOCS_PATH}`;
  return [
    `[SuperDoc] "${entry.v1}" is a SuperDoc v1 option, and v2 does not use it.`,
    replacementSentence(entry),
    ...(entry.notes ? [entry.notes] : []),
    `See ${url}`,
  ].join(' ');
}

export function deriveV1ConfigOptions(
  entries: readonly MigrationEntry[] = MIGRATION_CATALOG.entries,
): V1ConfigOption[] {
  const configEntries = entries.filter((entry) => entry.failureMode === 'config-silent');
  const configIds = new Set(configEntries.map((entry) => entry.id));
  for (const id of OPTIONS_NOT_WARNED.keys()) {
    if (!configIds.has(id))
      throw new Error(`${id} is excluded from v1 option warnings but is not a config-silent entry.`);
  }

  return configEntries
    .filter((entry) => !OPTIONS_NOT_WARNED.has(entry.id))
    .map((entry) => {
      if (!CONFIG_PATH.test(entry.v1)) {
        throw new Error(
          `${entry.id} is config-silent, but "${entry.v1}" is not a configuration path such as "modules.collaboration".`,
        );
      }
      return { option: entry.v1, path: entry.v1.split('.'), message: v1ConfigOptionMessage(entry) };
    });
}

export function renderV1ConfigOptionsModule(options: readonly V1ConfigOption[]): string {
  return [
    'export type V1ConfigOption = { readonly option: string; readonly path: readonly string[]; readonly message: string };',
    '',
    `export const V1_CONFIG_OPTIONS: readonly V1ConfigOption[] = ${JSON.stringify(options, null, 2)};`,
    '',
  ].join('\n');
}

export function formatTypeScript(source: string, filepath: string): string {
  const vitePlusEntry = path.join(PACKAGE_ROOT, 'node_modules/vite-plus/bin/vp');
  return execFileSync(process.execPath, [vitePlusEntry, 'fmt', '--stdin-filepath', filepath], {
    cwd: PACKAGE_ROOT,
    input: source,
    encoding: 'utf8',
  });
}
