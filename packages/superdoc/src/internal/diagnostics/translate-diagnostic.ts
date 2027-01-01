import type {
  Editor,
  SuperDocDiagnosticCode,
  SuperDocDiagnosticStage,
  SuperDocExceptionDiagnosticPayload,
} from '../../core/types/index.js';

type DiagnosticTranslationContext = {
  documentId?: string | null;
  editor?: Editor | null;
};

type DiagnosticRecord = {
  code?: string;
  severity?: string;
  message?: string;
};

type RenderReadinessDiagnostic = {
  code?: string;
  reason?: string;
  severity?: string;
  error?: { name?: unknown; message?: unknown; stack?: unknown };
};

const UNZIP_PAYLOAD_CODE_PREFIX = 'PKG-payload-';

const UNZIP_WARN_ALLOW_LIST = new Set(['main-document-fallback']);

const UNZIP_INTERNAL_ONLY_CODES = new Set([
  'dangling-content-type-override',
  'dangling-internal-relationship',
  'relationship-id-collision',
  'parts-not-referenced-from-known-rels',
]);

export function translateUnzipDiagnostic(
  record: DiagnosticRecord | null | undefined,
  ctx: DiagnosticTranslationContext = {},
): SuperDocExceptionDiagnosticPayload | null {
  if (!record || typeof record.code !== 'string') return null;
  const { code, severity, message } = record;

  const isError = severity === 'error';
  const isAllowedWarn = severity === 'warn' && UNZIP_WARN_ALLOW_LIST.has(code);
  if (!isError && !isAllowedWarn) return null;
  if (UNZIP_INTERNAL_ONLY_CODES.has(code) && !isError) return null;

  const diagnosticCode = code.startsWith(UNZIP_PAYLOAD_CODE_PREFIX) ? 'PERFORMANCE_ERROR' : 'PARSE_ERROR';

  return {
    error: new Error(message || code),
    diagnosticCode,
    diagnosticStage: 'unzip',
    severity: isError ? 'error' : 'warn',
    internalCode: code,
    documentId: ctx.documentId ?? null,
    editor: ctx.editor ?? null,
    message: message || code,
  };
}

export function translateRenderReadinessDiagnostic(
  diag: RenderReadinessDiagnostic | null | undefined,
  ctx: DiagnosticTranslationContext = {},
): (SuperDocExceptionDiagnosticPayload & { error: Error }) | null {
  if (!diag || typeof diag.code !== 'string') return null;
  const { code, reason, severity } = diag;
  if (severity !== 'error' && severity !== 'warn') return null;
  if (code === 'render.numbering.unsupported-numFmt' && severity === 'warn') return null;

  if (code === 'render.exact-content-hydration-failed') return null;

  const unusableFurniture =
    code === 'render.header-footer.ref-unusable' || code === 'render.header-footer.part-unusable';
  let diagnosticCode: SuperDocDiagnosticCode;
  if (unusableFurniture) {
    diagnosticCode = 'PARSE_ERROR';
  } else if (
    code.includes('page-geometry.failed') ||
    code.includes('section-metadata.failed') ||
    code.includes('page-furniture.failed') ||
    code === 'render.provider-error'
  ) {
    diagnosticCode = 'RENDER_ERROR';
  } else if (code.includes('unsupported')) {
    diagnosticCode = 'UNSUPPORTED_FEATURE';
  } else if (code.includes('degraded')) {
    const isRetainedStateInvariant =
      typeof reason === 'string' && (reason.includes('retained ') || reason.includes('localized resolve '));
    diagnosticCode = isRetainedStateInvariant ? 'RENDER_ERROR' : 'PERFORMANCE_ERROR';
  } else if (severity === 'error') {
    diagnosticCode = 'RENDER_ERROR';
  } else {
    return null;
  }

  const message = reason || code;
  const error = new Error(typeof diag.error?.message === 'string' ? diag.error.message : message);
  if (typeof diag.error?.name === 'string') error.name = diag.error.name;
  if (typeof diag.error?.stack === 'string') error.stack = diag.error.stack;
  return {
    error,
    diagnosticCode,
    diagnosticStage: unusableFurniture ? 'parse' : 'render',
    severity,
    internalCode: code,
    documentId: ctx.documentId ?? null,
    editor: ctx.editor ?? null,
    message,
  };
}

const BOOT_ERROR_NAME_TO_DIAGNOSTIC: Partial<Record<string, SuperDocDiagnosticCode>> = {
  OpenRenderNoProgressError: 'PERFORMANCE_ERROR',
  BoundedLocalPageCapError: 'PERFORMANCE_ERROR',
  RenderSchedulerWaitError: 'RENDER_ERROR',
};

const BOOT_REASON_ALLOW_LIST = new Set(['open-failed', 'source-load-failed']);

const BOOT_REASON_PERFORMANCE_MAP = new Map<string, SuperDocDiagnosticStage>([
  ['input-too-large-for-inline-review', 'unzip'],
]);

export function translateBootFailureReason(
  reason: string,
  detail?: string | null,
  ctx: DiagnosticTranslationContext & { bootErrorName?: string } = {},
): SuperDocExceptionDiagnosticPayload | null {
  const { bootErrorName, documentId, editor } = ctx;

  const bootDiagnosticCode = bootErrorName ? BOOT_ERROR_NAME_TO_DIAGNOSTIC[bootErrorName] : undefined;
  if (bootErrorName && bootDiagnosticCode) {
    const message = detail || bootErrorName;
    return {
      error: new Error(message),
      diagnosticCode: bootDiagnosticCode,
      diagnosticStage: 'render',
      severity: 'error',
      internalCode: bootErrorName,
      documentId: documentId ?? null,
      editor: editor ?? null,
      message,
    };
  }

  const performanceStage = BOOT_REASON_PERFORMANCE_MAP.get(reason);
  if (performanceStage) {
    const message = detail || reason;
    return {
      error: new Error(message),
      diagnosticCode: 'PERFORMANCE_ERROR',
      diagnosticStage: performanceStage,
      severity: 'error',
      internalCode: reason,
      documentId: documentId ?? null,
      editor: editor ?? null,
      message,
    };
  }

  if (!BOOT_REASON_ALLOW_LIST.has(reason)) return null;

  const message = detail || reason;
  return {
    error: new Error(message),
    diagnosticCode: 'PARSE_ERROR',
    diagnosticStage: 'unzip',
    severity: 'error',
    internalCode: reason,
    documentId: documentId ?? null,
    editor: editor ?? null,
    message,
  };
}

const SSIG_PARSE_ERROR_CODES = new Set([
  'SSIG-SECT-parse-error',
  'SSIG-PAGE-parse-error',
  'SSIG-SETTINGS-parse-error',
  'SSIG-USAGE-body-parse-error',
  'SSIG-USAGE-numbering-parse-error',
]);

export function translateSsigParseDiagnostic(
  record: DiagnosticRecord | null | undefined,
  ctx: DiagnosticTranslationContext = {},
): SuperDocExceptionDiagnosticPayload | null {
  if (!record || typeof record.code !== 'string') return null;
  const { code, severity, message } = record;
  if (!SSIG_PARSE_ERROR_CODES.has(code)) return null;
  if (severity !== 'error') return null;

  return {
    error: new Error(message || code),
    diagnosticCode: 'PARSE_ERROR',
    diagnosticStage: 'parse',
    severity,
    internalCode: code,
    documentId: ctx.documentId ?? null,
    editor: ctx.editor ?? null,
    message: message || code,
  };
}

export function translateExportDiagnostic(
  error: unknown,
  ctx: DiagnosticTranslationContext = {},
): SuperDocExceptionDiagnosticPayload {
  const fields = error && typeof error === 'object' ? (error as { name?: unknown; message?: unknown }) : {};
  const internalCode = (typeof fields.name === 'string' && fields.name) || 'export-failed';
  const message = (typeof fields.message === 'string' && fields.message) || 'DOCX export failed';
  return {
    error,
    diagnosticCode: 'RENDER_ERROR',
    diagnosticStage: 'export',
    severity: 'error',
    internalCode,
    documentId: ctx.documentId ?? null,
    editor: ctx.editor ?? null,
    message,
  };
}
