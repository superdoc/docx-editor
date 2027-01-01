import { getGenericFontFamily } from '@superdoc/font-utils';
import { type BundledActivation, BASELINE_BUNDLED } from './activation';
import { buildFaceReport, type FontResolutionRecord, type UsedFace } from './report';
import { getBuiltInToolbarFontOfferings } from './font-offerings';
import type { FontRegistry } from './registry';
import type { FontResolver } from './resolver';

export interface DocumentFontOption {
  logicalFamily: string;
  previewFamily: string;
  genericFamily: string | null;
}

function normalizeKey(family: string): string {
  return family
    .trim()
    .replace(/^["']|["']$/g, '')
    .toLowerCase();
}

function canonicalFamilyName(family: string): string {
  const trimmed = family.trim();
  const quote = trimmed[0];
  if (quote === '"' || quote === "'") {
    const close = trimmed.indexOf(quote, 1);
    if (close > 0) return trimmed.slice(1, close).trim();
  }
  const comma = trimmed.indexOf(',');
  const first = comma === -1 ? trimmed : trimmed.slice(0, comma);
  return first.trim().replace(/^["']|["']$/g, '');
}

function isRegularFace(rec: FontResolutionRecord): boolean {
  return rec.face?.weight === '400' && rec.face?.style === 'normal';
}

export function buildDocumentFontOptions(
  usedFaces: Iterable<UsedFace>,
  registry: FontRegistry,
  resolver?: FontResolver,
): DocumentFontOption[] {
  const faceRecords = buildFaceReport(usedFaces, registry, resolver);
  const agg = new Map<string, FontResolutionRecord>();
  for (const rec of faceRecords) {
    const key = normalizeKey(rec.logicalFamily);
    const existing = agg.get(key);
    if (!existing) {
      agg.set(key, rec);
      continue;
    }
    if (isRegularFace(rec) && !isRegularFace(existing)) agg.set(key, rec);
  }
  const options: DocumentFontOption[] = [];
  for (const rep of agg.values()) {
    options.push({
      logicalFamily: rep.logicalFamily,
      previewFamily: rep.physicalFamily,
      genericFamily: getGenericFontFamily(rep.logicalFamily),
    });
  }
  return options;
}

export interface FontFamilyOption {
  label: string;
  value: string;
  previewFamily: string;
}

function compareByLabel(a: FontFamilyOption, b: FontFamilyOption): number {
  return a.label.localeCompare(b.label, 'en', { sensitivity: 'base' });
}

export function buildFontFamilyOptions(
  documentOptions: ReadonlyArray<Pick<DocumentFontOption, 'logicalFamily' | 'previewFamily'>>,
  activation: BundledActivation = BASELINE_BUNDLED,
): FontFamilyOption[] {
  const seen = new Set<string>();
  const options: FontFamilyOption[] = [];
  const add = (logicalFamily: string, previewFamily: string): void => {
    const canonical = canonicalFamilyName(logicalFamily);
    if (!canonical) return;
    const key = canonical.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    options.push({ label: canonical, value: canonical, previewFamily: previewFamily || canonical });
  };
  for (const offering of getBuiltInToolbarFontOfferings(activation)) {
    const previewFamily = activation.packConfigured
      ? offering.physicalFamily || offering.logicalFamily
      : offering.logicalFamily;
    add(offering.logicalFamily, previewFamily);
  }
  for (const option of documentOptions) {
    add(option.logicalFamily, option.previewFamily || option.logicalFamily);
  }
  return options.sort(compareByLabel);
}
