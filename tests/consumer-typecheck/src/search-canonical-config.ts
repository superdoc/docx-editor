import type { Config, FindReplaceConfig, SearchConfig, SearchFloatingConfig, SearchStrings } from 'superdoc';
import type {
  BorrowedSuperDocUI,
  SearchController,
  SearchHandle,
  SearchQueryOptions,
  SearchReplaceResult,
  SearchSlice,
  SearchSnapshot,
  SelectionTarget,
  SliceStatus,
  WorkflowActionResult,
} from 'superdoc/ui';

const strings: SearchStrings = {
  findPlaceholder: 'Find in document',
  noResults: 'No matches',
  previousMatchTitle: 'Previous result',
  replaceAll: 'Replace all',
};

const floating: SearchFloatingConfig = {
  placement: 'bottom-right',
  autoFocus: false,
};

const search: SearchConfig = {
  replaceControls: false,
  includeTrackedDeletions: true,
  strings,
  floating,
};

const config: Config = {
  selector: '#editor',
  ui: { search },
};

const legacyUiConfig: Config = {
  selector: '#editor',
  ui: { search: { replaceEnabled: false, includeDeletedText: true } },
};

declare const ui: BorrowedSuperDocUI;
const handle: SearchController = ui.search;
const options: SearchQueryOptions = {
  caseSensitive: true,
  includeTrackedDeletions: true,
  regex: false,
};
const slice: SearchSnapshot = handle.find('Client', options);
const within: SelectionTarget = {
  kind: 'selection',
  start: { kind: 'text', blockId: 'paragraph', offset: 0 },
  end: { kind: 'text', blockId: 'paragraph', offset: 12 },
};
const scopedOptions: SearchQueryOptions = { ...options, within };
const scopedSlice: SearchSnapshot = handle.find('Client', scopedOptions);
const scopedReplacement: SearchReplaceResult | Promise<SearchReplaceResult> = handle.replaceAll('Customer');
const activeReplacement: SearchReplaceResult | Promise<SearchReplaceResult> = handle.replace('Customer');
const settled: Promise<SearchSnapshot> = handle.whenSettled();
type Assert<T extends true> = T;
type Equal<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
export type StatusIsRequiredSliceStatus = Assert<Equal<SearchSnapshot['status'], SliceStatus>>;
export type SnapshotScopeIsOptionalSelectionTarget = Assert<
  Equal<SearchSnapshot['within'], SelectionTarget | undefined>
>;
export type WhenSettledTakesNoArguments = Assert<Equal<Parameters<SearchController['whenSettled']>, []>>;
export type ReplacedIsOptionalCount = Assert<Equal<SearchReplaceResult['replaced'], number | undefined>>;
export type ReplaceResultIsWorkflowResult = Assert<SearchReplaceResult extends WorkflowActionResult ? true : false>;
export type LegacySliceHasNoStatus = Assert<'status' extends keyof SearchSlice ? false : true>;
export type ScopeIsOptional = Assert<undefined extends SearchQueryOptions['within'] ? true : false>;
export type ScopeIsSelectionTarget = Assert<
  NonNullable<SearchQueryOptions['within']> extends SelectionTarget ? true : false
>;
export type ScopeRejectsTextAddress = Assert<
  { kind: 'text'; blockId: string; range: { start: number; end: number } } extends NonNullable<
    SearchQueryOptions['within']
  >
    ? false
    : true
>;
const compatibleHandle: SearchHandle = handle;

const legacyConfig: FindReplaceConfig = {
  replaceEnabled: false,
  includeDeletedText: true,
  noResultsLabel: 'Nothing found',
};
handle.search('Client', { includeDeletedText: true });

const legacySlice: SearchSlice = {
  query: '',
  total: 0,
  activeIndex: -1,
  open: false,
  available: true,
  caseSensitive: false,
  includeDeletedText: false,
  regex: false,
  canReplace: false,
};
// @ts-expect-error A SearchSnapshot always reports whether its result has settled.
const snapshotWithoutStatus: SearchSnapshot = { ...legacySlice, includeTrackedDeletions: false, canReplaceAll: false };
const legacyHandle: SearchHandle = {
  getSnapshot: () => legacySlice,
  get: () => legacySlice,
  subscribe: () => () => {},
  observe: () => () => {},
  open: (): WorkflowActionResult => ({ ok: true }),
  close: () => {},
  search: () => legacySlice,
  next: (): WorkflowActionResult => ({ ok: false, reason: 'operation-unavailable' }),
  previous: (): WorkflowActionResult => ({ ok: false, reason: 'operation-unavailable' }),
  clear: () => {},
  replace: (): WorkflowActionResult => ({ ok: false, reason: 'operation-unavailable' }),
  replaceAll: (): WorkflowActionResult => ({ ok: false, reason: 'operation-unavailable' }),
};

export {
  activeReplacement,
  config,
  compatibleHandle,
  floating,
  handle,
  legacyConfig,
  legacyHandle,
  legacySlice,
  legacyUiConfig,
  options,
  scopedOptions,
  scopedReplacement,
  scopedSlice,
  search,
  settled,
  slice,
  snapshotWithoutStatus,
  strings,
};
