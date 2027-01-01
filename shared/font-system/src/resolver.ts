import { getFallbackDecisionForFace, getRenderableFallback } from '@docfonts/fallbacks';
import { toCssFontFamily } from '@superdoc/font-utils';

import { type BundledActivation, FULLY_ACTIVE_BUNDLED } from './activation';
import { BUNDLED_MANIFEST } from './bundled-manifest';
import { BUNDLED_FACE_FAMILIES } from './bundled-face-names';
import { SUBSTITUTION_EVIDENCE, type FaceSlot } from './substitution-evidence';

export type FontResolutionReason =
  | 'as_requested'
  | 'registered_face'
  | 'bundled_substitute'
  | 'custom_mapping'
  | 'category_fallback'
  | 'fallback_face_absent';

export interface FontResolution {
  logicalFamily: string;
  physicalFamily: string;
  reason: FontResolutionReason;
  sourceFace?: FaceKey;
}

export interface FaceKey {
  weight: '400' | '700';
  style: 'normal' | 'italic';
}

export type HasFace = (physicalFamily: string, weight: '400' | '700', style: 'normal' | 'italic') => boolean;

function normalizeFamilyKey(family: string): string {
  return family
    .trim()
    .replace(/^["']|["']$/g, '')
    .toLowerCase();
}

function sortPairs(pairs: Array<[string, string]>): Array<[string, string]> {
  return pairs.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
}

const bundledFamilies: ReadonlySet<string> = new Set(BUNDLED_MANIFEST.map((f) => f.family));
const canRenderFamily = (family: string): boolean => bundledFamilies.has(family);

function faceSlotFor({ weight, style }: FaceKey): FaceSlot {
  const bold = weight === '700';
  const italic = style === 'italic';
  if (bold && italic) return 'boldItalic';
  if (bold) return 'bold';
  if (italic) return 'italic';
  return 'regular';
}

function faceKeyForSlot(slot: FaceSlot): FaceKey {
  switch (slot) {
    case 'bold':
      return { weight: '700', style: 'normal' };
    case 'italic':
      return { weight: '400', style: 'italic' };
    case 'boldItalic':
      return { weight: '700', style: 'italic' };
    case 'regular':
      return { weight: '400', style: 'normal' };
  }
}

function reasonForFallback(policyAction: 'substitute' | 'category_fallback'): FontResolutionReason {
  return policyAction === 'category_fallback' ? 'category_fallback' : 'bundled_substitute';
}

type FaceResolution = { physical: string; reason: FontResolutionReason; sourceFace?: FaceKey };

function resolveDocfontsFace(primary: string, face: FaceKey, hasFace: HasFace): FaceResolution | null {
  const decision = getFallbackDecisionForFace(primary, faceSlotFor(face), { canRenderFamily });
  if (decision.kind === 'face_missing') {
    return { physical: primary, reason: 'fallback_face_absent' };
  }
  if (decision.kind !== 'fallback') return null;
  const fallback = decision.fallback;
  if (fallback.policyAction !== 'substitute' && fallback.policyAction !== 'category_fallback') return null;
  if (hasFace(fallback.substituteFamily, face.weight, face.style)) {
    return {
      physical: fallback.substituteFamily,
      reason: reasonForFallback(fallback.policyAction),
    };
  }
  const sourceFace = fallback.faceSource?.kind === 'synthetic' ? faceKeyForSlot(fallback.faceSource.from) : face;
  if (!hasFace(fallback.substituteFamily, sourceFace.weight, sourceFace.style)) {
    return fallback.policyAction === 'substitute' ? { physical: primary, reason: 'fallback_face_absent' } : null;
  }
  const sourceDiffers = sourceFace.weight !== face.weight || sourceFace.style !== face.style;
  return {
    physical: fallback.substituteFamily,
    reason: reasonForFallback(fallback.policyAction),
    ...(sourceDiffers ? { sourceFace } : {}),
  };
}

function deriveBundledSubstitutes(): Readonly<Record<string, string>> {
  const substitutes: Record<string, string> = {};
  for (const row of SUBSTITUTION_EVIDENCE) {
    const fallback = getRenderableFallback(row.logicalFamily, { canRenderFamily });
    if (fallback?.policyAction === 'substitute') {
      substitutes[normalizeFamilyKey(row.logicalFamily)] = fallback.substituteFamily;
    }
  }
  return Object.freeze(substitutes);
}

const BUNDLED_SUBSTITUTES: Readonly<Record<string, string>> = deriveBundledSubstitutes();

function deriveCategoryFallbacks(): Readonly<Record<string, string>> {
  const fallbacks: Record<string, string> = {};
  for (const row of SUBSTITUTION_EVIDENCE) {
    const fallback = getRenderableFallback(row.logicalFamily, { canRenderFamily });
    if (fallback?.policyAction === 'category_fallback') {
      fallbacks[normalizeFamilyKey(row.logicalFamily)] = fallback.substituteFamily;
    }
  }
  return Object.freeze(fallbacks);
}

const CATEGORY_FALLBACKS: Readonly<Record<string, string>> = deriveCategoryFallbacks();

function stripFamilyQuotes(family: string): string {
  return family.trim().replace(/^["']|["']$/g, '');
}

function splitStack(cssFontFamily: string): string[] {
  const parts: string[] = [];
  let start = 0;
  let quote: string | null = null;
  let escaped = false;
  for (let index = 0; index < cssFontFamily.length; index++) {
    const char = cssFontFamily[index];
    if (escaped) {
      escaped = false;
    } else if (char === '\\') {
      escaped = true;
    } else if (quote) {
      if (char === quote) quote = null;
    } else if (char === '"' || char === "'") {
      quote = char;
    } else if (char === ',') {
      parts.push(cssFontFamily.slice(start, index).trim());
      start = index + 1;
    }
  }
  parts.push(cssFontFamily.slice(start).trim());
  return parts.filter(Boolean);
}

function cssFamily(family: string): string {
  return toCssFontFamily(family, { fallback: '' }) ?? family;
}

const CSS_GENERIC_FAMILIES = new Set([
  'serif',
  'sans-serif',
  'monospace',
  'cursive',
  'fantasy',
  'system-ui',
  'ui-serif',
  'ui-sans-serif',
  'ui-monospace',
  'ui-rounded',
  'emoji',
  'math',
  'fangsong',
]);

export function insertFontFamilyBeforeGeneric(cssFontFamily: string, fallbackFamily: string): string {
  const parts = splitStack(cssFontFamily);
  const fallback = stripFamilyQuotes(fallbackFamily);
  if (parts.length === 0 || !fallback) return cssFontFamily;
  if (parts.some((part) => normalizeFamilyKey(part) === normalizeFamilyKey(fallback))) return cssFontFamily;
  const insertion = parts.findIndex((part) => CSS_GENERIC_FAMILIES.has(normalizeFamilyKey(part)));
  const quotedFallback = `"${fallback.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
  if (insertion < 0) return [...parts, quotedFallback].join(', ');
  return [...parts.slice(0, insertion), quotedFallback, ...parts.slice(insertion)].join(', ');
}

export class FontResolver {
  readonly #overrides = new Map<string, string>();
  readonly #embedded = new Map<string, string>();
  #version = 0;
  #cachedSignature: string | null = null;
  #activation: BundledActivation;

  constructor(activation: BundledActivation = FULLY_ACTIVE_BUNDLED) {
    this.#activation = activation;
  }

  resolveBundledAlias(logicalFamily: string): string | undefined {
    const primary = splitStack(logicalFamily)[0] ?? logicalFamily;
    const key = normalizeFamilyKey(primary);
    return this.#activation.packConfigured && Object.prototype.hasOwnProperty.call(BUNDLED_FACE_FAMILIES, key)
      ? BUNDLED_FACE_FAMILIES[key]
      : undefined;
  }

  setActivation(activation: BundledActivation): void {
    if (this.#activation.signature === activation.signature) {
      this.#activation = activation;
      return;
    }
    this.#activation = activation;
    this.#version += 1;
    this.#cachedSignature = null;
  }

  map(logicalFamily: string, physicalFamily: string): void {
    const key = normalizeFamilyKey(logicalFamily);
    const physical = physicalFamily?.trim();
    if (!key || !physical) return;
    if (this.#overrides.get(key) === physical) return;
    if (key === normalizeFamilyKey(physical)) {
      if (this.#overrides.delete(key)) {
        this.#version += 1;
        this.#cachedSignature = null;
      }
      return;
    }
    this.#overrides.set(key, physical);
    this.#version += 1;
    this.#cachedSignature = null;
  }

  unmap(logicalFamily: string): void {
    if (this.#overrides.delete(normalizeFamilyKey(logicalFamily))) {
      this.#version += 1;
      this.#cachedSignature = null;
    }
  }

  mapEmbedded(logicalFamily: string, physicalFamily: string): void {
    const key = normalizeFamilyKey(logicalFamily);
    const physical = physicalFamily?.trim();
    if (!key || !physical) return;
    if (this.#embedded.get(key) === physical) return;
    this.#embedded.set(key, physical);
    this.#version += 1;
    this.#cachedSignature = null;
  }

  clearEmbedded(): void {
    if (this.#embedded.size === 0) return;
    this.#embedded.clear();
    this.#version += 1;
    this.#cachedSignature = null;
  }

  reset(): void {
    if (this.#overrides.size === 0 && this.#embedded.size === 0) return;
    this.#overrides.clear();
    this.#embedded.clear();
    this.#version += 1;
    this.#cachedSignature = null;
  }

  snapshot(): Pick<FontResolver, 'resolvePhysicalFamilyForFace' | 'signature'> {
    const copy = new FontResolver(this.#activation);
    for (const [key, value] of this.#overrides) copy.#overrides.set(key, value);
    for (const [key, value] of this.#embedded) copy.#embedded.set(key, value);
    return Object.freeze({
      signature: this.signature,
      resolvePhysicalFamilyForFace: copy.resolvePhysicalFamilyForFace.bind(copy),
    });
  }

  get version(): number {
    return this.#version;
  }

  get signature(): string {
    if (this.#cachedSignature !== null) return this.#cachedSignature;
    const activation = this.#activation.signature;
    const hasOverrides = this.#overrides.size > 0;
    const hasEmbedded = this.#embedded.size > 0;
    if (!hasOverrides && !hasEmbedded && activation === '') {
      this.#cachedSignature = '';
      return this.#cachedSignature;
    }
    const overridePairs = sortPairs([...this.#overrides.entries()]);
    if (activation === '') {
      this.#cachedSignature = !hasEmbedded
        ? JSON.stringify(overridePairs)
        : JSON.stringify({ o: overridePairs, e: sortPairs([...this.#embedded.entries()]) });
    } else {
      const obj: { o?: Array<[string, string]>; e?: Array<[string, string]>; a: string } = { a: activation };
      if (hasOverrides) obj.o = overridePairs;
      if (hasEmbedded) obj.e = sortPairs([...this.#embedded.entries()]);
      this.#cachedSignature = JSON.stringify(obj);
    }
    return this.#cachedSignature;
  }

  #physicalFor(bareFamily: string): { physical: string; reason: FontResolutionReason } {
    const key = normalizeFamilyKey(bareFamily);
    const override = this.#overrides.get(key);
    if (override) return { physical: override, reason: 'custom_mapping' };
    const alias = this.resolveBundledAlias(bareFamily);
    if (alias) return { physical: alias, reason: 'bundled_substitute' };
    if (this.#activation.isActive(bareFamily)) {
      const bundled = BUNDLED_SUBSTITUTES[key];
      if (bundled) return { physical: bundled, reason: 'bundled_substitute' };
      const category = CATEGORY_FALLBACKS[key];
      if (category) return { physical: category, reason: 'category_fallback' };
    }
    return { physical: bareFamily, reason: 'as_requested' };
  }

  #resolveFaceLadder(primary: string, face: FaceKey, hasFace: HasFace): FaceResolution {
    const key = normalizeFamilyKey(primary);
    const override = this.#overrides.get(key);
    if (override && hasFace(override, face.weight, face.style)) {
      return { physical: override, reason: 'custom_mapping' };
    }
    const embedded = this.#embedded.get(key);
    if (embedded && hasFace(embedded, face.weight, face.style)) {
      return { physical: embedded, reason: 'registered_face' };
    }
    if (hasFace(primary, face.weight, face.style)) {
      return { physical: primary, reason: 'registered_face' };
    }
    const alias = this.resolveBundledAlias(primary);
    if (alias) {
      return hasFace(alias, face.weight, face.style)
        ? { physical: alias, reason: 'bundled_substitute' }
        : { physical: primary, reason: 'fallback_face_absent' };
    }
    const active = this.#activation.isActive(primary);
    if (active) {
      const docfonts = resolveDocfontsFace(primary, face, hasFace);
      if (docfonts) return docfonts;
    }
    const bundled = active ? BUNDLED_SUBSTITUTES[key] : undefined;
    if (override || bundled) {
      return { physical: primary, reason: 'fallback_face_absent' };
    }
    return { physical: primary, reason: 'as_requested' };
  }

  resolveFontFamily(logicalFamily: string): FontResolution {
    const parts = splitStack(logicalFamily);
    const primary = parts[0] ?? logicalFamily;
    const { physical, reason } = this.#physicalFor(primary);
    return { logicalFamily, physicalFamily: stripFamilyQuotes(physical), reason };
  }

  resolvePhysicalFamily(cssFontFamily: string): string {
    if (!cssFontFamily) return cssFontFamily;
    const parts = splitStack(cssFontFamily);
    if (parts.length === 0) return cssFontFamily;
    const { physical, reason } = this.#physicalFor(parts[0]);
    const primary = cssFamily(reason === 'as_requested' ? parts[0] : physical);
    if (primary === parts[0]) return cssFontFamily;
    return [primary, ...parts.slice(1)].join(', ');
  }

  resolveFace(logicalFamily: string, face: FaceKey, hasFace: HasFace): FontResolution {
    const parts = splitStack(logicalFamily);
    const primary = parts[0] ?? logicalFamily;
    const { physical, reason, sourceFace } = this.#resolveFaceLadder(primary, face, hasFace);
    return {
      logicalFamily,
      physicalFamily: stripFamilyQuotes(physical),
      reason,
      ...(sourceFace ? { sourceFace } : {}),
    };
  }

  resolvePhysicalFamilyForFace(cssFontFamily: string, face: FaceKey, hasFace: HasFace): string {
    if (!cssFontFamily) return cssFontFamily;
    const parts = splitStack(cssFontFamily);
    if (parts.length === 0) return cssFontFamily;
    const { physical } = this.#resolveFaceLadder(parts[0], face, hasFace);
    const swapped = normalizeFamilyKey(physical) !== normalizeFamilyKey(parts[0]);
    const primary = cssFamily(swapped ? physical : parts[0]);
    if (primary === parts[0]) return cssFontFamily;
    return [primary, ...parts.slice(1)].join(', ');
  }

  resolvePrimaryPhysicalFamily(family: string): string {
    const parts = splitStack(family);
    const primary = parts[0] ?? family;
    return this.#physicalFor(primary).physical;
  }

  resolvePhysicalFamilies(families: Iterable<string>): string[] {
    const out = new Set<string>();
    for (const family of families) {
      if (family) out.add(this.resolvePrimaryPhysicalFamily(family));
    }
    return [...out];
  }
}

export function createFontResolver(activation?: BundledActivation): FontResolver {
  return new FontResolver(activation);
}

const defaultResolver = new FontResolver();

export function resolveFontFamily(logicalFamily: string): FontResolution {
  return defaultResolver.resolveFontFamily(logicalFamily);
}

export function resolvePhysicalFamily(cssFontFamily: string): string {
  return defaultResolver.resolvePhysicalFamily(cssFontFamily);
}

export function resolvePrimaryPhysicalFamily(family: string): string {
  return defaultResolver.resolvePrimaryPhysicalFamily(family);
}

export function resolvePhysicalFamilies(families: Iterable<string>): string[] {
  return defaultResolver.resolvePhysicalFamilies(families);
}

export function resolveFace(logicalFamily: string, face: FaceKey, hasFace: HasFace): FontResolution {
  return defaultResolver.resolveFace(logicalFamily, face, hasFace);
}

export type ResolvePhysicalFamily = (cssFontFamily: string, face: FaceKey) => string;

export type ResolveNaturalLineMultiplier = (cssFontFamily: string, face: FaceKey, text: string) => number | undefined;

export interface FontMeasureContext {
  resolvePhysical: ResolvePhysicalFamily;
  resolveNaturalLineMultiplier?: ResolveNaturalLineMultiplier;
  fontSignature: string;
}

export interface FontMeasureFace {
  family: string;
  sizePx: number;
  weight: FaceKey['weight'];
  style: FaceKey['style'];
}

export interface FontMeasureCapabilities {
  hasTabularDigits(face: FontMeasureFace): boolean;
}

export const DEFAULT_FONT_MEASURE_CONTEXT: FontMeasureContext = Object.freeze({
  resolvePhysical: (cssFontFamily: string, _face: FaceKey) => resolvePhysicalFamily(cssFontFamily),
  fontSignature: '',
});
