export type {
  FontLoadStatus,
  FontFaceSource,
  FontFaceDescriptor,
  RegisteredFace,
  RegisterFaceResult,
  FontLoadResult,
  FontLoadSummary,
  FontFaceRequest,
  FontFaceLoadResult,
  FontAssetUrlContext,
  FontAssetUrlResolver,
  RequiredFace,
} from './types';
export { SETTLED_STATUSES, isSettled } from './types';

export type {
  FontResolution,
  FontResolutionReason,
  FaceKey,
  HasFace,
  FontMeasureCapabilities,
  FontMeasureContext,
  FontMeasureFace,
  ResolvePhysicalFamily,
  ResolveNaturalLineMultiplier,
} from './resolver';
export { FontResolver, createFontResolver, insertFontFamilyBeforeGeneric } from './resolver';
export {
  resolveFontFamily,
  resolvePhysicalFamily,
  resolvePrimaryPhysicalFamily,
  resolvePhysicalFamilies,
  resolveFace,
  DEFAULT_FONT_MEASURE_CONTEXT,
} from './resolver';

export { getFontConfigVersion, bumpFontConfigVersion, __resetFontConfigVersion } from './epoch';

export type {
  BundledFontSelection,
  BundledActivation,
  BundledActivationInput,
  FontAssetConfigLike,
} from './activation';
export { createBundledActivation, deriveBundledActivation, FULLY_ACTIVE_BUNDLED, BASELINE_BUNDLED } from './activation';

export {
  setBundledFontAssetBase,
  getBundledFontAssetBase,
  DEFAULT_BUNDLED_FONT_BASE,
  markBundledPackPresent,
  isBundledPackPresent,
  __resetBundledPackPresent,
} from './bundled';

export type { FontResolutionRecord, ResolvedFontEvidence, UsedFace } from './report';
export { buildFontReport, buildFaceReport } from './report';

export type { EmbeddingPolicy } from './os2';
export { parseEmbeddingPolicy } from './os2';

export type { SfntNaturalLineMetrics } from './natural-line-metrics';
export { parseSfntNaturalLineMetrics } from './natural-line-metrics';
export type { BrotliDecompressor, FontFileReadOptions } from './font-file-line-metrics';
export { readFontFileNaturalLineMetrics } from './font-file-line-metrics';

export type { UnicodeCoverage, UnicodeRange } from './unicode-coverage';
export {
  parseUnicodeCoverage,
  textForUnicodeCoverage,
  unicodeCoverageFromCss,
  unicodeCoverageIncludes,
} from './unicode-coverage';

export {
  CORE_SYMBOL_FALLBACK_ASSET_URL,
  CORE_SYMBOL_FALLBACK_COVERAGE,
  CORE_SYMBOL_FALLBACK_FAMILY,
  installCoreSymbolFallback,
  textForCoreSymbolFallback,
} from './core-symbol-fallback';

export type { FontSetLike, FontFaceLike, FontFaceCtor, FontRegistryOptions, OwnedFaceDescriptor } from './registry';
export {
  FontRegistry,
  getFontRegistryFor,
  getDefaultFontRegistry,
  DEFAULT_FONT_LOAD_TIMEOUT_MS,
  __resetDefaultFontRegistry,
} from './registry';

export type { FontOffering, OfferingClass, FontGeneric } from './font-offerings';
export {
  FONT_OFFERINGS,
  getBuiltInToolbarFontOfferings,
  getDefaultFontOfferings,
  getDefaultFontFamilyOptions,
  fontOfferingStack,
  fontOfferingRenderStack,
  warnUnknownBundledSelection,
  getBundledFamilyNames,
  sanitizeBundledSelection,
  deriveBundledActivationForConfig,
} from './font-offerings';

export type { DocumentFontOption, FontFamilyOption } from './document-font-options';
export { buildDocumentFontOptions, buildFontFamilyOptions } from './document-font-options';

export type {
  FaceSlot as FontFaceSlot,
  GlyphException,
  SubstitutePolicyAction,
  SubstituteVerdict,
} from './substitution-evidence';
