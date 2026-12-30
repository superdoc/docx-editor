import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vite-plus/test';
import { MIGRATION_CATALOG } from '@superdoc/common/migration/catalog';
import type { MigrationDisposition, MigrationEntry } from '@superdoc/common/migration/types';
import { V1_CONFIG_OPTIONS } from '../src/core/migration/v1-config-options.generated.js';
import {
  OPTIONS_NOT_WARNED,
  V1_CONFIG_OPTIONS_MODULE,
  deriveV1ConfigOptions,
  formatTypeScript,
  renderV1ConfigOptionsModule,
  v1ConfigOptionMessage,
} from './v1-config-options.js';

const REGENERATE = 'Run: pnpm --filter superdoc run generate:v1-config-options';

function configEntry({
  v1 = 'example',
  v2 = null,
  disposition = 'unsupported',
}: {
  v1?: string;
  v2?: string | null;
  disposition?: MigrationDisposition;
}): MigrationEntry {
  return {
    id: 'runtime.example',
    v1,
    v2,
    disposition,
    failureMode: 'config-silent',
    surface: 'package',
    symptom: 'Nothing happens.',
  };
}

describe('v1 configuration option lookup', () => {
  it('matches the migration catalog', () => {
    expect(V1_CONFIG_OPTIONS, REGENERATE).toEqual(deriveV1ConfigOptions());
    expect(readFileSync(V1_CONFIG_OPTIONS_MODULE, 'utf8'), REGENERATE).toBe(
      formatTypeScript(renderV1ConfigOptionsModule(deriveV1ConfigOptions()), V1_CONFIG_OPTIONS_MODULE),
    );
  });

  it('covers every config-silent catalog entry that is not excluded for a stated reason', () => {
    const configSilent = MIGRATION_CATALOG.entries.filter((entry) => entry.failureMode === 'config-silent');
    const warned = configSilent.filter((entry) => !OPTIONS_NOT_WARNED.has(entry.id)).map((entry) => entry.v1);

    expect(V1_CONFIG_OPTIONS.map((option) => option.option)).toEqual(warned);
    expect(V1_CONFIG_OPTIONS.map((option) => option.option)).toEqual(['editorExtensions', 'modules.collaboration']);
  });

  it('builds the warning from the catalog replacement, notes, and docs path', () => {
    const option = V1_CONFIG_OPTIONS.find((candidate) => candidate.option === 'editorExtensions');

    expect(option?.message).toMatch(
      /^\[SuperDoc\] "editorExtensions" is a SuperDoc v1 option, and v2 does not use it\./u,
    );
    expect(option?.message).toContain('The v2 replacement is "extensions", which works differently.');
    expect(option?.message).toContain('Rebuild against `extensions` with `defineSuperDocExtension`');
    expect(option?.message).toMatch(/ See https:\/\/docs\.superdoc\.dev\/editor\/custom-ui\/review-highlights$/u);
  });

  it('says when there is no v2 equivalent and falls back to the removed APIs page', () => {
    expect(v1ConfigOptionMessage(configEntry({ v1: 'legacyOption' }))).toBe(
      '[SuperDoc] "legacyOption" is a SuperDoc v1 option, and v2 does not use it. There is no v2 equivalent. ' +
        'See https://docs.superdoc.dev/editor/migrate-from-v1/removed-apis',
    );
    expect(v1ConfigOptionMessage(configEntry({ v2: 'newOption', disposition: 'mechanical' }))).toContain(
      'Use "newOption" instead.',
    );
  });

  it('rejects a config-silent entry that is not a configuration path', () => {
    const entries = [...MIGRATION_CATALOG.entries, configEntry({ v1: 'editor.on("x")' })];

    expect(() => deriveV1ConfigOptions(entries)).toThrow(/is not a configuration path/u);
  });

  it('rejects an exclusion whose catalog entry is gone', () => {
    const entries = MIGRATION_CATALOG.entries.filter((entry) => entry.id !== 'runtime.onTransaction');

    expect(() => deriveV1ConfigOptions(entries)).toThrow(/runtime\.onTransaction is excluded/u);
  });
});
