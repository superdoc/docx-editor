import { cpSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FONT_SYSTEM_ASSETS, resolveFontSystemPath } from './font-system-source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const src = FONT_SYSTEM_ASSETS;
const dst = resolve(here, '../assets');

const assets = resolveFontSystemPath(src, 'assets directory');
if (!assets.ok) {
  if (assets.skip) {
    console.warn(`${assets.message}; skipping sync (assets assumed present)`);
    process.exit(0);
  }
  console.error(assets.message);
  process.exit(1);
}

rmSync(dst, { recursive: true, force: true });
mkdirSync(dst, { recursive: true });
for (const name of readdirSync(src)) {
  if (name.endsWith('.woff2') || name.endsWith('.txt') || name.endsWith('.md')) {
    cpSync(resolve(src, name), resolve(dst, name));
  }
}
const count = readdirSync(dst).filter((f) => f.endsWith('.woff2')).length;
console.log(`[@superdoc/fonts] synced ${count} font faces from ${relative(resolve(here, '../../..'), src)} -> assets/`);
