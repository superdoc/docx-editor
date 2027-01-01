import { describe, expect, it } from 'vite-plus/test';
import { readFileSync } from 'node:fs';
import { dirname, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  importChain,
  resolveValue,
  rootDeclarations,
  styleFiles,
  styleSource,
  varCalls,
} from '../../../test-support/custom-properties.js';

const here = dirname(fileURLToPath(import.meta.url));
const packageRoot = resolve(here, '../../../..');
const publicRoot = resolve(packageRoot, '../..');
const sheets = importChain(resolve(packageRoot, 'src/style.css'));
const declared = rootDeclarations(sheets);
const HOST = 'host-token';

const componentFiles = [
  ...styleFiles(resolve(packageRoot, 'src'), (file) => file.startsWith(resolve(packageRoot, 'src/dev') + sep)),
  ...styleFiles(resolve(publicRoot, 'shared/common/components')),
].filter((file) => !sheets.some((sheet) => sheet.file === file));

const derivedReads = (() => {
  const reads = new Map<string, { site: string; fallback: string | null }[]>();
  for (const file of componentFiles) {
    const site = relative(publicRoot, file).split(sep).join('/');
    for (const { name, fallback } of varCalls(styleSource(file, readFileSync(file, 'utf-8')))) {
      if (!declared.has(name)) reads.set(name, [...(reads.get(name) ?? []), { site, fallback }]);
    }
  }
  const derived = new Set(declared.keys());
  const derives = (fallback: string | null) => {
    const names = fallback === null ? [] : varCalls(fallback).map(({ name }) => name);
    return names.length > 0 && names.every((name) => derived.has(name));
  };
  for (let grew = true; grew;) {
    grew = false;
    for (const [name, uses] of reads) {
      if (derived.has(name) || !uses.every(({ fallback }) => derives(fallback))) continue;
      derived.add(name);
      grew = true;
    }
  }
  return new Map([...reads].filter(([name]) => derived.has(name)));
})();

const computedAtRoot = new Map([...declared.keys()].map((name) => [name, resolveValue(`var(${name})`, declared)]));
const hostContainer = new Map([...computedAtRoot.keys()].map((name) => [name, `${HOST}(${name})`]));
const inContainer = (value: string, root: ReadonlyMap<string, string> = computedAtRoot) =>
  resolveValue(value, new Map([...root, ...hostContainer]));

describe('tokens a component reads with a fallback derived from declared tokens', () => {
  it('include the loader, find and replace, menu shortcut and watermark canvas tokens', () => {
    const expected = [
      '--sd-ui-find-replace-input-focus-ring',
      ...['bg', 'border', 'shadow', 'title-color', 'message-color', 'meta-color', 'value-color'].map(
        (part) => `--sd-ui-loader-${part}`,
      ),
      '--sd-ui-loader-failed-border',
      '--sd-ui-loader-failed-title-color',
      '--sd-ui-loader-progress-bar-bg',
      '--sd-ui-loader-progress-track-bg',
      '--sd-ui-menu-shortcut-text',
      '--sd-ui-watermark-canvas',
    ];
    expect(expected.filter((name) => !derivedReads.has(name))).toEqual([]);
  });

  it('stay off :root, so a host value set on a container reaches each read', () => {
    const frozen = [...derivedReads].flatMap(([name, uses]) =>
      uses
        .filter(({ fallback }) => !inContainer(`var(${name}, ${fallback})`).includes(HOST))
        .map(({ site }) => `${site}: ${name}`),
    );
    expect(frozen).toEqual([]);
  });

  it('would freeze at the root value if declared on :root with the same derivation', () => {
    const [{ fallback }] = derivedReads.get('--sd-ui-loader-bg')!;
    const read = `var(--sd-ui-loader-bg, ${fallback})`;
    const rootDeclared = new Map([...computedAtRoot, ['--sd-ui-loader-bg', resolveValue(fallback!, declared)]]);
    expect(inContainer(read)).toContain(`${HOST}(--sd-ui-bg)`);
    expect(inContainer(read, rootDeclared)).not.toContain(HOST);
  });
});
