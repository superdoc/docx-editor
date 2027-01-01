import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import ts from 'typescript';
import { afterEach, describe, expect, it } from 'vite-plus/test';

import { auditInternalVue, findPrivateVue } from './audit-internal-vue.mts';

const roots: string[] = [];
const privateVueRuntime =
  "throw new Error('SuperDoc rendering runtime is unavailable; initialize SuperDoc before rendering built-in surfaces.');\n";
const exportHelper =
  'export const _export_sfc = (sfc, props) => { const target = sfc.__vccOpts || sfc; return target; };\n';

function seedDist(files: Record<string, string>): string {
  const root = mkdtempSync(path.join(tmpdir(), 'superdoc-private-vue-test-'));
  roots.push(root);
  for (const [file, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), content);
  }
  return root;
}

function privateVue(root: string, ...entries: string[]): string[] {
  return findPrivateVue(entries, { root, typescript: ts });
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe('findPrivateVue', () => {
  it('names the entry and the chunk when a UI entry reaches the private Vue runtime', () => {
    const root = seedDist({
      'public/ui.es.js': "export { createSuperDocUI } from '../chunks/create-super-doc-ui.es.js';\n",
      'chunks/create-super-doc-ui.es.js': "import { o as openBlock } from './_plugin-vue_export-helper.es.js';\n",
      'chunks/_plugin-vue_export-helper.es.js': privateVueRuntime + exportHelper,
    });

    expect(privateVue(root, 'public/ui.es.js')).toEqual([
      "public/ui.es.js reaches chunks/_plugin-vue_export-helper.es.js, which contains SuperDoc's private Vue runtime",
      'public/ui.es.js reaches chunks/_plugin-vue_export-helper.es.js, which contains a compiled Vue component',
    ]);
  });

  it('follows CommonJS requires and dynamic imports, not only static imports', () => {
    const root = seedDist({
      'public/ui.cjs': "const ui = require('../chunks/ui.cjs');\n",
      'chunks/ui.cjs': "exports.open = () => import('./dialog.es.js');\n",
      'chunks/dialog.es.js': 'const WatermarkDialog = { __vccOpts: {} };\n',
    });

    expect(privateVue(root, 'public/ui.cjs')).toEqual([
      'public/ui.cjs reaches chunks/dialog.es.js, which contains a compiled Vue component',
    ]);
  });

  it('accepts UI entries that share chunks with each other but never reach the full SuperDoc', () => {
    const root = seedDist({
      'superdoc.es.js': "import './chunks/dialog.es.js';\nimport './chunks/controller.es.js';\n",
      'chunks/dialog.es.js': privateVueRuntime,
      'chunks/controller.es.js': 'export const createSuperDocUI = () => ({});\n',
      'public/ui.es.js': "export * from '../chunks/controller.es.js';\n",
      'public/ui-vue.es.js': "import { shallowRef } from 'vue';\nexport * from '../chunks/controller.es.js';\n",
    });

    expect(privateVue(root, 'public/ui.es.js', 'public/ui-vue.es.js')).toEqual([]);
    expect(privateVue(root, 'superdoc.es.js')).toHaveLength(1);
  });

  it('reports a shared chunk once for every entry that reaches it', () => {
    const root = seedDist({
      'chunks/shared.es.js': exportHelper,
      'public/ui.es.js': "import '../chunks/shared.es.js';\n",
      'public/ui-react.es.js': "import '../chunks/shared.es.js';\n",
    });

    expect(privateVue(root, 'public/ui.es.js', 'public/ui-react.es.js')).toEqual([
      'public/ui.es.js reaches chunks/shared.es.js, which contains a compiled Vue component',
      'public/ui-react.es.js reaches chunks/shared.es.js, which contains a compiled Vue component',
    ]);
  });
});

describe('auditInternalVue', () => {
  it('still rejects an internal chunk that imports external Vue', () => {
    const root = seedDist({
      'public/ui.es.js': "import '../chunks/surface.es.js';\n",
      'chunks/surface.es.js': "import { openBlock } from 'vue';\n",
    });

    expect(() => auditInternalVue([path.join(root, 'public/ui.es.js')], { typescript: ts })).toThrow(
      /Internal UI chunk imports external Vue: .*surface\.es\.js -> vue/,
    );
  });
});
