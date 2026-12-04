import {
  escapeXml,
  group,
  plain,
  replaceOnce,
  run,
  size,
  type Paragraph,
  type Run,
  type SectionDocuments,
} from './helpers.mts';

type Level = {
  format: string;
  text: string;
  start?: number;
  restart?: number;
  pStyle?: string;
  isLgl?: boolean;
  suff?: 'tab' | 'space' | 'nothing';
  picture?: number;
  jc?: 'left' | 'center' | 'right';
  left?: number;
  hanging?: number;
  rPr?: string;
};

const SYMBOL = '<w:rFonts w:ascii="Symbol" w:hAnsi="Symbol" w:hint="default"/>';
const WINGDINGS = '<w:rFonts w:ascii="Wingdings" w:hAnsi="Wingdings" w:hint="default"/>';
const COURIER = '<w:rFonts w:ascii="Courier New" w:hAnsi="Courier New" w:cs="Courier New" w:hint="default"/>';
const ARIAL = '<w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:hint="default"/>';
const COMPACT = '<w:spacing w:after="0" w:line="240" w:lineRule="auto"/>';
const XML_DECLARATION = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

function levelXml(ilvl: number, level: Level): string {
  const left = level.left ?? 792 + 432 * ilvl;
  const hanging = level.hanging ?? 432;
  const indent = hanging > 0 ? `w:hanging="${hanging}"` : 'w:firstLine="0"';
  return [
    `<w:lvl w:ilvl="${ilvl}"><w:start w:val="${level.start ?? 1}"/><w:numFmt w:val="${level.format}"/>`,
    level.restart === undefined ? '' : `<w:lvlRestart w:val="${level.restart}"/>`,
    level.pStyle ? `<w:pStyle w:val="${level.pStyle}"/>` : '',
    level.isLgl ? '<w:isLgl/>' : '',
    level.suff ? `<w:suff w:val="${level.suff}"/>` : '',
    `<w:lvlText w:val="${escapeXml(level.text)}"/>`,
    level.picture === undefined ? '' : `<w:lvlPicBulletId w:val="${level.picture}"/>`,
    `<w:lvlJc w:val="${level.jc ?? 'left'}"/><w:pPr><w:ind w:left="${left}" ${indent}/></w:pPr>`,
    level.rPr ? `<w:rPr>${level.rPr}</w:rPr>` : '',
    '</w:lvl>',
  ].join('');
}

const abstractNum = (id: number, levels: readonly Level[]): string =>
  `<w:abstractNum w:abstractNumId="${id}"><w:multiLevelType w:val="${levels.length > 1 ? 'multilevel' : 'singleLevel'}"/>` +
  `${levels.map((level, ilvl) => levelXml(ilvl, level)).join('')}</w:abstractNum>`;

const num = (numId: number, abstractNumId: number, overrides = ''): string =>
  `<w:num w:numId="${numId}"><w:abstractNumId w:val="${abstractNumId}"/>${overrides}</w:num>`;

const startOverride = (value: number): string =>
  `<w:lvlOverride w:ilvl="0"><w:startOverride w:val="${value}"/></w:lvlOverride>`;

const lists = (...definitions: (readonly Level[])[]) => ({
  abstractNums: definitions.map((levels, index) => abstractNum(100 + index, levels)).join(''),
  nums: definitions.map((_, index) => num(100 + index, 100 + index)).join(''),
});

const li = (
  numId: number,
  ilvl: number,
  content: string | readonly Run[],
  options: { pPr?: string; markRPr?: string } = {},
): Paragraph =>
  plain(typeof content === 'string' ? [content] : content, {
    pPr: `<w:pStyle w:val="ListParagraph"/><w:numPr><w:ilvl w:val="${ilvl}"/><w:numId w:val="${numId}"/></w:numPr>${options.pPr ?? ''}`,
    ...(options.markRPr ? { markRPr: options.markRPr } : {}),
  });

const items = (numId: number, ...texts: string[]): Paragraph[] => texts.map((text) => li(numId, 0, text));

const bullet = (text: string, rPr: string): Level => ({ format: 'bullet', text, rPr });

const field = (instruction: string, result: string): Run => ({
  xml:
    '<w:r><w:fldChar w:fldCharType="begin"/></w:r>' +
    `<w:r><w:instrText xml:space="preserve"> ${escapeXml(instruction)} </w:instrText></w:r>` +
    '<w:r><w:fldChar w:fldCharType="separate"/></w:r>' +
    `<w:r><w:t xml:space="preserve">${escapeXml(result)}</w:t></w:r>` +
    '<w:r><w:fldChar w:fldCharType="end"/></w:r>',
});

const STANDARD_BULLETS: readonly Level[] = Array.from(
  { length: 9 },
  (_, ilvl) => [bullet('', SYMBOL), bullet('o', COURIER), bullet('', WINGDINGS)][ilvl % 3],
);

const pictureBullet = (id: number): string =>
  `<w:numPicBullet w:numPicBulletId="${id}"><w:pict><v:shape id="_x0000_i${1025 + id}" type="#_x0000_t75" ` +
  `style="width:9pt;height:9pt" o:bullet="t"><v:imagedata r:id="rId${id + 1}" o:title=""/></v:shape></w:pict></w:numPicBullet>`;

const PICTURE_NUMBERING =
  `${XML_DECLARATION}<w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" ` +
  'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" ' +
  'xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office">' +
  pictureBullet(0) +
  pictureBullet(1) +
  abstractNum(
    100,
    [0, 1].map((picture) => ({ format: 'bullet', text: '', picture, rPr: SYMBOL })),
  ) +
  num(100, 100) +
  '</w:numbering>';

const IMAGE_RELATIONSHIP = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/image';
const PICTURE_RELATIONSHIPS =
  `${XML_DECLARATION}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
  `<Relationship Id="rId1" Type="${IMAGE_RELATIONSHIP}" Target="media/picture-bullet-blue-circle.png"/>` +
  `<Relationship Id="rId2" Type="${IMAGE_RELATIONSHIP}" Target="media/picture-bullet-orange-diamond.png"/>` +
  '</Relationships>';

const LOCALE_FORMATS: readonly (readonly [string, string])[] = [
  ['ideographDigital', '一, 二'],
  ['decimalEnclosedCircle', '①, ②'],
  ['iroha', 'イ, ロ'],
  ['aiueo', 'ア, イ'],
  ['koreanDigital', '일, 이'],
  ['koreanCounting', '일, 이'],
  ['chineseLegalSimplified', '壹, 贰'],
  ['hebrew1', 'א, ב'],
  ['arabicAbjad', 'أ, ب'],
  ['thaiLetters', 'ก, ข'],
  ['hindiVowels', 'क, ख'],
  ['russianLower', 'а, б'],
];

const localeList = (index: number): Paragraph[] => {
  const [format, sample] = LOCALE_FORMATS[index];
  return [
    li(100 + index, 0, `${format} (${sample})`, { pPr: COMPACT }),
    li(100 + index, 0, `${format}, second item`, { pPr: COMPACT }),
  ];
};

const NINE_LEVELS: readonly Level[] = Array.from({ length: 9 }, (_, ilvl) => ({
  format: ['decimal', 'lowerLetter', 'lowerRoman'][ilvl % 3],
  text: `%${ilvl + 1}.`,
}));

const ARTICLE: Level = { format: 'upperRoman', text: 'Article %1.', left: 1872, hanging: 1440 };
const SECTION: Level = { format: 'decimal', text: 'Section %1.%2', left: 2592, hanging: 1440 };

const HEADING_STYLES =
  '<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/>' +
  '<w:next w:val="Normal"/><w:uiPriority w:val="9"/><w:unhideWhenUsed/><w:qFormat/><w:pPr><w:keepNext/><w:keepLines/>' +
  '<w:numPr><w:numId w:val="103"/></w:numPr><w:spacing w:before="120" w:after="60"/><w:outlineLvl w:val="1"/></w:pPr>' +
  '<w:rPr><w:b/><w:bCs/><w:color w:val="1355FF"/></w:rPr></w:style>' +
  '<w:style w:type="paragraph" w:styleId="Heading3"><w:name w:val="heading 3"/><w:basedOn w:val="Normal"/>' +
  '<w:next w:val="Normal"/><w:uiPriority w:val="9"/><w:unhideWhenUsed/><w:qFormat/><w:pPr><w:keepNext/><w:keepLines/>' +
  '<w:numPr><w:ilvl w:val="1"/><w:numId w:val="103"/></w:numPr><w:spacing w:before="60" w:after="60"/>' +
  '<w:outlineLvl w:val="2"/></w:pPr><w:rPr><w:b/><w:bCs/><w:i/><w:iCs/></w:rPr></w:style>';

const styled = (styleId: string, text: string): Paragraph => plain([text], { pPr: `<w:pStyle w:val="${styleId}"/>` });

const ALIGNED: Level = { format: 'decimal', text: '%1.', start: 9, left: 1440, hanging: 720 };
const WRAPPING_TEXT = 'enough text to wrap onto a second line, which shows where the wrapped line starts.';

export const section: SectionDocuments = {
  documents: [
    {
      rowId: '5.01',
      slug: 'bulleted-lists',
      title: 'Bulleted lists test',
      numbering: lists(
        STANDARD_BULLETS,
        [bullet('', WINGDINGS)],
        [bullet('', WINGDINGS)],
        [bullet('', WINGDINGS)],
        [bullet('–', ARIAL)],
        [bullet('→', ARIAL)],
        [bullet('►', ARIAL)],
        [bullet('', `${SYMBOL}<w:color w:val="1355FF"/>${size(32)}`)],
        [bullet('', SYMBOL)],
      ),
      groups: [
        group(
          'Standard bullets by level',
          li(100, 0, 'Level 1: Symbol bullet'),
          li(100, 1, 'Level 2: Courier New letter o'),
          li(100, 2, 'Level 3: Wingdings square'),
          li(100, 0, 'Back to level 1'),
        ),
        group(
          'Wingdings bullet characters',
          ...items(101, 'Wingdings diamond bullet'),
          ...items(102, 'Wingdings arrowhead bullet'),
          ...items(103, 'Wingdings check mark bullet'),
        ),
        group(
          'Custom characters in a text font',
          ...items(104, 'En dash bullet in Arial'),
          ...items(105, 'Arrow bullet in Arial'),
          ...items(106, 'Pointer bullet in Arial'),
        ),
        group(
          'Bullet formatting',
          li(107, 0, 'Blue 16 pt bullet formatted in the list level'),
          li(108, 0, 'Bullet with a red paragraph mark and black text', { markRPr: '<w:color w:val="C00000"/>' }),
        ),
      ],
    },
    {
      rowId: '5.02',
      slug: 'picture-bullets',
      title: 'Picture bullets test',
      parts: {
        'word/numbering.xml': PICTURE_NUMBERING,
        'word/_rels/numbering.xml.rels': PICTURE_RELATIONSHIPS,
      },
      files: {
        'word/media/picture-bullet-blue-circle.png': 'media/picture-bullet-blue-circle.png',
        'word/media/picture-bullet-orange-diamond.png': 'media/picture-bullet-orange-diamond.png',
      },
      groups: [
        group(
          'Picture bullet',
          ...items(100, 'First item with a blue circle picture bullet', 'Second item', 'Third item'),
        ),
        group(
          'A different picture on level 2',
          li(100, 0, 'Level 1: blue circle'),
          li(100, 1, 'Level 2: orange diamond'),
          li(100, 1, 'Level 2: orange diamond'),
          li(100, 0, 'Back to level 1'),
        ),
        group(
          'Picture bullets beside larger and smaller text',
          li(100, 0, [run(size(40), '20 pt text')], { markRPr: size(40) }),
          li(100, 0, [run(size(16), '8 pt text')], { markRPr: size(16) }),
        ),
      ],
    },
    {
      rowId: '5.03',
      slug: 'numbered-lists',
      title: 'Numbered lists: decimal, letter, roman test',
      numbering: lists(
        [{ format: 'decimal', text: '%1.' }],
        [{ format: 'upperLetter', text: '%1.' }],
        [{ format: 'lowerLetter', text: '%1)' }],
        [{ format: 'upperRoman', text: '%1.' }],
        [{ format: 'lowerRoman', text: '(%1)' }],
        [{ format: 'decimal', text: '%1.', start: 9 }],
        [{ format: 'lowerLetter', text: '%1.', start: 25 }],
      ),
      groups: [
        group('Decimal (1.)', ...items(100, 'Decimal item', 'Decimal item', 'Decimal item')),
        group(
          'Letters (A. and a))',
          ...items(101, 'Uppercase letter item', 'Uppercase letter item'),
          ...items(102, 'Lowercase letter item', 'Lowercase letter item'),
        ),
        group(
          'Roman numerals (I. and (i))',
          ...items(103, 'Uppercase Roman numeral item', 'Uppercase Roman numeral item', 'Uppercase Roman numeral item'),
          ...items(104, 'Lowercase Roman numeral item', 'Lowercase Roman numeral item'),
        ),
        group(
          'Start values (w:start)',
          ...items(
            105,
            'Decimal list that starts at 9',
            'Decimal list that starts at 9',
            'Decimal list that starts at 9',
          ),
          ...items(106, 'Letter list that starts at y', 'Letter list that starts at y', 'Letter list that starts at y'),
        ),
      ],
    },
    {
      rowId: '5.04',
      slug: 'leading-zero-ordinal-words',
      title: 'Numbered lists: leading zero, ordinal, number as words test',
      numbering: lists(
        [{ format: 'decimalZero', text: '%1.' }],
        [{ format: 'decimalZero', text: '%1.', start: 9 }],
        [{ format: 'ordinal', text: '%1', left: 1224, hanging: 864 }],
        [{ format: 'ordinal', text: '%1', start: 11, left: 1224, hanging: 864 }],
        [{ format: 'cardinalText', text: '%1.', left: 1800, hanging: 1440 }],
        [{ format: 'cardinalText', text: '%1.', start: 21, left: 1800, hanging: 1440 }],
        [{ format: 'ordinalText', text: '%1:', left: 1800, hanging: 1440 }],
        [{ format: 'ordinalText', text: '%1:', start: 12, left: 1800, hanging: 1440 }],
      ),
      groups: [
        group(
          'Leading zero (01, 02)',
          ...items(100, 'Leading zero item', 'Leading zero item'),
          ...items(101, 'Leading zero list that starts at 9', 'Leading zero list that starts at 9'),
        ),
        group(
          'Ordinal (1st, 2nd)',
          ...items(102, 'Ordinal item', 'Ordinal item', 'Ordinal item'),
          ...items(
            103,
            'Ordinal list that starts at 11',
            'Ordinal list that starts at 11',
            'Ordinal list that starts at 11',
          ),
        ),
        group(
          'Number as words (One, Two)',
          ...items(104, 'Cardinal text item', 'Cardinal text item'),
          ...items(105, 'Cardinal text list that starts at 21', 'Cardinal text list that starts at 21'),
        ),
        group(
          'Ordinal as words (First, Second)',
          ...items(106, 'Ordinal text item', 'Ordinal text item'),
          ...items(107, 'Ordinal text list that starts at 12'),
        ),
      ],
    },
    {
      rowId: '5.05',
      slug: 'locale-number-formats',
      title: 'Locale number formats test',
      numbering: lists(
        ...LOCALE_FORMATS.map(([format]) => [
          { format, text: format === 'decimalEnclosedCircle' ? '%1' : '%1.', left: 1224, hanging: 864 },
        ]),
      ),
      groups: [
        group('East Asian formats', ...[0, 1, 2, 3, 4, 5, 6].flatMap(localeList)),
        group('Hebrew, Arabic, Thai, Hindi and Russian formats', ...[7, 8, 9, 10, 11].flatMap(localeList)),
      ],
    },
    {
      rowId: '5.06',
      slug: 'multilevel-lists',
      title: 'Multilevel lists test',
      numbering: lists(NINE_LEVELS, [
        { format: 'decimal', text: '%1.' },
        { format: 'lowerLetter', text: '%2.', restart: 0 },
      ]),
      groups: [
        group(
          'Nine levels (1. a. i.)',
          ...NINE_LEVELS.map((_, ilvl) => li(100, ilvl, `Level ${ilvl + 1}`)),
          li(100, 1, 'Level 2 again'),
          li(100, 0, 'Level 1 again'),
          li(100, 1, 'Level 2 restarts after a level 1 item'),
        ),
        group(
          'Level 2 that never restarts (w:lvlRestart 0)',
          li(101, 0, 'Level 1'),
          li(101, 1, 'Level 2'),
          li(101, 1, 'Level 2'),
          li(101, 0, 'Level 1'),
          li(101, 1, 'Level 2 keeps counting'),
          li(101, 1, 'Level 2 keeps counting'),
        ),
      ],
    },
    {
      rowId: '5.07',
      slug: 'legal-numbering-linked-headings',
      title: 'Legal-style numbering and linked headings test',
      numbering: lists(
        [
          { format: 'decimal', text: '%1.' },
          { format: 'decimal', text: '%1.%2.', left: 1368, hanging: 576 },
          { format: 'decimal', text: '%1.%2.%3.', left: 2088, hanging: 720 },
        ],
        [ARTICLE, { ...SECTION, isLgl: true }],
        [ARTICLE, SECTION],
        [
          { format: 'decimal', text: '%1', pStyle: 'Heading2', left: 576, hanging: 576 },
          { format: 'decimal', text: '%1.%2', pStyle: 'Heading3', left: 576, hanging: 576 },
        ],
      ),
      styles: (xml) => replaceOnce(xml, /<\/w:styles>/u, `${HEADING_STYLES}</w:styles>`),
      groups: [
        group(
          'Outline numbering (1., 1.1., 1.1.1.)',
          li(100, 0, 'Definitions'),
          li(100, 1, 'Agreement'),
          li(100, 2, 'Parties'),
          li(100, 1, 'Effective date'),
          li(100, 0, 'Payment'),
        ),
        group(
          'Legal style after Roman articles (w:isLgl)',
          li(101, 0, 'Scope'),
          li(101, 1, 'Definitions'),
          li(101, 0, 'Payment'),
          li(101, 1, 'Invoices'),
        ),
        group('The same levels without w:isLgl', li(102, 0, 'Scope'), li(102, 1, 'Definitions')),
        group(
          'Headings linked to list levels (w:lvl/w:pStyle)',
          styled('Heading2', 'Scope'),
          styled('Heading3', 'Definitions'),
          styled('Heading3', 'Terms'),
          plain(['Body text under a numbered heading.']),
          styled('Heading2', 'Payment'),
        ),
      ],
    },
    {
      rowId: '5.08',
      slug: 'restart-continue-numbering',
      title: 'Restart, continue and set numbering value test',
      numbering: {
        abstractNums:
          abstractNum(100, [{ format: 'decimal', text: '%1.' }]) +
          abstractNum(101, [bullet('', SYMBOL)]) +
          abstractNum(102, [{ format: 'decimal', text: '%1)' }]),
        nums:
          num(100, 100) +
          num(101, 100, startOverride(1)) +
          num(102, 100) +
          num(103, 100, startOverride(10)) +
          num(104, 102) +
          num(105, 101),
      },
      groups: [
        group(
          'Continue after a paragraph (same w:numId)',
          ...items(100, 'Item before the paragraph', 'Item before the paragraph'),
          plain(['A body paragraph between list items.']),
          ...items(100, 'Item after the paragraph', 'Item after the paragraph'),
        ),
        group('Restart at 1 (new w:num with w:startOverride 1)', ...items(101, 'Restarted item', 'Restarted item')),
        group(
          'New w:num on the same list, no override',
          ...items(102, 'Item in a third w:num', 'Item in a third w:num'),
        ),
        group('Set numbering value to 10 (w:startOverride 10)', ...items(103, 'Item set to 10', 'Next item')),
        group(
          'Continue across a bulleted list',
          ...items(104, 'Numbered item', 'Numbered item'),
          ...items(105, 'Bullet between the numbered items', 'Bullet between the numbered items'),
          ...items(104, 'Numbered item after the bullets'),
        ),
      ],
    },
    {
      rowId: '5.09',
      slug: 'marker-alignment-indents-suffix',
      title: 'Marker alignment, indents and suffix test',
      numbering: lists(
        [ALIGNED],
        [{ ...ALIGNED, jc: 'center' }],
        [{ ...ALIGNED, jc: 'right' }],
        [{ format: 'decimal', text: '%1.', suff: 'tab' }],
        [{ format: 'decimal', text: '%1.', suff: 'space' }],
        [{ format: 'decimal', text: '%1.', suff: 'nothing' }],
        [{ format: 'decimal', text: '%1.', left: 2160, hanging: 1440 }],
        [{ format: 'decimal', text: 'Step %1:' }],
        [{ format: 'decimal', text: '%1.', left: 360, hanging: 0 }],
        [{ format: 'decimal', text: '%1.' }],
      ),
      groups: [
        group(
          'Number alignment (w:lvlJc)',
          ...items(100, 'Left-aligned number', 'Left-aligned number'),
          ...items(101, 'Centered number', 'Centered number'),
          ...items(102, 'Right-aligned number', 'Right-aligned number'),
        ),
        group(
          'Character after the number (w:suff)',
          ...items(103, 'Tab after the number', 'Tab after the number'),
          ...items(104, 'Space after the number', 'Space after the number'),
          ...items(105, 'Nothing after the number', 'Nothing after the number'),
        ),
        group(
          'Indents (w:ind in the level)',
          li(106, 0, `Wide hanging indent: this item has ${WRAPPING_TEXT}`),
          li(107, 0, 'Number wider than the hanging indent'),
          li(108, 0, `No hanging indent: this item has ${WRAPPING_TEXT}`),
          li(109, 0, 'Direct paragraph indent that overrides the level indent', {
            pPr: '<w:ind w:left="2160" w:hanging="432"/>',
          }),
        ),
      ],
    },
    {
      rowId: '5.12',
      slug: 'listnum-seq-fields',
      title: 'LISTNUM and SEQ numbering fields test',
      groups: [
        group(
          'SEQ fields',
          plain(['Figure ', field('SEQ Figure \\* ARABIC', '1'), ': quarterly revenue']),
          plain(['Figure ', field('SEQ Figure \\* ARABIC', '2'), ': monthly costs']),
          plain(['Table ', field('SEQ Table \\* ROMAN', 'I'), ': prices, a separate sequence in Roman numerals']),
          plain(['Figure ', field('SEQ Figure \\r 10', '10'), ': the sequence reset to 10 (\\r)']),
          plain(['As figure ', field('SEQ Figure \\c', '10'), ' shows, \\c repeats the current number.']),
          plain(['Figure ', field('SEQ Figure \\* alphabetic', 'k'), ': the next number as a letter']),
        ),
        group(
          'LISTNUM fields at the start of paragraphs (LegalDefault)',
          plain([field('LISTNUM LegalDefault \\l 1', '1.'), ' Scope']),
          plain([field('LISTNUM LegalDefault \\l 2', '1.1.'), ' Definitions']),
          plain([field('LISTNUM LegalDefault \\l 2', '1.2.'), ' Terms']),
          plain([field('LISTNUM LegalDefault \\l 1', '2.'), ' Payment']),
        ),
        group(
          'LISTNUM fields inside a sentence (NumberDefault)',
          plain([
            'The tenant must ',
            field('LISTNUM NumberDefault \\l 2', 'a)'),
            ' pay rent, ',
            field('LISTNUM NumberDefault \\l 2', 'b)'),
            ' keep the unit clean and ',
            field('LISTNUM NumberDefault \\l 2', 'c)'),
            ' give notice.',
          ]),
        ),
        group(
          'LISTNUM with a start value (OutlineDefault \\s 5)',
          plain([field('LISTNUM OutlineDefault \\l 1 \\s 5', 'V.'), ' Outline level 1, started at 5']),
          plain([field('LISTNUM OutlineDefault \\l 2', 'A.'), ' Outline level 2']),
        ),
        group(
          'LISTNUM without a list name',
          plain([field('LISTNUM \\l 1', 'VI.'), ' Field with no list name, level 1']),
        ),
      ],
    },
  ],
  rowsWithoutDocuments: {},
};
