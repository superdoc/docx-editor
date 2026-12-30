import type { TextMutationReceipt, SDMutationReceipt } from '../types/index.js';
import type { InsertInput } from '../insert/insert.js';
import type { ReplaceMutationOptions, ReplaceInput, TrackedReplaceMutationOptions } from '../replace/replace.js';
import type { StoryLocator } from '../types/story.types.js';
import { DocumentApiValidationError } from '../errors.js';
import type { SDHtmlMarkdownCheckGuard } from '../capabilities/html-markdown-support.js';
import { assertNoUnknownFields } from '../validation-primitives.js';
import { isRecord } from '../object-guards.js';
import type { OperationId } from '../contract/types.js';

export const HISTORY_EXCLUSION_UNSUPPORTED_OPERATIONS: ReadonlySet<OperationId> = new Set<OperationId>([
  'insert',
  'create.contentControl',
  'contentControls.text.setValue',
  'contentControls.replaceContent',
  'replace',
]);

export function validateContentControlLockHistory(input: unknown, options?: unknown): void {
  contentControlLockHistoryExcluded(input, options);
}

export function contentControlLockHistoryExcluded(input: unknown, options?: unknown): boolean {
  const read = (value: unknown) =>
    isRecord(value) || Array.isArray(value) || typeof value === 'function'
      ? Reflect.get(value, 'addToHistory')
      : undefined;
  const value = read(input);
  if (value !== undefined && typeof value !== 'boolean') {
    throw new DocumentApiValidationError(
      'INVALID_INPUT',
      'contentControls.setLockMode addToHistory must be a boolean.',
      { field: 'addToHistory', value },
    );
  }
  const optionValue = read(options);
  if (optionValue !== undefined && typeof optionValue !== 'boolean') {
    throw new DocumentApiValidationError(
      'INVALID_INPUT',
      'contentControls.setLockMode options.addToHistory must be a boolean.',
      { field: 'addToHistory', value: optionValue, location: 'options' },
    );
  }
  if (value !== undefined && optionValue !== undefined && value !== optionValue) {
    throw new DocumentApiValidationError(
      'INVALID_INPUT',
      'contentControls.setLockMode received conflicting addToHistory values in input and options.',
      { field: 'addToHistory', value: optionValue, location: 'options' },
    );
  }
  return (value ?? optionValue) === false;
}

export function validateContentWriteHistoryOptions(operation: string, input: unknown, options: unknown): void {
  if (isRecord(input) && 'addToHistory' in input) {
    throw new DocumentApiValidationError(
      'INVALID_INPUT',
      `${operation} addToHistory belongs in the second options argument; input.addToHistory is unsupported.`,
      { operation, field: 'addToHistory', location: 'input' },
    );
  }
  const value = isRecord(options) ? options.addToHistory : undefined;
  if (value === undefined || value === true) return;
  if (value === false) {
    throw new DocumentApiValidationError(
      'CAPABILITY_UNAVAILABLE',
      `${operation} does not support history exclusion (addToHistory: false).`,
      { operation, field: 'addToHistory', location: 'options' },
    );
  }
  throw new DocumentApiValidationError(
    'INVALID_INPUT',
    `${operation} options.addToHistory must be a boolean when provided.`,
    { operation, field: 'addToHistory', location: 'options' },
  );
}

export type ChangeMode = 'direct' | 'tracked';

const CHANGE_MODE_VALUES: ReadonlySet<string> = new Set<ChangeMode>(['direct', 'tracked']);

/**
 * Shared semantic validation for the `changeMode` mutation option.
 *
 * Error-code policy (v2-tracked-change-decision-error-contract plan, WS3):
 *   - A `changeMode` value of the wrong type is a malformed shape and surfaces
 *     `VALIDATION_ERROR`, including dynamic calls without upstream schema validation.
 *   - A `changeMode` *string* outside the accepted enum is a semantic option
 *     error and fails closed with `INVALID_INPUT`, not the generic
 *     `VALIDATION_ERROR`. This keeps semantic option failures distinct from
 *     structural schema failures across every mutation API that accepts
 *     `changeMode`.
 */
export function validateChangeMode(value: unknown): void {
  if (value === undefined) return;
  if (typeof value !== 'string') {
    throw new DocumentApiValidationError('VALIDATION_ERROR', 'changeMode must be a string.', {
      field: 'changeMode',
      value,
    });
  }
  if (CHANGE_MODE_VALUES.has(value)) return;
  throw new DocumentApiValidationError('INVALID_INPUT', `changeMode must be one of: direct, tracked. Got "${value}".`, {
    field: 'changeMode',
    value,
  });
}

/**
 * Subset of MutationOptions that provides only revision guarding.
 *
 * Used by operations that don't participate in the plan engine (comments,
 * clearContent, trackChanges.decide) where changeMode and dryRun are not
 * applicable.
 */
export interface RevisionGuardOptions {
  /** Caller correlation for this operation only; echoed only on committed receipts, never persisted. */
  changeTag?: string;
  /** When provided, the engine rejects with REVISION_MISMATCH if the document has advanced past this revision. */
  expectedRevision?: string;
}

export interface MutationOptions extends RevisionGuardOptions {
  /**
   * Controls whether mutation applies directly or as a tracked change.
   * Defaults to `direct`.
   */
  changeMode?: ChangeMode;
  /**
   * When true, adapters validate and resolve the operation but must not mutate state.
   * Defaults to `false`.
   */
  dryRun?: boolean;
}

export interface FieldRebuildOptions extends MutationOptions {
  addToHistory?: boolean;
}

/** Display-only attribution for one tracked mutation. */
export interface TrackedAttribution {
  author?: { name: string };
  /** ISO 8601 UTC revision timestamp. Omitted values use the transaction time. */
  date?: string;
}

export interface RichContentMutationOptions extends MutationOptions {
  author?: never;
  date?: never;
  /** Guard returned by `doc.capabilities.check` for an exact rich write. */
  supportCheck?: SDHtmlMarkdownCheckGuard;
}

export interface TrackedTextMutationOptions extends MutationOptions, TrackedAttribution {
  changeMode: 'tracked';
}

export type TrackedRichContentMutationOptions = TrackedTextMutationOptions &
  Pick<RichContentMutationOptions, 'supportCheck'> & { addToHistory?: boolean };

export type TextMutationOptions = (MutationOptions & { author?: never; date?: never }) | TrackedTextMutationOptions;

export type TrackedInsertionMutationOptions = TrackedRichContentMutationOptions & { revisionId?: string };
export type TrackedDocInsertionMutationOptions = TrackedInsertionMutationOptions & {
  trackedInsertionPolicy?: 'fold' | 'independent';
};
export type InsertionMutationOptions = TextMutationOptions | TrackedInsertionMutationOptions;

export function assertTrackedInsertionSupported(
  adapter: { readonly supportsTrackedInsertionProvenance?: boolean },
  options: unknown,
  includeAttribution = false,
  allowInsertionPolicy = false,
): void {
  if (!isRecord(options)) return;
  if (options.trackedInsertionPolicy !== undefined && !allowInsertionPolicy)
    throw new DocumentApiValidationError('INVALID_INPUT', 'trackedInsertionPolicy is supported only by doc.insert.');
  const requested =
    options.revisionId !== undefined ||
    options.trackedInsertionPolicy !== undefined ||
    (includeAttribution && (options.author !== undefined || options.date !== undefined));
  if (requested && !adapter.supportsTrackedInsertionProvenance)
    throw new DocumentApiValidationError(
      'CAPABILITY_UNAVAILABLE',
      'This runtime does not support explicit tracked insertion provenance.',
    );
}

export function normalizeTrackedInsertionOptions(
  options?: unknown,
  supportCheckOperation?: 'insert',
): RichContentMutationOptions | TrackedDocInsertionMutationOptions {
  if (options !== undefined && !isRecord(options))
    throw new DocumentApiValidationError('INVALID_INPUT', 'Mutation options must be an object.');
  const { revisionId, trackedInsertionPolicy, ...rest } = options ?? {};
  validateChangeMode(rest.changeMode);
  const changeMode = rest.changeMode === 'tracked' ? 'tracked' : 'direct';
  const base = normalizeRichMutationOptions({ ...rest, changeMode }, supportCheckOperation);
  if (
    trackedInsertionPolicy !== undefined &&
    (changeMode !== 'tracked' || (trackedInsertionPolicy !== 'fold' && trackedInsertionPolicy !== 'independent'))
  )
    throw new DocumentApiValidationError(
      'INVALID_INPUT',
      'trackedInsertionPolicy requires tracked insertion and must be fold or independent.',
    );
  const normalized: RichContentMutationOptions | TrackedDocInsertionMutationOptions =
    trackedInsertionPolicy === undefined
      ? base
      : {
          ...base,
          changeMode: 'tracked' as const,
          trackedInsertionPolicy,
        };
  if (revisionId === undefined) return normalized;
  if (
    changeMode !== 'tracked' ||
    typeof revisionId !== 'string' ||
    !/^(0|[1-9]\d*)$/.test(revisionId) ||
    !Number.isSafeInteger(Number(revisionId)) ||
    Number(revisionId) > 2147483647
  ) {
    throw new DocumentApiValidationError(
      'INVALID_INPUT',
      'revisionId requires tracked insertion and a canonical non-negative 32-bit Word revision ID string.',
    );
  }
  return { ...normalized, changeMode: 'tracked', revisionId };
}

export function normalizeTextMutationOptions(
  options?: RichContentMutationOptions | TextMutationOptions,
): RichContentMutationOptions | TrackedTextMutationOptions {
  return normalizeRichMutationOptions(options);
}

export function normalizeRichMutationOptions(
  options: (MutationOptions & TrackedAttribution & Pick<RichContentMutationOptions, 'supportCheck'>) | undefined,
  supportCheckOperation?: 'insert' | 'replace',
): RichContentMutationOptions | TrackedRichContentMutationOptions {
  const { author, date, ...rest } = (options ?? {}) as MutationOptions &
    Pick<RichContentMutationOptions, 'supportCheck'> & {
      author?: unknown;
      date?: unknown;
    };
  const normalized = normalizeMutationOptions(rest, supportCheckOperation);
  if (!options || (author === undefined && date === undefined)) return normalized;
  if (
    options.changeMode !== 'tracked' ||
    (author !== undefined &&
      (!isRecord(author) ||
        Object.keys(author).some((key) => key !== 'name') ||
        typeof author.name !== 'string' ||
        author.name.trim().length === 0))
  ) {
    throw new DocumentApiValidationError(
      'INVALID_INPUT',
      'author/date require changeMode: "tracked"; author must contain only a non-empty name.',
    );
  }
  let revisionDate: string | undefined;
  if (date !== undefined) {
    if (
      typeof date !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(date) ||
      !Number.isFinite(Date.parse(date)) ||
      new Date(date).toISOString().slice(0, 19) !== date.slice(0, 19)
    ) {
      throw new DocumentApiValidationError('INVALID_INPUT', 'date must be a valid ISO 8601 UTC timestamp.');
    }
    revisionDate = new Date(date).toISOString();
  }
  return {
    ...normalized,
    changeMode: 'tracked',
    ...(isRecord(author) ? { author: { name: author.name as string } } : {}),
    ...(revisionDate ? { date: revisionDate } : {}),
  };
}

/**
 * Text insertion request: target-less insert at document end.
 *
 * Targeted inserts now route through `SelectionMutationAdapter`. This
 * request type only handles the no-target fallback (append to document end).
 */
export type InsertWriteRequest = {
  kind: 'insert';
  text: string;
  /** Target a specific document story (body, header, footer, footnote, endnote). */
  in?: StoryLocator;
};

/**
 * Alias for `InsertWriteRequest`. Retained because adapter utilities and
 * plan wrappers still reference this name.
 */
export type WriteRequest = InsertWriteRequest;

/**
 * Adapter interface for write operations. After the selection-first delete
 * cutover, only `insert` routes through `write()`. Delete and replace use
 * `SelectionMutationAdapter` instead.
 */
export interface WriteAdapter {
  readonly supportsTrackedInsertionProvenance?: boolean;
  readonly supportsPreservedRevisionIds?: boolean;
  readonly supportsParagraphContents?: boolean;
  readonly supportsNativeOoxml?: boolean;
  write(request: InsertWriteRequest, options?: InsertionMutationOptions): TextMutationReceipt;
  /** Structured insert for SDFragment or markdown/html content. Returns SDMutationReceipt. */
  insertStructured(
    input: InsertInput,
    options?: RichContentMutationOptions | TrackedRichContentMutationOptions,
  ): SDMutationReceipt;
  /** Structured replace for SDFragment or markdown/html content. Returns SDMutationReceipt. */
  replaceStructured(
    input: ReplaceInput,
    options?: ReplaceMutationOptions | TrackedReplaceMutationOptions,
  ): SDMutationReceipt;
}

export function normalizeMutationOptions(
  options?: MutationOptions | RichContentMutationOptions,
  supportCheckOperation?: 'insert' | 'replace',
): RichContentMutationOptions {
  if (options && 'trackedInsertionPolicy' in options && options.trackedInsertionPolicy !== undefined) {
    throw new DocumentApiValidationError(
      'INVALID_INPUT',
      'trackedInsertionPolicy requires tracked plain-text doc.insert.',
    );
  }
  if (
    options &&
    typeof options === 'object' &&
    ((options as { author?: unknown }).author !== undefined ||
      (options as { date?: unknown }).date !== undefined ||
      ('revisionId' in options && options.revisionId !== undefined))
  ) {
    throw new DocumentApiValidationError(
      'INVALID_INPUT',
      'author/date are supported only for tracked doc.insert, doc.delete, doc.replace, inline format and doc.lists calls.',
    );
  }
  validateChangeMode(options?.changeMode);
  const supportCheck = (options as RichContentMutationOptions | undefined)?.supportCheck;
  if (supportCheck !== undefined) {
    if (!supportCheckOperation) {
      throw new DocumentApiValidationError(
        'INVALID_INPUT',
        'supportCheck is valid only for HTML or Markdown insert and replace requests.',
      );
    }
    validateSupportCheckGuard(supportCheck, supportCheckOperation);
    if (options?.dryRun) {
      throw new DocumentApiValidationError(
        'INVALID_INPUT',
        'supportCheck cannot be combined with dryRun; capabilities.check is already non-mutating.',
      );
    }
  }
  const offsetSpace = (options as { offsetSpace?: unknown } | undefined)?.offsetSpace;
  const tableCellSelection = (
    options as { tableCellSelection?: { anchorBlockId?: unknown; focusBlockId?: unknown } } | undefined
  )?.tableCellSelection;
  return {
    expectedRevision: options?.expectedRevision,
    changeMode: options?.changeMode ?? 'direct',
    dryRun: options?.dryRun ?? false,
    ...(supportCheck ? { supportCheck } : {}),
    ...(offsetSpace === 'selection' || offsetSpace === 'kernel' ? ({ offsetSpace } as object) : {}),
    ...(typeof tableCellSelection?.anchorBlockId === 'string' && typeof tableCellSelection?.focusBlockId === 'string'
      ? {
          tableCellSelection: {
            anchorBlockId: tableCellSelection.anchorBlockId,
            focusBlockId: tableCellSelection.focusBlockId,
          },
        }
      : {}),
  };
}

function validateSupportCheckGuard(value: unknown, operation: 'insert' | 'replace'): void {
  if (!isRecord(value)) {
    throw new DocumentApiValidationError('INVALID_INPUT', 'supportCheck must be a support-check guard object.');
  }
  assertNoUnknownFields(
    value,
    new Set(['version', 'operation', 'evaluatedRevision', 'requestSha256', 'analysisSha256']),
    'supportCheck',
  );
  const digest = /^[0-9a-f]{64}$/u;
  if (
    value.version !== 'sd-html-markdown-check/1' ||
    value.operation !== operation ||
    typeof value.evaluatedRevision !== 'string' ||
    typeof value.requestSha256 !== 'string' ||
    !digest.test(value.requestSha256) ||
    typeof value.analysisSha256 !== 'string' ||
    !digest.test(value.analysisSha256)
  ) {
    throw new DocumentApiValidationError(
      'INVALID_INPUT',
      `supportCheck must be a valid ${operation} guard returned by capabilities.check.`,
    );
  }
}

export function executeWrite(
  adapter: WriteAdapter,
  request: InsertWriteRequest,
  options?: InsertionMutationOptions,
): TextMutationReceipt {
  return adapter.write(request, normalizeTrackedInsertionOptions(options));
}
