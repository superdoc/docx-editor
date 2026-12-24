import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build } from 'vite';

import { installPackedSuperdocFixture } from './packed-fixture.mts';

export async function checkPackedDependencies(fixture: Parameters<typeof installPackedSuperdocFixture>[0]) {
  const root = mkdtempSync(join(tmpdir(), 'superdoc-core-'));
  try {
    writeFileSync(join(root, 'package.json'), JSON.stringify({ private: true, type: 'module' }));
    installPackedSuperdocFixture({
      fixtureRoot: root,
      superdocTarball: fixture.superdocTarball,
      engineTarball: fixture.engineTarball,
    });
    const consumer = createRequire(join(root, 'package.json'));
    const editor = createRequire(consumer.resolve('superdoc'));
    for (const name of ['react', 'use-sync-external-store/shim', 'y-websocket']) {
      assert.throws(() => editor.resolve(name), { code: 'MODULE_NOT_FOUND' }, `Core install pulled in ${name}`);
    }

    const entry = join(root, 'consumer.ts');
    writeFileSync(
      entry,
      `
      import { SuperDoc } from 'superdoc';
      import { bootstrapSuperDocCollaborationWorker } from 'superdoc/collaboration-worker';
      import { resolveCollaborationRoomName } from 'superdoc/collaboration';
      import { provideSuperDocUI } from 'superdoc/ui/vue';
      console.log(SuperDoc, bootstrapSuperDocCollaborationWorker, resolveCollaborationRoomName('doc'), provideSuperDocUI);
    `,
    );
    execFileSync(
      join(fixture.fixtureRoot, 'node_modules', '.bin', 'tsc'),
      ['--strict', '--noEmit', '--module', 'NodeNext', '--target', 'ES2022', entry],
      { cwd: root, stdio: 'inherit' },
    );
    await build({
      root,
      configFile: false,
      build: { write: false, minify: false, target: 'esnext', rollupOptions: { input: entry } },
    });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }

  execFileSync(
    process.execPath,
    [
      '--input-type=module',
      '--eval',
      `
    import assert from 'node:assert/strict';
    import { createRequire } from 'node:module';
    const require = createRequire(import.meta.url);
    const { createElement } = require('react');
    const { renderToStaticMarkup } = require('react-dom/server');
    for (const ui of [await import('superdoc/ui/react'), require('superdoc/ui/react')]) {
      function Probe() {
        assert.equal(ui.useSuperDocDocumentApi(), null);
        return 'rendered';
      }
      const tree = createElement(ui.SuperDocUIProvider, null, createElement(Probe));
      assert.equal(renderToStaticMarkup(tree), 'rendered');
    }
  `,
    ],
    { cwd: fixture.fixtureRoot, stdio: 'inherit' },
  );
}
