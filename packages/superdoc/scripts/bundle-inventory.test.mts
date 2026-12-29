import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test';

import {
  buildArtifactInventory,
  bundledAndDeclared,
  chunksFromBundle,
  createEmbeddedPackageResolver,
  createPackageResolver,
  npmPurl,
  packageRootOfModule,
  pnpmStorePackage,
  toCycloneDx,
  writePublishedInventory,
  type RollupLikeBundle,
} from './bundle-inventory.mts';
import { BUNDLE_SBOM_DIR_ENV, bundleInventoryPlugin } from '../vite-plugin-bundle-inventory.mts';

let root: string;

function writeManifest(directory: string, manifest: Record<string, unknown>): void {
  mkdirSync(directory, { recursive: true });
  writeFileSync(path.join(directory, 'package.json'), JSON.stringify(manifest));
}

function modulePath(...segments: string[]): string {
  return path.join(root, ...segments);
}

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'bundle-inventory-'));
  writeManifest(modulePath('node_modules/.pnpm/uuid@11.1.1/node_modules/uuid'), {
    name: 'uuid',
    version: '11.1.1',
    license: 'MIT',
  });
  writeManifest(modulePath('node_modules/.pnpm/uuid@11.1.1/node_modules/uuid/dist/esm-browser'), { type: 'module' });
  writeManifest(modulePath('node_modules/.pnpm/@vue+shared@3.5.32/node_modules/@vue/shared'), {
    name: '@vue/shared',
    version: '3.5.32',
    license: 'MIT',
  });
  writeManifest(modulePath('node_modules/xml-js'), { name: 'xml-js', version: '1.6.11', license: 'MIT' });
  writeManifest(modulePath('node_modules/xml-js/node_modules/sax'), { name: 'sax', version: '1.2.4', license: 'ISC' });
  writeManifest(modulePath('node_modules/sax'), { name: 'sax', version: '1.4.1', license: 'BlueOak-1.0.0' });
  writeManifest(modulePath('node_modules/eventemitter3'), { name: 'eventemitter3', version: '5.0.1' });
  writeManifest(modulePath('node_modules/aliased-vite'), {
    name: '@voidzero-dev/vite-plus-core',
    version: '0.2.7',
    license: '(MIT OR Apache-2.0)',
  });
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

function fixtureBundle(): RollupLikeBundle {
  return {
    'superdoc.es.js': {
      type: 'chunk',
      fileName: 'superdoc.es.js',
      modules: {
        [modulePath('src/index.ts')]: { renderedLength: 120 },
        [modulePath('node_modules/.pnpm/@vue+shared@3.5.32/node_modules/@vue/shared/dist/shared.esm-bundler.js')]: {
          renderedLength: 40,
        },
        [modulePath('node_modules/xml-js/lib/index.js')]: { renderedLength: 30 },
        [modulePath('node_modules/xml-js/node_modules/sax/lib/sax.js')]: { renderedLength: 30 },
        [`\0${modulePath('node_modules/eventemitter3/index.js')}?commonjs-module`]: { renderedLength: 10 },
        [modulePath('node_modules/sax/lib/sax.js')]: { renderedLength: 0 },
        '\0commonjsHelpers.js': { renderedLength: 5 },
        [modulePath('node_modules/aliased-vite/dist/preload.js')]: { renderedLength: 5 },
      },
      imports: ['chunks/uuid-abc.es.js', 'konva', 'vue'],
      dynamicImports: ['@superdoc/docx-engine'],
    },
    'chunks/uuid-abc.es.js': {
      type: 'chunk',
      fileName: 'chunks/uuid-abc.es.js',
      modules: {
        [modulePath('node_modules/.pnpm/uuid@11.1.1/node_modules/uuid/dist/esm-browser/v4.js')]: { renderedLength: 20 },
        [modulePath('node_modules/.pnpm/uuid@11.1.1/node_modules/uuid/dist/esm-browser/rng.js')]: {
          renderedLength: 20,
        },
      },
      imports: [],
      dynamicImports: [],
    },
    'chunks/sax-def.es.js': {
      type: 'chunk',
      fileName: 'chunks/sax-def.es.js',
      modules: { [modulePath('node_modules/sax/lib/sax.js')]: { renderedLength: 25 } },
      imports: [],
      dynamicImports: [],
    },
    'style.css': { type: 'asset' },
  };
}

describe('packageRootOfModule', () => {
  it('uses the innermost node_modules segment for pnpm, scoped, and nested installs', () => {
    expect(packageRootOfModule('/r/node_modules/.pnpm/@vue+shared@3.5.32/node_modules/@vue/shared/dist/x.js')).toBe(
      '/r/node_modules/.pnpm/@vue+shared@3.5.32/node_modules/@vue/shared',
    );
    expect(packageRootOfModule('/r/node_modules/xml-js/node_modules/sax/lib/sax.js')).toBe(
      '/r/node_modules/xml-js/node_modules/sax',
    );
    expect(packageRootOfModule('\0/r/node_modules/eventemitter3/index.js?commonjs-module')).toBe(
      '/r/node_modules/eventemitter3',
    );
    expect(packageRootOfModule('C:\\r\\node_modules\\uuid\\dist\\v4.js')).toBe('C:/r/node_modules/uuid');
  });

  it('ignores first-party and virtual modules', () => {
    expect(packageRootOfModule('/r/packages/superdoc/src/index.ts')).toBeNull();
    expect(packageRootOfModule('\0commonjsHelpers.js')).toBeNull();
    expect(packageRootOfModule('/r/node_modules/@scope-only')).toBeNull();
  });
});

describe('pnpmStorePackage', () => {
  it('reads name and version from pnpm store paths, including scopes and patch or peer suffixes', () => {
    expect(pnpmStorePackage('../node_modules/.pnpm/buffer@6.0.3_patch_hash=x/node_modules/buffer/index.js')).toEqual({
      name: 'buffer',
      version: '6.0.3',
    });
    expect(pnpmStorePackage('/r/node_modules/.pnpm/@vue+shared@3.5.32/node_modules/@vue/shared/dist/x.js')).toEqual({
      name: '@vue/shared',
      version: '3.5.32',
    });
    expect(pnpmStorePackage('/r/node_modules/.pnpm/a@1.0.0(b@2.0.0)/node_modules/a/i.js')).toEqual({
      name: 'a',
      version: '1.0.0',
    });
    expect(pnpmStorePackage('../node_modules/pako/index.js')).toBeNull();
  });
});

describe('npmPurl', () => {
  it('percent-encodes the scope and version as the purl spec requires', () => {
    expect(npmPurl('uuid', '11.1.1')).toBe('pkg:npm/uuid@11.1.1');
    expect(npmPurl('@vue/shared', '3.5.32')).toBe('pkg:npm/%40vue/shared@3.5.32');
    expect(npmPurl('x', '1.0.0+build.1')).toBe('pkg:npm/x@1.0.0%2Bbuild.1');
  });
});

describe('bundled-component inventory', () => {
  it('maps shipped modules to CycloneDX components with files and declared doubles, leaving out tree-shaken modules', () => {
    const inventory = buildArtifactInventory({
      artifact: 'npm-es',
      product: { name: 'superdoc', version: '2.29.0' },
      chunks: chunksFromBundle(fixtureBundle()),
      declared: { uuid: 'dependencies', eventemitter3: 'dependencies', '@vue/shared': 'peerDependencies' },
      resolvePackage: createPackageResolver(),
      resolveEmbedded: createEmbeddedPackageResolver(),
    });

    expect(bundledAndDeclared(inventory).map((entry) => `${entry.name}@${entry.version}`)).toEqual([
      '@vue/shared@3.5.32',
      'eventemitter3@5.0.1',
      'uuid@11.1.1',
    ]);
    expect(toCycloneDx(inventory)).toEqual({
      $schema: 'http://cyclonedx.org/schema/bom-1.5.schema.json',
      bomFormat: 'CycloneDX',
      specVersion: '1.5',
      version: 1,
      metadata: {
        component: {
          type: 'library',
          'bom-ref': 'pkg:npm/superdoc@2.29.0',
          name: 'superdoc',
          version: '2.29.0',
          purl: 'pkg:npm/superdoc@2.29.0',
        },
        properties: [
          { name: 'superdoc:artifact', value: 'npm-es' },
          { name: 'superdoc:external-import', value: '@superdoc/docx-engine' },
          { name: 'superdoc:external-import', value: 'konva' },
          { name: 'superdoc:external-import', value: 'vue' },
        ],
      },
      components: [
        {
          type: 'library',
          'bom-ref': 'pkg:npm/%40voidzero-dev/vite-plus-core@0.2.7',
          group: '@voidzero-dev',
          name: 'vite-plus-core',
          version: '0.2.7',
          purl: 'pkg:npm/%40voidzero-dev/vite-plus-core@0.2.7',
          licenses: [{ expression: '(MIT OR Apache-2.0)' }],
          properties: [{ name: 'superdoc:bundled-in-file', value: 'superdoc.es.js' }],
        },
        {
          type: 'library',
          'bom-ref': 'pkg:npm/%40vue/shared@3.5.32',
          group: '@vue',
          name: 'shared',
          version: '3.5.32',
          purl: 'pkg:npm/%40vue/shared@3.5.32',
          licenses: [{ expression: 'MIT' }],
          properties: [
            { name: 'superdoc:declared-in', value: 'peerDependencies' },
            { name: 'superdoc:bundled-in-file', value: 'superdoc.es.js' },
          ],
        },
        {
          type: 'library',
          'bom-ref': 'pkg:npm/eventemitter3@5.0.1',
          name: 'eventemitter3',
          version: '5.0.1',
          purl: 'pkg:npm/eventemitter3@5.0.1',
          properties: [
            { name: 'superdoc:declared-in', value: 'dependencies' },
            { name: 'superdoc:bundled-in-file', value: 'superdoc.es.js' },
          ],
        },
        {
          type: 'library',
          'bom-ref': 'pkg:npm/sax@1.2.4',
          name: 'sax',
          version: '1.2.4',
          purl: 'pkg:npm/sax@1.2.4',
          licenses: [{ expression: 'ISC' }],
          properties: [{ name: 'superdoc:bundled-in-file', value: 'superdoc.es.js' }],
        },
        {
          type: 'library',
          'bom-ref': 'pkg:npm/sax@1.4.1',
          name: 'sax',
          version: '1.4.1',
          purl: 'pkg:npm/sax@1.4.1',
          licenses: [{ expression: 'BlueOak-1.0.0' }],
          properties: [{ name: 'superdoc:bundled-in-file', value: 'chunks/sax-def.es.js' }],
        },
        {
          type: 'library',
          'bom-ref': 'pkg:npm/uuid@11.1.1',
          name: 'uuid',
          version: '11.1.1',
          purl: 'pkg:npm/uuid@11.1.1',
          licenses: [{ expression: 'MIT' }],
          properties: [
            { name: 'superdoc:declared-in', value: 'dependencies' },
            { name: 'superdoc:bundled-in-file', value: 'chunks/uuid-abc.es.js' },
          ],
        },
        {
          type: 'library',
          'bom-ref': 'pkg:npm/xml-js@1.6.11',
          name: 'xml-js',
          version: '1.6.11',
          purl: 'pkg:npm/xml-js@1.6.11',
          licenses: [{ expression: 'MIT' }],
          properties: [{ name: 'superdoc:bundled-in-file', value: 'superdoc.es.js' }],
        },
      ],
      dependencies: [
        {
          ref: 'pkg:npm/superdoc@2.29.0',
          dependsOn: [
            'pkg:npm/%40voidzero-dev/vite-plus-core@0.2.7',
            'pkg:npm/%40vue/shared@3.5.32',
            'pkg:npm/eventemitter3@5.0.1',
            'pkg:npm/sax@1.2.4',
            'pkg:npm/sax@1.4.1',
            'pkg:npm/uuid@11.1.1',
            'pkg:npm/xml-js@1.6.11',
          ],
        },
      ],
    });
  });

  it('records packages compiled into prebuilt files, from sourcemaps or the pinned list', () => {
    writeManifest(modulePath('node_modules/jszip'), {
      name: 'jszip',
      version: '3.10.1',
      license: '(MIT OR GPL-3.0-or-later)',
    });
    mkdirSync(modulePath('node_modules/jszip/dist'));
    writeFileSync(modulePath('node_modules/jszip/dist/jszip.min.js'), '/* prebuilt */');
    const shimRoot = modulePath('node_modules/polyfills');
    writeManifest(shimRoot, { name: 'polyfills', version: '0.28.0', license: 'MIT' });
    mkdirSync(path.join(shimRoot, 'shims/buffer/dist'), { recursive: true });
    writeFileSync(path.join(shimRoot, 'shims/buffer/dist/index.js'), 'export {};\n//# sourceMappingURL=index.js.map\n');
    writeFileSync(
      path.join(shimRoot, 'shims/buffer/dist/index.js.map'),
      JSON.stringify({
        sources: [
          '../../../node_modules/.pnpm/base64-js@1.5.1/node_modules/base64-js/index.js',
          '../../../node_modules/.pnpm/buffer@6.0.3_patch_hash=abc/node_modules/buffer/index.js',
          '../index.ts',
        ],
      }),
    );
    const bundle: RollupLikeBundle = {
      'superdoc.cjs': {
        type: 'chunk',
        fileName: 'superdoc.cjs',
        modules: {
          [`\0${modulePath('node_modules/jszip/dist/jszip.min.js')}?commonjs-module`]: { renderedLength: 10 },
          [path.join(shimRoot, 'shims/buffer/dist/index.js')]: { renderedLength: 10 },
        },
        imports: [],
        dynamicImports: [],
      },
    };

    const inventory = buildArtifactInventory({
      artifact: 'npm-cjs',
      product: { name: 'superdoc', version: '2.29.0' },
      chunks: chunksFromBundle(bundle),
      declared: {},
      resolvePackage: createPackageResolver(),
      resolveEmbedded: createEmbeddedPackageResolver(),
    });

    expect(inventory.packages.map((entry) => [`${entry.name}@${entry.version}`, entry.embeddedIn])).toEqual([
      ['base64-js@1.5.1', ['polyfills@0.28.0']],
      ['buffer@6.0.3', ['polyfills@0.28.0']],
      ['immediate@3.0.6', ['jszip@3.10.1']],
      ['jszip@3.10.1', []],
      ['lie@3.3.0', ['jszip@3.10.1']],
      ['pako@1.0.5', ['jszip@3.10.1']],
      ['polyfills@0.28.0', []],
      ['setimmediate@1.0.5', ['jszip@3.10.1']],
    ]);
    const pako = toCycloneDx(inventory).components as Array<{ name: string; properties: unknown[] }>;
    expect(pako.find((component) => component.name === 'pako')?.properties).toEqual([
      { name: 'superdoc:embedded-in', value: 'jszip@3.10.1' },
      { name: 'superdoc:bundled-in-file', value: 'superdoc.cjs' },
    ]);
  });

  it('reads an inline sourcemap longer than the end of the file it is checked from', () => {
    const shim = modulePath('node_modules/inline/dist/index.js');
    mkdirSync(path.dirname(shim), { recursive: true });
    const map = Buffer.from(
      JSON.stringify({
        sources: ['../node_modules/.pnpm/pako@1.0.5/node_modules/pako/index.js'],
        sourcesContent: ['x'.repeat(10_000)],
      }),
    ).toString('base64');
    writeFileSync(shim, `x;\n//# sourceMappingURL=data:application/json;base64,${map}\n`);

    const embedded = createEmbeddedPackageResolver()(shim, { name: 'inline', version: '1.0.0', license: null });

    expect(embedded).toEqual([{ name: 'pako', version: '1.0.5', license: null }]);
  });

  it('fails closed when a prebuilt file names packages it cannot version', () => {
    writeManifest(modulePath('node_modules/jszip'), { name: 'jszip', version: '3.11.0' });
    const resolveEmbedded = createEmbeddedPackageResolver();
    const jszip = { name: 'jszip', version: '3.11.0', license: null };
    expect(() => resolveEmbedded(modulePath('node_modules/jszip/dist/jszip.min.js'), jszip)).toThrow(
      /PREBUILT_FILES_WITHOUT_SOURCEMAP/,
    );
    expect(resolveEmbedded(modulePath('node_modules/jszip/lib/index.js'), jszip)).toEqual([]);

    const shim = modulePath('node_modules/flat/dist/index.js');
    mkdirSync(path.dirname(shim), { recursive: true });
    const map = Buffer.from(JSON.stringify({ sources: ['../node_modules/pako/index.js'] })).toString('base64');
    writeFileSync(shim, `x;\n//# sourceMappingURL=data:application/json;base64,${map}\n`);
    expect(() => resolveEmbedded(shim, { name: 'flat', version: '1.0.0', license: null })).toThrow(
      /sourcemap path has no version/,
    );
  });

  it('orders components the same way under any locale', () => {
    const script = `
      import { buildArtifactInventory } from ${JSON.stringify(path.join(import.meta.dirname, 'bundle-inventory.mts'))};
      const names = ['zod', 'buffer', 'aabb'];
      const inventory = buildArtifactInventory({
        artifact: 'npm-es',
        product: { name: 'superdoc', version: '2.29.0' },
        chunks: [{ fileName: 'superdoc.es.js', moduleIds: names, imports: [] }],
        declared: {},
        resolvePackage: (name) => ({ name, version: '1.0.0', license: null }),
        resolveEmbedded: () => [],
      });
      console.log(inventory.packages.map((entry) => entry.name).join(','));
    `;
    const danish = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
      encoding: 'utf8',
      env: { ...process.env, LANG: 'da_DK.UTF-8', LC_ALL: 'da_DK.UTF-8' },
    });
    expect(danish.stderr).toBe('');
    expect(danish.stdout.trim()).toBe('aabb,buffer,zod');
  });

  it('fails closed when a bundled module has no package identity', () => {
    mkdirSync(modulePath('node_modules/mystery/lib'), { recursive: true });
    const resolve = createPackageResolver();
    expect(() => resolve(modulePath('node_modules/mystery/lib/index.js'))).toThrow(/has no name and version/);
  });
});

describe('bundleInventoryPlugin', () => {
  it('does nothing unless the build names an SBOM directory', () => {
    expect(bundleInventoryPlugin('npm', { env: {} })).toBeNull();
  });

  it('writes one CycloneDX file per output format', () => {
    writeManifest(modulePath('product'), {
      name: 'superdoc',
      version: '2.29.0',
      dependencies: { uuid: '^11.1.1' },
    });
    const outDir = modulePath('receipts/sbom');
    writeManifest(modulePath('node_modules/superdoc-pdfjs-runtime'), { name: 'pdfjs-dist', version: '6.5.438' });
    const plugin = bundleInventoryPlugin('npm', {
      assets: [
        {
          fileName: 'chunks/pdf-runtime.mjs',
          moduleIds: [modulePath('node_modules/superdoc-pdfjs-runtime/build/pdf.min.mjs')],
          imports: [],
        },
        ...['chunks/pdf.worker-abc.mjs', 'chunks/pdf-worker-inline-abc.mjs'].map((fileName) => ({
          fileName,
          moduleIds: [modulePath('node_modules/superdoc-pdfjs-runtime/build/pdf.worker.min.mjs')],
          imports: [],
        })),
      ],
      env: { [BUNDLE_SBOM_DIR_ENV]: outDir },
      packageRoot: modulePath('product'),
    });
    plugin?.generateBundle({ format: 'cjs' }, fixtureBundle());

    const sbom = JSON.parse(readFileSync(path.join(outDir, 'npm-cjs.cdx.json'), 'utf8'));
    expect(sbom.components).toContainEqual(
      expect.objectContaining({
        purl: 'pkg:npm/pdfjs-dist@6.5.438',
        properties: ['chunks/pdf-runtime.mjs', 'chunks/pdf-worker-inline-abc.mjs', 'chunks/pdf.worker-abc.mjs'].map(
          (value) => ({ name: 'superdoc:bundled-in-file', value }),
        ),
      }),
    );
    expect(sbom.metadata.properties[0]).toEqual({ name: 'superdoc:artifact', value: 'npm-cjs' });
    expect(sbom.components.map((component: { purl: string }) => component.purl)).toContain('pkg:npm/uuid@11.1.1');
  });
});

describe('published bundle inventory', () => {
  it('combines all shipped formats and embedded dependencies without exposing build paths or imports', () => {
    const product = { name: 'superdoc', version: '2.29.0-next.1', declared: {} };
    const receipts = modulePath('receipts');
    const dist = modulePath('dist');
    mkdirSync(receipts);
    mkdirSync(dist);
    const write = (artifact: string, version: string) => {
      const receipt = toCycloneDx({
        artifact,
        product,
        packages: artifact.startsWith('npm-collaboration-')
          ? []
          : [
              {
                name: '@vue/shared',
                version,
                license: null,
                files: ['/private/build'],
                declaredAs: null,
                embeddedIn: ['host@1.0.0'],
              },
              {
                name: '@superdoc/private',
                version: '0.0.0',
                license: null,
                files: [],
                declaredAs: null,
                embeddedIn: [],
              },
            ],
        externalImports: ['private-import'],
      });
      writeFileSync(path.join(receipts, `${artifact}.cdx.json`), JSON.stringify(receipt));
    };
    for (const artifact of [
      'npm-es',
      'npm-cjs',
      'npm-url-es',
      'npm-collaboration-upgrade-engine-es',
      'npm-collaboration-upgrade-engine-cjs',
      'npm-collaboration-validation-es',
    ])
      write(artifact, '3.5.32');
    const publish = () => writePublishedInventory(receipts, dist, product, true);
    expect(publish).toThrow(/missing bundle inventory for cdn-iife/i);
    const npmOnly = modulePath('npm-only');
    mkdirSync(npmOnly);
    writePublishedInventory(receipts, npmOnly, product, false);
    expect(JSON.parse(readFileSync(path.join(npmOnly, 'sbom.cdx.json'), 'utf8')).components).toHaveLength(1);
    write('cdn-iife', '3.5.33');
    expect(() => writePublishedInventory(receipts, dist, product, false)).toThrow(/unexpected bundle inventory/i);
    expect(() => writePublishedInventory(receipts, dist, { ...product, version: '2.29.0' }, true)).toThrow(/stale/);
    publish();
    const text = readFileSync(path.join(dist, 'sbom.cdx.json'), 'utf8');
    expect(text).not.toMatch(/private|host@|2.29.0-next/);
    expect(JSON.parse(text).components).toEqual(
      ['3.5.32', '3.5.33'].map((version) => ({
        type: 'library',
        group: '@vue',
        name: 'shared',
        version,
        purl: `pkg:npm/%40vue/shared@${version}`,
      })),
    );
  });
});
