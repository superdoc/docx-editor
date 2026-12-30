import {
  block,
  escapeXml,
  group,
  HEADER_FOOTER_REFERENCES,
  item,
  LETTER_PAGE,
  plain,
  rawRun,
  replaceOnce,
  run,
  size,
  type Paragraph,
  type Run,
  type SectionDocuments,
} from './helpers.mts';

const RTL_AR = '<w:rtl/><w:lang w:bidi="ar-SA"/>';
const RTL_HE = '<w:rtl/><w:lang w:bidi="he-IL"/>';
const AR_PARAGRAPH = 'هذه فقرة من اليمين إلى اليسار تحتوي على نص عربي.';
const HE_PARAGRAPH = 'זוהי פסקה מימין לשמאל עם טקסט בעברית.';
const AR_SENTENCE = 'تمتد هذه الفقرة العربية على أكثر من سطر واحد حتى تظهر طريقة ضبط النص بين الهامشين.';
const AR_LONG = [AR_SENTENCE, AR_SENTENCE, AR_SENTENCE].join(' ');

const EA_FONT = '<w:rFonts w:eastAsia="MS Mincho" w:hint="eastAsia"/>';
const EA_LANG = '<w:lang w:val="en-US" w:eastAsia="ja-JP"/>';
const JP = `${EA_FONT}${EA_LANG}`;
const jp = (text: string, between = '') => run(`${EA_FONT}${between}${EA_LANG}`, text);

const TH_RPR = '<w:rFonts w:cs="Tahoma"/><w:cs/><w:lang w:bidi="th-TH"/>';
const TH_TEXT = [
  'ภาษาไทยเป็นภาษาที่ไม่มีการเว้นวรรคระหว่างคำ',
  'การตัดคำภาษาไทยต้องใช้พจนานุกรมเพื่อหาขอบเขตของคำ',
  'ภาษาไทยเป็นภาษาที่ไม่มีการเว้นวรรคระหว่างคำ',
  'การตัดคำภาษาไทยต้องใช้พจนานุกรมเพื่อหาขอบเขตของคำ',
].join(' ');

const GRAY_LABEL = '<w:color w:val="6B7280"/><w:sz w:val="18"/><w:szCs w:val="18"/>';
const label = (text: string): Paragraph =>
  plain([run(GRAY_LABEL, text)], { pPr: '<w:keepNext/><w:spacing w:before="120" w:after="0"/>' });
const note = (text: string): Paragraph => plain([run(GRAY_LABEL, text)], { pPr: '<w:spacing w:before="80"/>' });
const rtlParagraph = (runs: readonly Run[], extraPPr = ''): Paragraph =>
  plain(runs, { pPr: `<w:bidi/>${extraPPr}`, markRPr: '<w:rtl/>' });

const NARROW_BORDERS =
  '<w:pBdr><w:left w:val="single" w:sz="4" w:space="4" w:color="D0D7E2"/><w:right w:val="single" w:sz="4" w:space="4" w:color="D0D7E2"/></w:pBdr>';
const narrow = (widthTwips: number, flags = '', jc = '') =>
  `${NARROW_BORDERS}${flags}<w:ind w:left="0" w:right="${9360 - widthTwips}"/>${jc}`;
const TEN_CHARACTERS = 2420;

const GRID_BORDER = 'w:val="single" w:sz="4" w:space="0" w:color="9CA3AF"';
const TABLE_BORDERS = `<w:tblBorders>${['top', 'left', 'bottom', 'right', 'insideH', 'insideV']
  .map((name) => `<w:${name} ${GRID_BORDER}/>`)
  .join('')}</w:tblBorders>`;
const TABLE_LOOK =
  '<w:tblLook w:val="04A0" w:firstRow="1" w:lastRow="0" w:firstColumn="1" w:lastColumn="0" w:noHBand="0" w:noVBand="1"/>';

type Cell = { width: number; content: string; tcPr?: string };
const cellParagraph = (runs: string, pPr = '') => `<w:p><w:pPr>${pPr}<w:spacing w:after="0"/></w:pPr>${runs}</w:p>`;
const textRunXml = (text: string, rPr = '') =>
  `<w:r>${rPr ? `<w:rPr>${rPr}</w:rPr>` : ''}<w:t xml:space="preserve">${escapeXml(text)}</w:t></w:r>`;
const table = (tblPr: string, grid: readonly number[], rows: readonly (readonly Cell[])[], trPr = ''): Paragraph =>
  block(
    `<w:tbl><w:tblPr>${tblPr}</w:tblPr><w:tblGrid>${grid.map((width) => `<w:gridCol w:w="${width}"/>`).join('')}</w:tblGrid>` +
      rows
        .map(
          (row, index) =>
            `<w:tr>${index === 0 || !trPr ? '' : trPr}${row
              .map(
                (cell) =>
                  `<w:tc><w:tcPr><w:tcW w:w="${cell.width}" w:type="dxa"/>${cell.tcPr ?? ''}</w:tcPr>${cell.content}</w:tc>`,
              )
              .join('')}</w:tr>`,
        )
        .join('') +
      '</w:tbl>',
  );

const HEADER_FILL = '<w:shd w:val="clear" w:color="auto" w:fill="EEF3FF"/>';
const directionTable = (bidiVisual: boolean): Paragraph => {
  const widths = [1440, 2880, 4320];
  const header = widths.map((width, index) => ({
    width,
    tcPr: HEADER_FILL,
    content: cellParagraph(textRunXml(`Column ${index + 1} (${width / 1440} in)`, '<w:b/><w:bCs/>')),
  }));
  const arabic = ['واحد', 'اثنان', 'ثلاثة'].map((text, index) => ({
    width: widths[index],
    content: cellParagraph(textRunXml(text, RTL_AR), '<w:bidi/>'),
  }));
  const merged = [
    { width: 4320, tcPr: '<w:gridSpan w:val="2"/>', content: cellParagraph(textRunXml('Columns 1 and 2 merged')) },
    { width: 4320, content: cellParagraph(textRunXml('Column 3')) },
  ];
  return table(
    `${bidiVisual ? '<w:bidiVisual/>' : ''}<w:tblW w:w="8640" w:type="dxa"/><w:tblInd w:w="360" w:type="dxa"/>${TABLE_BORDERS}<w:tblLayout w:type="fixed"/>${TABLE_LOOK}`,
    widths,
    [header, arabic, merged],
  );
};

const DRAWING_NS =
  'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"';
const WPS_NS = 'xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"';
const BOX_EMU = 1143000;
function textBox(id: number, vert: string, paragraphs: string): Run {
  return rawRun(
    `<w:r><mc:AlternateContent ${WPS_NS}><mc:Choice Requires="wps"><w:drawing><wp:inline distT="0" distB="0" distL="114300" distR="114300" ${DRAWING_NS}>` +
      `<wp:extent cx="${BOX_EMU}" cy="${BOX_EMU}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:docPr id="${id}" name="Text Box ${id}"/><wp:cNvGraphicFramePr/>` +
      '<a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"><wps:wsp><wps:cNvSpPr txBox="1"/>' +
      `<wps:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${BOX_EMU}" cy="${BOX_EMU}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom>` +
      '<a:solidFill><a:srgbClr val="F5F7FF"/></a:solidFill><a:ln w="9525"><a:solidFill><a:srgbClr val="1355FF"/></a:solidFill></a:ln></wps:spPr>' +
      `<wps:txbx><w:txbxContent>${paragraphs}</w:txbxContent></wps:txbx>` +
      `<wps:bodyPr rot="0" vert="${vert}" wrap="square" lIns="91440" tIns="45720" rIns="91440" bIns="45720" anchor="t" anchorCtr="0"><a:noAutofit/></wps:bodyPr>` +
      '</wps:wsp></a:graphicData></a:graphic></wp:inline></w:drawing></mc:Choice></mc:AlternateContent></w:r>',
  );
}

const fieldCode = (instruction: string, rPr = JP) =>
  `<w:r><w:rPr>${rPr}</w:rPr><w:instrText xml:space="preserve">${escapeXml(instruction)}</w:instrText></w:r>`;
const eqField = (...codes: string[]): Run =>
  rawRun(`<w:r><w:fldChar w:fldCharType="begin"/></w:r>${codes.join('')}<w:r><w:fldChar w:fldCharType="end"/></w:r>`);
const enclosed = (shape: string, text: string): Run =>
  eqField(
    fieldCode(' eq \\o\\ac('),
    fieldCode(shape, `${EA_FONT}<w:position w:val="-4"/>${size(36)}${EA_LANG}`),
    fieldCode(`,${text})`),
  );
const SMALL_JP = `${EA_FONT}${size(12)}${EA_LANG}`;
const combined = (top: string, bottom: string): Run =>
  eqField(
    fieldCode(' eq \\o(\\s\\up 5('),
    fieldCode(top, SMALL_JP),
    fieldCode('),\\s\\do 1('),
    fieldCode(bottom, SMALL_JP),
    fieldCode('))'),
  );
const layout = (attributes: string) => `<w:eastAsianLayout ${attributes}/>`;
const verticalCell = (runs: string): Cell => ({
  width: 1440,
  tcPr: '<w:textDirection w:val="tbRlV"/>',
  content: cellParagraph(runs),
});

const kinsokuTest = (flags: string, text: string, width = TEN_CHARACTERS): Paragraph =>
  plain([run(JP, text)], { pPr: narrow(width, flags) });

const COUNTING = '一二三四五六七八九十。続きの行です。';

export const section: SectionDocuments = {
  documents: [
    {
      rowId: '4.01',
      slug: 'rtl-mixed-direction',
      title: 'Right-to-left and mixed-direction text test',
      groups: [
        group(
          'Right-to-left paragraphs (w:bidi)',
          label('Arabic, no alignment set'),
          rtlParagraph([run(RTL_AR, AR_PARAGRAPH)]),
          label('Hebrew, no alignment set'),
          rtlParagraph([run(RTL_HE, HE_PARAGRAPH)]),
          label('Arabic with w:jc="center"'),
          rtlParagraph([run(RTL_AR, AR_PARAGRAPH)], '<w:jc w:val="center"/>'),
          label('Arabic with w:jc="left"'),
          rtlParagraph([run(RTL_AR, AR_PARAGRAPH)], '<w:jc w:val="left"/>'),
          label('Arabic with a 1 inch w:ind w:left'),
          rtlParagraph([run(RTL_AR, AR_PARAGRAPH)], '<w:ind w:left="1440"/>'),
        ),
        group(
          'Mixed direction',
          label('Arabic paragraph with an English word and a number'),
          rtlParagraph([run(RTL_AR, 'هذا النص العربي يحتوي على كلمة '), 'English', run(RTL_AR, ' ورقم 2025.')]),
          label('Arabic paragraph with parentheses'),
          rtlParagraph([run(RTL_AR, 'النص بين القوسين (مثال) يجب أن ينعكس.')]),
          label('English paragraph with an Arabic phrase'),
          plain([
            'I am an English sentence with ',
            run(RTL_AR, 'مرحبا بالعالم'),
            ' inside it, followed by more English.',
          ]),
          label('English paragraph with Hebrew followed by a number'),
          plain(['The total is ', run(RTL_HE, 'סך הכול'), ' 42 units.']),
        ),
      ],
    },
    {
      rowId: '4.02',
      slug: 'rtl-tables',
      title: 'Right-to-left tables test',
      groups: [
        group(
          'Left-to-right table',
          directionTable(false),
          note('The table without w:bidiVisual, indented 0.25 inch.'),
        ),
        group(
          'Right-to-left table (w:bidiVisual)',
          directionTable(true),
          note('The same table with w:bidiVisual, indented 0.25 inch.'),
        ),
      ],
    },
    {
      rowId: '4.03',
      slug: 'rtl-section-layout',
      title: 'Right-to-left section layout test',
      sectionProperties:
        `<w:sectPr>${HEADER_FOOTER_REFERENCES}<w:pgSz w:w="12240" w:h="15840"/>` +
        '<w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="720"/>' +
        '<w:cols w:num="2" w:sep="1" w:space="720"/><w:bidi/><w:rtlGutter/><w:docGrid w:linePitch="360"/></w:sectPr>',
      groups: [
        group(
          'Column 1',
          plain([
            'I am in the first column. This section is right to left (w:bidi), so its columns run from right to left.',
          ]),
          rtlParagraph([run(RTL_AR, AR_PARAGRAPH)]),
          plain(['The page has a 0.5 inch gutter, and w:rtlGutter puts it on the right edge of the page.']),
          block('<w:p><w:r><w:br w:type="column"/></w:r></w:p>'),
        ),
        group(
          'Column 2',
          plain(['I am in the second column, which follows the first.']),
          rtlParagraph([run(RTL_AR, AR_PARAGRAPH)]),
        ),
      ],
    },
    {
      rowId: '4.05',
      slug: 'kashida-justification',
      title: 'Kashida justification test',
      groups: [
        group(
          'Arabic paragraphs, about three lines each',
          label('Justified (w:jc="both")'),
          rtlParagraph([run(RTL_AR, AR_LONG)], '<w:jc w:val="both"/>'),
          label('Low kashida (w:jc="lowKashida")'),
          rtlParagraph([run(RTL_AR, AR_LONG)], '<w:jc w:val="lowKashida"/>'),
          label('Medium kashida (w:jc="mediumKashida")'),
          rtlParagraph([run(RTL_AR, AR_LONG)], '<w:jc w:val="mediumKashida"/>'),
          label('High kashida (w:jc="highKashida")'),
          rtlParagraph([run(RTL_AR, AR_LONG)], '<w:jc w:val="highKashida"/>'),
        ),
      ],
    },
    {
      rowId: '4.07',
      slug: 'vertical-text',
      title: 'Vertical text test',
      pages: 2,
      groups: [
        group(
          'Table cells',
          table(
            `<w:tblW w:w="9360" w:type="dxa"/>${TABLE_BORDERS}<w:tblLayout w:type="fixed"/>${TABLE_LOOK}`,
            [2340, 2340, 2340, 2340],
            [
              ['lrTb', 'btLr', 'tbRl', 'tbRlV'].map((direction) => ({
                width: 2340,
                tcPr: HEADER_FILL,
                content: cellParagraph(
                  textRunXml(`w:textDirection="${direction}"`, '<w:sz w:val="18"/><w:szCs w:val="18"/>'),
                ),
              })),
              [
                { width: 2340, content: cellParagraph(textRunXml('I am horizontal text.')) },
                {
                  width: 2340,
                  tcPr: '<w:textDirection w:val="btLr"/>',
                  content: cellParagraph(textRunXml('I read bottom to top.')),
                },
                {
                  width: 2340,
                  tcPr: '<w:textDirection w:val="tbRl"/>',
                  content: cellParagraph(textRunXml('I read top to bottom.')),
                },
                {
                  width: 2340,
                  tcPr: '<w:textDirection w:val="tbRlV"/>',
                  content: cellParagraph(`${textRunXml('縦書きのセル', JP)}${textRunXml(' SuperDoc')}`),
                },
              ],
            ],
            '<w:trPr><w:trHeight w:val="2160" w:hRule="atLeast"/></w:trPr>',
          ),
        ),
        group(
          'Text boxes',
          plain([
            textBox(101, 'vert', cellParagraph(textRunXml('I am rotated 90 degrees (vert).'))),
            ' ',
            textBox(102, 'vert270', cellParagraph(textRunXml('I am rotated 270 degrees (vert270).'))),
            ' ',
            textBox(
              103,
              'eaVert',
              cellParagraph(`${textRunXml('縦書きのテキスト', JP)}${textRunXml(' SuperDoc (eaVert)')}`),
            ),
          ]),
          block(
            `<w:p><w:pPr><w:sectPr>${HEADER_FOOTER_REFERENCES}${LETTER_PAGE}<w:cols w:space="720"/><w:docGrid w:linePitch="360"/></w:sectPr></w:pPr></w:p>`,
          ),
        ),
        group(
          'Vertical page (w:textDirection="tbRl")',
          plain([jp('これは縦書きのページです。')]),
          plain([jp('日本語の文章は上から下へ、右から左へ流れます。')]),
          plain(['I am English text on a vertical page.']),
          plain([jp('2025年1月15日')]),
        ),
      ],
      sectionProperties: `<w:sectPr>${HEADER_FOOTER_REFERENCES}${LETTER_PAGE}<w:cols w:space="720"/><w:textDirection w:val="tbRl"/><w:docGrid w:linePitch="360"/></w:sectPr>`,
    },
    {
      rowId: '4.09',
      slug: 'emphasis-marks',
      title: 'Emphasis marks test',
      groups: [
        group(
          'Emphasis marks on Japanese text',
          ...['dot', 'comma', 'circle', 'underDot'].map((mark) =>
            item('I am ', jp('こんにちは', `<w:em w:val="${mark}"/>`), ` with a ${mark} emphasis mark example.`),
          ),
        ),
        group(
          'Emphasis marks on Latin text',
          ...['dot', 'circle', 'underDot'].map((mark) =>
            item('I am ', run(`<w:em w:val="${mark}"/>`, 'emphasized'), ` with a ${mark} emphasis mark example.`),
          ),
        ),
        group(
          'Turned off inside marked text',
          item(
            'I am ',
            jp('強調', '<w:em w:val="dot"/>'),
            jp('なし', '<w:em w:val="none"/>'),
            jp('強調', '<w:em w:val="dot"/>'),
            ' example.',
          ),
        ),
      ],
    },
    {
      rowId: '4.10',
      slug: 'east-asian-layout',
      title: 'East Asian layout effects test',
      groups: [
        group(
          'Enclose characters (EQ \\o\\ac field)',
          item('I am ', enclosed('○', '字'), ' a circle around a character example.'),
          item('I am ', enclosed('□', '秘'), ' a square around a character example.'),
          item('I am ', enclosed('◇', 'A'), ' a diamond around a letter example.'),
        ),
        group(
          'Combine characters (EQ \\o field)',
          item('I am ', combined('株式', '会社'), ' four characters combined into one space example.'),
        ),
        group(
          'Two lines in one (w:eastAsianLayout w:combine)',
          item(
            'I am ',
            run(`${JP}${layout('w:id="1" w:combine="1"')}`, '上の行と下の行'),
            ' with no brackets example.',
          ),
          item(
            'I am ',
            run(`${JP}${layout('w:id="2" w:combine="1" w:combineBrackets="round"')}`, '二行で表示する'),
            ' in round brackets example.',
          ),
          item(
            'I am ',
            run(`${JP}${layout('w:id="3" w:combine="1" w:combineBrackets="square"')}`, '二行で表示する'),
            ' in square brackets example.',
          ),
        ),
        group(
          'Horizontal in vertical (w:eastAsianLayout w:vert)',
          table(
            `<w:tblW w:w="2880" w:type="dxa"/>${TABLE_BORDERS}<w:tblLayout w:type="fixed"/>${TABLE_LOOK}`,
            [1440, 1440],
            [
              ['With w:vert', 'Without'].map((text) => ({
                width: 1440,
                tcPr: HEADER_FILL,
                content: cellParagraph(textRunXml(text, '<w:sz w:val="18"/><w:szCs w:val="18"/>')),
              })),
              [
                verticalCell(
                  textRunXml('今日は', JP) +
                    textRunXml('12', `${EA_FONT}${EA_LANG}${layout('w:id="4" w:vert="1"')}`) +
                    textRunXml('月', JP) +
                    textRunXml('25', `${EA_FONT}${EA_LANG}${layout('w:id="5" w:vert="1"')}`) +
                    textRunXml('日です', JP),
                ),
                verticalCell(textRunXml('今日は12月25日です', JP)),
              ],
            ],
            '<w:trPr><w:trHeight w:val="2160" w:hRule="atLeast"/></w:trPr>',
          ),
          note('Both cells use w:textDirection="tbRlV".'),
        ),
      ],
    },
    {
      rowId: '4.11',
      slug: 'line-break-rules',
      title: 'Line-break rules test',
      groups: [
        group(
          'Kinsoku and hanging punctuation (10 characters fit per line)',
          label('Kinsoku on, hanging punctuation off'),
          kinsokuTest('<w:kinsoku/><w:overflowPunct w:val="0"/>', COUNTING),
          label('Kinsoku on, hanging punctuation on (w:overflowPunct)'),
          kinsokuTest('<w:kinsoku/><w:overflowPunct/>', COUNTING),
          label('Kinsoku off, hanging punctuation off'),
          kinsokuTest('<w:kinsoku w:val="0"/><w:overflowPunct w:val="0"/>', COUNTING),
        ),
        group(
          'Latin word wrap inside Japanese text',
          label('Word wrap on (Latin words move whole to the next line)'),
          kinsokuTest('<w:wordWrap/>', '日本語の文章にinternationalizationという単語があります。'),
          label('Word wrap off (w:wordWrap w:val="0")'),
          kinsokuTest('<w:wordWrap w:val="0"/>', '日本語の文章にinternationalizationという単語があります。'),
        ),
      ],
    },
    {
      rowId: '4.12',
      slug: 'asian-spacing-compression',
      title: 'Asian spacing and punctuation compression test',
      settings: (xml) =>
        replaceOnce(
          xml,
          /<w:characterSpacingControl w:val="doNotCompress"\/>/u,
          '<w:characterSpacingControl w:val="compressPunctuation"/>',
        ),
      groups: [
        group(
          'Space between Japanese and Latin text (w:autoSpaceDE)',
          label('On'),
          plain([run(JP, '日本語とEnglishの間')], { pPr: '<w:autoSpaceDE/>' }),
          label('Off'),
          plain([run(JP, '日本語とEnglishの間')], { pPr: '<w:autoSpaceDE w:val="0"/>' }),
        ),
        group(
          'Space between Japanese and numbers (w:autoSpaceDN)',
          label('On'),
          plain([run(JP, '価格は1500円です')], { pPr: '<w:autoSpaceDN/>' }),
          label('Off'),
          plain([run(JP, '価格は1500円です')], { pPr: '<w:autoSpaceDN w:val="0"/>' }),
        ),
        group(
          'Punctuation compression (document set to compress punctuation)',
          plain([run(JP, '「括弧」、（丸括弧）。「引用」と『二重括弧』。')]),
        ),
        group(
          'Opening bracket at the start of a line (w:topLinePunct)',
          label('On'),
          plain([run(JP, '「行頭の括弧」です。')], { pPr: '<w:topLinePunct/>' }),
          label('Off'),
          plain([run(JP, '「行頭の括弧」です。')], { pPr: '<w:topLinePunct w:val="0"/>' }),
        ),
      ],
    },
    {
      rowId: '4.13',
      slug: 'document-grid',
      title: 'Document grid test',
      sectionProperties: `<w:sectPr>${HEADER_FOOTER_REFERENCES}${LETTER_PAGE}<w:cols w:space="720"/><w:docGrid w:type="linesAndChars" w:linePitch="400" w:charSpace="4096"/></w:sectPr>`,
      groups: [
        group(
          'Japanese text on a 36-character grid',
          plain([run(JP, '一二三四五六七八九十一二三四五六七八九十一二三四五六七八九十一二三四五六')]),
          plain([
            run(
              JP,
              '文書グリッドを使うと、一行の文字数と一ページの行数が決まります。この段落は二行以上に折り返されるので、文字が格子に揃う様子が見えます。',
            ),
          ]),
        ),
        group(
          'Latin text on a 20 pt line grid',
          plain([
            'I am a Latin paragraph on the line grid. I am long enough to wrap onto a second line, so my lines sit on the grid.',
          ]),
          plain([run(size(18), 'I am 9 pt text, and my line still takes one grid line.')]),
          plain([run(size(40), 'I am 20 pt text.')]),
        ),
        group(
          'Snap to grid off (w:snapToGrid w:val="0")',
          plain(
            [
              'I am a Latin paragraph that ignores the grid. I am long enough to wrap onto a second line, so my spacing shows.',
            ],
            {
              pPr: '<w:snapToGrid w:val="0"/>',
            },
          ),
          plain([run(JP, '文書グリッドを無視する段落です。')], { pPr: '<w:snapToGrid w:val="0"/>' }),
        ),
      ],
    },
    {
      rowId: '4.17',
      slug: 'thai-line-breaking',
      title: 'Thai line breaking and distributed justification test',
      groups: [
        group(
          'Thai text in a 3.5 inch column',
          label('Left aligned (line breaks between words)'),
          plain([run(TH_RPR, TH_TEXT)], { pPr: narrow(5040, '', '<w:jc w:val="left"/>') }),
          label('Justified (w:jc="both")'),
          plain([run(TH_RPR, TH_TEXT)], { pPr: narrow(5040, '', '<w:jc w:val="both"/>') }),
          label('Thai distributed (w:jc="thaiDistribute")'),
          plain([run(TH_RPR, TH_TEXT)], { pPr: narrow(5040, '', '<w:jc w:val="thaiDistribute"/>') }),
          label('Distributed (w:jc="distribute")'),
          plain([run(TH_RPR, TH_TEXT)], { pPr: narrow(5040, '', '<w:jc w:val="distribute"/>') }),
        ),
      ],
    },
  ],
  rowsWithoutDocuments: {},
};
