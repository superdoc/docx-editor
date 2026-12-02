import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vite-plus/test';
import { LOCALE_PACK_LOADERS } from './index.js';

const BUNDLED_LANGUAGES = [...LOCALE_PACK_LOADERS.keys()];

function readRelative(path: string): string {
  return readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8');
}

function languageList(tags: readonly string[]): string {
  const quoted = tags.map((tag) => `\`${tag}\``);
  const last = quoted.pop() ?? '';
  return quoted.length === 0 ? last : `${quoted.join(', ')} and ${last}`;
}

function sentenceAfter(text: string, lead: string): string | undefined {
  const unwrapped = text.replace(/\s*\n\s*(?:\*\s+)?/g, ' ');
  const start = unwrapped.indexOf(lead);
  if (start < 0) return undefined;
  const rest = unwrapped.slice(start + lead.length);
  return rest.slice(0, rest.indexOf('.'));
}

function supportedLanguagePacks(page: string): string[] {
  const section = page.split('\n### Supported languages\n\n')[1] ?? '';
  const lines = section.split('\n');
  const tableEnd = lines.findIndex((line) => !line.startsWith('|'));
  return lines
    .slice(2, tableEnd < 0 ? lines.length : tableEnd)
    .map((row) => row.split('|')[2]?.match(/`([^`]+)`/)?.[1] ?? row);
}

describe('hand-written lists of bundled languages', () => {
  const expected = languageList(BUNDLED_LANGUAGES);

  it('match the registry in the locale type documentation', () => {
    const types = readRelative('../../types/index.ts');
    expect(sentenceAfter(types, 'Bundled languages: ')).toBe(expected);
  });

  describe('in the localization guide', () => {
    const page = readRelative('../../../../../../apps/docs/content/docs/editor/localization/index.mdx');

    it('match the registry in the translations sentence', () => {
      expect(sentenceAfter(page, 'The outer keys are the languages SuperDoc ships: ')).toBe(expected);
    });

    it('match the registry in the supported-languages table', () => {
      expect(supportedLanguagePacks(page)).toEqual(BUNDLED_LANGUAGES);
    });
  });
});
