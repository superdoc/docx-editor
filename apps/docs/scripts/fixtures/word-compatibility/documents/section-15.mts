import type { SectionDocuments } from './helpers.mts';

const LEFT_OUT_BY_DECISION =
  'The protection and security section was left out of the Word comparison by decision on 2 Dec 2026.';

export const section: SectionDocuments = {
  documents: [],
  rowsWithoutDocuments: {
    '16.01': LEFT_OUT_BY_DECISION,
    '16.02': LEFT_OUT_BY_DECISION,
    '16.04': LEFT_OUT_BY_DECISION,
    '16.06': LEFT_OUT_BY_DECISION,
    '16.10':
      'Macros need a macro-enabled .docm file with a VBA project, and the test set ships no macros; a macro also draws nothing on the page to compare.',
  },
};
