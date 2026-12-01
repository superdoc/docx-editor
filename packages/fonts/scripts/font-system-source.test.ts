import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test';
import { FONT_SYSTEM_ASSETS, FONT_SYSTEM_OFFERINGS, inMonorepo, resolveFontSystemPath } from './font-system-source.mts';

describe('font-system source resolution', () => {
  it('resolves the real paths from inside this repository', () => {
    expect(inMonorepo()).toBe(true);
    expect(resolveFontSystemPath(FONT_SYSTEM_OFFERINGS, 'source').ok).toBe(true);
    expect(resolveFontSystemPath(FONT_SYSTEM_ASSETS, 'assets directory').ok).toBe(true);
  });

  it('treats a missing path inside the monorepo as a failure, not a skip', () => {
    const result = resolveFontSystemPath(join(FONT_SYSTEM_ASSETS, 'does-not-exist'), 'assets directory');

    expect(result.ok).toBe(false);
    expect(result.skip).toBe(false);
    expect(result.message).toMatch(/missing inside the monorepo/u);
    expect(result.message).toMatch(/font-system-source\.mts/u);
  });
});

describe('outside this repository', () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'superdoc-fonts-standalone-'));
  });

  afterEach(() => {
    rmSync(root, { force: true, recursive: true });
  });

  async function loadAt(installRoot: string) {
    const scripts = join(installRoot, 'packages/fonts/scripts');
    mkdirSync(scripts, { recursive: true });
    writeFileSync(
      join(scripts, 'font-system-source.mts'),
      readFileSync(new URL('./font-system-source.mts', import.meta.url), 'utf8'),
    );
    return import(join(scripts, 'font-system-source.mts'));
  }

  it('skips rather than fails when there is no root manifest above the package', async () => {
    const standalone = await loadAt(root);

    expect(standalone.inMonorepo()).toBe(false);
    const result = standalone.resolveFontSystemPath(standalone.FONT_SYSTEM_OFFERINGS, 'source');
    expect(result.ok).toBe(false);
    expect(result.skip).toBe(true);
    expect(result.message).toMatch(/standalone install/u);
  });

  it('skips inside an unrelated pnpm workspace that vendored this package', async () => {
    writeFileSync(join(root, 'pnpm-workspace.yaml'), "packages:\n  - 'packages/*'\n");
    writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'someone-elses-monorepo', private: true }));

    const vendored = await loadAt(root);

    expect(vendored.inMonorepo()).toBe(false);
    expect(vendored.resolveFontSystemPath(vendored.FONT_SYSTEM_OFFERINGS, 'source').skip).toBe(true);
  });
});
