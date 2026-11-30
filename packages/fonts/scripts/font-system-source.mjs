import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));

const ROOT_PACKAGE_NAME = 'superdoc-monorepo';

const REPO_ROOT = resolve(here, '../../..');

const FONT_SYSTEM_DIR = resolve(REPO_ROOT, 'shared/font-system');

export const FONT_SYSTEM_ASSETS = resolve(FONT_SYSTEM_DIR, 'assets');
export const FONT_SYSTEM_OFFERINGS = resolve(FONT_SYSTEM_DIR, 'src/font-offerings.ts');

export function inMonorepo() {
  const rootManifest = resolve(REPO_ROOT, 'package.json');
  if (!existsSync(rootManifest)) return false;
  try {
    return JSON.parse(readFileSync(rootManifest, 'utf8')).name === ROOT_PACKAGE_NAME;
  } catch {
    return false;
  }
}

export function resolveFontSystemPath(target, what) {
  if (existsSync(target)) return { ok: true };

  if (!inMonorepo()) {
    return {
      ok: false,
      skip: true,
      message: `[@superdoc/fonts] font-system ${what} not present (standalone install)`,
    };
  }

  return {
    ok: false,
    skip: false,
    message: [
      `[@superdoc/fonts] font-system ${what} is missing inside the monorepo: ${target}`,
      `  The root manifest at ${REPO_ROOT} names "${ROOT_PACKAGE_NAME}", so font-system is a`,
      '  workspace here and must resolve. Skipping would leave this check green while it',
      '  compares nothing.',
      '  If the package moved, update FONT_SYSTEM_DIR in packages/fonts/scripts/font-system-source.mjs.',
    ].join('\n'),
  };
}
