import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  buildArtifactInventory,
  bundledAndDeclared,
  chunksFromBundle,
  createEmbeddedPackageResolver,
  createPackageResolver,
  readProductManifest,
  toCycloneDx,
  type BundledChunk,
  type RollupLikeBundle,
} from './scripts/bundle-inventory.mts';

/** Directory that receives one `<artifact>.cdx.json` per build output. Unset means the plugin does nothing. */
export const BUNDLE_SBOM_DIR_ENV = 'SUPERDOC_BUNDLE_SBOM_DIR';

const PACKAGE_ROOT = path.dirname(fileURLToPath(import.meta.url));

interface BundleInventoryPlugin {
  name: string;
  apply: 'build';
  generateBundle(outputOptions: { format?: string }, bundle: RollupLikeBundle): void;
}

/**
 * Writes the third-party packages bundled into each output as a CycloneDX SBOM named
 * `<artifact>-<format>.cdx.json`. The SBOM goes to the build-receipt directory, never
 * into the published output.
 */
export function bundleInventoryPlugin(
  artifact: string,
  {
    env = process.env,
    packageRoot = PACKAGE_ROOT,
    assets = [],
  }: { env?: NodeJS.ProcessEnv; packageRoot?: string; assets?: BundledChunk[] } = {},
): BundleInventoryPlugin | null {
  const outDir = env[BUNDLE_SBOM_DIR_ENV]?.trim();
  if (!outDir) return null;
  const { name, version, declared } = readProductManifest(path.join(packageRoot, 'package.json'));
  const resolvePackage = createPackageResolver();
  const resolveEmbedded = createEmbeddedPackageResolver();

  return {
    name: 'superdoc-bundle-inventory',
    apply: 'build',
    generateBundle(outputOptions, bundle) {
      const artifactName = `${artifact}-${outputOptions.format ?? 'unknown'}`;
      const inventory = buildArtifactInventory({
        artifact: artifactName,
        product: { name, version },
        chunks: [...chunksFromBundle(bundle), ...assets],
        declared,
        resolvePackage,
        resolveEmbedded,
      });
      mkdirSync(path.resolve(outDir), { recursive: true });
      const filePath = path.join(path.resolve(outDir), `${artifactName}.cdx.json`);
      writeFileSync(filePath, `${JSON.stringify(toCycloneDx(inventory), null, 2)}\n`);
      const doubles = bundledAndDeclared(inventory).map((entry) => `${entry.name}@${entry.version}`);
      console.log(
        `[bundle-inventory] ${artifactName}: ${inventory.packages.length} bundled packages -> ${filePath}` +
          (doubles.length > 0 ? `; also declared in package.json: ${doubles.join(', ')}` : ''),
      );
    },
  };
}
