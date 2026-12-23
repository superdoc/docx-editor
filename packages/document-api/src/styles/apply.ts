import type { ReceiptFailure } from '../types/receipt.js';
import type { StylesChannel } from './registry.js';
import { validateStylesApplyInput, validateStylesApplyOptions } from './validation.js';
import type { StylesGetCatalogInput, StylesGetCatalogResult } from './catalog.js';
import type { StyleRunPatch } from './create.js';
import type { StylesGetThemeInput, StylesGetThemeResult } from './theme.js';

/** Tri-state for OOXML boolean style properties. */
export type StylesBooleanState = 'on' | 'off' | 'inherit';
export type StylesNumberState = number | 'inherit';
export type StylesEnumState = string | 'inherit';
export type StylesObjectState = Record<string, unknown> | 'inherit';
export type StylesArrayState = unknown[] | 'inherit';

export interface StylesFontFamilyPatch<Theme extends string | null = string> {
  hint?: string;
  ascii?: string;
  hAnsi?: string;
  eastAsia?: string;
  cs?: string;
  val?: string;
  asciiTheme?: Theme;
  hAnsiTheme?: Theme;
  eastAsiaTheme?: Theme;
  cstheme?: Theme;
}

/**
 * Patch for run-channel properties (docDefaults/w:rPrDefault/w:rPr).
 * Shared rooms store these defaults together. Concurrent patches can overwrite
 * each other. Apply changes through one writer using the latest room state.
 */
export interface StylesRunPatch {
  bold?: boolean;
  boldCs?: boolean;
  italic?: boolean;
  iCs?: boolean;
  smallCaps?: boolean;
  strike?: boolean;
  dstrike?: boolean;
  emboss?: boolean;
  imprint?: boolean;
  outline?: boolean;
  shadow?: boolean;
  vanish?: boolean;
  webHidden?: boolean;
  specVanish?: boolean;
  snapToGrid?: boolean;
  noProof?: boolean;
  fontSize?: number;
  fontSizeCs?: number;
  letterSpacing?: number;
  kern?: number;
  position?: number;
  w?: number;
  textTransform?: string;
  vertAlign?: string;
  em?: string;
  effect?: string;
  /**
   * Omitted keys stay unchanged. Only theme keys accept null to remove a reference.
   * Set the literal and clear its theme in one patch, e.g. { ascii: 'Arial', asciiTheme: null }.
   */
  fontFamily?: StylesFontFamilyPatch<string | null>;
  color?: Record<string, unknown>;
  underline?: Record<string, unknown>;
  borders?: Record<string, unknown>;
  shading?: Record<string, unknown>;
  lang?: Record<string, unknown>;
  eastAsianLayout?: Record<string, unknown>;
  fitText?: Record<string, unknown>;
}

/** Patch for paragraph-channel properties (docDefaults/w:pPrDefault/w:pPr). */
export interface StylesParagraphPatch {
  keepLines?: boolean;
  keepNext?: boolean;
  widowControl?: boolean;
  contextualSpacing?: boolean;
  pageBreakBefore?: boolean;
  suppressAutoHyphens?: boolean;
  suppressLineNumbers?: boolean;
  suppressOverlap?: boolean;
  mirrorIndents?: boolean;
  wordWrap?: boolean;
  kinsoku?: boolean;
  overflowPunct?: boolean;
  topLinePunct?: boolean;
  autoSpaceDE?: boolean;
  autoSpaceDN?: boolean;
  adjustRightInd?: boolean;
  rightToLeft?: boolean;
  snapToGrid?: boolean;
  outlineLvl?: number;
  justification?: string;
  textAlignment?: string;
  textDirection?: string;
  textboxTightWrap?: string;
  spacing?: Record<string, unknown>;
  indent?: Record<string, unknown>;
  shading?: Record<string, unknown>;
  numberingProperties?: Record<string, unknown>;
  framePr?: Record<string, unknown>;
  borders?: Record<string, unknown>;
  tabStops?: unknown[];
}

export interface StylesDocDefaultsResolution {
  scope: 'docDefaults';
  channel: StylesChannel;
  xmlPart: string;
  xmlPath: string;
}

export interface StylesStyleResolution {
  scope: 'style';
  styleId: string;
  channel: 'run';
  xmlPart: string;
  xmlPath: typeof STYLE_RUN_XML_PATH;
  linkedStyleId?: string;
}

export type StylesTargetResolution = StylesDocDefaultsResolution | StylesStyleResolution;

export const STYLE_RUN_XML_PATH = 'w:styles/w:style/w:rPr';

export interface StylesApplyRunInput {
  target: { scope: 'docDefaults'; channel: 'run' };
  patch: StylesRunPatch;
}

export interface StylesApplyParagraphInput {
  target: { scope: 'docDefaults'; channel: 'paragraph' };
  patch: StylesParagraphPatch;
}

export type StylesStyleRunPatch = { [K in keyof StyleRunPatch]?: StyleRunPatch[K] | null };

export interface StylesApplyStyleRunInput {
  target: { scope: 'style'; styleId: string; channel: 'run' };
  patch: StylesStyleRunPatch;
}

export type StylesApplyInput = StylesApplyRunInput | StylesApplyParagraphInput | StylesApplyStyleRunInput;

export interface StylesApplyOptions {
  dryRun?: boolean;
  expectedRevision?: string;
}

export type StylesStateMap = Record<
  string,
  StylesBooleanState | StylesNumberState | StylesEnumState | StylesObjectState | StylesArrayState
>;

export interface StylesApplyReceiptSuccess {
  success: true;
  changed: boolean;
  resolution: StylesTargetResolution;
  dryRun: boolean;
  before: StylesStateMap;
  after: StylesStateMap;
}

export interface StylesApplyReceiptFailure {
  success: false;
  resolution: StylesTargetResolution;
  failure: ReceiptFailure;
}

export type StylesApplyReceipt = StylesApplyReceiptSuccess | StylesApplyReceiptFailure;

export interface StylesAdapter {
  apply(input: StylesApplyRunInput, options: NormalizedStylesApplyOptions): StylesApplyReceipt;
  apply(input: StylesApplyParagraphInput, options: NormalizedStylesApplyOptions): StylesApplyReceipt;
  apply(input: StylesApplyStyleRunInput, options: NormalizedStylesApplyOptions): StylesApplyReceipt;
  apply(input: StylesApplyInput, options: NormalizedStylesApplyOptions): StylesApplyReceipt;
  /** Read the normalized style catalogue. See `styles/catalog.ts`. */
  getCatalog?(input?: StylesGetCatalogInput): StylesGetCatalogResult;
  /** Read the document theme. See `styles/theme.ts`. */
  getTheme?(input?: StylesGetThemeInput): StylesGetThemeResult;
}

export interface NormalizedStylesApplyOptions {
  dryRun: boolean;
  expectedRevision: string | undefined;
}

export interface StylesApi {
  apply(input: StylesApplyRunInput, options?: StylesApplyOptions): StylesApplyReceipt;
  apply(input: StylesApplyParagraphInput, options?: StylesApplyOptions): StylesApplyReceipt;
  apply(input: StylesApplyStyleRunInput, options?: StylesApplyOptions): StylesApplyReceipt;
  apply(input: StylesApplyInput, options?: StylesApplyOptions): StylesApplyReceipt;
  /** Read the normalized style catalogue for discovery and quick-gallery UI. */
  getCatalog(input?: StylesGetCatalogInput): StylesGetCatalogResult;
  /** Read the document theme: colors, fonts and color mapping. */
  getTheme(input?: StylesGetThemeInput): StylesGetThemeResult;
}

function normalizeOptions(options?: StylesApplyOptions): NormalizedStylesApplyOptions {
  return {
    dryRun: options?.dryRun ?? false,
    expectedRevision: options?.expectedRevision,
  };
}

/**
 * Executes `styles.apply` using the provided adapter.
 * Validates input and options, then delegates to the adapter.
 */
export function executeStylesApply(
  adapter: StylesAdapter,
  input: StylesApplyInput,
  options?: StylesApplyOptions,
): StylesApplyReceipt {
  validateStylesApplyInput(input);
  validateStylesApplyOptions(options);
  return adapter.apply(input, normalizeOptions(options));
}
