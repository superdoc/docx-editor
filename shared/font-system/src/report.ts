import { resolveFontFamily, resolveFace, type FaceKey, type FontResolutionReason, type FontResolver } from './resolver';
import type { FontRegistry } from './registry';
import { getRenderableFallback, getRenderableFallbackForFace } from '@docfonts/fallbacks';
import type { FaceSlot, GlyphException, SubstituteVerdict, SubstitutePolicyAction } from './substitution-evidence';
import { isSettled, type FontLoadStatus } from './types';

/**
 * docfonts fidelity evidence for a row where SuperDoc rendered the recommended substitute. Local types
 * only (no `@docfonts/fallbacks` in the emitted `.d.ts`). `verdict` describes THIS row: the worst-face
 * top-level verdict on family rows, the per-face verdict on face rows - so a consumer never reads
 * `reason: 'bundled_substitute'` as a clean clone (Cambria -> Caladea is `visual_only` overall but
 * `metric_safe` at Regular).
 */
export interface ResolvedFontEvidence {
  /** docfonts evidence id, e.g. "cambria". */
  evidenceId: string;
  /** renderer-neutral action behind the substitution. */
  policyAction: SubstitutePolicyAction;
  /** fidelity verdict for this row (per-face on face rows; worst-face top-level on family rows). */
  verdict: SubstituteVerdict;
  /** advances preserve line breaks: metric_safe, near_metric, or monospace cell_width_only. */
  lineBreakSafe: boolean;
  /** named glyph-level divergences qualifying this row's face(s); omitted when none apply. */
  glyphExceptions?: readonly GlyphException[];
}

const faceSlotFor = ({ weight, style }: FaceKey): FaceSlot => {
  const bold = weight === '700';
  const italic = style === 'italic';
  if (bold && italic) return 'boldItalic';
  if (bold) return 'bold';
  if (italic) return 'italic';
  return 'regular';
};

const isRenderedSubstitute = (reason: FontResolutionReason): boolean =>
  reason === 'bundled_substitute' || reason === 'category_fallback';

const RENDER_ALL = { canRenderFamily: (): boolean => true };

function toEvidence(fallback: ReturnType<typeof getRenderableFallback>): ResolvedFontEvidence | undefined {
  if (!fallback) return undefined;
  return {
    evidenceId: fallback.evidenceId,
    policyAction: fallback.policyAction,
    verdict: fallback.verdict,
    lineBreakSafe: fallback.lineBreakSafe,
    ...(fallback.glyphExceptions ? { glyphExceptions: fallback.glyphExceptions } : {}),
  };
}

/**
 * One row of the font report: what the document asked for, what SuperDoc actually
 * renders, why, whether it was ready before measurement, and what export preserves.
 *
 * This is the observable answer to "what font did SuperDoc use, and is that faithful?"
 * e.g. requested Calibri -> rendered Carlito (bundled_substitute), loaded before measure,
 * export still Calibri.
 */
export interface FontResolutionRecord {
  /** The family the document requested (e.g. "Calibri"). */
  logicalFamily: string;
  /** The physical family actually measured and painted (e.g. "Carlito"). */
  physicalFamily: string;
  /** Why the physical family differs from the logical one. */
  reason: FontResolutionReason;
  /** Load state of the physical face at report time (`loaded` = ready before measurement). */
  loadStatus: FontLoadStatus;
  /**
   * Browser-availability result for a system pass-through face. Present only when no
   * registered provider was available (`as_requested` or `fallback_face_absent`), because
   * `loadStatus` then remains `unloaded`: there is deliberately no provider for the load gate to
   * await. `checking` is transient; `unknown` is terminal and does not assert that the requested
   * system face is missing.
   */
  systemAvailability?: 'checking' | 'available' | 'unavailable' | 'unknown';
  /** The family export writes back - always the logical name, so intent is preserved. */
  exportFamily: string;
  /**
   * True when SuperDoc did NOT faithfully render the requested font with a metric-compatible face.
   * This happens when:
   *   - a non-metric category substitute rendered, even if its face loaded;
   *   - a pass-through face (`as_requested` / `fallback_face_absent`) settled to
   *     `systemAvailability: 'unavailable'`; or
   *   - a registered physical face settled to a state other than `loaded`, such as an asset that failed
   *     (`reason: 'bundled_substitute'`, `loadStatus: 'failed'`, e.g. a 404ing `assetBaseUrl`).
   * Transient load states and system availability that is `checking` or `unknown` are not missing, so
   * diagnostics do not over-report before they have evidence. `reason`, `loadStatus`, and
   * `systemAvailability` distinguish the cause.
   */
  missing: boolean;
  /**
   * The specific face (weight/style) this row describes, present only on FACE-level rows
   * ({@link buildFaceReport}); undefined on family-level rows ({@link buildFontReport}). A
   * face-level row with `reason: 'fallback_face_absent'` means a substitute exists for the family
   * but not for THIS face, so this face renders unsubstituted (non-metric) while other faces of the
   * same family may substitute. Optional + additive, so existing consumers are unaffected.
   */
  face?: { weight: '400' | '700'; style: 'normal' | 'italic' };
  /**
   * docfonts fidelity evidence, present ONLY when SuperDoc rendered the recommended substitute
   * (`reason` `bundled_substitute` or `category_fallback`). Lets a consumer distinguish a clean clone
   * (Calibri -> Carlito, `metric_safe`) from a qualified one (Cambria -> Caladea, `visual_only`)
   * instead of treating every `bundled_substitute` alike. Optional + additive. See {@link ResolvedFontEvidence}.
   */
  evidence?: ResolvedFontEvidence;
}

export function buildFontReport(
  logicalFamilies: Iterable<string>,
  registry: FontRegistry,
  resolver?: FontResolver,
): FontResolutionRecord[] {
  const seen = new Set<string>();
  const report: FontResolutionRecord[] = [];
  for (const logical of logicalFamilies) {
    if (!logical || seen.has(logical)) continue;
    seen.add(logical);
    const { physicalFamily, reason } = resolver ? resolver.resolveFontFamily(logical) : resolveFontFamily(logical);
    const loadStatus = registry.getStatus(physicalFamily);
    const evidence = isRenderedSubstitute(reason) ? toEvidence(getRenderableFallback(logical, RENDER_ALL)) : undefined;
    report.push({
      logicalFamily: logical,
      physicalFamily,
      reason,
      loadStatus,
      exportFamily: logical,
      missing: reason === 'category_fallback' || (isSettled(loadStatus) && loadStatus !== 'loaded'),
      ...(evidence ? { evidence } : {}),
    });
  }
  return report;
}

export interface UsedFace extends FaceKey {
  logicalFamily: string;
}

export function buildFaceReport(
  usedFaces: Iterable<UsedFace>,
  registry: FontRegistry,
  resolver?: FontResolver,
): FontResolutionRecord[] {
  const hasFace = (family: string, weight: '400' | '700', style: 'normal' | 'italic'): boolean =>
    registry.hasFace(family, weight, style);
  const seen = new Set<string>();
  const report: FontResolutionRecord[] = [];
  for (const { logicalFamily, weight, style } of usedFaces) {
    if (!logicalFamily) continue;
    const key = `${logicalFamily.toLowerCase()}|${weight}|${style}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const face: FaceKey = { weight, style };
    const resolution = resolver
      ? resolver.resolveFace(logicalFamily, face, hasFace)
      : resolveFace(logicalFamily, face, hasFace);
    const { physicalFamily, reason } = resolution;
    const statusFace = resolution.sourceFace ?? face;
    const loadStatus = registry.getFaceStatus({
      family: physicalFamily,
      weight: statusFace.weight,
      style: statusFace.style,
    });
    const missing =
      reason === 'fallback_face_absent' ||
      reason === 'category_fallback' ||
      (isSettled(loadStatus) && loadStatus !== 'loaded');
    const evidence = isRenderedSubstitute(reason)
      ? toEvidence(getRenderableFallbackForFace(logicalFamily, faceSlotFor(face), RENDER_ALL))
      : undefined;
    report.push({
      logicalFamily,
      physicalFamily: reason === 'registered_face' ? logicalFamily : physicalFamily,
      reason,
      loadStatus,
      exportFamily: logicalFamily,
      missing,
      face,
      ...(evidence ? { evidence } : {}),
    });
  }
  return report;
}
