import { describe, it, expect } from 'vite-plus/test';
import { build, type BuildResult } from 'esbuild';
import { resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');

describe('extension build', () => {
  it('bundles extension host (Node/CJS) without errors', async () => {
    const result: BuildResult = await build({
      entryPoints: [resolve(ROOT, 'src/extension.ts')],
      bundle: true,
      write: false,
      format: 'cjs',
      platform: 'node',
      external: ['vscode'],
      logLevel: 'silent',
    });

    expect(result.errors).toHaveLength(0);
    expect(result.outputFiles).toHaveLength(1);
    expect(result.outputFiles![0].text.length).toBeGreaterThan(0);
  });
});
