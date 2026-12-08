import { readFileSync } from 'node:fs';
import {
  block,
  BOLD,
  escapeXml,
  group,
  item,
  ITALIC,
  plain,
  rawRun,
  replaceOnce,
  size,
  type Paragraph,
  type Run,
  type SectionDocuments,
} from './helpers.mts';

const TEMPLATE_FOOTNOTES = readFileSync(new URL('../template/word/footnotes.xml', import.meta.url), 'utf8');
const XML_DECLARATION = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const W15 = 'xmlns:w15="http://schemas.microsoft.com/office/word/2012/wordml"';
const PLACEHOLDER = '<w:rStyle w:val="PlaceholderText"/>';
const PLACEHOLDER_TEXT = 'Click or tap here to enter text.';
const MS_GOTHIC = '<w:rFonts w:ascii="MS Gothic" w:eastAsia="MS Gothic" w:hAnsi="MS Gothic" w:hint="eastAsia"/>';
const HYPERLINK = '<w:rStyle w:val="Hyperlink"/>';
const HIDDEN = '<w:vanish/>';
const CELL_SPACING = '<w:spacing w:before="40" w:after="40"/>';
const DOT_LEADER_TAB = '<w:tabs><w:tab w:val="right" w:leader="dot" w:pos="9350"/></w:tabs><w:spacing w:after="60"/>';

const PLACEHOLDER_STYLE =
  '<w:style w:type="character" w:styleId="PlaceholderText"><w:name w:val="Placeholder Text"/><w:basedOn w:val="DefaultParagraphFont"/><w:uiPriority w:val="99"/><w:semiHidden/><w:rPr><w:color w:val="666666"/></w:rPr></w:style>';
const addStyles = (styles: string) => (xml: string) => replaceOnce(xml, /<\/w:styles>/u, `${styles}</w:styles>`);

const textRun = (text: string, rPr = ''): string =>
  `<w:r>${rPr ? `<w:rPr>${rPr}</w:rPr>` : ''}<w:t xml:space="preserve">${escapeXml(text)}</w:t></w:r>`;
const paragraph = (content: string, pPr = ''): string => `<w:p>${pPr ? `<w:pPr>${pPr}</w:pPr>` : ''}${content}</w:p>`;

type FieldOptions = { lock?: boolean; rPr?: string; ffData?: string };

function fieldXml(instruction: string, result: string | null, options: FieldOptions = {}): string {
  const properties = options.rPr ? `<w:rPr>${options.rPr}</w:rPr>` : '';
  const lock = options.lock ? ' w:fldLock="1"' : '';
  const begin = options.ffData
    ? `<w:fldChar w:fldCharType="begin"${lock}><w:ffData>${options.ffData}</w:ffData></w:fldChar>`
    : `<w:fldChar w:fldCharType="begin"${lock}/>`;
  const separate = result === null ? '' : `<w:r>${properties}<w:fldChar w:fldCharType="separate"/></w:r>${result}`;
  return (
    `<w:r>${properties}${begin}</w:r>` +
    `<w:r>${properties}<w:instrText xml:space="preserve"> ${escapeXml(instruction)} </w:instrText></w:r>` +
    `${separate}<w:r>${properties}<w:fldChar w:fldCharType="end"/></w:r>`
  );
}

const field = (instruction: string, result: string, options: FieldOptions = {}): Run =>
  rawRun(fieldXml(instruction, textRun(result, options.rPr), options));
const hiddenField = (instruction: string): Run => rawRun(fieldXml(instruction, null, { rPr: HIDDEN }));
const simpleField = (instruction: string, result: string, attributes = ''): Run =>
  rawRun(`<w:fldSimple w:instr=" ${escapeXml(instruction)} "${attributes}>${textRun(result)}</w:fldSimple>`);

function nestedField(before: string, inner: string, after: string, result: string): Run {
  return rawRun(
    '<w:r><w:fldChar w:fldCharType="begin"/></w:r>' +
      `<w:r><w:instrText xml:space="preserve"> ${escapeXml(before)}</w:instrText></w:r>` +
      inner +
      `<w:r><w:instrText xml:space="preserve">${escapeXml(after)} </w:instrText></w:r>` +
      `<w:r><w:fldChar w:fldCharType="separate"/></w:r>${textRun(result)}<w:r><w:fldChar w:fldCharType="end"/></w:r>`,
  );
}

function fieldParagraphs(instruction: string, lines: readonly string[], pPr: string): Paragraph[] {
  const begin =
    '<w:r><w:fldChar w:fldCharType="begin"/></w:r>' +
    `<w:r><w:instrText xml:space="preserve"> ${escapeXml(instruction)} </w:instrText></w:r>` +
    '<w:r><w:fldChar w:fldCharType="separate"/></w:r>';
  return lines.map((line, index) =>
    block(
      paragraph(
        `${index === 0 ? begin : ''}${line}${index === lines.length - 1 ? '<w:r><w:fldChar w:fldCharType="end"/></w:r>' : ''}`,
        pPr,
      ),
    ),
  );
}

const leaderLine = (text: string, page: string): string => `${textRun(text)}<w:r><w:tab/></w:r>${textRun(page)}`;

type Sdt = {
  id: number;
  alias?: string;
  tag?: string;
  lock?: string;
  temporary?: boolean;
  placeholder?: boolean;
  binding?: string;
  type?: string;
};

const sdtProperties = (sdt: Sdt): string =>
  '<w:sdtPr>' +
  (sdt.alias ? `<w:alias w:val="${escapeXml(sdt.alias)}"/>` : '') +
  (sdt.tag ? `<w:tag w:val="${sdt.tag}"/>` : '') +
  `<w:id w:val="${sdt.id}"/>` +
  (sdt.lock ? `<w:lock w:val="${sdt.lock}"/>` : '') +
  (sdt.temporary ? '<w:temporary/>' : '') +
  (sdt.placeholder ? '<w:showingPlcHdr/>' : '') +
  (sdt.binding ?? '') +
  (sdt.type ?? '') +
  '</w:sdtPr>';

const sdtXml = (sdt: Sdt, content: string): string =>
  `<w:sdt>${sdtProperties(sdt)}<w:sdtContent>${content}</w:sdtContent></w:sdt>`;
const control = (sdt: Sdt, content: string): Run => rawRun(sdtXml(sdt, content));
const textControl = (sdt: Sdt, text: string, rPr = ''): Run => control(sdt, textRun(text, rPr));
const blockControl = (sdt: Sdt, content: string): Paragraph => block(sdtXml(sdt, content));

const TEXT = '<w:text/>';
const RICH_TEXT = '<w:richText/>';
const checkbox = (checked: boolean, checkedState = '2612', uncheckedState = '2610', fontName = 'MS Gothic') =>
  `<w14:checkbox><w14:checked w14:val="${checked ? 1 : 0}"/><w14:checkedState w14:val="${checkedState}" w14:font="${fontName}"/><w14:uncheckedState w14:val="${uncheckedState}" w14:font="${fontName}"/></w14:checkbox>`;
const choices = (kind: 'dropDownList' | 'comboBox', items: readonly (readonly [string, string])[], lastValue = '') =>
  `<w:${kind}${lastValue ? ` w:lastValue="${escapeXml(lastValue)}"` : ''}>${items
    .map(([text, value]) => `<w:listItem w:displayText="${escapeXml(text)}" w:value="${escapeXml(value)}"/>`)
    .join('')}</w:${kind}>`;
const dateType = (
  format: string,
  options: { lid?: string; fullDate?: string; calendar?: string; store?: string } = {},
) =>
  `<w:date${options.fullDate === '' ? '' : ` w:fullDate="${options.fullDate ?? '2025-01-15T00:00:00Z'}"`}><w:dateFormat w:val="${escapeXml(format)}"/><w:lid w:val="${options.lid ?? 'en-US'}"/><w:storeMappedDataAs w:val="${options.store ?? 'dateTime'}"/><w:calendar w:val="${options.calendar ?? 'gregorian'}"/></w:date>`;
const checkboxControl = (id: number, checked: boolean, rPr = '', extra: Partial<Sdt> = {}): Run =>
  textControl({ id, type: checkbox(checked), ...extra }, checked ? '☒' : '☐', MS_GOTHIC + rPr);

const BORDER = 'w:val="single" w:sz="4" w:space="0" w:color="A6A6A6"';
const TABLE_BORDERS = `<w:tblBorders>${['top', 'left', 'bottom', 'right', 'insideH', 'insideV']
  .map((side) => `<w:${side} ${BORDER}/>`)
  .join('')}</w:tblBorders>`;
const table = (widths: readonly number[], rows: string): string =>
  `<w:tbl><w:tblPr><w:tblW w:w="${widths.reduce((sum, width) => sum + width, 0)}" w:type="dxa"/>${TABLE_BORDERS}<w:tblLayout w:type="fixed"/><w:tblLook w:val="04A0" w:firstRow="1" w:lastRow="0" w:firstColumn="1" w:lastColumn="0" w:noHBand="0" w:noVBand="1"/></w:tblPr><w:tblGrid>${widths
    .map((width) => `<w:gridCol w:w="${width}"/>`)
    .join('')}</w:tblGrid>${rows}</w:tbl>`;
const cell = (width: number, content: string): string =>
  `<w:tc><w:tcPr><w:tcW w:w="${width}" w:type="dxa"/></w:tcPr>${paragraph(content, CELL_SPACING)}</w:tc>`;
const tableRow = (...cells: string[]): string => `<w:tr>${cells.join('')}</w:tr>`;
const twoColumns = (left: string, right: string): string => tableRow(cell(3120, left), cell(6240, right));

const ffText = (name: string, textInput: string) =>
  `<w:name w:val="${name}"/><w:enabled/><w:calcOnExit w:val="0"/><w:textInput>${textInput}</w:textInput>`;
const bookmarked = (id: number, name: string, content: string): Run =>
  rawRun(`<w:bookmarkStart w:id="${id}" w:name="${name}"/>${content}<w:bookmarkEnd w:id="${id}"/>`);
const storedBookmark = (id: number, name: string, value: string): string =>
  `<w:bookmarkStart w:id="${id}" w:name="${name}"/>${textRun(value)}<w:bookmarkEnd w:id="${id}"/>`;
const formText = (id: number, name: string, value: string, textInput = ''): Run =>
  bookmarked(id, name, fieldXml('FORMTEXT', textRun(value), { ffData: ffText(name, textInput) }));
const formCheckbox = (id: number, name: string, checked: boolean, boxSize = '<w:sizeAuto/>'): Run =>
  bookmarked(
    id,
    name,
    fieldXml('FORMCHECKBOX', '', {
      ffData: `<w:name w:val="${name}"/><w:enabled/><w:calcOnExit w:val="0"/><w:checkBox>${boxSize}<w:default w:val="0"/>${checked ? '<w:checked/>' : ''}</w:checkBox>`,
    }),
  );
const formDropdown = (id: number, name: string, entries: readonly string[], selected: number): Run =>
  bookmarked(
    id,
    name,
    fieldXml('FORMDROPDOWN', '', {
      ffData: `<w:name w:val="${name}"/><w:enabled/><w:calcOnExit w:val="0"/><w:ddList>${selected ? `<w:result w:val="${selected}"/>` : ''}${entries
        .map((entry) => `<w:listEntry w:val="${escapeXml(entry)}"/>`)
        .join('')}</w:ddList>`,
    }),
  );

const PROPERTY_DATE = '2025-01-15T12:00:00Z';
const coreProperties = (title: string) =>
  `${XML_DECLARATION}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>SuperDoc - ${escapeXml(title)}</dc:title><dc:subject></dc:subject><dc:creator>SuperDoc Test User</dc:creator><cp:keywords></cp:keywords><dc:description>Created by SuperDoc - https://www.superdoc.dev</dc:description><cp:lastModifiedBy>SuperDoc Test User</cp:lastModifiedBy><cp:revision>1</cp:revision><cp:lastPrinted>${PROPERTY_DATE}</cp:lastPrinted><dcterms:created xsi:type="dcterms:W3CDTF">${PROPERTY_DATE}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${PROPERTY_DATE}</dcterms:modified><cp:category></cp:category></cp:coreProperties>`;
const CUSTOM_PROPERTIES = `${XML_DECLARATION}<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/custom-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes"><property fmtid="{D5CDD505-2E9C-101B-9397-08002B2CF9AE}" pid="2" name="Project"><vt:lpwstr>Word compatibility</vt:lpwstr></property></Properties>`;
const PACKAGE_RELATIONSHIPS = `${XML_DECLARATION}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId4" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/custom-properties" Target="docProps/custom.xml"/></Relationships>`;

const STORE_ITEM_ID = '{6C3A1F2E-8B4D-4E5F-9A1B-2C3D4E5F6A7B}';
const DATA_NAMESPACE = 'urn:superdoc:word-compatibility';
const CUSTOM_XML_ITEM = `${XML_DECLARATION}<contract xmlns="${DATA_NAMESPACE}"><client>SuperDoc Test</client><effectiveDate>2025-01-15</effectiveDate><status>Draft</status><approved>true</approved><amount>1,250.00</amount><notes>the value stored in the custom XML part</notes></contract>`;
const CUSTOM_XML_PROPERTIES = `${XML_DECLARATION}<ds:datastoreItem ds:itemID="${STORE_ITEM_ID}" xmlns:ds="http://schemas.openxmlformats.org/officeDocument/2006/customXml"><ds:schemaRefs><ds:schemaRef ds:uri="${DATA_NAMESPACE}"/></ds:schemaRefs></ds:datastoreItem>`;
const CUSTOM_XML_RELATIONSHIPS = `${XML_DECLARATION}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/customXmlProps" Target="itemProps1.xml"/></Relationships>`;
const binding = (element: string) =>
  `<w:dataBinding w:prefixMappings="xmlns:ns0='${DATA_NAMESPACE}'" w:xpath="/ns0:contract[1]/ns0:${element}[1]" w:storeItemID="${STORE_ITEM_ID}"/>`;

const PRIORITIES = [
  ['Low', 'low'],
  ['Medium', 'medium'],
  ['High', 'high'],
] as const;
const SIZES = [
  ['Small', 'small'],
  ['Medium', 'medium'],
  ['Large', 'large'],
] as const;

const repeatingSection = (id: number, alias: string, items: readonly string[]): string =>
  sdtXml(
    { id, alias, type: `<w15:repeatingSection ${W15}/>` },
    items
      .map((content, index) => sdtXml({ id: id + index + 1, type: `<w15:repeatingSectionItem ${W15}/>` }, content))
      .join(''),
  );

const tocLines = [
  leaderLine('Table of contents (TOC and TC)', '1'),
  leaderLine('Entry from a TC field', '1'),
  leaderLine('Index (INDEX and XE)', '1'),
  leaderLine('Table of authorities (TOA and TA)', '1'),
  leaderLine('Citations and bibliography', '1'),
];

export const section: SectionDocuments = {
  documents: [
    {
      rowId: '14.01',
      slug: 'text-content-controls',
      title: 'Text content controls test',
      styles: addStyles(PLACEHOLDER_STYLE),
      groups: [
        group(
          'Plain text controls (w:text)',
          item(
            'I am ',
            textControl({ id: 1001, alias: 'Name', tag: 'name', type: TEXT }, 'a filled plain text control'),
            ' example.',
          ),
          item(
            'I am an empty plain text control: ',
            textControl(
              { id: 1002, alias: 'Empty name', placeholder: true, type: TEXT },
              PLACEHOLDER_TEXT,
              PLACEHOLDER,
            ),
            ' example.',
          ),
          item(
            'I am ',
            control(
              { id: 1003, alias: 'Address', type: '<w:text w:multiLine="1"/>' },
              '<w:r><w:t xml:space="preserve">a multi-line control,</w:t><w:br/><w:t>on two lines</w:t></w:r>',
            ),
            ' example.',
          ),
          item(
            'I am ',
            textControl({ id: 1004, alias: 'Bold name', type: TEXT }, 'a bold plain text control', BOLD),
            ' example.',
          ),
        ),
        group(
          'Rich text controls (w:richText)',
          item(
            'I am ',
            control(
              { id: 1005, alias: 'Notes', type: RICH_TEXT },
              textRun('rich text with ') +
                textRun('bold', BOLD) +
                textRun(', ') +
                textRun('italic', ITALIC) +
                textRun(' and ') +
                textRun('blue', '<w:color w:val="1355FF"/>') +
                textRun(' runs'),
            ),
            ' example.',
          ),
          item(
            'I am an empty rich text control: ',
            textControl(
              { id: 1006, alias: 'Empty notes', placeholder: true, type: RICH_TEXT },
              PLACEHOLDER_TEXT,
              PLACEHOLDER,
            ),
            ' example.',
          ),
          item(
            'I am ',
            textControl({ id: 1007, alias: 'Default' }, 'a rich text control with no type element'),
            ' example.',
          ),
        ),
        group(
          'Block rich text controls',
          blockControl(
            { id: 1008, alias: 'Clause', type: RICH_TEXT },
            paragraph(textRun('I am the first paragraph of a block rich text control.')) +
              paragraph(textRun('I am its second paragraph, with ') + textRun('bold text', BOLD) + textRun('.')),
          ),
          blockControl(
            { id: 1009, alias: 'Empty clause', placeholder: true, type: RICH_TEXT },
            paragraph(textRun(PLACEHOLDER_TEXT, PLACEHOLDER)),
          ),
        ),
      ],
    },
    {
      rowId: '14.08',
      slug: 'inline-content-controls',
      title: 'Inline content controls test',
      groups: [
        group(
          'Inline controls in a sentence',
          item(
            'I am an agreement between ',
            textControl({ id: 2001, alias: 'Client', type: TEXT }, 'SuperDoc Test'),
            ' and ',
            textControl({ id: 2002, alias: 'Vendor', type: TEXT }, 'SuperDoc'),
            ' example.',
          ),
          item(textControl({ id: 2003, alias: 'Start' }, 'I am a control at the start'), ' of an item example.'),
          item('I am an item that ends with ', textControl({ id: 2004, alias: 'End' }, 'a control at the end.')),
          item(
            'I am ',
            textControl(
              { id: 2005, alias: 'Long' },
              'a long inline control whose text keeps going until it wraps onto the next line of the item',
            ),
            ' example.',
          ),
        ),
        group(
          'Formatting inside inline controls',
          item(
            'I am ',
            control(
              { id: 2006, alias: 'Mixed' },
              textRun('bold, ', BOLD) +
                textRun('italic, ', ITALIC) +
                textRun('and highlighted', '<w:highlight w:val="yellow"/>'),
            ),
            ' text in one control example.',
          ),
          item('I am ', textControl({ id: 2007, alias: 'Large' }, '18 pt text in a control', size(36)), ' example.'),
        ),
        group(
          'Nested inline controls',
          item(
            'I am ',
            control(
              { id: 2008, alias: 'Outer' },
              textRun('an outer control holding ') +
                sdtXml({ id: 2009, alias: 'Inner', type: TEXT }, textRun('an inner control')),
            ),
            ' example.',
          ),
        ),
        group(
          'Inline controls in a table',
          block(
            table(
              [3120, 6240],
              twoColumns(
                textRun('Name', BOLD),
                sdtXml({ id: 2010, alias: 'Name', type: TEXT }, textRun('SuperDoc Test')),
              ) +
                twoColumns(
                  textRun('Date', BOLD),
                  sdtXml({ id: 2011, alias: 'Date', type: dateType('MMMM d, yyyy') }, textRun('January 15, 2025')),
                ),
            ),
          ),
          plain(['I am the paragraph after the table.']),
        ),
      ],
    },
    {
      rowId: '14.09',
      slug: 'block-content-controls',
      title: 'Block content controls test',
      groups: [
        group(
          'Paragraph controls (w:body/w:sdt)',
          blockControl(
            { id: 3001, alias: 'One paragraph' },
            paragraph(textRun('I am a block control holding one paragraph.')),
          ),
          blockControl(
            { id: 3002, alias: 'Three paragraphs' },
            paragraph(textRun('I am the first of three paragraphs in one block control.')) +
              paragraph(textRun('I am the second paragraph in that control.')) +
              paragraph(textRun('I am the third paragraph in that control.')),
          ),
          plain(['I am a paragraph outside any control.']),
        ),
        group(
          'A control around a table',
          blockControl(
            { id: 3003, alias: 'Table control' },
            table(
              [3120, 6240],
              twoColumns(textRun('Inside', BOLD), textRun('I am a table inside a block control.')) +
                twoColumns(textRun('Rows', BOLD), textRun('I am its second row.')),
            ),
          ),
        ),
        group(
          'Row controls (w:tbl/w:sdt)',
          block(
            table(
              [3120, 6240],
              twoColumns(textRun('Plain row', BOLD), textRun('I am a row outside any control.')) +
                sdtXml(
                  { id: 3004, alias: 'Row control' },
                  twoColumns(textRun('Controlled row', BOLD), textRun('I am a row wrapped in a row control.')),
                ) +
                twoColumns(textRun('Plain row', BOLD), textRun('I am another row outside any control.')),
            ),
          ),
        ),
        group(
          'Cell controls (w:tr/w:sdt)',
          block(
            table(
              [3120, 6240],
              tableRow(
                cell(3120, textRun('Plain cell', BOLD)),
                sdtXml(
                  { id: 3005, alias: 'Cell control' },
                  cell(6240, textRun('I am a cell wrapped in a cell control.')),
                ),
              ) + twoColumns(textRun('Plain cell', BOLD), textRun('I am a cell outside any control.')),
            ),
          ),
          plain(['I am the paragraph after the table.']),
        ),
      ],
    },
    {
      rowId: '14.02',
      slug: 'checkbox-content-controls',
      title: 'Check box content controls test',
      groups: [
        group(
          'Checked and unchecked (w14:checkbox)',
          item(checkboxControl(4001, true), ' I am a checked box example.'),
          item(checkboxControl(4002, false), ' I am an unchecked box example.'),
        ),
        group(
          'Custom symbols (Wingdings)',
          item(
            control(
              { id: 4003, type: checkbox(true, 'F0FE', 'F0A8', 'Wingdings') },
              '<w:r><w:sym w:font="Wingdings" w:char="F0FE"/></w:r>',
            ),
            ' I am a checked box drawn with a Wingdings symbol example.',
          ),
          item(
            control(
              { id: 4004, type: checkbox(false, 'F0FE', 'F0A8', 'Wingdings') },
              '<w:r><w:sym w:font="Wingdings" w:char="F0A8"/></w:r>',
            ),
            ' I am an unchecked box drawn with a Wingdings symbol example.',
          ),
        ),
        group(
          'Size and color',
          item(checkboxControl(4005, true, size(36)), ' I am an 18 pt checked box example.'),
          item(checkboxControl(4006, true, '<w:color w:val="1355FF"/>'), ' I am a blue checked box example.'),
        ),
        group(
          'A checklist in a table',
          block(
            table(
              [1200, 8160],
              tableRow(
                cell(1200, sdtXml({ id: 4007, type: checkbox(true) }, textRun('☒', MS_GOTHIC))),
                cell(8160, textRun('I am a finished task.')),
              ) +
                tableRow(
                  cell(1200, sdtXml({ id: 4008, type: checkbox(false) }, textRun('☐', MS_GOTHIC))),
                  cell(8160, textRun('I am an open task.')),
                ),
            ),
          ),
          plain(['I am the paragraph after the table.']),
        ),
      ],
    },
    {
      rowId: '14.03',
      slug: 'dropdown-combo-box',
      title: 'Drop-down list and combo box test',
      styles: addStyles(PLACEHOLDER_STYLE),
      groups: [
        group(
          'Drop-down lists (w:dropDownList)',
          item(
            'I am a drop-down list showing ',
            textControl({ id: 5001, alias: 'Priority', type: choices('dropDownList', PRIORITIES, 'medium') }, 'Medium'),
            ' example.',
          ),
          item(
            'I am an empty drop-down list: ',
            textControl(
              {
                id: 5002,
                alias: 'Empty priority',
                placeholder: true,
                type: choices('dropDownList', [['Choose an item.', ''], ...PRIORITIES]),
              },
              'Choose an item.',
              PLACEHOLDER,
            ),
            ' example.',
          ),
          item(
            'I am a list whose shown text differs from its value: ',
            textControl(
              {
                id: 5003,
                alias: 'Country',
                type: choices(
                  'dropDownList',
                  [
                    ['United States', 'US'],
                    ['Canada', 'CA'],
                  ],
                  'US',
                ),
              },
              'United States',
            ),
            ' example.',
          ),
        ),
        group(
          'Combo boxes (w:comboBox)',
          item(
            'I am a combo box showing ',
            textControl({ id: 5004, alias: 'Size', type: choices('comboBox', SIZES, 'large') }, 'Large'),
            ' example.',
          ),
          item(
            'I am a combo box holding typed text: ',
            textControl({ id: 5005, alias: 'Typed size', type: choices('comboBox', SIZES) }, 'Extra large'),
            ' example.',
          ),
          item(
            'I am an empty combo box: ',
            textControl(
              {
                id: 5006,
                alias: 'Empty size',
                placeholder: true,
                type: choices('comboBox', [['Choose an item.', ''], ...SIZES]),
              },
              'Choose an item.',
              PLACEHOLDER,
            ),
            ' example.',
          ),
        ),
        group(
          'Choices in a table',
          block(
            table(
              [3120, 6240],
              twoColumns(
                textRun('Priority', BOLD),
                sdtXml({ id: 5007, type: choices('dropDownList', PRIORITIES, 'high') }, textRun('High')),
              ) +
                twoColumns(
                  textRun('Size', BOLD),
                  sdtXml({ id: 5008, type: choices('comboBox', SIZES, 'small') }, textRun('Small')),
                ),
            ),
          ),
          plain(['I am the paragraph after the table.']),
        ),
      ],
    },
    {
      rowId: '14.04',
      slug: 'date-picker-content-controls',
      title: 'Date picker content controls test',
      styles: addStyles(PLACEHOLDER_STYLE),
      groups: [
        group(
          'Date formats (w:dateFormat)',
          ...(
            [
              [6001, 'MMMM d, yyyy', 'January 15, 2025'],
              [6002, 'M/d/yyyy', '1/15/2025'],
              [6003, 'yyyy-MM-dd', '2025-01-15'],
              [6004, 'dddd, MMMM d, yyyy', 'Wednesday, January 15, 2025'],
              [6005, 'd-MMM-yy', '15-Jan-25'],
            ] as const
          ).map(([id, format, text]) =>
            item(
              'I am a date control showing ',
              textControl({ id, alias: format, type: dateType(format) }, text),
              ' example.',
            ),
          ),
        ),
        group(
          'Languages and calendars (w:lid, w:calendar)',
          item(
            'I am a French date control showing ',
            textControl({ id: 6006, type: dateType('d MMMM yyyy', { lid: 'fr-FR' }) }, '15 janvier 2025'),
            ' example.',
          ),
          item(
            'I am a German date control showing ',
            textControl({ id: 6007, type: dateType('dd.MM.yyyy', { lid: 'de-DE' }) }, '15.01.2025'),
            ' example.',
          ),
          item(
            'I am a Japanese era calendar date control showing ',
            textControl(
              { id: 6008, type: dateType('ggge年M月d日', { lid: 'ja-JP', calendar: 'japan' }) },
              '令和7年1月15日',
              '<w:rFonts w:hint="eastAsia"/><w:lang w:val="en-US" w:eastAsia="ja-JP"/>',
            ),
            ' example.',
          ),
        ),
        group(
          'Empty date control',
          item(
            'I am an empty date control: ',
            textControl(
              { id: 6009, alias: 'Due date', placeholder: true, type: dateType('M/d/yyyy', { fullDate: '' }) },
              'Click or tap to enter a date.',
              PLACEHOLDER,
            ),
            ' example.',
          ),
        ),
      ],
    },
    {
      rowId: '14.06',
      slug: 'repeating-section-group',
      title: 'Repeating section and group content controls test',
      groups: [
        group(
          'A repeating section of paragraphs (w15:repeatingSection)',
          block(
            repeatingSection(7001, 'Attendees', [
              paragraph(textRun('I am repeating item 1: SuperDoc Test, host.')),
              paragraph(textRun('I am repeating item 2: SuperDoc Test, reviewer.')),
              paragraph(textRun('I am repeating item 3: SuperDoc Test, note taker.')),
            ]),
          ),
        ),
        group(
          'A repeating section of table rows',
          block(
            table(
              [6240, 3120],
              tableRow(cell(6240, textRun('Item', BOLD)), cell(3120, textRun('Quantity', BOLD))) +
                repeatingSection(7010, 'Line items', [
                  tableRow(cell(6240, textRun('I am repeating row 1')), cell(3120, textRun('2'))),
                  tableRow(cell(6240, textRun('I am repeating row 2')), cell(3120, textRun('5'))),
                  tableRow(cell(6240, textRun('I am repeating row 3')), cell(3120, textRun('1'))),
                ]),
            ),
          ),
        ),
        group(
          'A group control (w:group)',
          blockControl(
            { id: 7020, alias: 'Signature block', type: '<w:group/>' },
            paragraph(textRun('I am a group control holding fixed text and two fields.')) +
              paragraph(
                textRun('Signed by: ') + sdtXml({ id: 7021, alias: 'Signer', type: TEXT }, textRun('SuperDoc Test')),
              ) +
              paragraph(
                textRun('Date: ') +
                  sdtXml({ id: 7022, alias: 'Signed on', type: dateType('MMMM d, yyyy') }, textRun('January 15, 2025')),
              ),
          ),
          plain(['I am the paragraph after the group.']),
        ),
      ],
    },
    {
      rowId: '14.11',
      slug: 'content-control-locking',
      title: 'Content control locking test',
      styles: addStyles(PLACEHOLDER_STYLE),
      groups: [
        group(
          'Lock settings (w:lock)',
          item(
            'I am ',
            textControl({ id: 8001, lock: 'sdtLocked', type: TEXT }, 'a control that cannot be deleted'),
            ' example.',
          ),
          item(
            'I am ',
            textControl({ id: 8002, lock: 'contentLocked', type: TEXT }, 'a control whose text cannot be edited'),
            ' example.',
          ),
          item(
            'I am ',
            textControl(
              { id: 8003, lock: 'sdtContentLocked', type: TEXT },
              'a control that cannot be deleted or edited',
            ),
            ' example.',
          ),
          item(
            'I am ',
            textControl({ id: 8004, lock: 'unlocked', type: TEXT }, 'an explicitly unlocked control'),
            ' example.',
          ),
        ),
        group(
          'Temporary controls (w:temporary)',
          item(
            'I am ',
            textControl({ id: 8005, temporary: true, type: TEXT }, 'a temporary control that goes away once edited'),
            ' example.',
          ),
          item(
            'I am an empty temporary control: ',
            textControl({ id: 8006, temporary: true, placeholder: true, type: TEXT }, PLACEHOLDER_TEXT, PLACEHOLDER),
            ' example.',
          ),
        ),
        group(
          'A locked block control',
          blockControl(
            { id: 8007, alias: 'Locked clause', lock: 'sdtContentLocked' },
            paragraph(textRun('I am a block control whose paragraphs cannot be edited or deleted.')) +
              paragraph(textRun('I am its second locked paragraph.')),
          ),
        ),
      ],
    },
    {
      rowId: '14.12',
      slug: 'custom-xml-data-binding',
      title: 'Custom XML parts test',
      parts: {
        'customXml/item1.xml': CUSTOM_XML_ITEM,
        'customXml/itemProps1.xml': CUSTOM_XML_PROPERTIES,
        'customXml/_rels/item1.xml.rels': CUSTOM_XML_RELATIONSHIPS,
      },
      relationships:
        '<Relationship Id="rId100" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/customXml" Target="../customXml/item1.xml"/>',
      contentTypes:
        '<Override PartName="/customXml/itemProps1.xml" ContentType="application/vnd.openxmlformats-officedocument.customXmlProperties+xml"/>',
      groups: [
        group(
          'Controls bound to a custom XML part (w:dataBinding)',
          item(
            'I am a text control bound to the client: ',
            textControl({ id: 9001, alias: 'Client', binding: binding('client'), type: TEXT }, 'SuperDoc Test'),
            ' example.',
          ),
          item(
            'I am a date control bound to the effective date: ',
            textControl(
              {
                id: 9002,
                alias: 'Effective date',
                binding: binding('effectiveDate'),
                type: dateType('MMMM d, yyyy', { store: 'date' }),
              },
              'January 15, 2025',
            ),
            ' example.',
          ),
          item(
            'I am a drop-down list bound to the status: ',
            textControl(
              {
                id: 9003,
                alias: 'Status',
                binding: binding('status'),
                type: choices('dropDownList', [
                  ['Draft', 'Draft'],
                  ['Final', 'Final'],
                ]),
              },
              'Draft',
            ),
            ' example.',
          ),
          item(
            'I am a check box bound to the approval: ',
            checkboxControl(9004, true, '', { binding: binding('approved') }),
            ' example.',
          ),
          item(
            'I am a text control bound to the amount: ',
            textControl({ id: 9005, alias: 'Amount', binding: binding('amount'), type: TEXT }, '1,250.00'),
            ' example.',
          ),
        ),
        group(
          'Saved text that differs from the XML data',
          item(
            'I am a bound control whose saved text is ',
            textControl({ id: 9006, alias: 'Notes', binding: binding('notes'), type: TEXT }, 'older than the XML data'),
            ' example.',
          ),
        ),
      ],
    },
    {
      rowId: '10.01',
      slug: 'stored-fields',
      title: 'Stored fields test',
      groups: [
        group(
          'Complex fields (w:fldChar)',
          item('I am ', field('QUOTE "a stored field result"', 'a stored field result'), ' example.'),
          item(
            'I am ',
            rawRun(
              fieldXml(
                'QUOTE "a result with bold and italic runs"',
                textRun('a result with ') +
                  textRun('bold', BOLD) +
                  textRun(' and ') +
                  textRun('italic', ITALIC) +
                  textRun(' runs'),
              ),
            ),
            ' example.',
          ),
          item(
            'I am ',
            field('QUOTE "a highlighted result"', 'a highlighted result', { rPr: '<w:highlight w:val="yellow"/>' }),
            ' example.',
          ),
          item(
            'I am ',
            nestedField(
              'IF 1 = 1 "',
              fieldXml('QUOTE "a nested field result"', textRun('a nested field result')),
              '" "no match"',
              'a nested field result',
            ),
            ' example.',
          ),
        ),
        group(
          'Simple fields (w:fldSimple)',
          item('I am ', simpleField('QUOTE "a simple field result"', 'a simple field result'), ' example.'),
          item(
            'I am ',
            rawRun(
              `<w:fldSimple w:instr=" QUOTE &quot;a simple field with a bold result&quot; ">${textRun('a simple field with a bold result', BOLD)}</w:fldSimple>`,
            ),
            ' example.',
          ),
        ),
        group(
          'Format switches',
          item('I am an ', field('QUOTE "upper case" \\* Upper', 'UPPER CASE'), ' result example.'),
          item('I am a ', field('QUOTE "title case words" \\* Caps', 'Title Case Words'), ' result example.'),
          item('I am a ', field('= 1234.5 \\# "$#,##0.00"', '$1,234.50'), ' number format example.'),
          item('I am a ', field('QUOTE 7 \\* roman', 'vii'), ' Roman numeral example.'),
          item('I am a ', field('QUOTE 42 \\* CardText', 'forty-two'), ' cardinal text example.'),
        ),
      ],
    },
    {
      rowId: '10.02',
      slug: 'field-locking',
      title: 'Field locking test',
      groups: [
        group(
          'Locked fields (w:fldLock)',
          item(
            'I am a locked DATE field showing ',
            field('DATE \\@ "MMMM d, yyyy"', 'January 15, 2025', { lock: true }),
            ' example.',
          ),
          item(
            'I am a locked TIME field showing ',
            field('TIME \\@ "h:mm AM/PM"', '12:00 AM', { lock: true }),
            ' example.',
          ),
          item(
            'I am a locked simple field showing ',
            simpleField('DATE \\@ "MMMM d, yyyy"', 'January 15, 2025', ' w:fldLock="1"'),
            ' example.',
          ),
        ),
        group(
          'Locked results that differ from their codes',
          item(
            'I am a locked = 2 + 2 field that keeps the saved result ',
            field('= 2 + 2', '5', { lock: true }),
            ' example.',
          ),
          item(
            'I am a locked QUOTE field that keeps ',
            field('QUOTE "the new text"', 'the saved text', { lock: true }),
            ' example.',
          ),
        ),
        group(
          'Unlocked fields for comparison',
          item('I am an unlocked = 2 + 2 field showing ', field('= 2 + 2', '4'), ' example.'),
          item('I am an unlocked QUOTE field showing ', field('QUOTE "the saved text"', 'the saved text'), ' example.'),
        ),
      ],
    },
    {
      rowId: '10.04',
      slug: 'document-information-fields',
      title: 'Document information fields test',
      parts: {
        'docProps/core.xml': coreProperties('Document information fields test'),
        'docProps/custom.xml': CUSTOM_PROPERTIES,
        '_rels/.rels': PACKAGE_RELATIONSHIPS,
      },
      contentTypes:
        '<Override PartName="/docProps/custom.xml" ContentType="application/vnd.openxmlformats-officedocument.custom-properties+xml"/>',
      groups: [
        group(
          'Document properties',
          item('I am an AUTHOR field: ', field('AUTHOR', 'SuperDoc Test User'), ' example.'),
          item('I am a TITLE field: ', field('TITLE', 'SuperDoc - Document information fields test'), ' example.'),
          item('I am a FILENAME field: ', field('FILENAME', '10-04-document-information-fields.docx'), ' example.'),
          item('I am a DOCPROPERTY field: ', field('DOCPROPERTY Project', 'Word compatibility'), ' example.'),
          item('I am a NUMWORDS field counting ', field('NUMWORDS', '109'), ' words example.'),
        ),
        group(
          'Stored dates',
          item('I am a CREATEDATE field: ', field('CREATEDATE \\@ "MMMM d, yyyy"', 'January 15, 2025'), ' example.'),
          item('I am a SAVEDATE field: ', field('SAVEDATE \\@ "MMMM d, yyyy"', 'January 15, 2025'), ' example.'),
          item('I am a PRINTDATE field: ', field('PRINTDATE \\@ "MMMM d, yyyy"', 'January 15, 2025'), ' example.'),
        ),
        group(
          'Current date and time',
          item('I am a DATE field: ', field('DATE \\@ "MMMM d, yyyy"', 'January 15, 2025'), ' example.'),
          item(
            'I am a DATE field with a weekday: ',
            field('DATE \\@ "dddd, d MMMM yyyy"', 'Wednesday, 15 January 2025'),
            ' example.',
          ),
          item('I am a TIME field: ', field('TIME \\@ "h:mm AM/PM"', '12:00 PM'), ' example.'),
        ),
      ],
    },
    {
      rowId: '10.05',
      slug: 'numbering-fields',
      title: 'Numbering fields test',
      groups: [
        group(
          'Page and section numbers',
          item('I am page ', field('PAGE', '1'), ' of ', field('NUMPAGES', '1'), ' example.'),
          item('I am section ', field('SECTION', '1'), ', which has ', field('SECTIONPAGES', '1'), ' page, example.'),
          item('I am a PAGE field in Roman numerals: ', field('PAGE \\* ROMAN', 'I'), ' example.'),
        ),
        group(
          'Sequence numbers (SEQ)',
          item('I am Figure ', field('SEQ Figure \\* ARABIC', '1'), ', a SEQ caption example.'),
          item('I am Figure ', field('SEQ Figure \\* ARABIC', '2'), ', a SEQ caption example.'),
          item('I am Figure ', field('SEQ Figure \\* ARABIC', '3'), ', a SEQ caption example.'),
          item('I am Table ', field('SEQ Table \\* ROMAN', 'I'), ', a separate Roman sequence example.'),
          item('I am a SEQ \\c field repeating figure ', field('SEQ Figure \\c', '3'), ' example.'),
        ),
        group(
          'List numbers (LISTNUM)',
          ...(
            [
              [1, 'I am a LISTNUM paragraph at level 1.'],
              [2, 'I am a LISTNUM paragraph at level 2.'],
              [1, 'I am another LISTNUM paragraph at level 1.'],
            ] as const
          ).map(([level, text]) =>
            plain([rawRun(fieldXml(`LISTNUM NumberDefault \\l ${level}`, null)), ` ${text}`], {
              pPr: '<w:ind w:left="360"/>',
            }),
          ),
        ),
        group(
          'Automatic paragraph numbers (AUTONUM)',
          ...[
            'I am the first AUTONUM paragraph.',
            'I am the second AUTONUM paragraph.',
            'I am the third AUTONUM paragraph.',
          ].map((text) => plain([rawRun(fieldXml('AUTONUM', null)), ` ${text}`], { pPr: '<w:ind w:left="360"/>' })),
        ),
      ],
    },
    {
      rowId: '10.06',
      slug: 'reference-fields',
      title: 'Reference fields test',
      parts: {
        'word/footnotes.xml': replaceOnce(
          TEMPLATE_FOOTNOTES,
          /<\/w:footnotes>/u,
          `<w:footnote w:id="1"><w:p><w:pPr><w:pStyle w:val="FootnoteText"/></w:pPr><w:r><w:rPr><w:rStyle w:val="FootnoteReference"/></w:rPr><w:footnoteRef/></w:r>${textRun(' I am the footnote that the NOTEREF fields point to.')}</w:p></w:footnote></w:footnotes>`,
        ),
      },
      groups: [
        group(
          'Bookmarked text and a footnote',
          plain([
            'I am the paragraph that holds ',
            bookmarked(201, 'Target', textRun('the bookmarked phrase')),
            ' and a footnote',
            bookmarked(
              202,
              'NoteMark',
              '<w:r><w:rPr><w:rStyle w:val="FootnoteReference"/></w:rPr><w:footnoteReference w:id="1"/></w:r>',
            ),
            '.',
          ]),
        ),
        group(
          'REF and PAGEREF',
          item('I am a REF field repeating “', field('REF Target \\h', 'the bookmarked phrase'), '” example.'),
          item('I am a PAGEREF field: the bookmark is on page ', field('PAGEREF Target \\h', '1'), ' example.'),
          item('I am a REF field saying the bookmark is ', field('REF Target \\p', 'above'), ' example.'),
        ),
        group(
          'NOTEREF',
          item('I am a NOTEREF field pointing to footnote ', field('NOTEREF NoteMark \\h', '1'), ' example.'),
          item(
            'I am a NOTEREF field formatted like a note mark',
            field('NOTEREF NoteMark \\f \\h', '1', { rPr: '<w:rStyle w:val="FootnoteReference"/>' }),
            ' example.',
          ),
        ),
        group(
          'STYLEREF',
          item(
            'I am a STYLEREF field repeating the nearest Heading 1: ',
            field('STYLEREF "Heading 1"', 'STYLEREF'),
            ' example.',
          ),
        ),
        group(
          'HYPERLINK',
          item(
            'I am a HYPERLINK field to ',
            field('HYPERLINK "https://www.superdoc.dev"', 'www.superdoc.dev', { rPr: HYPERLINK }),
            ' example.',
          ),
          item(
            'I am a HYPERLINK field that ',
            field('HYPERLINK \\l "Target"', 'jumps to the bookmark', { rPr: HYPERLINK }),
            ' example.',
          ),
        ),
      ],
    },
    {
      rowId: '10.07',
      slug: 'index-table-fields',
      title: 'Index and table fields test',
      groups: [
        group(
          'Table of contents (TOC and TC)',
          ...fieldParagraphs('TOC \\o "1-1" \\f', tocLines, DOT_LEADER_TAB),
          item(
            'I am a sentence followed by a hidden TC field',
            hiddenField('TC "Entry from a TC field" \\l 1'),
            ' example.',
          ),
        ),
        group(
          'Index (INDEX and XE)',
          item(
            'I am a sentence that marks apples',
            hiddenField('XE "Apples"'),
            ', bananas',
            hiddenField('XE "Bananas"'),
            ' and cherries',
            hiddenField('XE "Cherries"'),
            ' for the index example.',
          ),
          ...fieldParagraphs(
            'INDEX \\c "1"',
            [textRun('Apples, 1'), textRun('Bananas, 1'), textRun('Cherries, 1')],
            '<w:spacing w:after="60"/>',
          ),
        ),
        group(
          'Table of authorities (TOA and TA)',
          item(
            'I am a sentence that cites Example Co. v. Sample LLC',
            hiddenField('TA \\l "Example Co. v. Sample LLC, 1 F.4th 1 (2025)" \\s "Example Co. v. Sample LLC" \\c 1'),
            ' example.',
          ),
          ...fieldParagraphs(
            'TOA \\h \\c "1"',
            [textRun('Cases', BOLD), leaderLine('Example Co. v. Sample LLC, 1 F.4th 1 (2025)', '1')],
            DOT_LEADER_TAB,
          ),
        ),
        group(
          'Citations and bibliography',
          item(
            'I am a sentence with a citation ',
            field('CITATION SDT25 \\l 1033', '(SuperDoc Test, 2025)'),
            ' example.',
          ),
          ...fieldParagraphs(
            'BIBLIOGRAPHY',
            [
              textRun('SuperDoc Test. (2025). ') +
                textRun('Word compatibility test documents', ITALIC) +
                textRun('. SuperDoc.'),
            ],
            '<w:ind w:left="720" w:hanging="720"/>',
          ),
        ),
      ],
    },
    {
      rowId: '10.08',
      slug: 'logic-calculation-fields',
      title: 'Logic and calculation fields test',
      groups: [
        group(
          'IF and COMPARE',
          item(
            'I am an IF field that says ',
            field('IF 5 > 3 "five is larger" "three is larger"', 'five is larger'),
            ' example.',
          ),
          item(
            'I am an IF field comparing text: ',
            field('IF "SuperDoc" = "SuperDoc" "the names match" "the names differ"', 'the names match'),
            ' example.',
          ),
          item('I am a COMPARE field with the result ', field('COMPARE 10 > 5', '1'), ' example.'),
        ),
        group(
          'Formulas (=)',
          item('I am a formula: 2 + 3 × 4 = ', field('= 2 + 3 * 4', '14'), ' example.'),
          item('I am a formatted formula result: ', field('= 1234.5 * 2 \\# "#,##0.00"', '2,469.00'), ' example.'),
          item('I am a function result: MAX(3, 9, 4) = ', field('= MAX(3, 9, 4)', '9'), ' example.'),
          block(
            table(
              [6240, 3120],
              tableRow(cell(6240, textRun('Item', BOLD)), cell(3120, textRun('Amount', BOLD))) +
                tableRow(cell(6240, textRun('Apples')), cell(3120, textRun('100'))) +
                tableRow(cell(6240, textRun('Pears')), cell(3120, textRun('200'))) +
                tableRow(cell(6240, textRun('Plums')), cell(3120, textRun('300'))) +
                tableRow(
                  cell(6240, textRun('Total with = SUM(ABOVE)', BOLD)),
                  cell(3120, fieldXml('= SUM(ABOVE)', textRun('600', BOLD), { rPr: BOLD })),
                ),
            ),
          ),
        ),
        group(
          'SET, ASK and FILLIN',
          item(
            'I am a SET field',
            rawRun(fieldXml('SET Price "250"', storedBookmark(211, 'Price', '250'))),
            ' whose value a REF field shows as ',
            field('REF Price', '250'),
            ' example.',
          ),
          item(
            'I am an ASK field',
            rawRun(
              fieldXml('ASK Answer "Pick a color" \\d "blue"', storedBookmark(212, 'Answer', 'blue'), { lock: true }),
            ),
            ' whose answer a REF field shows as ',
            field('REF Answer', 'blue'),
            ' example.',
          ),
          item(
            'I am a FILLIN field showing ',
            field('FILLIN "Type a name" \\d "SuperDoc Test"', 'SuperDoc Test', { lock: true }),
            ' example.',
          ),
        ),
      ],
    },
    {
      rowId: '10.09',
      slug: 'mail-merge-fields',
      title: 'Mail merge fields test',
      groups: [
        group(
          'A merge letter (MERGEFIELD)',
          plain([
            'Dear ',
            field('MERGEFIELD FirstName', '«FirstName»'),
            ' ',
            field('MERGEFIELD LastName', '«LastName»'),
            ',',
          ]),
          plain([
            'I am a merge letter example. Your balance is ',
            field('MERGEFIELD Amount \\# "$#,##0.00"', '«Amount»'),
            ' as of ',
            field('MERGEFIELD DueDate \\@ "MMMM d, yyyy"', '«DueDate»'),
            '.',
          ]),
          plain([
            'I am a merge field with text before and after it: ',
            field('MERGEFIELD Company \\b "at " \\f "."', '«Company»'),
          ]),
        ),
        group(
          'Record rules (NEXT, NEXTIF, SKIPIF)',
          item('I am a NEXT field: ', field('NEXT', '«Next Record»'), ' example.'),
          item(
            'I am a NEXTIF field: ',
            nestedField('NEXTIF ', fieldXml('MERGEFIELD State', textRun('«State»')), ' = "CA"', '«Next Record If»'),
            ' example.',
          ),
          item(
            'I am a SKIPIF field: ',
            nestedField('SKIPIF ', fieldXml('MERGEFIELD State', textRun('«State»')), ' = "NY"', '«Skip Record If»'),
            ' example.',
          ),
        ),
        group(
          'Record numbers (MERGEREC, MERGESEQ)',
          item('I am a MERGEREC field: ', field('MERGEREC', '«Merge Record #»'), ' example.'),
          item('I am a MERGESEQ field: ', field('MERGESEQ', '«Merge Sequence #»'), ' example.'),
        ),
      ],
    },
    {
      rowId: '14.13',
      slug: 'legacy-form-fields',
      title: 'Legacy form fields test',
      groups: [
        group(
          'Text form fields (FORMTEXT)',
          item(
            'I am a text form field holding ',
            formText(301, 'Text1', 'SuperDoc Test', '<w:default w:val="SuperDoc Test"/>'),
            ' example.',
          ),
          item('I am an empty text form field ', formText(302, 'Text2', ' '.repeat(5)), ' example.'),
          item(
            'I am a number form field holding ',
            formText(
              303,
              'Text3',
              '1,250.00',
              '<w:type w:val="number"/><w:default w:val="1250"/><w:format w:val="#,##0.00"/>',
            ),
            ' example.',
          ),
          item(
            'I am a date form field holding ',
            formText(304, 'Text4', 'January 15, 2025', '<w:type w:val="date"/><w:format w:val="MMMM d, yyyy"/>'),
            ' example.',
          ),
          item(
            'I am an upper-case text form field holding ',
            formText(305, 'Text5', 'SUPERDOC', '<w:maxLength w:val="20"/><w:format w:val="UPPERCASE"/>'),
            ' example.',
          ),
        ),
        group(
          'Check box form fields (FORMCHECKBOX)',
          item('I am a checked check box form field ', formCheckbox(306, 'Check1', true), ' example.'),
          item('I am an unchecked check box form field ', formCheckbox(307, 'Check2', false), ' example.'),
          item(
            'I am a 14 pt checked check box form field ',
            formCheckbox(308, 'Check3', true, '<w:size w:val="28"/>'),
            ' example.',
          ),
        ),
        group(
          'Drop-down form fields (FORMDROPDOWN)',
          item(
            'I am a drop-down form field showing ',
            formDropdown(309, 'Dropdown1', ['Red', 'Green', 'Blue'], 1),
            ' example.',
          ),
          item(
            'I am a drop-down form field on its first entry ',
            formDropdown(310, 'Dropdown2', ['Low', 'Medium', 'High'], 0),
            ' example.',
          ),
        ),
      ],
    },
  ],
  rowsWithoutDocuments: {},
};
