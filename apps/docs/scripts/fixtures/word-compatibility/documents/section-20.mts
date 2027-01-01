import type { SectionDocuments } from './helpers.mts';

export const section: SectionDocuments = {
  documents: [],
  rowsWithoutDocuments: {
    '23.02':
      'Presence shows who else is in a live editing session; a file stores no presence, so there is nothing to compare.',
    '23.03':
      'Sharing comments, mentions and tracked changes live is a collaboration behavior; a file stores no live session, so there is nothing to compare.',
    '23.04':
      'Version history is kept by the app or the collaboration server, not inside the file, so there is nothing to compare.',
    '23.05':
      'Real-time collaboration runs through a sync provider and server; a file stores none of it, so there is nothing to compare.',
    '23.07':
      'Agent presence and live agent edits are collaboration behaviors; a file stores only the edits that result, so there is nothing to compare.',
  },
};
