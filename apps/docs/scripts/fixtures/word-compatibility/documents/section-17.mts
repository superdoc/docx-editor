import { group, item, pageBreak, replaceOnce, type SectionDocuments } from './helpers.mts';

export const section: SectionDocuments = {
  documents: [
    {
      rowId: '18.03',
      slug: 'print-layout',
      title: 'Print Layout test',
      pages: 2,
      settings: (settings) => replaceOnce(settings, /<w:zoom /u, '<w:view w:val="print"/><w:zoom '),
      groups: [
        group(
          'Page one in Print Layout',
          item('I am page one of a two-page Print Layout example.'),
          item('I am text inside the page margins, between the header and the footer example.'),
          item('I am the last paragraph before a manual page break example.'),
          pageBreak(),
        ),
        group(
          'Page two in Print Layout',
          item('I am the first paragraph on page two example.'),
          item('I am on a second page with the same size, margins, header and footer example.'),
        ),
      ],
    },
  ],
  rowsWithoutDocuments: {
    '18.01':
      'Editing, suggesting and viewing are editor modes; a file stores at most the track changes switch (w:trackRevisions), which changes nothing on the page, so there is nothing to compare.',
    '18.02':
      'User roles decide who may change what in the app; the editable ranges a file can store (w:permStart) do not show on the printed page, so there is nothing to compare.',
    '18.04':
      'Web Layout is an on-screen view; Word prints and saves PDF in page layout even when a file stores w:view="web", so there is nothing to compare.',
    '18.06':
      'Zoom changes only how large the page looks on screen; the zoom level a file stores (w:zoom) does not change the page, so there is nothing to compare.',
    '18.08':
      'The ruler is an interface control; the indents, tab stops and margins it sets are compared in the paragraph formatting and page layout sections, so there is nothing more to compare here.',
    '18.09':
      'Formatting marks are an on-screen aid that never prints, and a file does not store whether they are shown, so there is nothing to compare.',
    '18.12':
      'The status bar is app interface; page, word count and zoom readouts are not stored in a file, so there is nothing to compare.',
    '18.14':
      'Toolbars, panels, menus and popovers are the editor’s own interface; a file does not store them, so there is nothing to compare.',
    '18.15': 'Toolbar customization is editor configuration, not document content, so there is nothing to compare.',
    '18.16':
      'Context menu customization is set up in the editor, not stored in the document, so there is nothing to compare.',
    '18.19':
      'Theming styles SuperDoc’s own interface and leaves the document unchanged, so there is nothing to compare.',
    '18.20': 'Left out of the Word comparison by decision on 2 Dec 2026.',
  },
};
