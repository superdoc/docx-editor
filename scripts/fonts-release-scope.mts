#!/usr/bin/env node
export const FONTS_NPM_PACKAGES: string[] = ['@superdoc/fonts', '@superdoc-dev/fonts'];
export const FONTS_LEGACY_NPM_PACKAGES: string[] = ['@superdoc-dev/fonts'];

export const FONTS_LAST_LEGACY_ONLY_VERSION = '0.2.0';

export function compareSemver(a: string, b: string): number {
  const parse = (v: string): number[] =>
    String(v)
      .split('-')[0]
      .split('.')
      .map((n) => Number(n) || 0);
  const [aParts, bParts] = [parse(a), parse(b)];
  for (let i = 0; i < 3; i += 1) {
    if (aParts[i] !== bParts[i]) return aParts[i] < bParts[i] ? -1 : 1;
  }
  return 0;
}

export const fontsExpectedNpmPackages = (version: string): string[] =>
  compareSemver(version, FONTS_LAST_LEGACY_ONLY_VERSION) <= 0 ? FONTS_LEGACY_NPM_PACKAGES : FONTS_NPM_PACKAGES;

export const fontsPublishesCanonical = (version: string): boolean => fontsExpectedNpmPackages(version).length > 1;

if (process.argv[1] && import.meta.url === `file://${process.argv[1]}`) {
  const version = process.argv[2];
  if (!version) {
    console.error('usage: fonts-release-scope.mts <version>');
    process.exit(2);
  }
  console.log(fontsPublishesCanonical(version) ? 'true' : 'false');
}
