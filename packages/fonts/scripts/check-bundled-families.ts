import { pathToFileURL } from 'node:url';
import { FONT_SYSTEM_OFFERINGS, resolveFontSystemPath } from './font-system-source.mts';
import { BUNDLED_FAMILY_NAMES } from '../src/bundled-families';

const source = resolveFontSystemPath(FONT_SYSTEM_OFFERINGS, 'source');
if (!source.ok) {
  if (source.skip) {
    console.log(`${source.message}; skipping curation-drift check`);
    process.exit(0);
  }
  console.error(source.message);
  process.exit(1);
}

const { getBundledFamilyNames } = await import(pathToFileURL(FONT_SYSTEM_OFFERINGS).href);
const expected = [...getBundledFamilyNames()].sort();
const committed = [...BUNDLED_FAMILY_NAMES].sort();

if (JSON.stringify(expected) !== JSON.stringify(committed)) {
  const missing = expected.filter((name) => !committed.includes(name));
  const extra = committed.filter((name) => !expected.includes(name));
  console.error(
    '[@superdoc/fonts] src/bundled-families.ts is STALE: it no longer matches the font-system curation set.',
  );
  if (missing.length) console.error(`  missing (in offerings, not committed): ${missing.join(', ')}`);
  if (extra.length) console.error(`  extra (committed, not in offerings):    ${extra.join(', ')}`);
  console.error('  Fix: run `pnpm --filter @superdoc/fonts generate` and commit src/bundled-families.ts');
  process.exit(1);
}

console.log(`[@superdoc/fonts] curation list in sync with font-system (${committed.length} families)`);
