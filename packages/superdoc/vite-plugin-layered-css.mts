import fs from 'node:fs';
import path from 'node:path';

interface BundleAsset {
  type: 'asset';
  fileName: string;
  source: string | Uint8Array;
}

interface BundleChunk {
  type: 'chunk';
  fileName: string;
}

interface LayeredCssPlugin {
  name: string;
  writeBundle(outputOptions: { dir?: string; file?: string }, bundle: Record<string, BundleAsset | BundleChunk>): void;
}

function isCssAsset(entry: [string, BundleAsset | BundleChunk]): entry is [string, BundleAsset] {
  const [, chunk] = entry;
  return chunk.type === 'asset' && typeof chunk.fileName === 'string' && chunk.fileName.endsWith('.css');
}

export default function layeredCssPlugin(): LayeredCssPlugin {
  return {
    name: 'superdoc-layered-css',
    writeBundle(outputOptions, bundle) {
      const cssAssets = Object.entries(bundle).filter(isCssAsset);

      const [firstAsset] = cssAssets;
      if (firstAsset === undefined) {
        return;
      }

      const targetAsset = cssAssets.find(([fileName]) => fileName === 'style.css') ?? firstAsset;

      const [, chunk] = targetAsset;
      const source = typeof chunk.source === 'string' ? chunk.source : Buffer.from(chunk.source).toString('utf8');

      const layeredCss = `@layer superdoc{${source}}\n`;
      const outDir = outputOptions.dir ?? path.dirname(outputOptions.file ?? '');
      const layeredFilePath = path.join(outDir, 'style.layered.css');

      fs.writeFileSync(layeredFilePath, layeredCss);
    },
  };
}
