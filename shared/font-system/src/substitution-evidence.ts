import { SUBSTITUTION_EVIDENCE as DOCFONTS_EVIDENCE } from '@docfonts/fallbacks';
import type {
  AdvanceDelta as DocFontsAdvanceDelta,
  FaceCoverage as DocFontsFaceCoverage,
  FallbackFaceSource as DocFontsFallbackFaceSource,
  GlyphException as DocFontsGlyphException,
  SubstituteGates as DocFontsSubstituteGates,
  SubstitutionEvidence as DocFontsSubstitutionEvidence,
} from '@docfonts/fallbacks';

export type SubstituteVerdict =
  | 'metric_safe'
  | 'near_metric'
  | 'cell_width_only'
  | 'visual_only'
  | 'customer_supplied'
  | 'preserve_only'
  | 'no_substitute';

export type SubstitutePolicyAction = 'substitute' | 'category_fallback' | 'preserve_only' | 'customer_supplied';

export type SubstituteGateStatus = 'pass' | 'not_run' | 'fail';

export type CssGeneric = 'serif' | 'sans-serif' | 'monospace';

export type FaceSlot = 'regular' | 'bold' | 'italic' | 'boldItalic';

export interface AdvanceDelta {
  basis: 'latin_full' | 'latin_text' | 'monospace_cell' | 'cjk_jp_text';
  meanDelta: number;
  maxDelta: number;
}

export interface FaceCoverage {
  regular: boolean;
  bold: boolean;
  italic: boolean;
  boldItalic: boolean;
}

export type FallbackFaceSource = { kind: 'real' } | { kind: 'synthetic'; from: FaceSlot };

export type FallbackFaceSources = Partial<Record<FaceSlot, FallbackFaceSource>>;

export interface SubstituteGates {
  static: SubstituteGateStatus;
  metric: SubstituteGateStatus;
  layout: SubstituteGateStatus;
  ship: SubstituteGateStatus;
}

export interface GlyphException {
  slot: FaceSlot;
  codepoint: number;
  advanceDelta: number;
  note: string;
}

export interface SubstitutionEvidence {
  evidenceId: string;
  logicalFamily: string;
  generic: CssGeneric;
  physicalFamily: string | null;
  verdict: SubstituteVerdict;
  faceVerdicts?: Partial<Record<FaceSlot, SubstituteVerdict>>;
  faceSources?: FallbackFaceSources;
  glyphExceptions?: readonly GlyphException[];
  faces: FaceCoverage;
  advance?: AdvanceDelta;
  gates: SubstituteGates;
  policyAction: SubstitutePolicyAction;
  measurementRefs: readonly string[];
  candidateLicense?: string | null;
  exportRule: 'preserve_original_name';
}

type AssertNoMissingDocFontsKeys<Upstream, Local> = Exclude<keyof Upstream, keyof Local> extends never ? true : never;
type SyntheticFaceSource<T> = Extract<T, { kind: 'synthetic' }>;
type RealFaceSource<T> = Extract<T, { kind: 'real' }>;
type DocFontsEvidenceDriftGuards = [
  AssertNoMissingDocFontsKeys<DocFontsSubstitutionEvidence, SubstitutionEvidence>,
  AssertNoMissingDocFontsKeys<DocFontsAdvanceDelta, AdvanceDelta>,
  AssertNoMissingDocFontsKeys<DocFontsFaceCoverage, FaceCoverage>,
  AssertNoMissingDocFontsKeys<DocFontsSubstituteGates, SubstituteGates>,
  AssertNoMissingDocFontsKeys<DocFontsGlyphException, GlyphException>,
  AssertNoMissingDocFontsKeys<SyntheticFaceSource<DocFontsFallbackFaceSource>, SyntheticFaceSource<FallbackFaceSource>>,
  AssertNoMissingDocFontsKeys<RealFaceSource<DocFontsFallbackFaceSource>, RealFaceSource<FallbackFaceSource>>,
];
const _docFontsEvidenceDriftGuards: DocFontsEvidenceDriftGuards = [true, true, true, true, true, true, true];
void _docFontsEvidenceDriftGuards;

export const SUBSTITUTION_EVIDENCE: readonly SubstitutionEvidence[] = DOCFONTS_EVIDENCE;
