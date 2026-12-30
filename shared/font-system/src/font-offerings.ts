import {
  type BundledActivation,
  type BundledFontSelection,
  type FontAssetConfigLike,
  BASELINE_BUNDLED,
  deriveBundledActivation,
} from './activation';
import { BUNDLED_MANIFEST } from './bundled-manifest';
import { type CssGeneric, SUBSTITUTION_EVIDENCE, type SubstituteVerdict } from './substitution-evidence';

export type FontGeneric = CssGeneric;

export type OfferingClass =
  | 'default'
  | 'qualified'
  | 'category_fallback'
  | 'supported_alias'
  | 'requires_asset'
  | 'customer_supplied'
  | 'preserve_only';

export interface FontOffering {
  logicalFamily: string;
  physicalFamily: string | null;
  generic: FontGeneric;
  offering: OfferingClass;
  bundled: boolean;
  verdict: SubstituteVerdict;
  evidenceId: string;
}

const BUNDLED_FAMILIES: ReadonlySet<string> = new Set(BUNDLED_MANIFEST.map((f) => f.family));
const SUPPORTED_ALIAS_FAMILIES: ReadonlySet<string> = new Set(['Arial MT', 'Courier', 'Times']);

const BUILT_IN_TOOLBAR_BASELINE_FAMILIES: ReadonlySet<string> = new Set(['Arial', 'Courier New', 'Times New Roman']);

const ADVERTISED_BUILT_IN_TOOLBAR_FAMILIES: ReadonlySet<string> = new Set([
  'Arial Black',
  'Arial Narrow',
  'Baskerville Old Face',
  'Bookman Old Style',
  'Brush Script MT',
  'Century',
  'Century Gothic',
  'Cooper Black',
  'Comic Sans MS',
  'Garamond',
  'Georgia',
  'Gill Sans MT Condensed',
  'Lucida Console',
  'Segoe UI',
  'Tahoma',
  'Trebuchet MS',
  'Verdana',
]);

function classifyOffering(
  logicalFamily: string,
  policyAction: (typeof SUBSTITUTION_EVIDENCE)[number]['policyAction'],
  verdict: SubstituteVerdict,
  physicalFamily: string | null,
  bundled: boolean,
): OfferingClass {
  if (policyAction === 'preserve_only') return 'preserve_only';
  if (policyAction === 'customer_supplied' || physicalFamily == null) return 'customer_supplied';
  if (bundled && SUPPORTED_ALIAS_FAMILIES.has(logicalFamily)) return 'supported_alias';
  if (policyAction === 'category_fallback') return 'category_fallback';
  if (!bundled) return 'requires_asset';
  return verdict === 'metric_safe' ? 'default' : 'qualified';
}

function deriveOfferings(): readonly FontOffering[] {
  const offerings = SUBSTITUTION_EVIDENCE.map((row): FontOffering => {
    const bundled = row.physicalFamily != null && BUNDLED_FAMILIES.has(row.physicalFamily);
    return {
      logicalFamily: row.logicalFamily,
      physicalFamily: row.physicalFamily,
      generic: row.generic,
      offering: classifyOffering(row.logicalFamily, row.policyAction, row.verdict, row.physicalFamily, bundled),
      bundled,
      verdict: row.verdict,
      evidenceId: row.evidenceId,
    };
  });
  return Object.freeze(offerings);
}

export const FONT_OFFERINGS: readonly FontOffering[] = deriveOfferings();

function compareLogicalFamily(a: FontOffering, b: FontOffering): number {
  return a.logicalFamily.localeCompare(b.logicalFamily, 'en', { sensitivity: 'base' });
}

export function getDefaultFontOfferings(): FontOffering[] {
  return FONT_OFFERINGS.filter((o) => o.offering === 'default').sort(compareLogicalFamily);
}

export function getBuiltInToolbarFontOfferings(activation: BundledActivation = BASELINE_BUNDLED): FontOffering[] {
  if (!activation.packConfigured) {
    return FONT_OFFERINGS.filter((o) => o.bundled && BUILT_IN_TOOLBAR_BASELINE_FAMILIES.has(o.logicalFamily)).sort(
      compareLogicalFamily,
    );
  }
  return FONT_OFFERINGS.filter(
    (o) =>
      (o.offering === 'default' ||
        (o.bundled &&
          ADVERTISED_BUILT_IN_TOOLBAR_FAMILIES.has(o.logicalFamily) &&
          (o.offering === 'qualified' || o.offering === 'category_fallback'))) &&
      activation.isActive(o.logicalFamily),
  ).sort(compareLogicalFamily);
}

export function fontOfferingStack(offering: FontOffering): string {
  return `${offering.logicalFamily}, ${offering.generic}`;
}

export function fontOfferingRenderStack(offering: FontOffering): string {
  return offering.physicalFamily ? `${offering.physicalFamily}, ${offering.generic}` : fontOfferingStack(offering);
}

export function getDefaultFontFamilyOptions(
  activation: BundledActivation = BASELINE_BUNDLED,
): readonly { label: string; value: string }[] {
  return getBuiltInToolbarFontOfferings(activation).map((offering) => ({
    label: offering.logicalFamily,
    value: fontOfferingStack(offering),
  }));
}

function normalizeFamilyKey(family: string): string {
  return family
    .trim()
    .replace(/^["']|["']$/g, '')
    .toLowerCase();
}

const BUNDLED_LOGICAL_FAMILIES: readonly string[] = [
  ...new Set(FONT_OFFERINGS.filter((o) => o.bundled).map((o) => o.logicalFamily)),
].sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' }));
const BUNDLED_LOGICAL_KEYS: ReadonlySet<string> = new Set(BUNDLED_LOGICAL_FAMILIES.map(normalizeFamilyKey));

export function getBundledFamilyNames(): string[] {
  return [...BUNDLED_LOGICAL_FAMILIES];
}

function editDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (Math.abs(m - n) > 2) return 3;
  let prev = Array.from({ length: n + 1 }, (_, i) => i);
  for (let i = 1; i <= m; i += 1) {
    const curr = [i];
    for (let j = 1; j <= n; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(curr[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost);
    }
    prev = curr;
  }
  return prev[n];
}

function closestBundledFamily(name: string): string | null {
  const key = normalizeFamilyKey(name);
  let best: string | null = null;
  let bestDist = 3;
  for (const family of BUNDLED_LOGICAL_FAMILIES) {
    const dist = editDistance(key, normalizeFamilyKey(family));
    if (dist < bestDist) {
      bestDist = dist;
      best = family;
    }
  }
  return best;
}

function coerceCurationList(value: unknown, field: 'include' | 'exclude'): string[] {
  if (value == null) return [];
  if (!Array.isArray(value)) {
    console.warn(
      `[superdoc] fonts.bundled.${field} must be an array of font names; ignoring it. ` +
        'Prefer createSuperDocFonts(), which rejects malformed curation.',
    );
    return [];
  }
  return value.filter((name): name is string => typeof name === 'string');
}

export function warnUnknownBundledSelection(selection: BundledFontSelection | undefined): void {
  if (!selection) return;
  const includeProvided = selection.include != null;
  const include = coerceCurationList(selection.include, 'include');
  const exclude = coerceCurationList(selection.exclude, 'exclude');
  if (includeProvided && exclude.length > 0) {
    console.warn(
      '[superdoc] fonts.bundled: set `include` OR `exclude`, not both. ' +
        'Using `include` (the allow-list) and ignoring `exclude`. Prefer createSuperDocFonts(), which rejects this.',
    );
  }
  const effective = includeProvided ? include : exclude;
  const seen = new Set<string>();
  for (const name of effective) {
    const trimmed = typeof name === 'string' ? name.trim() : '';
    if (!trimmed) continue;
    const key = normalizeFamilyKey(trimmed);
    if (BUNDLED_LOGICAL_KEYS.has(key) || seen.has(key)) continue;
    seen.add(key);
    const suggestion = closestBundledFamily(trimmed);
    console.warn(
      `[superdoc] fonts.bundled: "${trimmed}" is not a bundled font, so curating it has no effect` +
        `${suggestion ? ` (did you mean "${suggestion}"?)` : ''}. ` +
        'Curate by Word family name, e.g. Calibri, Cambria, Times New Roman. ' +
        'Docs: https://docs.superdoc.dev/getting-started/fonts',
    );
  }
}

export function sanitizeBundledSelection(
  selection: BundledFontSelection | undefined,
): BundledFontSelection | undefined {
  if (!selection) return selection;
  const known = (value: unknown): string[] => {
    if (!Array.isArray(value)) return [];
    return value
      .filter((n): n is string => typeof n === 'string')
      .filter((n) => BUNDLED_LOGICAL_KEYS.has(normalizeFamilyKey(n)));
  };
  const result: BundledFontSelection = {};
  if (selection.include != null) result.include = known(selection.include);
  if (selection.exclude != null) result.exclude = known(selection.exclude);
  return result;
}

export function deriveBundledActivationForConfig(config: FontAssetConfigLike | null | undefined): BundledActivation {
  if (!config) return deriveBundledActivation(config);
  return deriveBundledActivation({ ...config, bundled: sanitizeBundledSelection(config.bundled) });
}
