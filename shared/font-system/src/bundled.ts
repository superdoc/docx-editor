import type { FontRegistry } from './registry';
import type { FontAssetUrlContext, FontAssetUrlResolver } from './types';
import { BUNDLED_MANIFEST } from './bundled-manifest';
import { BUNDLED_FACE_UNICODE_RANGES } from './bundled-unicode-ranges';

export type { BundledLicense, BundledFaceFile, BundledFamilyManifest } from './bundled-manifest';
export type { FontAssetUrlContext, FontAssetUrlResolver } from './types';
export { BUNDLED_MANIFEST } from './bundled-manifest';

export const DEFAULT_BUNDLED_FONT_BASE = '/fonts/';

let defaultAssetBase = DEFAULT_BUNDLED_FONT_BASE;

export function setBundledFontAssetBase(base: string): void {
  defaultAssetBase = base;
}

export function getBundledFontAssetBase(): string {
  return defaultAssetBase;
}

let bundledPackPresent = false;

export function markBundledPackPresent(): void {
  bundledPackPresent = true;
}

export function isBundledPackPresent(): boolean {
  return bundledPackPresent;
}

export function __resetBundledPackPresent(): void {
  bundledPackPresent = false;
}

export interface InstallBundledOptions {
  resolveAssetUrl?: FontAssetUrlResolver;
  assetBaseUrl?: string;
}

function withTrailingSlash(base: string): string {
  return base.endsWith('/') ? base : `${base}/`;
}

function joinUrl(base: string, file: string): string {
  return `${withTrailingSlash(base)}${file}`;
}

function weightToken(weight: 'normal' | 'bold'): string {
  return weight === 'bold' ? '700' : '400';
}

const installedRegistries = new WeakMap<FontRegistry, string>();

function bundledAssetSignature(resolve: FontAssetUrlResolver): string {
  const family = BUNDLED_MANIFEST[0];
  const face = family?.faces[0];
  if (!family || !face) return '';
  return resolve({
    file: face.file,
    family: family.family,
    weight: weightToken(face.weight),
    style: face.style,
    source: 'bundled-substitute',
  });
}

export function installBundledSubstitutes(registry: FontRegistry, options: InstallBundledOptions = {}): void {
  const baseResolve: FontAssetUrlResolver = (context) =>
    joinUrl(options.assetBaseUrl ?? defaultAssetBase, context.file);
  const candidate: unknown = options.resolveAssetUrl;
  const resolve: FontAssetUrlResolver =
    typeof candidate === 'function' ? (candidate as FontAssetUrlResolver) : baseResolve;
  const signature = bundledAssetSignature(resolve);
  const installed = installedRegistries.get(registry);
  if (installed !== undefined) {
    if (installed !== signature) {
      console.warn(
        `[superdoc] bundled fonts are already registered for this document from "${installed}"; ` +
          `a later fonts config resolving to "${signature}" is ignored. ` +
          `Use one fonts.assetBaseUrl / fonts.resolveAssetUrl per document.`,
      );
    }
    return;
  }
  installedRegistries.set(registry, signature);
  if (candidate != null && typeof candidate !== 'function') {
    console.warn(
      '[superdoc] fonts.resolveAssetUrl must be a function (context) => string; ignoring it and ' +
        'falling back to fonts.assetBaseUrl. Prefer @superdoc/fonts, which wires it correctly.',
    );
  }
  for (const family of BUNDLED_MANIFEST) {
    for (const face of family.faces) {
      const unicodeRange = BUNDLED_FACE_UNICODE_RANGES[face.file];
      if (!unicodeRange) throw new Error(`[superdoc] bundled font face "${face.file}" has no Unicode coverage`);
      const context: FontAssetUrlContext = {
        file: face.file,
        family: family.family,
        weight: weightToken(face.weight),
        style: face.style,
        source: 'bundled-substitute',
      };
      registry.register({
        family: family.family,
        source: `url(${resolve(context)})`,
        descriptors: { weight: face.weight, style: face.style, unicodeRange },
      });
    }
  }
}
