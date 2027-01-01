import type { SectionDocuments } from './helpers.mts';

const LEFT_OUT_BY_DECISION =
  'The comments, tracked changes and comparison section was left out of the Word comparison by decision on 2 Dec 2026.';

export const section: SectionDocuments = {
  documents: [],
  rowsWithoutDocuments: Object.fromEntries(
    [
      '15.01',
      '15.02',
      '15.03',
      '15.04',
      '15.05',
      '15.06',
      '15.07',
      '15.10',
      '15.11',
      '15.12',
      '15.13',
      '15.14',
      '15.15',
      '15.16',
      '15.23',
    ].map((rowId) => [rowId, LEFT_OUT_BY_DECISION]),
  ),
};
