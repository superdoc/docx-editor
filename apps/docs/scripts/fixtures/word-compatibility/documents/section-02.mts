import {
  BOLD,
  escapeXml,
  group,
  HEADER_FOOTER_REFERENCES,
  LETTER_PAGE,
  pageBreak,
  plain,
  rawRun,
  replaceOnce,
  run,
  size,
  type Paragraph,
  type Run,
  type SectionDocuments,
} from './helpers.mts';

const WRAP_TEXT =
  'I am a paragraph long enough to wrap onto a second line, so my edges show how each line sits between the margins.';
const INDENT_TEXT =
  'I am an indented paragraph. My text is justified, so both of my edges show exactly where my indents put them.';
const LINE_TEXT =
  'I am a paragraph long enough to wrap onto a second line, so the distance between my lines shows the spacing.';
const FRAME_BODY =
  'I am body text that flows beside the frame. Word wraps these lines around the frame and its distance from text, ' +
  'so the lines next to the frame are shorter than the lines below it.';
const DROP_BODY =
  'rop caps make the first letter of a paragraph span several lines of text. Word keeps the letter in its own framed ' +
  'paragraph, and the lines of the next paragraph wrap around it. This paragraph runs long enough to continue below ' +
  'the dropped letter.';

const JUSTIFY = '<w:jc w:val="both"/>';
const GRAY = '<w:color w:val="6B7280"/>';
const FILLER_RPR = '<w:color w:val="9CA3AF"/>';
const TALL_RPR = size(28);
const TALL_PPR =
  '<w:shd w:val="clear" w:color="auto" w:fill="EEF3FF"/><w:spacing w:before="0" w:after="0" w:line="960" w:lineRule="exact"/>';

const labelled = (name: string, text: string, pPr: string): Paragraph => plain([run(BOLD, `${name}: `), text], { pPr });
const spaced = (before: number, after: number) => `<w:spacing w:before="${before}" w:after="${after}"/>`;

const textRun = (parts: readonly string[], separator: string, rPr = ''): Run =>
  rawRun(
    `<w:r>${rPr ? `<w:rPr>${rPr}</w:rPr>` : ''}${parts
      .map((part) => (part ? `<w:t xml:space="preserve">${escapeXml(part)}</w:t>` : ''))
      .join(separator)}</w:r>`,
  );
const tabbed = (parts: readonly string[], rPr = ''): Run => textRun(parts, '<w:tab/>', rPr);
const tabs = (...stops: string[]) => `<w:tabs>${stops.join('')}</w:tabs>`;
const stop = (kind: string, pos: number, leader = '') =>
  `<w:tab w:val="${kind}"${leader ? ` w:leader="${leader}"` : ''} w:pos="${pos}"/>`;

const side = (name: string, style: string, eighths: number, color: string, space: number, extra = '') =>
  `<w:${name} w:val="${style}" w:sz="${eighths}" w:space="${space}" w:color="${color}"${extra}/>`;
const boxSides = (style: string, eighths: number, color = 'auto', extra = '') =>
  side('top', style, eighths, color, 1, extra) +
  side('left', style, eighths, color, 4, extra) +
  side('bottom', style, eighths, color, 1, extra) +
  side('right', style, eighths, color, 4, extra);
const box = (style: string, eighths: number, color = 'auto', extra = '') =>
  `<w:pBdr>${boxSides(style, eighths, color, extra)}</w:pBdr>`;
const shd = (fill: string, pattern = 'clear', color = 'auto') =>
  `<w:shd w:val="${pattern}" w:color="${color}" w:fill="${fill}"/>`;

function filler(intro: string, lines: number, extraAfter: number): Paragraph[] {
  return Array.from({ length: lines }, (_, index) =>
    plain([run(FILLER_RPR, index === 0 ? intro : `Filler line ${index + 1} of ${lines}.`)], {
      pPr: `<w:spacing w:before="0" w:after="${index === lines - 1 ? extraAfter : 0}" w:line="360" w:lineRule="exact"/>`,
    }),
  );
}

const tall = (flowPPr: string, lines: readonly string[]): Paragraph =>
  plain([textRun(lines, '<w:br/>', TALL_RPR)], { pPr: `${flowPPr}${TALL_PPR}` });

const dropCap = (
  letter: string,
  framePr: string,
  lineTwips: number,
  halfPoints: number,
  position: number,
  look = '',
): Paragraph => {
  const rPr = `${look}<w:position w:val="${position}"/>${size(halfPoints)}`;
  return plain([run(rPr, letter)], {
    pPr: `<w:keepNext/>${framePr}<w:spacing w:after="0" w:line="${lineTwips}" w:lineRule="exact"/><w:textAlignment w:val="baseline"/>`,
    markRPr: rPr,
  });
};
const DROP_BODY_PPR = '<w:spacing w:after="240" w:line="240" w:lineRule="auto"/>';

const FRAME_RIGHT =
  '<w:framePr w:w="3240" w:hSpace="187" w:wrap="around" w:vAnchor="text" w:hAnchor="margin" w:xAlign="right" w:y="1"/>';
const FRAME_CENTER =
  '<w:framePr w:w="4320" w:wrap="notBeside" w:vAnchor="text" w:hAnchor="margin" w:xAlign="center" w:y="1"/>';
const FRAME_PAGE =
  '<w:framePr w:w="2880" w:h="1440" w:hRule="exact" w:hSpace="187" w:wrap="around" w:vAnchor="page" w:hAnchor="page" w:x="1440" w:y="12240"/>';
const FRAME_LOOK = `${box('single', 6, '1355FF')}${shd('EEF3FF')}`;

const NARROW =
  '<w:pBdr><w:left w:val="single" w:sz="4" w:space="4" w:color="D0D7E2"/><w:right w:val="single" w:sz="4" w:space="4" w:color="D0D7E2"/></w:pBdr>';
const NARROW_IND = '<w:ind w:left="360" w:right="5400"/>';
const HYPHEN_TEXT =
  'Hyphenation splits extraordinarily long words such as internationalization, telecommunications and ' +
  'counterrevolutionaries at the ends of lines.';

const contextualStyle = (id: string, name: string, contextual: boolean) =>
  `<w:style w:type="paragraph" w:customStyle="1" w:styleId="${id}"><w:name w:val="${name}"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:spacing w:before="0" w:after="240"/>${contextual ? '<w:contextualSpacing/>' : ''}</w:pPr></w:style>`;
const styled = (styleId: string, text: string, extra = ''): Paragraph =>
  plain([text], { pPr: `<w:pStyle w:val="${styleId}"/>${extra}` });

export const section: SectionDocuments = {
  documents: [
    {
      rowId: '2.01',
      slug: 'alignment',
      title: 'Paragraph alignment test',
      groups: [
        group(
          'Alignment of wrapped paragraphs',
          labelled('Left', WRAP_TEXT, '<w:jc w:val="left"/>'),
          labelled('Center', WRAP_TEXT, '<w:jc w:val="center"/>'),
          labelled('Right', WRAP_TEXT, '<w:jc w:val="right"/>'),
          labelled('Justified', WRAP_TEXT, JUSTIFY),
          labelled('Distributed', WRAP_TEXT, '<w:jc w:val="distribute"/>'),
        ),
        group(
          'Short single lines',
          labelled('Justified', 'a short line', JUSTIFY),
          labelled('Distributed', 'a short line', '<w:jc w:val="distribute"/>'),
        ),
        group(
          'Justified line that ends in a manual line break',
          plain(
            [
              run(BOLD, 'Justified: '),
              textRun(['I am a short line ending in a line break', 'and I am the rest of the paragraph.'], '<w:br/>'),
            ],
            { pPr: JUSTIFY },
          ),
        ),
      ],
    },
    {
      rowId: '2.02',
      slug: 'indentation',
      title: 'Paragraph indentation test',
      groups: [
        group(
          'Left and right indents',
          labelled('Left 0.5 in', INDENT_TEXT, `<w:ind w:left="720"/>${JUSTIFY}`),
          labelled('Right 1 in', INDENT_TEXT, `<w:ind w:right="1440"/>${JUSTIFY}`),
          labelled('Left and right 1 in', INDENT_TEXT, `<w:ind w:left="1440" w:right="1440"/>${JUSTIFY}`),
          labelled('Negative 0.5 in on both sides', INDENT_TEXT, `<w:ind w:left="-720" w:right="-720"/>${JUSTIFY}`),
        ),
        group(
          'First line and hanging indents',
          labelled('First line 0.5 in', INDENT_TEXT, `<w:ind w:firstLine="720"/>${JUSTIFY}`),
          labelled('Hanging 0.5 in', INDENT_TEXT, `<w:ind w:left="720" w:hanging="720"/>${JUSTIFY}`),
          plain(
            [
              tabbed(['Term', ''], BOLD),
              'I am a definition with a 1 inch hanging indent. The tab after the term jumps to the hanging indent, and my wrapped lines line up with it.',
            ],
            { pPr: `<w:ind w:left="1440" w:hanging="1440"/>${JUSTIFY}` },
          ),
        ),
        group(
          'Start and end attributes and character units',
          labelled('w:start 0.5 in, w:end 1 in', INDENT_TEXT, `<w:ind w:start="720" w:end="1440"/>${JUSTIFY}`),
          labelled(
            'First line 2 characters (w:firstLineChars overrides w:firstLine of 1 in)',
            INDENT_TEXT,
            `<w:ind w:firstLine="1440" w:firstLineChars="200"/>${JUSTIFY}`,
          ),
        ),
      ],
    },
    {
      rowId: '2.03',
      slug: 'mirror-indents',
      title: 'Mirror indents test',
      pages: 2,
      groups: [
        group(
          'Page 1 (odd page)',
          labelled('Mirrored, inside 2 in', INDENT_TEXT, `<w:ind w:left="2880"/><w:mirrorIndents/>${JUSTIFY}`),
          labelled('Mirrored, outside 2 in', INDENT_TEXT, `<w:ind w:right="2880"/><w:mirrorIndents/>${JUSTIFY}`),
          labelled('Not mirrored, left 2 in', INDENT_TEXT, `<w:ind w:left="2880"/>${JUSTIFY}`),
          pageBreak(),
        ),
        group(
          'Page 2 (even page)',
          labelled('Mirrored, inside 2 in', INDENT_TEXT, `<w:ind w:left="2880"/><w:mirrorIndents/>${JUSTIFY}`),
          labelled('Mirrored, outside 2 in', INDENT_TEXT, `<w:ind w:right="2880"/><w:mirrorIndents/>${JUSTIFY}`),
          labelled('Not mirrored, left 2 in', INDENT_TEXT, `<w:ind w:left="2880"/>${JUSTIFY}`),
        ),
      ],
    },
    {
      rowId: '2.04',
      slug: 'paragraph-spacing',
      title: 'Paragraph spacing test',
      groups: [
        group(
          'Space before and after',
          labelled('A', '0 pt before, 0 pt after.', spaced(0, 0)),
          labelled('B', '0 pt before, 0 pt after.', spaced(0, 0)),
          labelled('C', '18 pt before, 0 pt after.', spaced(360, 0)),
          labelled('D', '0 pt before, 24 pt after.', spaced(0, 480)),
          labelled('E', '12 pt before, added to the 24 pt after D.', spaced(240, 0)),
          labelled('F', '0 pt before, 0 pt after.', spaced(0, 0)),
        ),
        group(
          'Space in lines',
          labelled('G', '0 pt before, 0 pt after.', spaced(0, 0)),
          labelled(
            'H',
            '1 line before (w:beforeLines="100"), 0 pt after.',
            '<w:spacing w:before="0" w:beforeLines="100" w:after="0"/>',
          ),
          labelled('I', '0 pt before, 0 pt after.', spaced(0, 0)),
        ),
        group(
          'Auto spacing',
          labelled(
            'J',
            'auto before and after.',
            '<w:spacing w:before="100" w:beforeAutospacing="1" w:after="100" w:afterAutospacing="1"/>',
          ),
          labelled(
            'K',
            'auto before and after.',
            '<w:spacing w:before="100" w:beforeAutospacing="1" w:after="100" w:afterAutospacing="1"/>',
          ),
          labelled(
            'L',
            'auto before and after.',
            '<w:spacing w:before="100" w:beforeAutospacing="1" w:after="100" w:afterAutospacing="1"/>',
          ),
          labelled('M', '0 pt before, 0 pt after.', spaced(0, 0)),
        ),
      ],
    },
    {
      rowId: '2.05',
      slug: 'contextual-spacing',
      title: 'Contextual spacing test',
      styles: (xml) =>
        replaceOnce(
          xml,
          /<\/w:styles>/u,
          `${contextualStyle('SpacedA', 'Spaced A', true)}${contextualStyle('SpacedB', 'Spaced B', false)}</w:styles>`,
        ),
      groups: [
        group(
          'Style A (12 pt after, contextual spacing on)',
          styled('SpacedA', 'Style A paragraph 1.'),
          styled('SpacedA', 'Style A paragraph 2.'),
          styled('SpacedA', 'Style A paragraph 3.'),
        ),
        group(
          'Style B (12 pt after, contextual spacing off)',
          styled('SpacedB', 'Style B paragraph 1.'),
          styled('SpacedB', 'Style B paragraph 2.'),
          styled('SpacedB', 'Style B paragraph 3.'),
        ),
        group(
          'Alternating styles keep their space',
          styled('SpacedA', 'Style A paragraph.'),
          styled('SpacedB', 'Style B paragraph.'),
          styled('SpacedA', 'Style A paragraph.'),
        ),
        group(
          'Direct formatting on Normal paragraphs (12 pt after)',
          plain(['Normal paragraph 1, contextual spacing on.'], {
            pPr: '<w:spacing w:after="240"/><w:contextualSpacing/>',
          }),
          plain(['Normal paragraph 2, contextual spacing on.'], {
            pPr: '<w:spacing w:after="240"/><w:contextualSpacing/>',
          }),
          plain(['Normal paragraph 3, contextual spacing off.'], { pPr: '<w:spacing w:after="240"/>' }),
          plain(['Normal paragraph 4, contextual spacing off.'], { pPr: '<w:spacing w:after="240"/>' }),
        ),
      ],
    },
    {
      rowId: '2.06',
      slug: 'line-spacing',
      title: 'Line spacing test',
      groups: [
        group(
          'Multiple',
          labelled('Single', LINE_TEXT, '<w:spacing w:line="240" w:lineRule="auto"/>'),
          labelled('1.5 lines', LINE_TEXT, '<w:spacing w:line="360" w:lineRule="auto"/>'),
          labelled('Double', LINE_TEXT, '<w:spacing w:line="480" w:lineRule="auto"/>'),
          labelled('Multiple 0.8', LINE_TEXT, '<w:spacing w:line="192" w:lineRule="auto"/>'),
        ),
        group(
          'Exactly',
          plain(
            [run(BOLD, 'Exactly 12 pt: '), 'I hold a ', run(size(40), '20 pt word'), ` in my first line. ${LINE_TEXT}`],
            { pPr: '<w:spacing w:line="240" w:lineRule="exact"/>' },
          ),
          labelled('Exactly 24 pt', LINE_TEXT, '<w:spacing w:line="480" w:lineRule="exact"/>'),
        ),
        group(
          'At least',
          plain(
            [
              run(BOLD, 'At least 12 pt: '),
              'I hold a ',
              run(size(40), '20 pt word'),
              ` in my first line. ${LINE_TEXT}`,
            ],
            { pPr: '<w:spacing w:line="240" w:lineRule="atLeast"/>' },
          ),
          labelled('At least 24 pt', LINE_TEXT, '<w:spacing w:line="480" w:lineRule="atLeast"/>'),
        ),
      ],
    },
    {
      rowId: '2.07',
      slug: 'tab-stops',
      title: 'Tab stops test',
      settings: (xml) => replaceOnce(xml, /<w:defaultTabStop w:val="720"\/>/u, '<w:defaultTabStop w:val="1080"/>'),
      groups: [
        group(
          'Left 1.5 in, center 3.75 in, right 6.5 in',
          ...[
            ['Row 1', 'Left', 'Center', 'Right'],
            ['Row 2', 'longer left text', 'centered text', 'right-aligned text'],
          ].map((parts) =>
            plain([tabbed(parts)], { pPr: tabs(stop('left', 2160), stop('center', 5400), stop('right', 9360)) }),
          ),
        ),
        group(
          'Decimal at 3 in',
          ...[
            ['Price', '12.50'],
            ['Total', '1,234.75'],
            ['Rate', '0.125'],
            ['Count', '42'],
          ].map((parts) => plain([tabbed(parts)], { pPr: tabs(stop('decimal', 4320)) })),
        ),
        group(
          'Bar at 1.25 in, left at 1.5 in',
          ...[
            ['Name', 'SuperDoc Test'],
            ['Date', '2025-01-15'],
            ['Status', 'Draft'],
          ].map((parts) => plain([tabbed(parts)], { pPr: tabs(stop('bar', 1800), stop('left', 2160)) })),
        ),
        group(
          'Default stops every 0.75 in (w:defaultTabStop)',
          plain([tabbed(['|', '|', '|', '|', '|', '|', '|'])]),
          plain([tabbed(['|', '|', '|', '|', '|', '|', '|'])], { pPr: tabs(stop('left', 1872)) }),
          plain([
            run(GRAY, 'The second row has one custom stop at 1.3 in; its later tabs fall back to the default stops.'),
          ]),
        ),
      ],
    },
    {
      rowId: '2.08',
      slug: 'tab-leaders',
      title: 'Tab leaders test',
      groups: [
        group(
          'Right tab at 6.5 in with each leader',
          ...[
            ['No leader', 'none'],
            ['Dot leader', 'dot'],
            ['Hyphen leader', 'hyphen'],
            ['Underscore leader', 'underscore'],
            ['Heavy leader', 'heavy'],
            ['Middle dot leader', 'middleDot'],
          ].map(([text, leader]) => plain([tabbed([text, '12'])], { pPr: tabs(stop('right', 9360, leader)) })),
        ),
        group(
          'Leaders on center and right tabs in one line',
          plain([tabbed(['Start', 'Center', 'End'])], {
            pPr: tabs(stop('center', 4680, 'dot'), stop('right', 9360, 'hyphen')),
          }),
        ),
        group(
          'Leader drawn in the tab character formatting',
          plain(
            [
              'Red bold tab',
              rawRun(`<w:r><w:rPr>${BOLD}<w:color w:val="FF0000"/>${size(32)}</w:rPr><w:tab/></w:r>`),
              '12',
            ],
            { pPr: tabs(stop('right', 9360, 'dot')) },
          ),
        ),
      ],
    },
    {
      rowId: '2.09',
      slug: 'widow-orphan-control',
      title: 'Widow and orphan control test',
      pages: 3,
      groups: [
        group(
          'Widow control off',
          ...filler('Widow control is off for the shaded paragraph below.', 24, 160),
          tall('<w:widowControl w:val="0"/>', [
            'Widow control off, line 1 of 4',
            'Widow control off, line 2 of 4',
            'Widow control off, line 3 of 4',
            'Widow control off, line 4 of 4',
          ]),
        ),
        group(
          'Widow control on',
          ...filler('Widow control is on for the shaded paragraph below.', 21, 240),
          tall('<w:widowControl/>', [
            'Widow control on, line 1 of 4',
            'Widow control on, line 2 of 4',
            'Widow control on, line 3 of 4',
            'Widow control on, line 4 of 4',
          ]),
        ),
      ],
    },
    {
      rowId: '2.10',
      slug: 'keep-with-next-keep-lines',
      title: 'Keep with next and keep lines together test',
      pages: 3,
      groups: [
        group(
          'Keep lines together',
          ...filler('The shaded paragraph below keeps its lines together.', 24, 160),
          tall('<w:keepLines/><w:widowControl w:val="0"/>', [
            'Keep lines together, line 1 of 4',
            'Keep lines together, line 2 of 4',
            'Keep lines together, line 3 of 4',
            'Keep lines together, line 4 of 4',
          ]),
        ),
        group(
          'Keep with next',
          ...filler('The first shaded line below keeps with the next one.', 18, 320),
          tall('<w:keepNext/><w:widowControl w:val="0"/>', ['I am kept with the next paragraph']),
          tall('<w:widowControl w:val="0"/>', ['I am the next paragraph']),
        ),
      ],
    },
    {
      rowId: '2.11',
      slug: 'page-break-before',
      title: 'Page break before test',
      pages: 3,
      styles: (xml) =>
        replaceOnce(
          xml,
          /<\/w:styles>/u,
          '<w:style w:type="paragraph" w:customStyle="1" w:styleId="NewPage"><w:name w:val="New Page"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:pageBreakBefore/></w:pPr><w:rPr><w:b/><w:bCs/></w:rPr></w:style></w:styles>',
        ),
      groups: [
        group(
          'Page break before',
          plain(['I am on page 1. The next paragraph has page break before as direct formatting.']),
          plain(['I start page 2 because I have page break before.'], { pPr: '<w:pageBreakBefore/>' }),
          plain(['I follow on page 2. The next paragraph uses the New Page style, which has page break before.']),
          styled('NewPage', 'I start page 3 because my paragraph style has page break before.'),
          styled(
            'NewPage',
            'I use the same style but turn page break before off, so I stay on page 3.',
            '<w:pageBreakBefore w:val="0"/>',
          ),
        ),
      ],
    },
    {
      rowId: '2.12',
      slug: 'paragraph-borders',
      title: 'Paragraph borders test',
      groups: [
        group(
          'Border styles',
          plain(['I am a single 1/2 pt box.'], { pPr: box('single', 4) }),
          plain(['I am a red 1 1/2 pt box.'], { pPr: box('single', 12, 'FF0000') }),
          plain(['I am a double box.'], { pPr: box('double', 6) }),
          plain(['I am a dotted box.'], { pPr: box('dotted', 8) }),
          plain(['I am a dashed box.'], { pPr: box('dashed', 8) }),
          plain(['I am a thin-thick box.'], { pPr: box('thinThickMediumGap', 24, '1355FF') }),
          plain(['I am a wavy box.'], { pPr: box('wave', 6) }),
          plain(['I am a box with a shadow.'], { pPr: box('single', 8, 'auto', ' w:shadow="1"') }),
          plain(['I have a bottom border only.'], {
            pPr: `<w:pBdr>${side('bottom', 'single', 12, '1355FF', 1)}</w:pBdr>`,
          }),
        ),
        group(
          'Matching borders join into one box',
          plain(['I am the first of two paragraphs with the same box.'], { pPr: box('single', 8, '00A651') }),
          plain(['I am the second; we share one box.'], { pPr: box('single', 8, '00A651') }),
        ),
        group(
          'Between border',
          ...['first', 'second', 'third'].map((name) =>
            plain([`I am the ${name} of three paragraphs with a between border.`], {
              pPr: `<w:pBdr>${boxSides('single', 8, '7B2FBE')}${side('between', 'single', 4, '7B2FBE', 1)}</w:pBdr>`,
            }),
          ),
        ),
      ],
    },
    {
      rowId: '2.13',
      slug: 'paragraph-shading',
      title: 'Paragraph shading test',
      groups: [
        group(
          'Solid fills',
          plain(['I am light yellow shading.'], { pPr: shd('FFF2CC') }),
          plain(['I am light blue shading.'], { pPr: shd('D9E2F3') }),
          plain([run('<w:color w:val="FFFFFF"/>', 'I am white text on navy shading.')], { pPr: shd('1F3864') }),
          plain(['I am Accent 1, lighter 80% theme shading.'], {
            pPr: '<w:shd w:val="clear" w:color="auto" w:fill="C1E5F5" w:themeFill="accent1" w:themeFillTint="33"/>',
          }),
        ),
        group(
          'Patterns',
          plain(['I am a 20% gray pattern.'], { pPr: shd('FFFFFF', 'pct20') }),
          plain(['I am a 50% blue pattern on yellow.'], { pPr: shd('FFF2CC', 'pct50', '1355FF') }),
          plain(['I am a horizontal stripe pattern.'], { pPr: shd('FFFFFF', 'horzStripe', '1355FF') }),
          plain(['I am a diagonal cross pattern.'], { pPr: shd('FFFFFF', 'diagCross', 'FF0000') }),
        ),
        group(
          'Shading with borders and indents',
          plain(['I am shaded inside a box border.'], { pPr: `${box('single', 8, '1355FF')}${shd('E2EFDA')}` }),
          plain(['I am shaded with 1 inch left and right indents.'], {
            pPr: `${shd('E2EFDA')}<w:ind w:left="1440" w:right="1440"/>`,
          }),
        ),
        group(
          'Two shaded paragraphs in a row (12 pt after each)',
          plain(['I am the first shaded paragraph.'], { pPr: `${shd('FCE4D6')}<w:spacing w:after="240"/>` }),
          plain(['I am the second shaded paragraph.'], { pPr: `${shd('FCE4D6')}<w:spacing w:after="240"/>` }),
        ),
      ],
    },
    {
      rowId: '2.14',
      slug: 'drop-caps',
      title: 'Drop caps test',
      groups: [
        group(
          'Dropped, 3 lines',
          dropCap(
            'D',
            '<w:framePr w:dropCap="drop" w:lines="3" w:wrap="around" w:vAnchor="text" w:hAnchor="text"/>',
            828,
            101,
            -14,
          ),
          plain([DROP_BODY], { pPr: DROP_BODY_PPR }),
        ),
        group(
          'In margin, 3 lines',
          dropCap(
            'D',
            '<w:framePr w:dropCap="margin" w:lines="3" w:wrap="around" w:vAnchor="text" w:hAnchor="page"/>',
            828,
            101,
            -14,
          ),
          plain([DROP_BODY], { pPr: DROP_BODY_PPR }),
        ),
        group(
          'Dropped, 2 lines, red Georgia',
          dropCap(
            'D',
            '<w:framePr w:dropCap="drop" w:lines="2" w:wrap="around" w:vAnchor="text" w:hAnchor="text"/>',
            552,
            65,
            -8,
            '<w:rFonts w:ascii="Georgia" w:hAnsi="Georgia"/><w:color w:val="C00000"/>',
          ),
          plain([DROP_BODY], { pPr: DROP_BODY_PPR }),
        ),
      ],
    },
    {
      rowId: '2.15',
      slug: 'text-frames',
      title: 'Text frames test',
      groups: [
        group(
          'Frame at the right margin with text around it',
          plain(['I am the first paragraph in a frame 2.25 inches wide, aligned to the right margin.'], {
            pPr: `${FRAME_RIGHT}${FRAME_LOOK}<w:spacing w:after="0"/>`,
          }),
          plain(['I share the frame because my frame properties match.'], {
            pPr: `${FRAME_RIGHT}${FRAME_LOOK}<w:spacing w:after="0"/>`,
          }),
          plain([FRAME_BODY]),
          plain([FRAME_BODY]),
        ),
        group(
          'Centered frame with no text beside it',
          plain(['I am the paragraph before the centered frame.']),
          plain(['I am a frame 3 inches wide, centered between the margins, with text above and below me.'], {
            pPr: `${FRAME_CENTER}${FRAME_LOOK}`,
          }),
          plain(['I am the paragraph after the centered frame.']),
        ),
        group(
          'Frame pinned to the page',
          plain(['I am a frame 2 inches wide and 1 inch tall, 1 inch from the left and 8.5 inches from the top.'], {
            pPr: `${FRAME_PAGE}${FRAME_LOOK}`,
          }),
          plain(['I anchor the pinned frame, which sits lower on the page than I do.']),
        ),
      ],
    },
    {
      rowId: '2.17',
      slug: 'suppress-line-numbers-hyphenation',
      title: 'Suppress line numbers and hyphenation test',
      settings: (xml) => replaceOnce(xml, /(<w:defaultTabStop w:val="720"\/>)/u, '$1<w:autoHyphenation/>'),
      sectionProperties: `<w:sectPr>${HEADER_FOOTER_REFERENCES}${LETTER_PAGE}<w:lnNumType w:countBy="1" w:distance="360" w:restart="continuous"/><w:cols w:space="720"/><w:docGrid w:linePitch="360"/></w:sectPr>`,
      groups: [
        group(
          'Line numbers (the section numbers every line)',
          plain(['I am a numbered line.']),
          plain(
            [
              'I am a paragraph that suppresses line numbers. My lines are neither numbered nor counted, even when I wrap onto a second line.',
            ],
            {
              pPr: '<w:suppressLineNumbers/>',
            },
          ),
          plain(['I am numbered again, and the count continues where it left off.']),
        ),
        group(
          'Automatic hyphenation is on for this document',
          plain([run(GRAY, 'Hyphenation allowed:')], { pPr: '<w:spacing w:after="0"/>' }),
          plain([HYPHEN_TEXT], { pPr: `${NARROW}${NARROW_IND}` }),
          plain([run(GRAY, 'Do not hyphenate (w:suppressAutoHyphens):')], { pPr: '<w:spacing w:after="0"/>' }),
          plain([HYPHEN_TEXT], { pPr: `${NARROW}<w:suppressAutoHyphens/>${NARROW_IND}` }),
        ),
      ],
    },
  ],
  rowsWithoutDocuments: {
    '2.16':
      'Outline levels and collapsed headings only change the Navigation pane, Outline view and on-screen collapsing. The printed page looks the same, so there is nothing to compare.',
  },
};
