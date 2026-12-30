import { isBundledPackPresent } from './bundled';

export interface BundledFontSelection {
  include?: readonly string[];
  exclude?: readonly string[];
}

export interface BundledActivationInput extends BundledFontSelection {
  packConfigured: boolean;
}

export interface BundledActivation {
  readonly packConfigured: boolean;
  isActive(logicalFamily: string): boolean;
  readonly signature: string;
}

function normalizeKey(family: string): string {
  return family
    .trim()
    .replace(/^["']|["']$/g, '')
    .toLowerCase();
}

function normalizeList(families: readonly string[] | undefined): string[] | undefined {
  if (!Array.isArray(families)) return undefined;
  const out = [
    ...new Set(
      families
        .filter((f) => typeof f === 'string')
        .map(normalizeKey)
        .filter(Boolean),
    ),
  ].sort();
  return out.length > 0 ? out : undefined;
}

export const FULLY_ACTIVE_BUNDLED: BundledActivation = Object.freeze({
  packConfigured: true,
  isActive: () => true,
  signature: '',
});

export const BASELINE_BUNDLED: BundledActivation = Object.freeze({
  packConfigured: false,
  isActive: () => false,
  signature: JSON.stringify({ p: false }),
});

export function createBundledActivation(input: BundledActivationInput): BundledActivation {
  if (!input.packConfigured) return BASELINE_BUNDLED;
  const includeProvided = input.include != null;
  const include = normalizeList(input.include);
  const exclude = includeProvided ? undefined : normalizeList(input.exclude);
  if (!include && !exclude) return FULLY_ACTIVE_BUNDLED;
  if (include) {
    const set = new Set(include);
    return Object.freeze({
      packConfigured: true,
      isActive: (family: string) => set.has(normalizeKey(family)),
      signature: JSON.stringify({ p: true, i: include }),
    });
  }
  const set = new Set(exclude);
  return Object.freeze({
    packConfigured: true,
    isActive: (family: string) => !set.has(normalizeKey(family)),
    signature: JSON.stringify({ p: true, x: exclude }),
  });
}

export interface FontAssetConfigLike {
  resolveAssetUrl?: unknown;
  assetBaseUrl?: unknown;
  bundled?: BundledFontSelection;
}

export function deriveBundledActivation(config: FontAssetConfigLike | null | undefined): BundledActivation {
  const packConfigured = !!(config?.resolveAssetUrl || config?.assetBaseUrl) || isBundledPackPresent();
  return createBundledActivation({
    packConfigured,
    include: config?.bundled?.include,
    exclude: config?.bundled?.exclude,
  });
}
