import type { SectionDocuments } from './helpers.mts';

export const section: SectionDocuments = {
  documents: [],
  rowsWithoutDocuments: {
    '21.09':
      'Loading from a URL, File or Blob is how the app receives a file; the file is the same whichever way it arrives, so there is nothing to compare.',
    '21.12':
      'Export DOCX writes a new file rather than rendering one, so there is no page to compare; how well a saved file keeps its content is rated in the round-trip column.',
    '21.14':
      'PDF export produces the same paginated layout that every test document already compares, so there is nothing more to compare here.',
    '21.15':
      'Embedding fonts is a save option; how SuperDoc renders a font that a file already embeds is compared in row 1.27, so there is nothing more to compare here.',
    '21.17':
      'HTML, Markdown and plain text export produce other formats, not a rendered page, so there is nothing to compare with Word.',
    '21.18':
      'Content extraction is an API that returns text and stable IDs; it renders nothing, so there is nothing to compare.',
    '21.20': 'Left out of the Word comparison by decision on 2 Dec 2026.',
  },
};
