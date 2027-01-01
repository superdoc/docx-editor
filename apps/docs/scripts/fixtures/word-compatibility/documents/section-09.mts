import {
  block,
  escapeXml,
  group,
  item,
  ITALIC,
  pageBreak,
  plain,
  rawRun,
  replaceOnce,
  run,
  SUP,
  type Paragraph,
  type SectionDocuments,
} from './helpers.mts';
import {
  BODY_IMAGE_RELATIONSHIP,
  field,
  inlineLogo,
  RELATIONSHIP_TYPE,
  sectionBreak,
  sectionProperties,
  XML_DECLARATION,
} from './section-07.mts';

const NOTES_NAMESPACES =
  'xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:w14="http://schemas.microsoft.com/office/word/2010/wordml" mc:Ignorable="w14"';
const NOTE_SPACING = '<w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr>';
const STANDARD_SEPARATOR = `<w:p>${NOTE_SPACING}<w:r><w:separator/></w:r></w:p>`;

type NoteKind = 'footnote' | 'endnote';
const noteStyle = (kind: NoteKind) => (kind === 'footnote' ? 'Footnote' : 'Endnote');

function notesPart(kind: NoteKind, notes: string, separator = STANDARD_SEPARATOR): string {
  return `${XML_DECLARATION}<w:${kind}s ${NOTES_NAMESPACES}><w:${kind} w:type="separator" w:id="-1">${separator}</w:${kind}><w:${kind} w:type="continuationSeparator" w:id="0"><w:p>${NOTE_SPACING}<w:r><w:continuationSeparator/></w:r></w:p></w:${kind}>${notes}</w:${kind}s>`;
}

const referenceStyle = (kind: NoteKind) => `<w:rPr><w:rStyle w:val="${noteStyle(kind)}Reference"/></w:rPr>`;

const note = (kind: NoteKind, id: number, text: string, customMark?: string) =>
  `<w:${kind} w:id="${id}"><w:p><w:pPr><w:pStyle w:val="${noteStyle(kind)}Text"/></w:pPr><w:r>${referenceStyle(kind)}${
    customMark ? `<w:t>${customMark}</w:t>` : `<w:${kind}Ref/>`
  }</w:r><w:r><w:t xml:space="preserve"> ${escapeXml(text)}</w:t></w:r></w:p></w:${kind}>`;

const noteReference = (kind: NoteKind, id: number, customMark?: string) =>
  `<w:r>${referenceStyle(kind)}<w:${kind}Reference${customMark ? ' w:customMarkFollows="1"' : ''} w:id="${id}"/>${
    customMark ? `<w:t>${customMark}</w:t>` : ''
  }</w:r>`;

const r = (text: string, rPr = '') =>
  `<w:r>${rPr ? `<w:rPr>${rPr}</w:rPr>` : ''}<w:t xml:space="preserve">${escapeXml(text)}</w:t></w:r>`;
const bookmark = (id: number, name: string, inner = '') =>
  `<w:bookmarkStart w:id="${id}" w:name="${name}"/>${inner}<w:bookmarkEnd w:id="${id}"/>`;
const hiddenField = (instruction: string) =>
  ['begin', 'instr', 'end']
    .map((part) =>
      part === 'instr'
        ? `<w:r><w:rPr><w:vanish/></w:rPr><w:instrText xml:space="preserve"> ${escapeXml(instruction)} </w:instrText></w:r>`
        : `<w:r><w:rPr><w:vanish/></w:rPr><w:fldChar w:fldCharType="${part}"/></w:r>`,
    )
    .join('');
const fieldStart = (instruction: string) =>
  `<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> ${escapeXml(instruction)} </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r>`;
const FIELD_END = '<w:r><w:fldChar w:fldCharType="end"/></w:r>';

const paragraph = (pPr: string, content: string): Paragraph =>
  block(`<w:p>${pPr ? `<w:pPr>${pPr}</w:pPr>` : ''}${content}</w:p>`);
const heading = (level: 2 | 3, content: string, numbering = '') =>
  paragraph(`<w:pStyle w:val="Heading${level}"/>${numbering}`, content);
const caption = (content: string) => paragraph('<w:pStyle w:val="Caption"/>', content);
const figure = (docPrId: number, scale = 1) => paragraph('<w:keepNext/>', inlineLogo(docPrId, 'rId100', scale));
const seq = (label: string, number: string, switches = '\\* ARABIC') => field(`SEQ ${label} ${switches}`, number);

const LEADER_TAB = '<w:tabs><w:tab w:val="right" w:leader="dot" w:pos="9350"/></w:tabs>';
function listEntry(style: string, content: string, page: string, anchor?: string, prefix = '', suffix = ''): string {
  const body = `${content}<w:r><w:tab/></w:r>${anchor ? field(`PAGEREF ${anchor} \\h`, page) : r(page)}`;
  const linked = anchor ? `<w:hyperlink w:anchor="${anchor}" w:history="1">${body}</w:hyperlink>` : body;
  return `<w:p><w:pPr><w:pStyle w:val="${style}"/>${LEADER_TAB}</w:pPr>${prefix}${linked}${suffix}</w:p>`;
}

const style = (id: string, name: string, pPr: string, rPr = '', uiPriority = 99) =>
  `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:uiPriority w:val="${uiPriority}"/><w:unhideWhenUsed/><w:pPr>${pPr}</w:pPr>${rPr ? `<w:rPr>${rPr}</w:rPr>` : ''}</w:style>`;
const characterStyle = (id: string, name: string, rPr: string) =>
  `<w:style w:type="character" w:styleId="${id}"><w:name w:val="${name}"/><w:uiPriority w:val="99"/><w:unhideWhenUsed/><w:rPr>${rPr}</w:rPr></w:style>`;
const STYLES = {
  heading2: style(
    'Heading2',
    'heading 2',
    '<w:keepNext/><w:keepLines/><w:spacing w:before="240" w:after="80"/><w:outlineLvl w:val="1"/>',
    '<w:b/><w:bCs/><w:color w:val="1355FF"/><w:sz w:val="22"/><w:szCs w:val="22"/>',
    9,
  ),
  heading3: style(
    'Heading3',
    'heading 3',
    '<w:keepNext/><w:keepLines/><w:spacing w:before="160" w:after="60"/><w:outlineLvl w:val="2"/>',
    '<w:b/><w:bCs/><w:i/><w:iCs/><w:color w:val="374151"/><w:sz w:val="22"/><w:szCs w:val="22"/>',
    9,
  ),
  caption: style(
    'Caption',
    'caption',
    '<w:spacing w:after="200" w:line="240" w:lineRule="auto"/>',
    '<w:i/><w:iCs/><w:color w:val="0E2841"/><w:sz w:val="18"/><w:szCs w:val="18"/>',
    35,
  ),
  toc2: style('TOC2', 'toc 2', '<w:spacing w:after="100"/><w:ind w:left="240"/>', '', 39),
  toc3: style('TOC3', 'toc 3', '<w:spacing w:after="100"/><w:ind w:left="480"/>', '', 39),
  tableOfFigures: style('TableofFigures', 'table of figures', '<w:spacing w:after="0"/>'),
  index1: style(
    'Index1',
    'index 1',
    '<w:spacing w:after="0" w:line="240" w:lineRule="auto"/><w:ind w:left="240" w:hanging="240"/>',
  ),
  index2: style(
    'Index2',
    'index 2',
    '<w:spacing w:after="0" w:line="240" w:lineRule="auto"/><w:ind w:left="480" w:hanging="240"/>',
  ),
  authorities: style(
    'TableofAuthorities',
    'table of authorities',
    '<w:spacing w:after="0"/><w:ind w:left="240" w:hanging="240"/>',
  ),
  authoritiesHeading: style('TOAHeading', 'toa heading', '<w:spacing w:before="120"/>', '<w:b/><w:bCs/>'),
  bibliography: style('Bibliography', 'Bibliography', '<w:ind w:left="720" w:hanging="720"/>', '', 37),
  endnoteText: style(
    'EndnoteText',
    'endnote text',
    '<w:spacing w:after="40" w:line="240" w:lineRule="auto"/>',
    '<w:sz w:val="18"/><w:szCs w:val="18"/>',
  ),
  endnoteReference: characterStyle('EndnoteReference', 'endnote reference', SUP),
};
const addStyles =
  (...styles: string[]) =>
  (xml: string) =>
    replaceOnce(xml, /<\/w:styles>/u, `${styles.join('')}</w:styles>`);

const singleLevel = (id: number, lvlText: string, start: number, pPr: string, suffix = '') => ({
  abstractNums: `<w:abstractNum w:abstractNumId="${id}"><w:multiLevelType w:val="singleLevel"/><w:lvl w:ilvl="0"><w:start w:val="${start}"/><w:numFmt w:val="decimal"/>${suffix}<w:lvlText w:val="${lvlText}"/><w:lvlJc w:val="left"/><w:pPr>${pPr}</w:pPr></w:lvl></w:abstractNum>`,
  nums: `<w:num w:numId="${id}"><w:abstractNumId w:val="${id}"/></w:num>`,
});
const numbered = (numId: number) => `<w:numPr><w:ilvl w:val="0"/><w:numId w:val="${numId}"/></w:numPr>`;

const HYPERLINK = '<w:rStyle w:val="Hyperlink"/>';
const link = (attributes: string, text: string) =>
  rawRun(`<w:hyperlink ${attributes} w:history="1">${r(text, HYPERLINK)}</w:hyperlink>`);
const externalLink = (rId: string, target: string) =>
  `<Relationship Id="${rId}" Type="${RELATIONSHIP_TYPE}/hyperlink" Target="${target}" TargetMode="External"/>`;

const REF = {
  heading: '_Ref100000001',
  phrase: '_Ref100000002',
  clause: '_Ref100000003',
  note: '_Ref100000004',
  figure: '_Ref100000005',
};

const TOC = {
  introduction: '_Toc100000001',
  background: '_Toc100000002',
  scope: '_Toc100000003',
  limits: '_Toc100000004',
};

const FIGURES = ['_Toc100000011', '_Toc100000012', '_Toc100000013'];
const figureCaption = (index: number, text: string) =>
  caption(bookmark(20 + index, FIGURES[index], `${r('Figure ')}${seq('Figure', String(index + 1))}${r(`: ${text}`)}`));
const figureEntry = (index: number, text: string, page: string) =>
  listEntry('TableofFigures', r(`Figure ${index + 1}: ${text}`), page, FIGURES[index]);

const TABLE_BORDERS =
  '<w:tblBorders><w:top w:val="single" w:sz="4" w:space="0" w:color="9CA3AF"/><w:left w:val="single" w:sz="4" w:space="0" w:color="9CA3AF"/><w:bottom w:val="single" w:sz="4" w:space="0" w:color="9CA3AF"/><w:right w:val="single" w:sz="4" w:space="0" w:color="9CA3AF"/><w:insideH w:val="single" w:sz="4" w:space="0" w:color="9CA3AF"/><w:insideV w:val="single" w:sz="4" w:space="0" w:color="9CA3AF"/></w:tblBorders>';
const cell = (text: string) =>
  `<w:tc><w:tcPr><w:tcW w:w="2880" w:type="dxa"/></w:tcPr><w:p><w:pPr><w:spacing w:after="0"/></w:pPr>${r(text)}</w:p></w:tc>`;
const smallTable = (rows: readonly (readonly [string, string])[]) =>
  block(
    `<w:tbl><w:tblPr><w:tblW w:w="5760" w:type="dxa"/>${TABLE_BORDERS}<w:tblLayout w:type="fixed"/><w:tblLook w:val="0000" w:firstRow="0" w:lastRow="0" w:firstColumn="0" w:lastColumn="0" w:noHBand="0" w:noVBand="0"/></w:tblPr><w:tblGrid><w:gridCol w:w="2880"/><w:gridCol w:w="2880"/></w:tblGrid>${rows
      .map(([left, right]) => `<w:tr>${cell(left)}${cell(right)}</w:tr>`)
      .join('')}</w:tbl>`,
  );

const BIBLIOGRAPHY_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/bibliography';
const SOURCES = `${XML_DECLARATION}<b:Sources xmlns:b="${BIBLIOGRAPHY_NS}" xmlns="${BIBLIOGRAPHY_NS}" SelectedStyle="\\APASixthEditionOfficeOnline.xsl" StyleName="APA" Version="6"><b:Source><b:Tag>Tes25</b:Tag><b:SourceType>Book</b:SourceType><b:Guid>{6F1D2C3B-4A5E-4F60-8A7B-9C0D1E2F3A4B}</b:Guid><b:Author><b:Author><b:NameList><b:Person><b:Last>Test</b:Last><b:First>SuperDoc</b:First></b:Person></b:NameList></b:Author></b:Author><b:Title>Word Compatibility Handbook</b:Title><b:Year>2025</b:Year><b:City>San Francisco</b:City><b:Publisher>SuperDoc</b:Publisher><b:RefOrder>1</b:RefOrder></b:Source><b:Source><b:Tag>Sup25</b:Tag><b:SourceType>InternetSite</b:SourceType><b:Guid>{7A2E3D4C-5B6F-4071-9B8C-0D1E2F3A4B5C}</b:Guid><b:Author><b:Author><b:Corporate>SuperDoc</b:Corporate></b:Author></b:Author><b:Title>Word compatibility</b:Title><b:Year>2025</b:Year><b:URL>https://docs.superdoc.dev/resources/word-compatibility/</b:URL><b:RefOrder>2</b:RefOrder></b:Source></b:Sources>`;
const SOURCE_PROPERTIES = `${XML_DECLARATION}<ds:datastoreItem ds:itemID="{3C9B8A7D-6E5F-4A3B-8C2D-1E0F9A8B7C6D}" xmlns:ds="http://schemas.openxmlformats.org/officeDocument/2006/customXml"><ds:schemaRefs><ds:schemaRef ds:uri="${BIBLIOGRAPHY_NS}"/></ds:schemaRefs></ds:datastoreItem>`;
const citation = (id: number, instruction: string, result: string) =>
  rawRun(
    `<w:sdt><w:sdtPr><w:id w:val="${id}"/><w:citation/></w:sdtPr><w:sdtContent>${field(instruction, result)}</w:sdtContent></w:sdt>`,
  );
const BIBLIOGRAPHY = block(
  `<w:sdt><w:sdtPr><w:id w:val="2001"/><w:docPartObj><w:docPartGallery w:val="Bibliographies"/><w:docPartUnique/></w:docPartObj></w:sdtPr><w:sdtContent><w:sdt><w:sdtPr><w:id w:val="2002"/><w:bibliography/></w:sdtPr><w:sdtContent><w:p><w:pPr><w:pStyle w:val="Bibliography"/></w:pPr>${fieldStart('BIBLIOGRAPHY')}${r('SuperDoc. (2025). ')}${r('Word compatibility', ITALIC)}${r('. Retrieved from https://docs.superdoc.dev/resources/word-compatibility/')}</w:p><w:p><w:pPr><w:pStyle w:val="Bibliography"/></w:pPr>${r('Test, S. (2025). ')}${r('Word Compatibility Handbook', ITALIC)}${r('. San Francisco: SuperDoc.')}</w:p><w:p>${FIELD_END}</w:p></w:sdtContent></w:sdt></w:sdtContent></w:sdt>`,
);

const indexEntry = (level: 1 | 2, content: string, prefix = '', suffix = '') =>
  `<w:p><w:pPr><w:pStyle w:val="Index${level}"/></w:pPr>${prefix}${content}${suffix}</w:p>`;
const INDEX_SECTION = sectionProperties({ type: 'continuous', columns: '<w:cols w:num="2" w:space="720"/>' });

const authority = (content: string, page: string, prefix = '', suffix = '') =>
  `<w:p><w:pPr><w:pStyle w:val="TableofAuthorities"/>${LEADER_TAB}</w:pPr>${prefix}${content}<w:r><w:tab/></w:r>${r(page)}${suffix}</w:p>`;
const authorityHeading = (instruction: string, title: string) =>
  `<w:p><w:pPr><w:pStyle w:val="TOAHeading"/></w:pPr>${fieldStart(instruction)}${r(title)}</w:p>`;
const DOE = 'Doe v. Roe';
const DOE_CITE = ', 123 F.4th 456 (9th Cir. 2025)';
const ROE = 'Roe v. Example Co.';
const ROE_CITE = ', 789 F. Supp. 3d 10 (N.D. Cal. 2025)';
const STATUTE = 'Example Records Act § 12';

export const section: SectionDocuments = {
  documents: [
    {
      rowId: '9.01',
      slug: 'hyperlinks',
      title: 'Hyperlinks test',
      pages: 2,
      relationships:
        externalLink('rId100', 'https://www.superdoc.dev/') +
        externalLink('rId101', 'https://docs.superdoc.dev/') +
        externalLink('rId102', 'mailto:test@example.com'),
      styles: addStyles(STYLES.heading2),
      groups: [
        group(
          'Links',
          item('I am a ', link('r:id="rId100"', 'web link to superdoc.dev'), ' example.'),
          item(
            'I am a ',
            link('r:id="rId101" w:tooltip="Opens the SuperDoc documentation"', 'web link with a ScreenTip'),
            ' example.',
          ),
          item('I am an ', link('r:id="rId102"', 'email link'), ' example.'),
          item('I am a ', link('w:anchor="LinkTarget"', 'link to a bookmark on page 2'), ' example.'),
          item('I am a ', link(`w:anchor="${TOC.introduction}"`, 'link to a heading on page 2'), ' example.'),
          item(
            'I am a ',
            rawRun(
              field(
                'HYPERLINK "https://docs.superdoc.dev/" \\o "A ScreenTip in a field"',
                'HYPERLINK field',
                HYPERLINK,
              ),
            ),
            ' example.',
          ),
          item(
            'I am an ',
            rawRun(field('HYPERLINK \\l "LinkTarget"', 'internal HYPERLINK field', HYPERLINK)),
            ' example.',
          ),
          pageBreak(),
        ),
        group(
          'Link targets',
          heading(2, bookmark(1, TOC.introduction, r('The heading that a link points to'))),
          item('I am ', rawRun(bookmark(2, 'LinkTarget', r('the bookmarked text'))), ' that internal links jump to.'),
        ),
      ],
    },
    {
      rowId: '9.03',
      slug: 'bookmarks',
      title: 'Bookmarks test',
      pages: 2,
      groups: [
        group(
          'Links to the bookmarks',
          item(link('w:anchor="RangeBookmark"', 'Go to the range bookmark')),
          item(link('w:anchor="PointBookmark"', 'Go to the point bookmark')),
          item(link('w:anchor="TwoParagraphs"', 'Go to the bookmark across two paragraphs')),
          item(link('w:anchor="Outer"', 'Go to the outer nested bookmark')),
          item(link('w:anchor="Inner"', 'Go to the inner nested bookmark')),
          item(link('w:anchor="Overlap"', 'Go to the overlapping bookmark')),
          item(link('w:anchor="_HiddenBookmark"', 'Go to the hidden bookmark')),
          pageBreak(),
        ),
        group(
          'Bookmarked text',
          item('I am ', rawRun(bookmark(1, 'RangeBookmark', r('a phrase inside a range bookmark'))), ' example.'),
          item('I hold a point bookmark here', rawRun(bookmark(2, 'PointBookmark')), ', with no text inside it.'),
          item(
            rawRun('<w:bookmarkStart w:id="3" w:name="TwoParagraphs"/>'),
            'I am the first of two paragraphs in one bookmark.',
          ),
          item('I am the second of two paragraphs in one bookmark.', rawRun('<w:bookmarkEnd w:id="3"/>')),
          item(
            'I am ',
            rawRun(
              bookmark(4, 'Outer', `${r('an outer bookmark around ')}${bookmark(5, 'Inner', r('an inner bookmark'))}`),
            ),
            ' example.',
          ),
          item(
            'I am ',
            rawRun(
              `<w:bookmarkStart w:id="6" w:name="Overlap"/>${r('one bookmark that ')}<w:bookmarkStart w:id="7" w:name="OverlapPartner"/>${r('overlaps')}<w:bookmarkEnd w:id="6"/>${r(' another')}<w:bookmarkEnd w:id="7"/>`,
            ),
            ' example.',
          ),
          item(
            'I am ',
            rawRun(bookmark(8, '_HiddenBookmark', r('inside a hidden bookmark'))),
            ', whose name starts with an underscore.',
          ),
        ),
      ],
    },
    {
      rowId: '9.04',
      slug: 'cross-references',
      title: 'Cross-references test',
      pages: 2,
      relationships: BODY_IMAGE_RELATIONSHIP,
      styles: addStyles(STYLES.heading2, STYLES.caption),
      numbering: singleLevel(50, 'Clause %1', 1, '<w:ind w:left="1440" w:hanging="1080"/>'),
      parts: {
        'word/footnotes.xml': notesPart(
          'footnote',
          note('footnote', 1, 'I am the footnote that the note reference points to.'),
        ),
      },
      groups: [
        group(
          'Cross-references',
          item(
            'I am a reference to bookmarked text: “',
            rawRun(field(`REF ${REF.phrase} \\h`, 'the bookmarked phrase')),
            '”.',
          ),
          item('I am a reference to a heading: “', rawRun(field(`REF ${REF.heading} \\h`, 'The target heading')), '”.'),
          item('I am a reference to a numbered item: ', rawRun(field(`REF ${REF.clause} \\r \\h`, 'Clause 2')), '.'),
          item('I am a reference to a footnote: note ', rawRun(field(`NOTEREF ${REF.note} \\h`, '1')), '.'),
          item('I am a reference to a caption: ', rawRun(field(`REF ${REF.figure} \\h`, 'Figure 1')), '.'),
          item('I am a page reference: the phrase is on page ', rawRun(field(`PAGEREF ${REF.phrase} \\h`, '2')), '.'),
          item('I am a relative reference: the phrase is ', rawRun(field(`REF ${REF.phrase} \\p \\h`, 'below')), '.'),
          pageBreak(),
        ),
        group(
          'Targets',
          heading(2, bookmark(1, REF.heading, r('The target heading'))),
          plain([
            'I am ',
            rawRun(bookmark(2, REF.phrase, r('the bookmarked phrase'))),
            ' that the first reference repeats.',
          ]),
          paragraph(numbered(50), r('I am the first numbered clause.')),
          paragraph(numbered(50), bookmark(3, REF.clause, r('I am the second numbered clause.'))),
          plain(['I am a sentence with a footnote.', rawRun(bookmark(4, REF.note, noteReference('footnote', 1)))]),
          figure(101),
          caption(`${bookmark(5, REF.figure, `${r('Figure ')}${seq('Figure', '1')}`)}${r(': The SuperDoc logo')}`),
        ),
      ],
    },
    {
      rowId: '9.05',
      slug: 'table-of-contents',
      title: 'Table of contents test',
      pages: 3,
      styles: addStyles(STYLES.heading2, STYLES.heading3, STYLES.toc2, STYLES.toc3),
      groups: [
        group(
          'Table of contents',
          block(
            `<w:sdt><w:sdtPr><w:id w:val="1001"/><w:docPartObj><w:docPartGallery w:val="Table of Contents"/><w:docPartUnique/></w:docPartObj></w:sdtPr><w:sdtContent>${[
              listEntry('TOC2', r('Introduction'), '2', TOC.introduction, fieldStart('TOC \\o "2-3" \\f \\h \\z \\u')),
              listEntry('TOC3', r('Background'), '2', TOC.background),
              listEntry('TOC2', r('Scope'), '3', TOC.scope),
              listEntry('TOC3', r('Limits'), '3', TOC.limits),
              listEntry('TOC2', r('Glossary, an entry from a TC field'), '3'),
            ].join('')}<w:p>${FIELD_END}</w:p></w:sdtContent></w:sdt>`,
          ),
          item('I am a table of contents built from Heading 2, Heading 3 and a TC field, with dot leaders and links.'),
          pageBreak(),
        ),
        group(
          'Chapter one',
          heading(2, bookmark(1, TOC.introduction, r('Introduction'))),
          item('I am the text under the Introduction heading.'),
          heading(3, bookmark(2, TOC.background, r('Background'))),
          item('I am the text under the Background heading.'),
          pageBreak(),
        ),
        group(
          'Chapter two',
          heading(2, bookmark(3, TOC.scope, r('Scope'))),
          item('I am the text under the Scope heading.'),
          heading(3, bookmark(4, TOC.limits, r('Limits'))),
          item('I am the text under the Limits heading.'),
          item(
            'I hold a hidden TC field that adds a Glossary entry.',
            rawRun(hiddenField('TC "Glossary, an entry from a TC field" \\l 2')),
          ),
        ),
      ],
    },
    {
      rowId: '9.06',
      slug: 'footnotes',
      title: 'Footnotes test',
      pages: 2,
      parts: {
        'word/footnotes.xml': notesPart(
          'footnote',
          [
            note('footnote', 1, 'I am footnote 1.'),
            note('footnote', 2, 'I am footnote 2, after a comma.'),
            note(
              'footnote',
              3,
              'I am footnote 3. I am long enough to wrap onto a second line, so the spacing between lines inside a footnote is easy to compare.',
            ),
            note('footnote', 4, 'I am footnote 4, on page 2.'),
          ].join(''),
        ),
      },
      groups: [
        group(
          'Footnotes',
          item('I am a sentence with a footnote.', rawRun(noteReference('footnote', 1))),
          item(
            'I am a sentence with two footnotes,',
            rawRun(noteReference('footnote', 2)),
            ' one after a comma and one at the end.',
            rawRun(noteReference('footnote', 3)),
          ),
          pageBreak(),
        ),
        group(
          'Footnotes on the next page',
          item('I am on page 2, and my footnote number continues.', rawRun(noteReference('footnote', 4))),
        ),
      ],
    },
    {
      rowId: '9.07',
      slug: 'endnotes',
      title: 'Endnotes test',
      pages: 2,
      styles: addStyles(STYLES.endnoteText, STYLES.endnoteReference),
      parts: {
        'word/endnotes.xml': notesPart(
          'endnote',
          [
            note('endnote', 1, 'I am endnote 1.'),
            note(
              'endnote',
              2,
              'I am endnote 2. I am long enough to wrap onto a second line at the end of the document.',
            ),
            note('endnote', 3, 'I am endnote 3, from page 2.'),
          ].join(''),
        ),
      },
      groups: [
        group(
          'Endnote references',
          item('I am a sentence with an endnote.', rawRun(noteReference('endnote', 1))),
          item('I am another sentence with an endnote.', rawRun(noteReference('endnote', 2))),
          pageBreak(),
        ),
        group(
          'The end of the document',
          item(
            'I am on page 2. My endnote and the two before it are listed below me.',
            rawRun(noteReference('endnote', 3)),
          ),
        ),
      ],
    },
    {
      rowId: '9.08',
      slug: 'note-options',
      title: 'Note options test',
      pages: 4,
      styles: addStyles(STYLES.endnoteText, STYLES.endnoteReference),
      settings: (xml) =>
        replaceOnce(xml, /<w:endnotePr>/u, '<w:endnotePr><w:pos w:val="sectEnd"/><w:numFmt w:val="upperLetter"/>'),
      parts: {
        'word/footnotes.xml': notesPart(
          'footnote',
          [
            note('footnote', 1, 'I am the first footnote on page 1.'),
            note('footnote', 2, 'I am the second footnote on page 1.'),
            note('footnote', 3, 'I am the third footnote on page 1.'),
            note('footnote', 4, 'I am the first footnote on page 2; my mark starts over.'),
            note('footnote', 5, 'I am the second footnote on page 2.'),
            note('footnote', 6, 'I am a footnote in section 2, numbered from V.'),
            note('footnote', 7, 'I am the next footnote in section 2.'),
            note('footnote', 8, 'I am a footnote with a custom mark.', '§'),
          ].join(''),
          '<w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="1355FF"/></w:pBdr><w:spacing w:after="60" w:line="240" w:lineRule="auto"/></w:pPr><w:r><w:rPr><w:color w:val="1355FF"/><w:sz w:val="16"/><w:szCs w:val="16"/></w:rPr><w:t>Notes (a custom separator)</w:t></w:r></w:p>',
        ),
        'word/endnotes.xml': notesPart(
          'endnote',
          [
            note('endnote', 1, 'I am endnote A, placed at the end of section 2.'),
            note('endnote', 2, 'I am endnote B, placed at the end of section 3.'),
          ].join(''),
        ),
      },
      groups: [
        group(
          'Symbols that restart on every page',
          item('I am a footnote marked with an asterisk.', rawRun(noteReference('footnote', 1))),
          item('I am a footnote marked with a dagger.', rawRun(noteReference('footnote', 2))),
          item('I am a footnote marked with a double dagger.', rawRun(noteReference('footnote', 3))),
          pageBreak(),
        ),
        group(
          'The next page restarts the symbols',
          item('I am on page 2, so my footnote is an asterisk again.', rawRun(noteReference('footnote', 4))),
          item('I am a footnote marked with a dagger.', rawRun(noteReference('footnote', 5))),
          sectionBreak({
            notes: '<w:footnotePr><w:numFmt w:val="chicago"/><w:numRestart w:val="eachPage"/></w:footnotePr>',
          }),
        ),
        group(
          'Roman numerals from V, below the text',
          item('I am a footnote numbered V.', rawRun(noteReference('footnote', 6))),
          item('I am a footnote numbered VI.', rawRun(noteReference('footnote', 7))),
          item('I am a footnote with a custom § mark.', rawRun(noteReference('footnote', 8, '§'))),
          item('I am an endnote lettered A, listed at the end of this section.', rawRun(noteReference('endnote', 1))),
          sectionBreak({
            notes:
              '<w:footnotePr><w:pos w:val="beneathText"/><w:numFmt w:val="upperRoman"/><w:numStart w:val="5"/><w:numRestart w:val="eachSect"/></w:footnotePr><w:endnotePr><w:numFmt w:val="upperLetter"/></w:endnotePr>',
          }),
        ),
        group(
          'Section 3',
          item('I am an endnote lettered B, listed at the end of this section.', rawRun(noteReference('endnote', 2))),
        ),
      ],
      sectionProperties: sectionProperties({ notes: '<w:endnotePr><w:numFmt w:val="upperLetter"/></w:endnotePr>' }),
    },
    {
      rowId: '9.09',
      slug: 'captions',
      title: 'Captions test',
      pages: 2,
      relationships: BODY_IMAGE_RELATIONSHIP,
      styles: addStyles(STYLES.heading2, STYLES.caption),
      numbering: singleLevel(60, 'Chapter %1', 3, '<w:ind w:left="0" w:firstLine="0"/>', '<w:suff w:val="space"/>'),
      settings: (xml) =>
        replaceOnce(
          xml,
          /(<w:decimalSymbol )/u,
          '<w:captions><w:caption w:name="Exhibit" w:pos="below" w:numFmt="upperLetter"/></w:captions>$1',
        ),
      groups: [
        group(
          'Figure, table, equation and custom labels',
          figure(101),
          caption(`${r('Figure ')}${seq('Figure', '1')}${r(': The SuperDoc logo')}`),
          caption(`${r('Table ')}${seq('Table', '1')}${r(': A caption above a table')}`),
          smallTable([
            ['Row 1, cell 1', 'Row 1, cell 2'],
            ['Row 2, cell 1', 'Row 2, cell 2'],
          ]),
          paragraph(
            '<w:spacing w:before="200"/><w:jc w:val="center"/>',
            `${r('a')}${r('2', SUP)}${r(' + b')}${r('2', SUP)}${r(' = c')}${r('2', SUP)}`,
          ),
          caption(`${r('Equation ')}${seq('Equation', '1')}${r(': The Pythagorean theorem')}`),
          plain(['I am an exhibit, with a custom caption label below me.']),
          caption(
            `${r('Exhibit ')}${seq('Exhibit', 'A', '\\* ALPHABETIC')}${r(': A custom label numbered with letters')}`,
          ),
          figure(102, 0.75),
          caption(`${r('Figure ')}${seq('Figure', '2')}${r(': A second figure continues the sequence')}`),
          pageBreak(),
        ),
        group(
          'Chapter numbers',
          heading(2, r('Results'), numbered(60)),
          figure(103),
          caption(
            `${r('Figure ')}${field('STYLEREF 2 \\s', '3')}${r('-')}${seq('Figure', '1', '\\* ARABIC \\s 2')}${r(': A figure numbered within chapter 3')}`,
          ),
          caption(
            `${r('Table ')}${field('STYLEREF 2 \\s', '3')}${r('-')}${seq('Table', '1', '\\* ARABIC \\s 2')}${r(': A table numbered within chapter 3')}`,
          ),
          smallTable([['Chapter', '3']]),
        ),
      ],
    },
    {
      rowId: '9.10',
      slug: 'table-of-figures',
      title: 'Table of figures test',
      pages: 3,
      relationships: BODY_IMAGE_RELATIONSHIP,
      styles: addStyles(STYLES.caption, STYLES.tableOfFigures),
      groups: [
        group(
          'Table of figures',
          block(
            [
              listEntry(
                'TableofFigures',
                r('Figure 1: The SuperDoc logo'),
                '2',
                FIGURES[0],
                fieldStart('TOC \\h \\z \\c "Figure"'),
              ),
              figureEntry(1, 'The logo at half size', '2'),
              figureEntry(2, 'The logo at one and a half times its size', '3'),
              `<w:p>${FIELD_END}</w:p>`,
            ].join(''),
          ),
          item('I am a table of figures built from Figure captions. The table caption on page 3 is left out.'),
          pageBreak(),
        ),
        group(
          'Figures on page 2',
          figure(101),
          figureCaption(0, 'The SuperDoc logo'),
          figure(102, 0.5),
          figureCaption(1, 'The logo at half size'),
          pageBreak(),
        ),
        group(
          'Figures on page 3',
          figure(103, 1.5),
          figureCaption(2, 'The logo at one and a half times its size'),
          caption(`${r('Table ')}${seq('Table', '1')}${r(': A table caption, not listed')}`),
          smallTable([['Cell 1', 'Cell 2']]),
        ),
      ],
    },
    {
      rowId: '9.11',
      slug: 'citations-bibliography',
      title: 'Citations and bibliography test',
      styles: addStyles(STYLES.bibliography),
      parts: {
        'customXml/item1.xml': SOURCES,
        'customXml/itemProps1.xml': SOURCE_PROPERTIES,
        'customXml/_rels/item1.xml.rels': `${XML_DECLARATION}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${RELATIONSHIP_TYPE}/customXmlProps" Target="itemProps1.xml"/></Relationships>`,
      },
      relationships: `<Relationship Id="rId100" Type="${RELATIONSHIP_TYPE}/customXml" Target="../customXml/item1.xml"/>`,
      contentTypes:
        '<Override PartName="/customXml/itemProps1.xml" ContentType="application/vnd.openxmlformats-officedocument.customXmlProperties+xml"/>',
      groups: [
        group(
          'Citations',
          item('I am a sentence that cites a book ', citation(1001, 'CITATION Tes25 \\l 1033', '(Test, 2025)'), '.'),
          item(
            'I am a sentence that cites a web page ',
            citation(1002, 'CITATION Sup25 \\l 1033', '(SuperDoc, 2025)'),
            '.',
          ),
          item(
            'I am a citation with a page number ',
            citation(1003, 'CITATION Tes25 \\p 12 \\l 1033', '(Test, 2025, p. 12)'),
            '.',
          ),
        ),
        group('Bibliography', BIBLIOGRAPHY),
      ],
    },
    {
      rowId: '9.12',
      slug: 'index',
      title: 'Index test',
      pages: 2,
      styles: addStyles(STYLES.index1, STYLES.index2),
      groups: [
        group(
          'Indexed text on page 1',
          item('I am a sentence about alignment.', rawRun(hiddenField('XE "Alignment"'))),
          item('I am a sentence about equal-width columns.', rawRun(hiddenField('XE "Columns:equal width"'))),
          item('I am a sentence about footnotes.', rawRun(hiddenField('XE "Footnotes"'))),
          item('I am a sentence about margins.', rawRun(hiddenField('XE "Margins" \\t "See Page setup"'))),
          pageBreak(),
        ),
        group(
          'Indexed text on page 2',
          item('I am a sentence about balanced columns.', rawRun(hiddenField('XE "Columns:balanced"'))),
          item('I am another sentence about footnotes.', rawRun(hiddenField('XE "Footnotes"'))),
          item('I am a sentence about page setup.', rawRun(hiddenField('XE "Page setup"'))),
          item('I am a sentence about bookmarks.', rawRun(hiddenField('XE "Bookmarks"'))),
        ),
        group(
          'Index',
          sectionBreak(),
          block(
            [
              indexEntry(1, r('Alignment, 1'), fieldStart('INDEX \\c "2" \\z "1033"')),
              indexEntry(1, r('Bookmarks, 2')),
              indexEntry(1, r('Columns')),
              indexEntry(2, r('balanced, 2')),
              indexEntry(2, r('equal width, 1')),
              indexEntry(1, r('Footnotes, 1, 2')),
              indexEntry(1, `${r('Margins. ')}${r('See', ITALIC)}${r(' Page setup')}`),
              `<w:p><w:pPr><w:pStyle w:val="Index1"/>${INDEX_SECTION}</w:pPr>${r('Page setup, 2')}${FIELD_END}</w:p>`,
            ].join(''),
          ),
          plain(['I am one column again, after the index.']),
        ),
      ],
      sectionProperties: sectionProperties({ type: 'continuous' }),
    },
    {
      rowId: '9.13',
      slug: 'table-of-authorities',
      title: 'Table of authorities test',
      pages: 3,
      styles: addStyles(STYLES.authorities, STYLES.authoritiesHeading),
      groups: [
        group(
          'Table of authorities',
          block(
            [
              authorityHeading('TOA \\h \\c "1" \\p', 'Cases'),
              authority(r(DOE, ITALIC) + r(DOE_CITE), '2, 3'),
              authority(r(ROE, ITALIC) + r(ROE_CITE), '3', '', FIELD_END),
              authorityHeading('TOA \\h \\c "2" \\p', 'Statutes'),
              authority(r(STATUTE), '2', '', FIELD_END),
            ].join(''),
          ),
          pageBreak(),
        ),
        group(
          'Argument',
          item(
            'I am a sentence that cites ',
            run(ITALIC, DOE),
            DOE_CITE,
            '.',
            rawRun(hiddenField(`TA \\l "${DOE}${DOE_CITE}" \\s "${DOE}" \\c 1`)),
          ),
          item(
            'I am a sentence that cites the ',
            STATUTE,
            '.',
            rawRun(hiddenField(`TA \\l "${STATUTE}" \\s "Records Act" \\c 2`)),
          ),
          pageBreak(),
        ),
        group(
          'Further argument',
          item('I am a sentence that cites ', run(ITALIC, DOE), ' again.', rawRun(hiddenField(`TA \\s "${DOE}"`))),
          item(
            'I am a sentence that cites ',
            run(ITALIC, ROE),
            ROE_CITE,
            '.',
            rawRun(hiddenField(`TA \\l "${ROE}${ROE_CITE}" \\s "${ROE}" \\c 1`)),
          ),
        ),
      ],
    },
  ],
  rowsWithoutDocuments: {
    '9.14':
      'The navigation pane is part of Word’s window. A file stores the headings it lists, not the pane, so there is nothing to compare.',
    '9.15': 'Go To is a command that moves the cursor. A file keeps no trace of it, so there is nothing to compare.',
  },
};
