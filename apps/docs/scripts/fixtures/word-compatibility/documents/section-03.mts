import {
  ARABIC,
  block,
  BOLD,
  escapeXml,
  example,
  group,
  item,
  JAPANESE,
  plain,
  replaceOnce,
  run,
  type Paragraph,
  type SectionDocuments,
} from './helpers.mts';

type StyleOptions = {
  type?: 'paragraph' | 'character';
  builtIn?: boolean;
  basedOn?: string;
  next?: string;
  link?: string;
  uiPriority?: number;
  pPr?: string;
  rPr?: string;
};

function style(id: string, name: string, options: StyleOptions): string {
  const type = options.type ?? 'paragraph';
  const basedOn = options.basedOn ?? (type === 'paragraph' ? 'Normal' : 'DefaultParagraphFont');
  return (
    `<w:style w:type="${type}"${options.builtIn ? '' : ' w:customStyle="1"'} w:styleId="${id}"><w:name w:val="${name}"/>` +
    (basedOn ? `<w:basedOn w:val="${basedOn}"/>` : '') +
    (options.next ? `<w:next w:val="${options.next}"/>` : '') +
    (options.link ? `<w:link w:val="${options.link}"/>` : '') +
    (options.uiPriority === undefined ? '' : `<w:uiPriority w:val="${options.uiPriority}"/>`) +
    '<w:qFormat/>' +
    (options.pPr ? `<w:pPr>${options.pPr}</w:pPr>` : '') +
    (options.rPr ? `<w:rPr>${options.rPr}</w:rPr>` : '') +
    '</w:style>'
  );
}

const addStyles =
  (...styles: string[]) =>
  (xml: string) =>
    replaceOnce(xml, /<\/w:styles>/u, `${styles.join('')}</w:styles>`);

const styled = (styleId: string, runs: Parameters<typeof plain>[0], extraPPr = ''): Paragraph =>
  plain(runs, { pPr: `<w:pStyle w:val="${styleId}"/>${extraPPr}` });
const rStyle = (id: string, extra = '') => `<w:rStyle w:val="${id}"/>${extra}`;

const GRAY_NOTE = '<w:color w:val="6B7280"/><w:sz w:val="18"/><w:szCs w:val="18"/>';
const note = (text: string): Paragraph => plain([run(GRAY_NOTE, text)], { pPr: '<w:spacing w:before="80"/>' });

const ACCENT1_SHADE = '<w:color w:val="0F4761" w:themeColor="accent1" w:themeShade="BF"/>';
const TEXT1_A6 = '<w:color w:val="595959" w:themeColor="text1" w:themeTint="A6"/>';
const TEXT1_D8 = '<w:color w:val="272727" w:themeColor="text1" w:themeTint="D8"/>';
const ITALIC = '<w:i/><w:iCs/>';
const sz = (halfPoints: number) => `<w:sz w:val="${halfPoints}"/><w:szCs w:val="${halfPoints}"/>`;

const heading = (level: number, before: number, after: number, rPr: string) =>
  style(`Heading${level}`, `heading ${level}`, {
    builtIn: true,
    next: 'Normal',
    uiPriority: 9,
    pPr: `<w:keepNext/><w:keepLines/><w:spacing w:before="${before}" w:after="${after}"/><w:outlineLvl w:val="${level - 1}"/>`,
    rPr,
  });

const ACCENT1_BORDER = 'w:color="0F4761" w:themeColor="accent1" w:themeShade="BF"';
const BUILT_IN_PARAGRAPH_STYLES = [
  style('Title', 'Title', {
    builtIn: true,
    next: 'Normal',
    uiPriority: 10,
    pPr: '<w:spacing w:after="80" w:line="240" w:lineRule="auto"/><w:contextualSpacing/>',
    rPr: `<w:spacing w:val="-10"/><w:kern w:val="28"/>${sz(56)}`,
  }),
  style('Subtitle', 'Subtitle', {
    builtIn: true,
    next: 'Normal',
    uiPriority: 11,
    pPr: '<w:spacing w:after="160"/>',
    rPr: `${TEXT1_A6}<w:spacing w:val="15"/>${sz(28)}`,
  }),
  heading(2, 160, 80, `${ACCENT1_SHADE}${sz(32)}`),
  heading(3, 160, 80, `${ACCENT1_SHADE}${sz(28)}`),
  heading(4, 80, 40, `${ITALIC}${ACCENT1_SHADE}`),
  heading(5, 80, 40, ACCENT1_SHADE),
  heading(6, 40, 0, `${ITALIC}${TEXT1_A6}`),
  heading(7, 40, 0, TEXT1_A6),
  heading(8, 0, 0, `${ITALIC}${TEXT1_D8}`),
  heading(9, 0, 0, TEXT1_D8),
  style('Quote', 'Quote', {
    builtIn: true,
    next: 'Normal',
    uiPriority: 29,
    pPr: '<w:spacing w:before="160"/><w:jc w:val="center"/>',
    rPr: `${ITALIC}<w:color w:val="404040" w:themeColor="text1" w:themeTint="BF"/>`,
  }),
  style('IntenseQuote', 'Intense Quote', {
    builtIn: true,
    next: 'Normal',
    uiPriority: 30,
    pPr:
      `<w:pBdr><w:top w:val="single" w:sz="4" w:space="10" ${ACCENT1_BORDER}/><w:bottom w:val="single" w:sz="4" w:space="10" ${ACCENT1_BORDER}/></w:pBdr>` +
      '<w:spacing w:before="360" w:after="360"/><w:ind w:left="864" w:right="864"/><w:jc w:val="center"/>',
    rPr: `${ITALIC}${ACCENT1_SHADE}`,
  }),
  style('Caption', 'caption', {
    builtIn: true,
    next: 'Normal',
    uiPriority: 35,
    pPr: '<w:spacing w:after="200" w:line="240" w:lineRule="auto"/>',
    rPr: `${ITALIC}<w:color w:val="0E2841" w:themeColor="text2"/>${sz(18)}`,
  }),
  ...[0, 240, 480].map((indent, index) =>
    style(`TOC${index + 1}`, `toc ${index + 1}`, {
      builtIn: true,
      next: 'Normal',
      uiPriority: 39,
      pPr: `<w:spacing w:after="100"/>${indent ? `<w:ind w:left="${indent}"/>` : ''}`,
    }),
  ),
];

const BUILT_IN_CHARACTER_STYLES = [
  style('Strong', 'Strong', { type: 'character', builtIn: true, uiPriority: 22, rPr: BOLD }),
  style('Emphasis', 'Emphasis', { type: 'character', builtIn: true, uiPriority: 20, rPr: ITALIC }),
  style('SubtleEmphasis', 'Subtle Emphasis', {
    type: 'character',
    builtIn: true,
    uiPriority: 19,
    rPr: `${ITALIC}<w:color w:val="404040" w:themeColor="text1" w:themeTint="BF"/>`,
  }),
  style('IntenseEmphasis', 'Intense Emphasis', {
    type: 'character',
    builtIn: true,
    uiPriority: 21,
    rPr: `${ITALIC}${ACCENT1_SHADE}`,
  }),
  style('SubtleReference', 'Subtle Reference', {
    type: 'character',
    builtIn: true,
    uiPriority: 31,
    rPr: '<w:smallCaps/><w:color w:val="5A5A5A" w:themeColor="text1" w:themeTint="A5"/>',
  }),
  style('IntenseReference', 'Intense Reference', {
    type: 'character',
    builtIn: true,
    uiPriority: 32,
    rPr: `${BOLD}<w:smallCaps/>${ACCENT1_SHADE}<w:spacing w:val="5"/>`,
  }),
  style('BookTitle', 'Book Title', {
    type: 'character',
    builtIn: true,
    uiPriority: 33,
    rPr: `${BOLD}${ITALIC}<w:spacing w:val="5"/>`,
  }),
];

const TABLE_BORDER = 'w:val="single" w:sz="4" w:space="0" w:color="9CA3AF"';
const fill = (color: string) => `<w:shd w:val="clear" w:color="auto" w:fill="${color}"/>`;
const TABLE_STYLE =
  '<w:style w:type="table" w:customStyle="1" w:styleId="SuperDocGrid"><w:name w:val="SuperDoc Grid"/><w:basedOn w:val="TableNormal"/><w:uiPriority w:val="59"/>' +
  `<w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr><w:rPr>${sz(20)}</w:rPr>` +
  '<w:tblPr><w:tblStyleRowBandSize w:val="1"/><w:tblStyleColBandSize w:val="1"/><w:tblBorders>' +
  ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map((name) => `<w:${name} ${TABLE_BORDER}/>`).join('') +
  '</w:tblBorders><w:tblCellMar><w:top w:w="40" w:type="dxa"/><w:left w:w="108" w:type="dxa"/><w:bottom w:w="40" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar></w:tblPr>' +
  `<w:tblStylePr w:type="firstRow"><w:rPr>${BOLD}<w:color w:val="FFFFFF"/></w:rPr><w:tcPr>${fill('1355FF')}</w:tcPr></w:tblStylePr>` +
  `<w:tblStylePr w:type="lastRow"><w:rPr>${BOLD}</w:rPr><w:tcPr><w:tcBorders><w:top w:val="double" w:sz="4" w:space="0" w:color="1355FF"/></w:tcBorders></w:tcPr></w:tblStylePr>` +
  `<w:tblStylePr w:type="firstCol"><w:rPr>${BOLD}</w:rPr></w:tblStylePr>` +
  `<w:tblStylePr w:type="lastCol"><w:rPr>${ITALIC}<w:color w:val="7B2FBE"/></w:rPr></w:tblStylePr>` +
  `<w:tblStylePr w:type="band1Vert"><w:tcPr>${fill('FFF2CC')}</w:tcPr></w:tblStylePr>` +
  `<w:tblStylePr w:type="band1Horz"><w:tcPr>${fill('EEF3FF')}</w:tcPr></w:tblStylePr>` +
  '</w:style>';

type Cell = string | { text: string; tcPr?: string; rPr?: string };
const COLUMN = 2340;
const cellXml = (cell: Cell) => {
  const { text, tcPr = '', rPr = '' } = typeof cell === 'string' ? { text: cell } : cell;
  const properties = rPr ? `<w:rPr>${rPr}</w:rPr>` : '';
  return `<w:tc><w:tcPr><w:tcW w:w="${COLUMN}" w:type="dxa"/>${tcPr}</w:tcPr><w:p><w:r>${properties}<w:t xml:space="preserve">${escapeXml(text)}</w:t></w:r></w:p></w:tc>`;
};
const look = (val: string, flags: [number, number, number, number, number, number]) =>
  `<w:tblLook w:val="${val}" w:firstRow="${flags[0]}" w:lastRow="${flags[1]}" w:firstColumn="${flags[2]}" w:lastColumn="${flags[3]}" w:noHBand="${flags[4]}" w:noVBand="${flags[5]}"/>`;
const styledTable = (tblLook: string, rows: readonly (readonly Cell[])[]): Paragraph =>
  block(
    `<w:tbl><w:tblPr><w:tblStyle w:val="SuperDocGrid"/><w:tblW w:w="0" w:type="auto"/>${tblLook}</w:tblPr><w:tblGrid>${'<w:gridCol w:w="2340"/>'.repeat(4)}</w:tblGrid>` +
      rows.map((row) => `<w:tr>${row.map(cellXml).join('')}</w:tr>`).join('') +
      '</w:tbl>',
  );
const SALES: readonly (readonly Cell[])[] = [
  ['Region', 'Q1', 'Q2', 'Total'],
  ['North', '120', '135', '255'],
  ['South', '98', '110', '208'],
  ['West', '143', '150', '293'],
  ['Total', '361', '395', '756'],
];
const HEADER_TOTAL_FIRST_COLUMN = look('04E0', [1, 1, 1, 0, 0, 1]);

const LIST_STYLE_ID = 'SuperDocOutline';
const listLevel = (ilvl: number, format: string, text: string, left: number, rPr = '') =>
  `<w:lvl w:ilvl="${ilvl}"><w:start w:val="1"/><w:numFmt w:val="${format}"/><w:lvlText w:val="${text}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${left}" w:hanging="720"/></w:pPr>${rPr ? `<w:rPr>${rPr}</w:rPr>` : ''}</w:lvl>`;
const listItem = (ilvl: number, numId: number, text: string): Paragraph =>
  plain([text], {
    pPr: `<w:pStyle w:val="ListParagraph"/><w:numPr><w:ilvl w:val="${ilvl}"/><w:numId w:val="${numId}"/></w:numPr>`,
  });

const THEME_COLORS =
  '<a:clrScheme name="SuperDoc"><a:dk1><a:sysClr val="windowText" lastClr="000000"/></a:dk1><a:lt1><a:sysClr val="window" lastClr="FFFFFF"/></a:lt1>' +
  '<a:dk2><a:srgbClr val="1F2937"/></a:dk2><a:lt2><a:srgbClr val="F3F4F6"/></a:lt2><a:accent1><a:srgbClr val="1355FF"/></a:accent1>' +
  '<a:accent2><a:srgbClr val="F28C28"/></a:accent2><a:accent3><a:srgbClr val="00A651"/></a:accent3><a:accent4><a:srgbClr val="7B2FBE"/></a:accent4>' +
  '<a:accent5><a:srgbClr val="C00000"/></a:accent5><a:accent6><a:srgbClr val="0F9ED5"/></a:accent6><a:hlink><a:srgbClr val="1355FF"/></a:hlink>' +
  '<a:folHlink><a:srgbClr val="7B2FBE"/></a:folHlink></a:clrScheme>';
const JAPANESE_RPR = (theme: string) =>
  `<w:rFonts w:eastAsiaTheme="${theme}" w:hint="eastAsia"/><w:lang w:val="en-US" w:eastAsia="ja-JP"/>`;

export const section: SectionDocuments = {
  documents: [
    {
      rowId: '3.01',
      slug: 'paragraph-styles',
      title: 'Paragraph styles test',
      styles: addStyles(
        style('Callout', 'Callout', {
          next: 'Normal',
          pPr:
            '<w:pBdr><w:left w:val="single" w:sz="24" w:space="8" w:color="1355FF"/></w:pBdr>' +
            `${fill('EEF3FF')}<w:spacing w:before="120" w:after="240"/><w:ind w:left="360" w:right="360"/>`,
          rPr: `<w:rFonts w:ascii="Georgia" w:hAnsi="Georgia"/>${ITALIC}<w:color w:val="1F3864"/>${sz(26)}`,
        }),
        style('Compact', 'Compact', { pPr: '<w:spacing w:after="0" w:line="240" w:lineRule="auto"/>', rPr: sz(20) }),
        style('Banner', 'Banner', {
          pPr:
            '<w:pBdr><w:top w:val="single" w:sz="12" w:space="4" w:color="1355FF"/><w:bottom w:val="single" w:sz="12" w:space="4" w:color="1355FF"/></w:pBdr>' +
            '<w:spacing w:before="240" w:after="240"/><w:jc w:val="center"/>',
          rPr: `${BOLD}<w:caps/><w:color w:val="1355FF"/><w:spacing w:val="40"/>${sz(32)}`,
        }),
      ),
      groups: [
        group(
          'Custom paragraph styles',
          styled('Banner', ['I am the Banner style']),
          styled('Callout', [
            'I am the Callout style: Georgia italic, a blue left border, light blue shading and indents.',
          ]),
          styled('Compact', ['I am the Compact style: 10 pt, single spaced, no space after.']),
          styled('Compact', ['I am a second Compact paragraph.']),
          styled('Compact', ['I am a third Compact paragraph.']),
        ),
        group(
          'Direct formatting over a style',
          styled(
            'Callout',
            [run('<w:color w:val="FF0000"/>', 'I am the Callout style with direct red text and centering.')],
            '<w:jc w:val="center"/>',
          ),
          styled('Banner', [run('<w:caps w:val="0"/>', 'I am the Banner style with all caps turned off directly')]),
        ),
        group(
          'A style the document does not define',
          styled('SuperDocUndefined', ['I reference a paragraph style that is not defined in the document.']),
        ),
      ],
    },
    {
      rowId: '3.02',
      slug: 'character-styles',
      title: 'Character styles test',
      styles: addStyles(
        style('Keyword', 'Keyword', {
          type: 'character',
          rPr: `<w:rFonts w:ascii="Courier New" w:hAnsi="Courier New"/>${BOLD}<w:color w:val="7B2FBE"/>${fill('F3E8FF')}`,
        }),
        style('Marker', 'Marker', { type: 'character', rPr: '<w:color w:val="C00000"/><w:u w:val="double"/>' }),
        style('MarkerLarge', 'Marker Large', { type: 'character', basedOn: 'Marker', rPr: sz(32) }),
        style('BoldRun', 'Bold Run', { type: 'character', rPr: BOLD }),
        style('BoldParagraph', 'Bold Paragraph', { rPr: BOLD }),
      ),
      groups: [
        group(
          'Custom character styles',
          example(rStyle('Keyword'), 'Keyword style'),
          example(rStyle('Marker'), 'Marker style'),
          example(rStyle('MarkerLarge'), 'Marker Large style, based on Marker'),
        ),
        group(
          'Direct formatting over a character style',
          example(rStyle('Keyword', `${ITALIC}<w:color w:val="00A651"/>`), 'Keyword style with direct green italic'),
          example(rStyle('Marker', '<w:u w:val="none"/>'), 'Marker style with its underline removed directly'),
        ),
        group(
          'Bold character style in a bold paragraph style',
          plain(['I am a Normal paragraph with ', run(rStyle('BoldRun'), 'the Bold Run character style'), ' in it.']),
          styled('BoldParagraph', [
            'I am bold from my paragraph style, ',
            run(rStyle('BoldRun'), 'this run adds the Bold Run character style'),
            ', and ',
            run(BOLD, 'this run adds direct bold'),
            '.',
          ]),
        ),
      ],
    },
    {
      rowId: '3.03',
      slug: 'linked-styles',
      title: 'Linked styles test',
      styles: addStyles(
        style('Note', 'Note', {
          next: 'Normal',
          link: 'NoteChar',
          pPr:
            '<w:pBdr><w:left w:val="single" w:sz="18" w:space="6" w:color="7B2FBE"/></w:pBdr>' +
            '<w:spacing w:before="120" w:after="120"/><w:ind w:left="360"/>',
          rPr: `<w:rFonts w:ascii="Georgia" w:hAnsi="Georgia"/>${BOLD}<w:color w:val="7B2FBE"/>`,
        }),
        style('NoteChar', 'Note Char', {
          type: 'character',
          link: 'Note',
          rPr: `<w:rFonts w:ascii="Georgia" w:hAnsi="Georgia"/>${BOLD}<w:color w:val="7B2FBE"/>`,
        }),
      ),
      groups: [
        group(
          'Paragraph half of the linked Note style',
          styled('Note', [
            'I am a whole paragraph in the Note style: an indent, a purple border and bold purple Georgia.',
          ]),
        ),
        group(
          'Character half of the same style',
          item('I am ', run(rStyle('NoteChar'), 'the Note Char half'), ' applied to part of a list item example.'),
          plain(['I am a Normal paragraph with ', run(rStyle('NoteChar'), 'the Note Char half'), ' in the middle.']),
        ),
        group(
          'Character half inside its own paragraph style',
          styled('Note', [
            'I am a Note paragraph, and ',
            run(rStyle('NoteChar'), 'this run also carries Note Char'),
            '.',
          ]),
        ),
      ],
    },
    {
      rowId: '3.04',
      slug: 'table-styles',
      title: 'Table styles test',
      styles: addStyles(TABLE_STYLE),
      groups: [
        group(
          'Header row, total row, first column and banded rows',
          styledTable(HEADER_TOTAL_FIRST_COLUMN, SALES),
          note('Table style SuperDoc Grid with header row, total row, first column and banded rows turned on.'),
        ),
        group(
          'The same style with banded columns and last column only',
          styledTable(look('0300', [0, 0, 0, 1, 1, 0]), SALES),
          note('The same table style with only banded columns and last column turned on.'),
        ),
        group(
          'Direct formatting over the table style',
          styledTable(HEADER_TOTAL_FIRST_COLUMN, [
            SALES[0],
            SALES[1],
            ['South', '98', { text: '110', tcPr: fill('FFD966'), rPr: '<w:color w:val="C00000"/>' }, '208'],
            SALES[3],
            SALES[4],
          ]),
          note('One cell has direct yellow shading and red text over the banded row.'),
        ),
      ],
    },
    {
      rowId: '3.05',
      slug: 'list-styles',
      title: 'List styles test',
      styles: addStyles(
        `<w:style w:type="numbering" w:customStyle="1" w:styleId="${LIST_STYLE_ID}"><w:name w:val="SuperDoc Outline"/><w:uiPriority w:val="99"/><w:pPr><w:numPr><w:numId w:val="100"/></w:numPr></w:pPr></w:style>`,
      ),
      numbering: {
        abstractNums:
          `<w:abstractNum w:abstractNumId="100"><w:nsid w:val="5D3A0F10"/><w:multiLevelType w:val="multilevel"/><w:styleLink w:val="${LIST_STYLE_ID}"/>` +
          listLevel(0, 'upperRoman', '%1.', 720, `${BOLD}<w:color w:val="1355FF"/>`) +
          listLevel(1, 'upperLetter', '%2.', 1440) +
          listLevel(2, 'decimal', '%3)', 2160, '<w:color w:val="7B2FBE"/>') +
          '</w:abstractNum>' +
          `<w:abstractNum w:abstractNumId="101"><w:nsid w:val="5D3A0F11"/><w:multiLevelType w:val="multilevel"/><w:numStyleLink w:val="${LIST_STYLE_ID}"/></w:abstractNum>`,
        nums:
          '<w:num w:numId="100"><w:abstractNumId w:val="100"/></w:num>' +
          '<w:num w:numId="101"><w:abstractNumId w:val="101"/></w:num>' +
          '<w:num w:numId="102"><w:abstractNumId w:val="101"/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="1"/></w:lvlOverride></w:num>',
      },
      groups: [
        group(
          'A list numbered through the SuperDoc Outline list style',
          listItem(0, 101, 'I am level 1 of a list whose numbering comes from a list style.'),
          listItem(1, 101, 'I am level 2.'),
          listItem(2, 101, 'I am level 3.'),
          listItem(2, 101, 'I am level 3 again.'),
          listItem(1, 101, 'I am level 2 again.'),
          listItem(0, 101, 'I am level 1 again.'),
        ),
        group(
          'A second list with the same list style, restarted',
          listItem(0, 102, 'I start again at I.'),
          listItem(1, 102, 'I am level 2.'),
          listItem(0, 102, 'I am level 1 again.'),
        ),
      ],
    },
    {
      rowId: '3.06',
      slug: 'built-in-paragraph-styles',
      title: 'Built-in paragraph styles test',
      styles: addStyles(...BUILT_IN_PARAGRAPH_STYLES),
      groups: [
        group(
          'Title, subtitle and headings',
          styled('Title', ['Title style']),
          styled('Subtitle', ['Subtitle style']),
          ...[2, 3, 4, 5, 6, 7, 8, 9].map((level) => styled(`Heading${level}`, [`Heading ${level} style`])),
        ),
        group(
          'Quotes, caption and table of contents',
          styled('Quote', ['Quote style: a centered italic quotation.']),
          styled('IntenseQuote', ['Intense Quote style: a quotation between two rules.']),
          styled('Caption', ['Figure 1: Caption style']),
          ...['Chapter 1 (TOC 1 style)', 'Section 1.1 (TOC 2 style)', 'Topic 1.1.1 (TOC 3 style)'].map((text, index) =>
            plain([text, { xml: '<w:r><w:tab/></w:r>' }, String(index + 1)], {
              pPr: `<w:pStyle w:val="TOC${index + 1}"/><w:tabs><w:tab w:val="right" w:leader="dot" w:pos="9350"/></w:tabs>`,
            }),
          ),
        ),
        group(
          'Normal and List Paragraph',
          plain(['Normal style paragraph.']),
          item('List Paragraph style in a numbered list.'),
        ),
      ],
    },
    {
      rowId: '3.07',
      slug: 'built-in-character-styles',
      title: 'Built-in character styles test',
      styles: addStyles(...BUILT_IN_CHARACTER_STYLES),
      groups: [
        group(
          'Built-in character styles',
          example(rStyle('Strong'), 'Strong'),
          example(rStyle('Emphasis'), 'Emphasis'),
          example(rStyle('SubtleEmphasis'), 'Subtle Emphasis'),
          example(rStyle('IntenseEmphasis'), 'Intense Emphasis'),
          example(rStyle('SubtleReference'), 'Subtle Reference'),
          example(rStyle('IntenseReference'), 'Intense Reference'),
          example(rStyle('BookTitle'), 'Book Title'),
          example(rStyle('Hyperlink'), 'Hyperlink'),
        ),
        group(
          'Built-in character styles with direct formatting',
          item('I am ', run(rStyle('Strong', '<w:color w:val="C00000"/>'), 'Strong with direct red'), ' example.'),
          item(
            'I am ',
            run(rStyle('Emphasis', '<w:i w:val="0"/><w:iCs w:val="0"/>'), 'Emphasis with italic turned off directly'),
            ' example.',
          ),
        ),
      ],
    },
    {
      rowId: '3.08',
      slug: 'style-inheritance',
      title: 'Style inheritance test',
      styles: (xml) =>
        addStyles(
          style('BaseStyle', 'Base Style', {
            next: 'ChildStyle',
            pPr: '<w:ind w:left="720"/>',
            rPr: `<w:rFonts w:ascii="Georgia" w:hAnsi="Georgia"/>${BOLD}<w:color w:val="1355FF"/>`,
          }),
          style('ChildStyle', 'Child Style', {
            basedOn: 'BaseStyle',
            pPr: '<w:ind w:firstLine="720"/>',
            rPr: `<w:b w:val="0"/><w:bCs w:val="0"/>${ITALIC}${sz(28)}`,
          }),
          style('GrandchildStyle', 'Grandchild Style', {
            basedOn: 'ChildStyle',
            rPr: '<w:color w:val="C00000"/><w:u w:val="single"/>',
          }),
          style('NoBaseStyle', 'No Base Style', { basedOn: '', rPr: '<w:smallCaps/>' }),
          style('AccentChar', 'Accent Char', { type: 'character', rPr: '<w:color w:val="7B2FBE"/>' }),
          style('AccentStrongChar', 'Accent Strong Char', { type: 'character', basedOn: 'AccentChar', rPr: BOLD }),
        )(
          replaceOnce(
            xml,
            /<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"\/><w:qFormat\/><\/w:style>/u,
            '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/><w:rPr><w:color w:val="0F766E"/></w:rPr></w:style>',
          ),
        ),
      groups: [
        group(
          'A chain of based-on paragraph styles',
          plain(['I am Normal. In this document the Normal style is teal, so styles based on it start out teal.']),
          styled('BaseStyle', [
            'I am Base Style, based on Normal: Georgia, bold and blue, with a 0.5 inch left indent. I wrap onto a second line.',
          ]),
          styled('ChildStyle', [
            'I am Child Style, based on Base Style: I add italic, 14 pt and a 0.5 inch first-line indent and turn bold off.',
          ]),
          styled('GrandchildStyle', [
            'I am Grandchild Style, based on Child Style: I add an underline and change the color to red.',
          ]),
        ),
        group(
          'A style based on nothing',
          styled('NoBaseStyle', [
            'I am No Base Style. I am not based on Normal, so I get only the document defaults plus my own small caps.',
          ]),
        ),
        group(
          'A character style based on another',
          item(
            'I am ',
            run(rStyle('AccentChar'), 'Accent Char'),
            ' and ',
            run(rStyle('AccentStrongChar'), 'Accent Strong Char, based on Accent Char'),
            ' example.',
          ),
        ),
      ],
    },
    {
      rowId: '3.10',
      slug: 'themes',
      title: 'Themes test',
      theme: (xml) =>
        replaceOnce(
          replaceOnce(
            replaceOnce(xml, /<a:clrScheme name="Office">[\s\S]*?<\/a:clrScheme>/u, THEME_COLORS),
            /<a:majorFont><a:latin typeface="Aptos Display"[^>]*\/>/u,
            '<a:majorFont><a:latin typeface="Georgia"/>',
          ),
          /<a:minorFont><a:latin typeface="Aptos"[^>]*\/>/u,
          '<a:minorFont><a:latin typeface="Courier New"/>',
        ),
      settings: (xml) =>
        replaceOnce(
          xml,
          /<w:themeFontLang w:val="en-US"\/>/u,
          '<w:themeFontLang w:val="en-US" w:eastAsia="ja-JP" w:bidi="ar-SA"/>',
        ),
      styles: addStyles(
        style('ThemeHeading', 'Theme Heading', {
          next: 'Normal',
          pPr: '<w:pBdr><w:bottom w:val="single" w:sz="12" w:space="1" w:color="F28C28" w:themeColor="accent2"/></w:pBdr>',
          rPr: `<w:rFonts w:asciiTheme="majorHAnsi" w:hAnsiTheme="majorHAnsi"/>${BOLD}<w:color w:val="1355FF" w:themeColor="accent1"/>${sz(32)}`,
        }),
      ),
      groups: [
        group(
          'Theme colors from this document color scheme',
          example('<w:color w:val="1355FF" w:themeColor="accent1"/>', 'Accent 1 (blue in this theme)'),
          example('<w:color w:val="F28C28" w:themeColor="accent2"/>', 'Accent 2 (orange in this theme)'),
          example('<w:color w:val="00A651" w:themeColor="accent3"/>', 'Accent 3 (green in this theme)'),
          example('<w:color w:val="7B2FBE" w:themeColor="accent4"/>', 'Accent 4 (purple in this theme)'),
          example('<w:color w:val="A1BBFF" w:themeColor="accent1" w:themeTint="66"/>', 'Accent 1, lighter 60%'),
          example('<w:color w:val="FF0000" w:themeColor="accent3"/>', 'Accent 3 with a stale red cached value'),
        ),
        group(
          'Theme shading and borders',
          plain(['I am Accent 4, lighter 80% shading above an Accent 2 border.'], {
            pPr:
              '<w:pBdr><w:bottom w:val="single" w:sz="12" w:space="1" w:color="F28C28" w:themeColor="accent2"/></w:pBdr>' +
              '<w:shd w:val="clear" w:color="auto" w:fill="E5D5F2" w:themeFill="accent4" w:themeFillTint="33"/>',
          }),
        ),
        group(
          'Theme fonts from this document font scheme',
          example('<w:rFonts w:asciiTheme="minorHAnsi" w:hAnsiTheme="minorHAnsi"/>', 'body theme font (Courier New)'),
          example('<w:rFonts w:asciiTheme="majorHAnsi" w:hAnsiTheme="majorHAnsi"/>', 'heading theme font (Georgia)'),
        ),
        group(
          'Script theme fonts chosen by w:themeFontLang',
          item('I am ', run(JAPANESE_RPR('minorEastAsia'), JAPANESE), ' body Japanese theme font (Yu Mincho) example.'),
          item(
            'I am ',
            run(JAPANESE_RPR('majorEastAsia'), JAPANESE),
            ' heading Japanese theme font (Yu Gothic Light) example.',
          ),
          item(
            'I am ',
            run('<w:rFonts w:cstheme="minorBidi"/><w:rtl/>', ARABIC),
            ' body Arabic theme font (Arial) example.',
          ),
          item(
            'I am ',
            run('<w:rFonts w:cstheme="majorBidi"/><w:rtl/>', ARABIC),
            ' heading Arabic theme font (Times New Roman) example.',
          ),
        ),
        group(
          'A style that uses the theme',
          styled('ThemeHeading', ['Theme Heading style: heading theme font in Accent 1']),
        ),
      ],
    },
  ],
  rowsWithoutDocuments: {},
};
