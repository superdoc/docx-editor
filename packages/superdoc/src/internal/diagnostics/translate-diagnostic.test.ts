import { describe, it, expect } from 'vite-plus/test';
import {
  translateUnzipDiagnostic,
  translateRenderReadinessDiagnostic,
  translateBootFailureReason,
  translateExportDiagnostic,
  translateSsigParseDiagnostic,
} from './translate-diagnostic.js';

describe('worker render error identity', () => {
  it('retains original worker details without changing diagnostic classification', () => {
    const error = {
      name: 'TypeError',
      message: 'worker render failure',
      stack: 'TypeError: worker render failure\n    at originalWorkerThrow (worker.js:23:7)',
    };
    const result = translateRenderReadinessDiagnostic({
      code: 'worker-dom.failed',
      reason: 'TypeError: worker render failure',
      severity: 'error',
      error,
    });
    expect(result!.error).toMatchObject(error);
    expect(result).toMatchObject({
      diagnosticCode: 'RENDER_ERROR',
      diagnosticStage: 'render',
      internalCode: 'worker-dom.failed',
    });
  });

  it.each([
    {
      label: 'missing worker stack',
      details: { error: { name: 'RangeError', message: 'original worker message' } },
      name: 'RangeError',
      message: 'original worker message',
    },
    {
      label: 'legacy diagnostic without error details',
      details: {},
      name: 'Error',
      message: 'worker failure reason',
    },
    {
      label: 'non-string error fields',
      details: { error: { name: { value: 'TypeError' }, message: 42, stack: false } },
      name: 'Error',
      message: 'worker failure reason',
    },
  ])('provides a useful public exception for $label', ({ details, name, message }) => {
    const result = translateRenderReadinessDiagnostic({
      code: 'worker-dom.failed',
      reason: 'worker failure reason',
      severity: 'error',
      ...details,
    });

    expect(result!.error).toBeInstanceOf(Error);
    expect(result!.error).toMatchObject({ name, message });
    expect(typeof result!.error.stack).toBe('string');
    expect(result!.error.stack).toContain(message);
    expect(result).toMatchObject({
      diagnosticCode: 'RENDER_ERROR',
      diagnosticStage: 'render',
      internalCode: 'worker-dom.failed',
      severity: 'error',
      message: 'worker failure reason',
    });
  });
});

describe('translateUnzipDiagnostic', () => {
  it('maps an error-severity package-integrity code to PARSE_ERROR/unzip', () => {
    const result = translateUnzipDiagnostic({
      code: 'package-not-zip',
      severity: 'error',
      message: 'not a zip',
    });
    expect(result).toMatchObject({
      diagnosticCode: 'PARSE_ERROR',
      diagnosticStage: 'unzip',
      severity: 'error',
      internalCode: 'package-not-zip',
    });
    expect(result!.error).toBeInstanceOf(Error);
  });

  it('maps an error-severity PKG-payload-* code to PERFORMANCE_ERROR', () => {
    const result = translateUnzipDiagnostic({
      code: 'PKG-payload-zip-entries-exceeded',
      severity: 'error',
      message: 'too many entries',
    });
    expect(result).toMatchObject({
      diagnosticCode: 'PERFORMANCE_ERROR',
      diagnosticStage: 'unzip',
    });
  });

  it('promotes the main-document-fallback warn allow-list entry', () => {
    const result = translateUnzipDiagnostic({
      code: 'main-document-fallback',
      severity: 'warn',
      message: 'fell back to a different main document part',
    });
    expect(result).toMatchObject({
      diagnosticCode: 'PARSE_ERROR',
      severity: 'warn',
    });
  });

  it('returns null for an info-severity record', () => {
    expect(
      translateUnzipDiagnostic({
        code: 'macros-present',
        severity: 'info',
        message: 'macros present',
      }),
    ).toBeNull();
  });

  it('returns null for a non-allow-listed warn record', () => {
    expect(
      translateUnzipDiagnostic({
        code: 'main-rels-missing',
        severity: 'warn',
        message: 'main rels missing',
      }),
    ).toBeNull();
  });

  it('returns null for internal-only relationship codes below error severity', () => {
    expect(
      translateUnzipDiagnostic({
        code: 'relationship-id-collision',
        severity: 'warn',
        message: 'collision',
      }),
    ).toBeNull();
  });

  it('promotes an internal-only relationship code once it escalates to error', () => {
    const result = translateUnzipDiagnostic({
      code: 'relationship-id-collision',
      severity: 'error',
      message: 'collision',
    });
    expect(result).toMatchObject({ diagnosticCode: 'PARSE_ERROR' });
  });

  it('returns null for a malformed record', () => {
    expect(translateUnzipDiagnostic(null)).toBeNull();
    expect(translateUnzipDiagnostic({ severity: 'error', message: 'no code' })).toBeNull();
  });

  it('carries documentId/editor from context', () => {
    const editor = {};
    const result = translateUnzipDiagnostic(
      { code: 'package-not-zip', severity: 'error', message: 'bad' },
      { documentId: 'doc-1', editor },
    );
    expect(result!.documentId).toBe('doc-1');
    expect(result!.editor).toBe(editor);
  });
});

describe('translateRenderReadinessDiagnostic', () => {
  it('keeps unsupported-numbering warnings out of the exception channel', () => {
    expect(
      translateRenderReadinessDiagnostic({
        code: 'render.numbering.unsupported-numFmt',
        reason: 'Unsupported numFmt "thaiLetters"',
        severity: 'warn',
      }),
    ).toBeNull();
  });

  it('preserves unsupported-numbering errors', () => {
    expect(
      translateRenderReadinessDiagnostic({
        code: 'render.numbering.unsupported-numFmt',
        reason: 'Numbering failed',
        severity: 'error',
      }),
    ).toMatchObject({
      diagnosticCode: 'UNSUPPORTED_FEATURE',
      diagnosticStage: 'render',
      severity: 'error',
      internalCode: 'render.numbering.unsupported-numFmt',
      message: 'Numbering failed',
    });
  });

  it('preserves unrelated unsupported-feature warnings', () => {
    expect(
      translateRenderReadinessDiagnostic({
        code: 'render.unsupported-feature',
        reason: 'Unsupported feature',
        severity: 'warn',
      }),
    ).toMatchObject({ diagnosticCode: 'UNSUPPORTED_FEATURE', severity: 'warn' });
  });

  it.each(['render.header-footer.ref-unusable', 'render.header-footer.part-unusable'])(
    'forwards %s as a typed nonfatal input diagnostic',
    (code) => {
      const result = translateRenderReadinessDiagnostic(
        { code, reason: 'A referenced header cannot be used.', severity: 'warn' },
        { documentId: 'sd-5696' },
      );
      expect(result).toMatchObject({
        diagnosticCode: 'PARSE_ERROR',
        diagnosticStage: 'parse',
        severity: 'warn',
        internalCode: code,
        documentId: 'sd-5696',
      });
      expect(result!.error).toBeInstanceOf(Error);
    },
  );

  it('maps a page-geometry error code to RENDER_ERROR', () => {
    const result = translateRenderReadinessDiagnostic({
      code: 'render.page-geometry.failed',
      reason: 'geometry failed',
      severity: 'error',
    });
    expect(result).toMatchObject({
      diagnosticCode: 'RENDER_ERROR',
      diagnosticStage: 'render',
    });
  });

  it('excludes render.exact-content-hydration-failed as a self-healing rollback, not a real failure', () => {
    expect(
      translateRenderReadinessDiagnostic({
        code: 'render.exact-content-hydration-failed',
        reason: 'exact content hydration rolled back for generation 4, pages [2, 3]',
        severity: 'warn',
      }),
    ).toBeNull();
    expect(
      translateRenderReadinessDiagnostic({
        code: 'render.exact-content-hydration-failed',
        reason: 'hydration failed',
        severity: 'error',
      }),
    ).toBeNull();
  });

  it('maps the real warn-severity page-geometry.failed code to RENDER_ERROR', () => {
    const result = translateRenderReadinessDiagnostic({
      code: 'render.page-geometry.failed',
      reason: 'page geometry could not be resolved: source coverage failed/cancelled',
      severity: 'warn',
    });
    expect(result).toMatchObject({
      diagnosticCode: 'RENDER_ERROR',
      diagnosticStage: 'render',
      severity: 'warn',
    });
  });

  it('maps the real warn-severity section-metadata.failed code to RENDER_ERROR', () => {
    const result = translateRenderReadinessDiagnostic({
      code: 'render.section-metadata.failed',
      reason: 'section identity metadata could not be resolved from source signals',
      severity: 'warn',
    });
    expect(result).toMatchObject({
      diagnosticCode: 'RENDER_ERROR',
      severity: 'warn',
    });
  });

  it('maps the real warn-severity page-furniture.failed code to RENDER_ERROR', () => {
    const result = translateRenderReadinessDiagnostic({
      code: 'render.page-furniture.failed',
      reason: 'page furniture (headers/footers) could not be resolved',
      severity: 'warn',
    });
    expect(result).toMatchObject({
      diagnosticCode: 'RENDER_ERROR',
      severity: 'warn',
    });
  });

  it('maps the warn-severity render.provider-error code to RENDER_ERROR', () => {
    const result = translateRenderReadinessDiagnostic({
      code: 'render.provider-error',
      reason: 'projectBodyWindow failed: signal is aborted without reason',
      severity: 'warn',
    });
    expect(result).toMatchObject({
      diagnosticCode: 'RENDER_ERROR',
      diagnosticStage: 'render',
      severity: 'warn',
    });
  });

  it('keeps pipeline.* codes internal (retry/resume heuristics, not customer-facing failures)', () => {
    expect(
      translateRenderReadinessDiagnostic({
        code: 'pipeline.compose-resume-fallback',
        reason: 'resume-seed-rejected-unproved-exact-commit',
        severity: 'warn',
      }),
    ).toBeNull();
  });

  it('does not promote an info-severity page-geometry status', () => {
    expect(
      translateRenderReadinessDiagnostic({
        code: 'render.page-geometry.default-fallback',
        reason: 'page geometry is using mount defaults',
        severity: 'info',
      }),
    ).toBeNull();
  });

  it('maps a degraded warn code to PERFORMANCE_ERROR', () => {
    const result = translateRenderReadinessDiagnostic({
      code: 'render.scheduler-degraded',
      reason: 'scheduler degraded',
      severity: 'warn',
    });
    expect(result).toMatchObject({
      diagnosticCode: 'PERFORMANCE_ERROR',
      severity: 'warn',
    });
  });

  it('reclassifies a retained-state invariant violation under engine-pass-degraded as RENDER_ERROR', () => {
    const result = translateRenderReadinessDiagnostic({
      code: 'render.engine-pass-degraded',
      reason:
        'initial-render: engine pass failed (retained-state-recording-failed): retained state recording failed at snapshotComplete: retained body block id collision: 0/section-break/67/o0',
      severity: 'warn',
    });
    expect(result).toMatchObject({
      diagnosticCode: 'RENDER_ERROR',
      diagnosticStage: 'render',
      internalCode: 'render.engine-pass-degraded',
    });
  });

  it('reclassifies the same invariant violation once wrapped by the scheduler retry-count prefix', () => {
    const result = translateRenderReadinessDiagnostic({
      code: 'render.scheduler-degraded',
      reason:
        'canonical render failed 2 consecutive times: canonical engine pass initial-render failed (retained-state-recording-failed): retained state recording failed at snapshotComplete: retained body block id collision: 0/section-break/67/o0',
      severity: 'error',
    });
    expect(result).toMatchObject({
      diagnosticCode: 'RENDER_ERROR',
      diagnosticStage: 'render',
      internalCode: 'render.scheduler-degraded',
    });
  });

  it('keeps a genuine timeout/watchdog degraded reason as PERFORMANCE_ERROR', () => {
    const result = translateRenderReadinessDiagnostic({
      code: 'render.scheduler-degraded',
      reason: 'current unpainted target reached 1200ms (limit 1000ms)',
      severity: 'error',
    });
    expect(result).toMatchObject({
      diagnosticCode: 'PERFORMANCE_ERROR',
      diagnosticStage: 'render',
    });
  });

  it('falls back to RENDER_ERROR for an unrecognized error-severity code', () => {
    const result = translateRenderReadinessDiagnostic({
      code: 'render.some-new-failure',
      reason: 'unknown',
      severity: 'error',
    });
    expect(result).toMatchObject({ diagnosticCode: 'RENDER_ERROR' });
  });

  it('returns null for a non-degraded warn code', () => {
    expect(
      translateRenderReadinessDiagnostic({ code: 'render.some-notice', reason: 'fyi', severity: 'warn' }),
    ).toBeNull();
  });

  it('returns null for an info-severity diagnostic', () => {
    expect(
      translateRenderReadinessDiagnostic({ code: 'render.some-info', reason: 'fyi', severity: 'info' }),
    ).toBeNull();
  });

  it('returns null for a malformed diagnostic', () => {
    expect(translateRenderReadinessDiagnostic(null)).toBeNull();
    expect(translateRenderReadinessDiagnostic({ severity: 'error' })).toBeNull();
  });
});

describe('translateBootFailureReason', () => {
  it('maps the open-failed reason to PARSE_ERROR/unzip', () => {
    const result = translateBootFailureReason('open-failed', 'corrupt zip');
    expect(result).toMatchObject({
      diagnosticCode: 'PARSE_ERROR',
      diagnosticStage: 'unzip',
      internalCode: 'open-failed',
    });
  });

  it('excludes worker-init-failed from the taxonomy', () => {
    expect(translateBootFailureReason('worker-init-failed', 'worker crashed')).toBeNull();
  });

  it('maps source-load-failed to PARSE_ERROR/unzip', () => {
    const result = translateBootFailureReason('source-load-failed', 'host-readiness=blocked');
    expect(result).toMatchObject({
      diagnosticCode: 'PARSE_ERROR',
      diagnosticStage: 'unzip',
      internalCode: 'source-load-failed',
    });
  });

  it('excludes collaboration and other unrelated boot reasons', () => {
    expect(translateBootFailureReason('collaboration-room-corrupt', 'room corrupt')).toBeNull();
    expect(translateBootFailureReason('v2-integration-unavailable', 'stub')).toBeNull();
    expect(translateBootFailureReason('dispose-failed', 'disposed')).toBeNull();
  });

  it('maps input-too-large-for-inline-review to PERFORMANCE_ERROR/unzip', () => {
    const result = translateBootFailureReason('input-too-large-for-inline-review', 'bytes=123');
    expect(result).toMatchObject({
      diagnosticCode: 'PERFORMANCE_ERROR',
      diagnosticStage: 'unzip',
      severity: 'error',
      internalCode: 'input-too-large-for-inline-review',
    });
  });

  it('classifies by bootErrorName, taking precedence over reason', () => {
    const result = translateBootFailureReason('open-failed', 'no progress', {
      bootErrorName: 'OpenRenderNoProgressError',
    });
    expect(result).toMatchObject({
      diagnosticCode: 'PERFORMANCE_ERROR',
      diagnosticStage: 'render',
      internalCode: 'OpenRenderNoProgressError',
    });
  });

  it('classifies BoundedLocalPageCapError as PERFORMANCE_ERROR', () => {
    const result = translateBootFailureReason('open-failed', 'page cap hit', {
      bootErrorName: 'BoundedLocalPageCapError',
    });
    expect(result).toMatchObject({
      diagnosticCode: 'PERFORMANCE_ERROR',
      diagnosticStage: 'render',
    });
  });

  it('classifies RenderSchedulerWaitError as RENDER_ERROR', () => {
    const result = translateBootFailureReason(
      'open-failed',
      'render mount terminated: diagnostic closure failed: render.complete-before-first-paint-source-failed: source completion failed before first paint',
      { bootErrorName: 'RenderSchedulerWaitError' },
    );
    expect(result).toMatchObject({
      diagnosticCode: 'RENDER_ERROR',
      diagnosticStage: 'render',
      severity: 'error',
      internalCode: 'RenderSchedulerWaitError',
    });
  });

  it('ignores an unrecognized bootErrorName and falls back to reason-based classification', () => {
    const result = translateBootFailureReason('open-failed', 'detail', {
      bootErrorName: 'SomeOtherError',
    });
    expect(result).toMatchObject({
      diagnosticCode: 'PARSE_ERROR',
      diagnosticStage: 'unzip',
      internalCode: 'open-failed',
    });
  });

  it('carries documentId/editor from context', () => {
    const editor = {};
    const result = translateBootFailureReason('open-failed', 'corrupt', {
      documentId: 'doc-1',
      editor,
    });
    expect(result!.documentId).toBe('doc-1');
    expect(result!.editor).toBe(editor);
  });
});

describe('translateExportDiagnostic', () => {
  it('maps a plain export Error to RENDER_ERROR/export', () => {
    const error = new Error('DOCX generation failed');
    const result = translateExportDiagnostic(error);
    expect(result).toMatchObject({
      error,
      diagnosticCode: 'RENDER_ERROR',
      diagnosticStage: 'export',
      severity: 'error',
      internalCode: 'Error',
      message: 'DOCX generation failed',
    });
  });

  it('falls back to a generic internalCode/message for a null/undefined error', () => {
    expect(translateExportDiagnostic(null)).toMatchObject({
      internalCode: 'export-failed',
      message: 'DOCX export failed',
    });
    expect(translateExportDiagnostic(undefined)).toMatchObject({
      internalCode: 'export-failed',
      message: 'DOCX export failed',
    });
  });

  it('falls back to a generic message for a non-Error thrown value', () => {
    const result = translateExportDiagnostic('some string error');
    expect(result).toMatchObject({
      internalCode: 'export-failed',
      message: 'DOCX export failed',
    });
  });

  it('carries documentId/editor from context', () => {
    const editor = {};
    const result = translateExportDiagnostic(new Error('boom'), { documentId: 'doc-1', editor });
    expect(result.documentId).toBe('doc-1');
    expect(result.editor).toBe(editor);
  });
});

describe('translateSsigParseDiagnostic', () => {
  it.each([
    'SSIG-SECT-parse-error',
    'SSIG-PAGE-parse-error',
    'SSIG-SETTINGS-parse-error',
    'SSIG-USAGE-body-parse-error',
    'SSIG-USAGE-numbering-parse-error',
  ])('maps %s to PARSE_ERROR/parse', (code) => {
    const result = translateSsigParseDiagnostic({ code, severity: 'error', message: 'boom' });
    expect(result).toMatchObject({
      diagnosticCode: 'PARSE_ERROR',
      diagnosticStage: 'parse',
      severity: 'error',
      internalCode: code,
      message: 'boom',
    });
  });

  it('returns null for warn severity -- every SSIG-*-parse-error code also warns on soft/summary conditions that are not a genuine parse failure', () => {
    expect(
      translateSsigParseDiagnostic({ code: 'SSIG-SECT-parse-error', severity: 'warn', message: 'boom' }),
    ).toBeNull();
    expect(
      translateSsigParseDiagnostic({ code: 'SSIG-SETTINGS-parse-error', severity: 'warn', message: 'boom' }),
    ).toBeNull();
    expect(
      translateSsigParseDiagnostic({ code: 'SSIG-USAGE-body-parse-error', severity: 'warn', message: 'boom' }),
    ).toBeNull();
  });

  it('returns null for an unrelated SSIG-* code', () => {
    expect(
      translateSsigParseDiagnostic({ code: 'SSIG-SECT-unknown-child', severity: 'error', message: 'x' }),
    ).toBeNull();
  });

  it('returns null for info severity', () => {
    expect(translateSsigParseDiagnostic({ code: 'SSIG-SECT-parse-error', severity: 'info', message: 'x' })).toBeNull();
  });

  it('returns null for a malformed record', () => {
    expect(translateSsigParseDiagnostic(null)).toBeNull();
    expect(translateSsigParseDiagnostic({ severity: 'error' })).toBeNull();
  });

  it('carries documentId/editor from context', () => {
    const editor = {};
    const result = translateSsigParseDiagnostic(
      { code: 'SSIG-SECT-parse-error', severity: 'error', message: 'boom' },
      { documentId: 'doc-1', editor },
    );
    expect(result!.documentId).toBe('doc-1');
    expect(result!.editor).toBe(editor);
  });
});
