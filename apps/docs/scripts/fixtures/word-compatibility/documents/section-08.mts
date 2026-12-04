import {
  escapeXml,
  group,
  HEADER_FOOTER_REFERENCES,
  item,
  pageBreak,
  rawRun,
  replaceOnce,
  type SectionDocuments,
} from './helpers.mts';
import {
  brandParagraph,
  field,
  footerPart,
  GRAY_SMALL,
  headerFooterParts,
  headerPart,
  labelParagraph,
  pageSetup,
  reference,
  sectionBreak,
  sectionProperties,
} from './section-07.mts';

const FOOTER_TEXT = '<w:color w:val="374151"/><w:sz w:val="20"/><w:szCs w:val="20"/>';
const text = (value: string, rPr = FOOTER_TEXT) =>
  `<w:r>${rPr ? `<w:rPr>${rPr}</w:rPr>` : ''}<w:t xml:space="preserve">${escapeXml(value)}</w:t></w:r>`;
const pageField = (cached: string) => field('PAGE', cached, FOOTER_TEXT);
const footerParagraph = (jc: string, runs: string) =>
  `<w:p><w:pPr><w:pStyle w:val="Footer"/><w:jc w:val="${jc}"/></w:pPr>${runs}</w:p>`;
const headerNote = (value: string) =>
  `<w:p><w:pPr><w:pStyle w:val="Header"/><w:spacing w:before="80"/><w:jc w:val="center"/></w:pPr>${text(value, '<w:color w:val="1355FF"/><w:sz w:val="20"/><w:szCs w:val="20"/>')}</w:p>`;

const footerCell = (jc: string, runs: string) =>
  `<w:tc><w:tcPr><w:tcW w:w="3120" w:type="dxa"/></w:tcPr><w:p><w:pPr><w:pStyle w:val="Footer"/><w:spacing w:before="80"/><w:jc w:val="${jc}"/></w:pPr>${runs}</w:p></w:tc>`;
const TABLE_FOOTER = footerPart(
  `<w:tbl><w:tblPr><w:tblW w:w="5000" w:type="pct"/><w:tblBorders><w:top w:val="single" w:sz="4" w:space="0" w:color="D0D7E2"/></w:tblBorders><w:tblLayout w:type="fixed"/><w:tblLook w:val="0000" w:firstRow="0" w:lastRow="0" w:firstColumn="0" w:lastColumn="0" w:noHBand="0" w:noVBand="0"/></w:tblPr><w:tblGrid><w:gridCol w:w="3120"/><w:gridCol w:w="3120"/><w:gridCol w:w="3120"/></w:tblGrid><w:tr>${footerCell(
    'left',
    text('I am a footer table cell'),
  )}${footerCell('center', text('Page ') + pageField('1'))}${footerCell('right', text('Test Document'))}</w:tr></w:tbl><w:p><w:pPr><w:pStyle w:val="Footer"/></w:pPr></w:p>`,
);

const brandHeader = (label: string, docPrId: number, note?: string) =>
  headerPart(brandParagraph(label, docPrId) + (note ? headerNote(note) : ''));
const labelFooter = (value: string, jc = 'center') => footerPart(labelParagraph('Footer', value, jc, FOOTER_TEXT));

const fieldsLine = (page: number, sectionPages: number) =>
  item(
    'I am on page ',
    rawRun(field('PAGE', String(page))),
    ' of ',
    rawRun(field('NUMPAGES', '3')),
    ', and my section has ',
    rawRun(field('SECTIONPAGES', String(sectionPages))),
    sectionPages === 1 ? ' page.' : ' pages.',
  );

export const section: SectionDocuments = {
  documents: [
    {
      rowId: '8.01',
      slug: 'headers-footers',
      title: 'Headers and footers test',
      pages: 2,
      parts: {
        'word/header1.xml': brandHeader(
          'Test Document',
          11,
          'I am a second header paragraph, centered under the logo.',
        ),
        'word/footer1.xml': TABLE_FOOTER,
      },
      groups: [
        group(
          'Header and footer on every page',
          ...[
            'I am on page 1. The header holds a logo and two paragraphs.',
            'The footer is a three-cell table with a page number.',
          ].map((line) => item(line)),
          pageBreak(),
        ),
        group(
          'The same header and footer again',
          item('I am on page 2, under the same header and above the same footer.'),
        ),
      ],
    },
    {
      rowId: '8.02',
      slug: 'different-first-page',
      title: 'Different first page test',
      pages: 2,
      ...headerFooterParts([
        {
          kind: 'header',
          name: 'header2.xml',
          rId: 'rId101',
          xml: brandHeader('Test Document', 11, 'I am the first page header.'),
        },
        { kind: 'footer', name: 'footer2.xml', rId: 'rId102', xml: labelFooter('I am the first page footer.') },
      ]),
      groups: [
        group('First page', item('I am on page 1, which has its own header and footer.'), pageBreak()),
        group('Later pages', item('I am on page 2, which uses the default header and footer.')),
      ],
      sectionProperties: sectionProperties({
        references:
          HEADER_FOOTER_REFERENCES + reference('header', 'first', 'rId101') + reference('footer', 'first', 'rId102'),
        titlePage: true,
      }),
    },
    {
      rowId: '8.03',
      slug: 'odd-even-pages',
      title: 'Different odd and even pages test',
      pages: 3,
      settings: (xml) => replaceOnce(xml, /(<w:defaultTabStop w:val="720"\/>)/u, '$1<w:evenAndOddHeaders/>'),
      ...headerFooterParts(
        [
          {
            kind: 'header',
            name: 'header2.xml',
            rId: 'rId101',
            xml: brandHeader('Test Document', 11, 'I am the even page header.'),
          },
          {
            kind: 'footer',
            name: 'footer2.xml',
            rId: 'rId102',
            xml: footerPart(footerParagraph('left', pageField('2') + text(' · I am the even page footer.'))),
          },
        ],
        {
          'word/header1.xml': brandHeader('Test Document', 12, 'I am the odd page header.'),
          'word/footer1.xml': footerPart(
            footerParagraph('right', text('I am the odd page footer. · ') + pageField('1')),
          ),
        },
      ),
      groups: [
        group('Page 1 is odd', item('I am on page 1, under the odd page header.'), pageBreak()),
        group('Page 2 is even', item('I am on page 2, under the even page header.'), pageBreak()),
        group('Page 3 is odd', item('I am on page 3, under the odd page header again.')),
      ],
      sectionProperties: sectionProperties({
        references:
          HEADER_FOOTER_REFERENCES + reference('header', 'even', 'rId101') + reference('footer', 'even', 'rId102'),
      }),
    },
    {
      rowId: '8.04',
      slug: 'link-to-previous',
      title: 'Link to previous section test',
      pages: 3,
      ...headerFooterParts([
        { kind: 'header', name: 'header2.xml', rId: 'rId101', xml: brandHeader('Header A, defined in section 1', 11) },
        { kind: 'footer', name: 'footer2.xml', rId: 'rId102', xml: labelFooter('Footer A, defined in section 1') },
        { kind: 'footer', name: 'footer3.xml', rId: 'rId103', xml: labelFooter('Footer B, defined in section 2') },
        { kind: 'header', name: 'header3.xml', rId: 'rId104', xml: brandHeader('Header C, defined in section 3', 12) },
      ]),
      groups: [
        group(
          'Section 1',
          item('I am section 1. I define header A and footer A.'),
          sectionBreak({
            references: reference('header', 'default', 'rId101') + reference('footer', 'default', 'rId102'),
          }),
        ),
        group(
          'Section 2',
          item('I am section 2. My header is linked to section 1, so I show header A.'),
          item('I define my own footer, footer B.'),
          sectionBreak({ references: reference('footer', 'default', 'rId103') }),
        ),
        group(
          'Section 3',
          item('I am section 3. I define my own header, header C.'),
          item('My footer is linked to section 2, so I show footer B.'),
        ),
      ],
      sectionProperties: sectionProperties({ references: reference('header', 'default', 'rId104') }),
    },
    {
      rowId: '8.05',
      slug: 'header-footer-distance',
      title: 'Header and footer distance test',
      pages: 3,
      ...headerFooterParts([
        {
          kind: 'header',
          name: 'header2.xml',
          rId: 'rId101',
          xml: brandHeader('Header 0.5 inch from the top edge', 11),
        },
        {
          kind: 'footer',
          name: 'footer2.xml',
          rId: 'rId102',
          xml: labelFooter('Footer 0.5 inch from the bottom edge'),
        },
        {
          kind: 'header',
          name: 'header3.xml',
          rId: 'rId103',
          xml: brandHeader('Header 0.25 inch from the top edge', 12),
        },
        {
          kind: 'footer',
          name: 'footer3.xml',
          rId: 'rId104',
          xml: labelFooter('Footer 0.25 inch from the bottom edge'),
        },
        { kind: 'header', name: 'header4.xml', rId: 'rId105', xml: brandHeader('Header 1 inch from the top edge', 13) },
        { kind: 'footer', name: 'footer4.xml', rId: 'rId106', xml: labelFooter('Footer 1 inch from the bottom edge') },
      ]),
      groups: [
        group(
          'Default distance',
          item('I am on a page whose header and footer sit 0.5 inch from the page edges.'),
          sectionBreak({
            references: reference('header', 'default', 'rId101') + reference('footer', 'default', 'rId102'),
          }),
        ),
        group(
          'Closer to the edge',
          item('I am on a page whose header and footer sit 0.25 inch from the page edges.'),
          sectionBreak({
            references: reference('header', 'default', 'rId103') + reference('footer', 'default', 'rId104'),
            page: pageSetup(12240, 15840, { header: 360, footer: 360 }),
          }),
        ),
        group(
          'Farther from the edge',
          item('I am on a page whose header and footer sit 1 inch from the page edges.'),
          item('My top and bottom margins are 2 inches, so the body clears them.'),
        ),
      ],
      sectionProperties: sectionProperties({
        references: reference('header', 'default', 'rId105') + reference('footer', 'default', 'rId106'),
        page: pageSetup(12240, 15840, { top: 2880, bottom: 2880, header: 1440, footer: 1440 }),
      }),
    },
    {
      rowId: '8.07',
      slug: 'page-number-formats',
      title: 'Page number formats test',
      pages: 4,
      ...headerFooterParts([
        {
          kind: 'footer',
          name: 'footer2.xml',
          rId: 'rId101',
          xml: footerPart(footerParagraph('center', text('Page ', '') + field('PAGE', 'i'))),
        },
      ]),
      groups: [
        group(
          'Lower Roman, starting at 1',
          item('I am page i: lower Roman numerals that start at 1.'),
          sectionBreak({
            references: reference('header', 'default', 'rId7') + reference('footer', 'default', 'rId101'),
            pageNumbers: '<w:pgNumType w:fmt="lowerRoman" w:start="1"/>',
          }),
        ),
        group(
          'Capital letters, continued',
          item('I am page B: capital letters that continue from the previous section.'),
          sectionBreak({ references: '', pageNumbers: '<w:pgNumType w:fmt="upperLetter"/>' }),
        ),
        group(
          'Arabic numerals, starting at 5',
          item('I am page 5: Arabic numerals that restart at 5.'),
          sectionBreak({ references: '', pageNumbers: '<w:pgNumType w:fmt="decimal" w:start="5"/>' }),
        ),
        group(
          'Japanese numerals, continued',
          item('I am page 六 (6): Japanese counting numerals that continue from page 5.'),
        ),
      ],
      sectionProperties: sectionProperties({ references: '', pageNumbers: '<w:pgNumType w:fmt="japaneseCounting"/>' }),
    },
    {
      rowId: '8.09',
      slug: 'page-count-fields',
      title: 'PAGE, NUMPAGES and SECTIONPAGES fields test',
      pages: 3,
      parts: {
        'word/header1.xml': headerPart(
          brandParagraph('Test Document', 11) +
            `<w:p><w:pPr><w:pStyle w:val="Header"/><w:spacing w:before="80"/><w:jc w:val="right"/></w:pPr>${text('This section has ', GRAY_SMALL)}${field('SECTIONPAGES', '2', GRAY_SMALL)}${text(' page(s).', GRAY_SMALL)}</w:p>`,
        ),
        'word/footer1.xml': footerPart(
          footerParagraph(
            'center',
            `${text('Page ')}<w:fldSimple w:instr=" PAGE \\* MERGEFORMAT "><w:r><w:rPr>${FOOTER_TEXT}</w:rPr><w:t>1</w:t></w:r></w:fldSimple>${text(' of ')}${field('NUMPAGES', '3', FOOTER_TEXT)}`,
          ),
        ),
      },
      groups: [
        group('Section 1, first page', fieldsLine(1, 2), pageBreak()),
        group('Section 1, second page', fieldsLine(2, 2), sectionBreak()),
        group('Section 2', fieldsLine(3, 1)),
      ],
    },
  ],
  rowsWithoutDocuments: {},
};
