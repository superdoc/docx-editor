import {
  block,
  escapeXml,
  group,
  HEADER_FOOTER_REFERENCES,
  item,
  LETTER_PAGE,
  pageBreak,
  plain,
  rawRun,
  replaceOnce,
  type Paragraph,
  type Run,
  type SectionDocuments,
  type TestDocument,
} from './helpers.mts';

export const XML_DECLARATION = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
export const RELATIONSHIP_TYPE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const WORDPROCESSING_TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml';
const NS = {
  a: 'http://schemas.openxmlformats.org/drawingml/2006/main',
  mc: 'http://schemas.openxmlformats.org/markup-compatibility/2006',
  o: 'urn:schemas-microsoft-com:office:office',
  pic: 'http://schemas.openxmlformats.org/drawingml/2006/picture',
  r: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
  v: 'urn:schemas-microsoft-com:vml',
  w: 'http://schemas.openxmlformats.org/wordprocessingml/2006/main',
  w10: 'urn:schemas-microsoft-com:office:word',
  w14: 'http://schemas.microsoft.com/office/word/2010/wordml',
  wp: 'http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing',
};
export const PART_NAMESPACES = `${Object.entries(NS)
  .map(([prefix, uri]) => `xmlns:${prefix}="${uri}"`)
  .join(' ')} mc:Ignorable="w14"`;

export const LOGO_CX = 347120;
export const LOGO_CY = 384048;
export const GRAY_SMALL = '<w:color w:val="6B7280"/><w:sz w:val="18"/><w:szCs w:val="18"/>';
export const IMAGE_RELATIONSHIPS = `${XML_DECLARATION}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${RELATIONSHIP_TYPE}/image" Target="media/image1.png"/></Relationships>`;
export const BODY_IMAGE_RELATIONSHIP = `<Relationship Id="rId100" Type="${RELATIONSHIP_TYPE}/image" Target="media/image1.png"/>`;

export const headerPart = (body: string) => `${XML_DECLARATION}<w:hdr ${PART_NAMESPACES}>${body}</w:hdr>`;
export const footerPart = (body: string) => `${XML_DECLARATION}<w:ftr ${PART_NAMESPACES}>${body}</w:ftr>`;

const pictureGraphic = (rId: string, cx: number, cy: number) =>
  `<a:graphic xmlns:a="${NS.a}"><a:graphicData uri="${NS.pic}"><pic:pic xmlns:pic="${NS.pic}"><pic:nvPicPr><pic:cNvPr id="0" name="superdoc-logo.png"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${rId}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic>`;

export const inlineLogo = (docPrId: number, rId = 'rId1', scale = 1) => {
  const cx = Math.round(LOGO_CX * scale);
  const cy = Math.round(LOGO_CY * scale);
  return `<w:r><w:rPr><w:noProof/></w:rPr><w:drawing><wp:inline xmlns:wp="${NS.wp}" distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:docPr id="${docPrId}" name="SuperDoc logo ${docPrId}" descr="SuperDoc logo"/><wp:cNvGraphicFramePr><a:graphicFrameLocks xmlns:a="${NS.a}" noChangeAspect="1"/></wp:cNvGraphicFramePr>${pictureGraphic(rId, cx, cy)}</wp:inline></w:drawing></w:r>`;
};

export const brandParagraph = (label: string, docPrId: number, leadingRuns = '') =>
  `<w:p><w:pPr><w:pStyle w:val="Header"/><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="6" w:color="D0D7E2"/></w:pBdr><w:tabs><w:tab w:val="right" w:pos="9360"/></w:tabs></w:pPr>${leadingRuns}${inlineLogo(docPrId)}<w:r><w:t xml:space="preserve"> </w:t></w:r><w:r><w:rPr><w:b/><w:bCs/><w:color w:val="1355FF"/><w:sz w:val="32"/><w:szCs w:val="32"/></w:rPr><w:t>SuperDoc</w:t></w:r><w:r><w:tab/></w:r><w:r><w:rPr>${GRAY_SMALL}</w:rPr><w:t xml:space="preserve">${escapeXml(label)}</w:t></w:r></w:p>`;

export const labelParagraph = (style: 'Header' | 'Footer', text: string, jc = 'right', rPr = GRAY_SMALL) =>
  `<w:p><w:pPr><w:pStyle w:val="${style}"/><w:jc w:val="${jc}"/></w:pPr><w:r><w:rPr>${rPr}</w:rPr><w:t xml:space="preserve">${escapeXml(text)}</w:t></w:r></w:p>`;

export type ExtraPart = { kind: 'header' | 'footer'; name: string; rId: string; xml: string };

export function headerFooterParts(
  extra: readonly ExtraPart[],
  replaced: Readonly<Record<string, string>> = {},
): Pick<TestDocument, 'parts' | 'relationships' | 'contentTypes'> {
  return {
    parts: {
      ...replaced,
      ...Object.fromEntries(
        extra.flatMap((part) => [
          [`word/${part.name}`, part.xml],
          [`word/_rels/${part.name}.rels`, IMAGE_RELATIONSHIPS],
        ]),
      ),
    },
    relationships: extra
      .map((part) => `<Relationship Id="${part.rId}" Type="${RELATIONSHIP_TYPE}/${part.kind}" Target="${part.name}"/>`)
      .join(''),
    contentTypes: extra
      .map((part) => `<Override PartName="/word/${part.name}" ContentType="${WORDPROCESSING_TYPE}.${part.kind}+xml"/>`)
      .join(''),
  };
}

export const reference = (kind: 'header' | 'footer', type: 'default' | 'first' | 'even', rId: string) =>
  `<w:${kind}Reference w:type="${type}" r:id="${rId}"/>`;

type Margins = {
  top?: number;
  right?: number;
  bottom?: number;
  left?: number;
  header?: number;
  footer?: number;
  gutter?: number;
};

export function pageSetup(width: number, height: number, margins: Margins = {}, sizeAttributes = ''): string {
  const { top = 1440, right = 1440, bottom = 1440, left = 1440, header = 720, footer = 720, gutter = 0 } = margins;
  return `<w:pgSz w:w="${width}" w:h="${height}"${sizeAttributes}/><w:pgMar w:top="${top}" w:right="${right}" w:bottom="${bottom}" w:left="${left}" w:header="${header}" w:footer="${footer}" w:gutter="${gutter}"/>`;
}

export type SectionOptions = {
  references?: string;
  notes?: string;
  type?: 'nextPage' | 'continuous' | 'evenPage' | 'oddPage';
  page?: string;
  borders?: string;
  lineNumbers?: string;
  pageNumbers?: string;
  columns?: string;
  vAlign?: 'top' | 'center' | 'both' | 'bottom';
  titlePage?: boolean;
};

export const sectionProperties = (options: SectionOptions = {}): string =>
  [
    '<w:sectPr>',
    options.references ?? HEADER_FOOTER_REFERENCES,
    options.notes ?? '',
    options.type ? `<w:type w:val="${options.type}"/>` : '',
    options.page ?? LETTER_PAGE,
    options.borders ?? '',
    options.lineNumbers ?? '',
    options.pageNumbers ?? '',
    options.columns ?? '<w:cols w:space="720"/>',
    options.vAlign ? `<w:vAlign w:val="${options.vAlign}"/>` : '',
    options.titlePage ? '<w:titlePg/>' : '',
    '<w:docGrid w:linePitch="360"/>',
    '</w:sectPr>',
  ].join('');

export const sectionBreak = (options: SectionOptions = {}): Paragraph =>
  block(`<w:p><w:pPr>${sectionProperties(options)}</w:pPr></w:p>`);

export const endsSection = (text: string, options: SectionOptions): Paragraph =>
  plain([text], { pPr: sectionProperties(options) });

export function field(instruction: string, result: string, rPr = ''): string {
  const properties = rPr ? `<w:rPr>${rPr}</w:rPr>` : '';
  const fieldRun = (inner: string) => `<w:r>${properties}${inner}</w:r>`;
  return [
    fieldRun('<w:fldChar w:fldCharType="begin"/>'),
    fieldRun(`<w:instrText xml:space="preserve"> ${escapeXml(instruction)} </w:instrText>`),
    fieldRun('<w:fldChar w:fldCharType="separate"/>'),
    fieldRun(`<w:t xml:space="preserve">${escapeXml(result)}</w:t>`),
    fieldRun('<w:fldChar w:fldCharType="end"/>'),
  ].join('');
}

const COLUMN_BREAK = rawRun('<w:r><w:br w:type="column"/></w:r>');
const columns = (count: number, extra = '') => `<w:cols w:num="${count}" w:space="720"${extra}/>`;
const items = (...lines: string[]) => lines.map((line) => item(line));
const TEXT_AREA = '<w:shd w:val="clear" w:color="auto" w:fill="D9E2F3"/>';
const textArea = (text: string) => plain([text], { pPr: TEXT_AREA });

const LETTER = [12240, 15840] as const;
const LANDSCAPE = ' w:orient="landscape"';

const PLAIN_HEADER = headerPart(labelParagraph('Header', 'SuperDoc Test Document'));
const PLAIN_FOOTER = footerPart(labelParagraph('Footer', 'docs.superdoc.dev/resources/word-compatibility', 'center'));

const flowing = (label: string, count: number, sentence: string) =>
  Array.from({ length: count }, (_, index) => `I am paragraph ${index + 1} in ${label}. ${sentence}`);

function flowSection(texts: readonly string[], options: SectionOptions): Paragraph[] {
  return texts.map((text, index) => (index === texts.length - 1 ? endsSection(text, options) : plain([text])));
}

const TEXT_WATERMARK_TYPE =
  '<v:shapetype id="_x0000_t136" coordsize="21600,21600" o:spt="136" adj="10800" path="m@7,l@8,m@5,21600l@6,21600e"><v:formulas><v:f eqn="sum #0 0 10800"/><v:f eqn="prod #0 2 1"/><v:f eqn="sum 21600 0 @1"/><v:f eqn="sum 0 0 @2"/><v:f eqn="sum 21600 0 @3"/><v:f eqn="if @0 @3 0"/><v:f eqn="if @0 21600 @1"/><v:f eqn="if @0 0 @2"/><v:f eqn="if @0 @4 21600"/><v:f eqn="mid @5 @6"/><v:f eqn="mid @8 @5"/><v:f eqn="mid @7 @8"/><v:f eqn="mid @6 @7"/><v:f eqn="sum @6 0 @5"/></v:formulas><v:path textpathok="t" o:connecttype="custom" o:connectlocs="@9,0;@10,10800;@11,21600;@12,10800" o:connectangles="270,180,90,0"/><v:textpath on="t" fitshape="t"/><v:handles><v:h position="#0,bottomRight" xrange="6629,14971"/></v:handles><o:lock v:ext="edit" text="t" shapetype="t"/></v:shapetype>';

const PICTURE_TYPE =
  '<v:shapetype id="_x0000_t75" coordsize="21600,21600" o:spt="75" o:preferrelative="t" path="m@4@5l@4@11@9@11@9@5xe" filled="f" stroked="f"><v:stroke joinstyle="miter"/><v:formulas><v:f eqn="if lineDrawn pixelLineWidth 0"/><v:f eqn="sum @0 1 0"/><v:f eqn="sum 0 0 @1"/><v:f eqn="prod @2 1 2"/><v:f eqn="prod @3 21600 pixelWidth"/><v:f eqn="prod @3 21600 pixelHeight"/><v:f eqn="sum @0 0 1"/><v:f eqn="prod @6 1 2"/><v:f eqn="prod @7 21600 pixelWidth"/><v:f eqn="sum @8 21600 0"/><v:f eqn="prod @7 21600 pixelHeight"/><v:f eqn="sum @10 21600 0"/></v:formulas><v:path o:extrusionok="f" gradientshapeok="t" o:connecttype="rect"/><o:lock v:ext="edit" aspectratio="t"/></v:shapetype>';

const CENTERED_ON_MARGIN =
  'mso-position-horizontal:center;mso-position-horizontal-relative:margin;mso-position-vertical:center;mso-position-vertical-relative:margin';

type TextWatermark = {
  id: number;
  text: string;
  width: number;
  height: number;
  color: string;
  diagonal: boolean;
  opacity?: string;
};

const textWatermark = (mark: TextWatermark) =>
  `<w:r><w:rPr><w:noProof/></w:rPr><w:pict>${TEXT_WATERMARK_TYPE}<v:shape id="PowerPlusWaterMarkObject${mark.id}" o:spid="_x0000_s${mark.id}" type="#_x0000_t136" style="position:absolute;margin-left:0;margin-top:0;width:${mark.width}pt;height:${mark.height}pt;${mark.diagonal ? 'rotation:315;' : ''}z-index:-251654144;${CENTERED_ON_MARGIN}" o:allowincell="f" fillcolor="${mark.color}" stroked="f">${mark.opacity ? `<v:fill opacity="${mark.opacity}"/>` : ''}<v:textpath style="font-family:&quot;Arial&quot;;font-size:1pt" string="${mark.text}"/><w10:wrap anchorx="margin" anchory="margin"/></v:shape></w:pict></w:r>`;

const pictureWatermark = (id: number, washout: boolean) =>
  `<w:r><w:rPr><w:noProof/></w:rPr><w:pict>${PICTURE_TYPE}<v:shape id="WordPictureWatermark${id}" o:spid="_x0000_s${id}" type="#_x0000_t75" style="position:absolute;margin-left:0;margin-top:0;width:250pt;height:276.6pt;z-index:-251653120;${CENTERED_ON_MARGIN}" o:allowincell="f"><v:imagedata r:id="rId1" o:title=""${washout ? ' gain="19661f" blacklevel="22938f"' : ''}/><w10:wrap anchorx="margin" anchory="margin"/></v:shape></w:pict></w:r>`;

const pageBorders = (attributes: string, style: string, size: number, space: number, color = 'auto') =>
  `<w:pgBorders${attributes}>${['top', 'left', 'bottom', 'right']
    .map((side) => `<w:${side} w:val="${style}" w:sz="${size}" w:space="${space}" w:color="${color}"/>`)
    .join('')}</w:pgBorders>`;

const floatingLogo = (docPrId: number, align: 'left' | 'right'): Run => {
  const cx = LOGO_CX * 2;
  const cy = LOGO_CY * 2;
  return rawRun(
    `<w:r><w:rPr><w:noProof/></w:rPr><w:drawing><wp:anchor xmlns:wp="${NS.wp}" distT="0" distB="0" distL="114300" distR="114300" simplePos="0" relativeHeight="${251658240 + docPrId}" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1"><wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="column"><wp:align>${align}</wp:align></wp:positionH><wp:positionV relativeFrom="paragraph"><wp:posOffset>0</wp:posOffset></wp:positionV><wp:extent cx="${cx}" cy="${cy}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:wrapSquare wrapText="bothSides"/><wp:docPr id="${docPrId}" name="Floating logo ${docPrId}" descr="SuperDoc logo"/><wp:cNvGraphicFramePr/>${pictureGraphic('rId100', cx, cy)}</wp:anchor></w:drawing></w:r>`,
  );
};

const wrappingBreak = (clear?: 'left' | 'right' | 'all'): Run =>
  rawRun(`<w:r><w:br w:type="textWrapping"${clear ? ` w:clear="${clear}"` : ''}/></w:r>`);

const PLEADING_LINES = 26;
const EXACT_24 = '<w:spacing w:after="0" w:line="480" w:lineRule="exact"/>';
const pleadingNumbers = Array.from(
  { length: PLEADING_LINES },
  (_, index) => `<w:p><w:pPr>${EXACT_24}<w:jc w:val="right"/></w:pPr><w:r><w:t>${index + 1}</w:t></w:r></w:p>`,
).join('');
const TEXT_BOX_TYPE =
  '<v:shapetype id="_x0000_t202" coordsize="21600,21600" o:spt="202" path="m,l,21600r21600,l21600,xe"><v:stroke joinstyle="miter"/><v:path gradientshapeok="t" o:connecttype="rect"/></v:shapetype>';
const PAGE_ANCHORED = 'mso-position-horizontal-relative:page;mso-position-vertical-relative:page';
const pleadingRule = (id: number, x: string, weight: string, stroke: string) =>
  `<w:r><w:rPr><w:noProof/></w:rPr><w:pict><v:line id="PleadingRule${id}" o:spid="_x0000_s${id}" style="position:absolute;z-index:-251650048;${PAGE_ANCHORED}" from="${x},0" to="${x},792pt" o:allowincell="f" strokeweight="${weight}">${stroke}<w10:wrap anchorx="page" anchory="page"/></v:line></w:pict></w:r>`;
const PLEADING_HEADER = headerPart(
  `<w:p><w:pPr><w:pStyle w:val="Header"/><w:jc w:val="right"/></w:pPr><w:r><w:rPr><w:noProof/></w:rPr><w:pict>${TEXT_BOX_TYPE}<v:shape id="PleadingLineNumbers" o:spid="_x0000_s3001" type="#_x0000_t202" style="position:absolute;margin-left:54pt;margin-top:72pt;width:36pt;height:${PLEADING_LINES * 24}pt;z-index:-251651072;${PAGE_ANCHORED}" o:allowincell="f" filled="f" stroked="f"><v:textbox inset="0,0,0,0"><w:txbxContent>${pleadingNumbers}</w:txbxContent></v:textbox><w10:wrap anchorx="page" anchory="page"/></v:shape></w:pict></w:r>${pleadingRule(3002, '100.8pt', '3pt', '<v:stroke linestyle="thinThin"/>')}${pleadingRule(3003, '565.2pt', '.75pt', '')}<w:r><w:rPr>${GRAY_SMALL}</w:rPr><w:t>SuperDoc Test Document</w:t></w:r></w:p>`,
);

const pleadingStyles = (xml: string) =>
  replaceOnce(
    replaceOnce(
      replaceOnce(xml, /<w:spacing w:after="120" w:line="276" w:lineRule="auto"\/>/u, EXACT_24),
      /(<w:style w:type="paragraph" w:styleId="Heading1">.*?)<w:spacing w:before="360" w:after="160"\/>/su,
      `$1<w:spacing w:before="0" w:after="0" w:line="480" w:lineRule="exact"/>`,
    ),
    /(<w:style w:type="paragraph" w:styleId="ListParagraph">.*?)<w:spacing w:after="100"\/>/su,
    '$1<w:spacing w:after="0"/>',
  );

const NARROW_JUSTIFIED = '<w:ind w:left="0" w:right="5040"/><w:jc w:val="both"/>';
const HYPHENATION_TEXT =
  'Automatic hyphenation breaks extraordinarily long words such as internationalization, telecommunications and characteristically uncompromising specifications at the ends of lines.';
const CAPS_TEXT =
  'INTERNATIONALIZATION REQUIREMENTS ACCOMPANY TELECOMMUNICATIONS INFRASTRUCTURE AND CHARACTERISTICALLY UNCOMPROMISING SPECIFICATIONS.';

const NARROW = '<w:ind w:left="0" w:right="7200"/>';
const SOFT_HYPHEN = '<w:softHyphen/>';
const NO_BREAK_HYPHEN = '<w:noBreakHyphen/>';
const syllables = (words: readonly string[][], separator: string): Run =>
  rawRun(
    `<w:r>${words
      .map((parts) => parts.map((part) => `<w:t xml:space="preserve">${part}</w:t>`).join(separator))
      .join('<w:t xml:space="preserve"> </w:t>')}</w:r>`,
  );
const LONG_WORDS = [
  ['I'],
  ['am'],
  ['in', 'com', 'pre', 'hen', 'si', 'bil', 'i', 'ties,'],
  ['coun', 'ter', 'rev', 'o', 'lu', 'tion', 'ar', 'ies'],
  ['and'],
  ['elec', 'tro', 'en', 'ceph', 'a', 'log', 'ra', 'phy'],
  ['in'],
  ['a'],
  ['nar', 'row'],
  ['col', 'umn.'],
];
const COMPOUNDS = [
  ['I'],
  ['am'],
  ['well', 'known,'],
  ['long', 'established,'],
  ['state', 'of', 'the', 'art,'],
  ['up', 'to', 'date'],
  ['and'],
  ['built', 'in'],
  ['text.'],
];

export const section: SectionDocuments = {
  documents: [
    {
      rowId: '7.01',
      slug: 'paper-size',
      title: 'Paper size test',
      pages: 4,
      groups: [
        group(
          'US Letter',
          ...items(
            'I am a US Letter page, 8.5 × 11 inches, example.',
            'I am the first of four pages, each its own section.',
          ),
          sectionBreak({ page: pageSetup(...LETTER, {}, ' w:code="1"') }),
        ),
        group(
          'A4',
          ...items('I am an A4 page, 210 × 297 mm, example.', 'I am a little narrower and taller than US Letter.'),
          sectionBreak({ page: pageSetup(11906, 16838, {}, ' w:code="9"') }),
        ),
        group(
          'US Legal',
          ...items('I am a US Legal page, 8.5 × 14 inches, example.', 'I am as wide as US Letter and 3 inches taller.'),
          sectionBreak({ page: pageSetup(12240, 20160, {}, ' w:code="5"') }),
        ),
        group('Custom size', ...items('I am a custom 7 × 9 inch page example.', 'I have no printer paper code.')),
      ],
      sectionProperties: sectionProperties({ page: pageSetup(10080, 12960) }),
    },
    {
      rowId: '7.02',
      slug: 'orientation',
      title: 'Orientation test',
      pages: 3,
      groups: [
        group(
          'Portrait',
          ...items('I am a portrait page example.', 'The next section turns the page sideways.'),
          sectionBreak(),
        ),
        group(
          'Landscape',
          ...items('I am a landscape page in the middle of the document example.', 'My lines are 9 inches long.'),
          textArea(
            'I am a shaded paragraph that shows the full width of the landscape text area, from margin to margin.',
          ),
          sectionBreak({ page: pageSetup(LETTER[1], LETTER[0], {}, LANDSCAPE) }),
        ),
        group('Portrait again', ...items('I am a portrait page after the landscape section example.')),
      ],
    },
    {
      rowId: '7.03',
      slug: 'margins-gutter',
      title: 'Margins and gutter test',
      pages: 4,
      parts: { 'word/header1.xml': PLAIN_HEADER, 'word/footer1.xml': PLAIN_FOOTER },
      groups: [
        group(
          'Normal margins',
          ...items('I am on a page with 1 inch margins on every side example.'),
          textArea('I am a shaded paragraph that spans the text area from the left margin to the right margin.'),
          sectionBreak(),
        ),
        group(
          'Narrow margins',
          ...items('I am on a page with 0.5 inch margins on every side example.'),
          textArea('I am a shaded paragraph that spans the text area from the left margin to the right margin.'),
          sectionBreak({
            page: pageSetup(...LETTER, { top: 720, right: 720, bottom: 720, left: 720, header: 360, footer: 360 }),
          }),
        ),
        group(
          'Wide margins',
          ...items('I am on a page with 2 inch left and right margins example.'),
          textArea('I am a shaded paragraph that spans the text area from the left margin to the right margin.'),
          sectionBreak({ page: pageSetup(...LETTER, { right: 2880, left: 2880 }) }),
        ),
        group(
          'Custom margins with a gutter',
          ...items(
            'I am on a page with a 2 inch top margin, 0.75 inch right margin and 1 inch left margin example.',
            'I also have a 0.5 inch gutter, so my text starts 1.5 inches from the left edge.',
          ),
          textArea('I am a shaded paragraph that spans the text area from the left margin to the right margin.'),
        ),
      ],
      sectionProperties: sectionProperties({ page: pageSetup(...LETTER, { top: 2880, right: 1080, gutter: 720 }) }),
    },
    {
      rowId: '7.05',
      slug: 'vertical-alignment',
      title: 'Vertical page alignment test',
      pages: 4,
      groups: [
        group(
          'Top alignment',
          ...items('I am at the top of the page example.', 'I am the second line.', 'I am the third line.'),
          sectionBreak({ vAlign: 'top' }),
        ),
        group(
          'Center alignment',
          ...items(
            'I am centered between the top and bottom margins example.',
            'I am the second line.',
            'I am the third line.',
          ),
          sectionBreak({ vAlign: 'center' }),
        ),
        group(
          'Justified alignment',
          ...items(
            'I am spread down the page with my neighbors example.',
            'I am the second line.',
            'I am the third line.',
          ),
          sectionBreak({ vAlign: 'both' }),
        ),
        group(
          'Bottom alignment',
          ...items('I am pushed to the bottom margin example.', 'I am the second line.', 'I am the third line.'),
        ),
      ],
      sectionProperties: sectionProperties({ vAlign: 'bottom' }),
    },
    {
      rowId: '7.06',
      slug: 'pagination',
      title: 'Pagination test',
      pages: 2,
      groups: [
        group(
          'Text that flows onto the next page',
          ...Array.from({ length: 24 }, (_, index) =>
            item(`I am line ${index + 1} of a list that runs toward the page end.`),
          ),
          plain([
            'I am a long paragraph that does not fit at the bottom of the first page, so Word splits my lines across the page boundary. '.repeat(
              7,
            ),
          ]),
        ),
        group(
          'After the page boundary',
          ...items(
            'I am the first list item on the second page example.',
            'I am the second list item on the second page example.',
          ),
        ),
      ],
    },
    {
      rowId: '7.07',
      slug: 'section-breaks',
      title: 'Section breaks test',
      pages: 4,
      groups: [
        group(
          'Next page section break',
          ...items('I am section 1. A next page section break follows me.'),
          sectionBreak(),
        ),
        group(
          'Continuous section break',
          ...items('I am section 2, which starts on a new page. A continuous section break follows me.'),
          sectionBreak({ type: 'nextPage' }),
          plain(['I am section 3, in the first of two columns. I start on the same page as section 2.']),
          plain([COLUMN_BREAK, 'I am still section 3, in the second column after a column break.'], {
            pPr: sectionProperties({ type: 'continuous', columns: columns(2) }),
          }),
        ),
        group(
          'Odd page section break',
          ...items('I am section 4. An odd page break starts me on the next odd page, page 3.'),
          sectionBreak({ type: 'oddPage' }),
        ),
        group(
          'Even page section break',
          ...items('I am section 5. An even page break starts me on the next even page, page 4.'),
        ),
      ],
      sectionProperties: sectionProperties({ type: 'evenPage' }),
    },
    {
      rowId: '7.08',
      slug: 'per-section-page-setup',
      title: 'Per-section page setup test',
      pages: 3,
      groups: [
        group(
          'Section 1: Letter portrait',
          ...items('I am a US Letter portrait page with 1 inch margins and one column example.'),
          textArea('I am a shaded paragraph that shows the width of this section’s text area.'),
          sectionBreak(),
        ),
        group(
          'Section 2: A4 landscape, two columns',
          ...items('I am an A4 landscape page with 0.5 inch side margins and two columns example.'),
          textArea('I am a shaded paragraph in the first column. A column break follows me.'),
          plain([COLUMN_BREAK, 'I am in the second column of the landscape section.'], {
            pPr: sectionProperties({
              page: pageSetup(16838, 11906, { right: 720, left: 720 }, LANDSCAPE),
              columns: columns(2),
            }),
          }),
        ),
        group(
          'Section 3: Letter portrait, wide margins',
          ...items('I am a US Letter portrait page with 2 inch side margins example.'),
          textArea('I am a shaded paragraph that shows the width of this section’s text area.'),
        ),
      ],
      sectionProperties: sectionProperties({ page: pageSetup(...LETTER, { right: 2880, left: 2880 }) }),
    },
    {
      rowId: '7.09',
      slug: 'manual-page-break',
      title: 'Manual page break test',
      pages: 3,
      groups: [
        group(
          'Page break inside a paragraph',
          ...items('I am the first list item on page 1 example.'),
          item(
            'I am a list item with a page break after this sentence.',
            rawRun('<w:r><w:br w:type="page"/></w:r>'),
            'I am the same list item, continued at the top of page 2.',
          ),
        ),
        group('Page break in its own paragraph', ...items('I am the last list item on page 2 example.'), pageBreak()),
        group('After the page break', ...items('I am the first list item on page 3 example.')),
      ],
    },
    {
      rowId: '7.10',
      slug: 'column-text-wrapping-breaks',
      title: 'Column and text-wrapping breaks test',
      relationships: BODY_IMAGE_RELATIONSHIP,
      groups: [
        group(
          'Column break',
          endsSection('The two columns below are a continuous section.', {}),
          plain(
            [
              'I am in the first column, and a column break ends me.',
              COLUMN_BREAK,
              'I am in the second column, after the column break.',
            ],
            { pPr: sectionProperties({ type: 'continuous', columns: columns(2) }) },
          ),
        ),
        group(
          'Text-wrapping breaks',
          plain([
            'I am a line that ends with a text-wrapping break,',
            wrappingBreak(),
            'and I continue on the next line.',
          ]),
          plain([
            floatingLogo(101, 'left'),
            'I am beside a logo floated left.',
            wrappingBreak('left'),
            'I am below the logo: the break clears left floats.',
          ]),
          plain([
            floatingLogo(102, 'right'),
            'I am beside a logo floated right.',
            wrappingBreak('right'),
            'I am below the logo: the break clears right floats.',
          ]),
          plain([
            floatingLogo(103, 'left'),
            'I am beside a logo floated left.',
            wrappingBreak('all'),
            'I am below the logo: the break clears all floats.',
          ]),
          plain([
            floatingLogo(104, 'right'),
            'I am beside a logo floated right.',
            wrappingBreak('left'),
            'I stay beside the logo: the break clears only left floats.',
          ]),
        ),
      ],
      sectionProperties: sectionProperties({ type: 'continuous' }),
    },
    {
      rowId: '7.11',
      slug: 'equal-columns',
      title: 'Equal-width columns test',
      groups: [
        group(
          'Two equal columns',
          endsSection('The paragraphs below flow through two equal columns, 0.5 inch apart.', {}),
          ...flowSection(
            flowing('two columns', 4, 'My lines wrap inside the column, so the widths are easy to compare.'),
            {
              type: 'continuous',
              columns: columns(2),
            },
          ),
        ),
        group(
          'Three equal columns',
          endsSection('The paragraphs below flow through three equal columns, 0.25 inch apart.', {
            type: 'continuous',
          }),
          ...flowSection(flowing('three columns', 6, 'My lines wrap inside a narrow column.'), {
            type: 'continuous',
            columns: '<w:cols w:num="3" w:space="360"/>',
          }),
        ),
        group('Back to one column', ...items('I am one column again after a continuous section break example.')),
      ],
      sectionProperties: sectionProperties({ type: 'continuous' }),
    },
    {
      rowId: '7.12',
      slug: 'custom-column-widths',
      title: 'Custom column widths test',
      groups: [
        group(
          'A wide and a narrow column',
          endsSection('Below: a 4 inch column, a 0.5 inch gap and a 2 inch column.', {}),
          plain([
            'I am the 4 inch column. My lines are about twice as long as the lines in the narrow column beside me.',
          ]),
          plain([COLUMN_BREAK, 'I am the 2 inch column. My lines are short, so I wrap often.'], {
            pPr: sectionProperties({
              type: 'continuous',
              columns:
                '<w:cols w:num="2" w:space="720" w:equalWidth="0"><w:col w:w="5760" w:space="720"/><w:col w:w="2880"/></w:cols>',
            }),
          }),
        ),
        group(
          'Three columns of different widths',
          endsSection('Below: 1.5, 3 and 1.5 inch columns with 0.25 inch gaps.', { type: 'continuous' }),
          plain(['I am the 1.5 inch column on the left.']),
          plain([
            COLUMN_BREAK,
            'I am the 3 inch column in the middle. My lines are twice as long as my neighbors’ lines.',
          ]),
          plain([COLUMN_BREAK, 'I am the 1.5 inch column on the right.'], {
            pPr: sectionProperties({
              type: 'continuous',
              columns:
                '<w:cols w:num="3" w:space="360" w:equalWidth="0"><w:col w:w="2160" w:space="360"/><w:col w:w="4320" w:space="360"/><w:col w:w="2160"/></w:cols>',
            }),
          }),
        ),
        group('Back to one column', ...items('I am one column again after a continuous section break example.')),
      ],
      sectionProperties: sectionProperties({ type: 'continuous' }),
    },
    {
      rowId: '7.13',
      slug: 'column-lines-balancing',
      title: 'Column lines and balancing test',
      groups: [
        group(
          'Line between two balanced columns',
          endsSection('A continuous break ends the columns below, so Word balances them.', {}),
          ...flowSection(flowing('two columns', 4, 'A line separates us.'), {
            type: 'continuous',
            columns: columns(2, ' w:sep="1"'),
          }),
        ),
        group(
          'Line between three balanced columns',
          endsSection('Five paragraphs, balanced across three columns.', { type: 'continuous' }),
          ...flowSection(flowing('three columns', 5, 'Lines separate us.'), {
            type: 'continuous',
            columns: '<w:cols w:num="3" w:space="360" w:sep="1"/>',
          }),
        ),
        group(
          'Unbalanced columns at the end of the document',
          endsSection('The last section is not balanced: its paragraphs fill the first column.', {
            type: 'continuous',
          }),
          ...flowing('the last section', 3, 'I fill the first column before the second.').map((text) => plain([text])),
        ),
      ],
      sectionProperties: sectionProperties({ type: 'continuous', columns: columns(2, ' w:sep="1"') }),
    },
    {
      rowId: '7.16',
      slug: 'text-watermarks',
      title: 'Text watermarks test',
      pages: 2,
      ...headerFooterParts([
        {
          kind: 'header',
          name: 'header2.xml',
          rId: 'rId101',
          xml: headerPart(
            brandParagraph(
              'Test Document',
              11,
              textWatermark({
                id: 2049,
                text: 'DRAFT',
                width: 412,
                height: 206,
                color: 'silver',
                diagonal: true,
                opacity: '.5',
              }),
            ),
          ),
        },
        {
          kind: 'header',
          name: 'header3.xml',
          rId: 'rId102',
          xml: headerPart(
            brandParagraph(
              'Test Document',
              12,
              textWatermark({
                id: 2050,
                text: 'CONFIDENTIAL',
                width: 468,
                height: 78,
                color: '#C00000',
                diagonal: false,
              }),
            ),
          ),
        },
      ]),
      groups: [
        group(
          'Diagonal, semitransparent',
          ...items('I am on a page with a silver DRAFT watermark set diagonally and semitransparent example.'),
          sectionBreak({
            references: reference('header', 'default', 'rId101') + reference('footer', 'default', 'rId8'),
          }),
        ),
        group(
          'Horizontal, solid',
          ...items('I am on a page with a red CONFIDENTIAL watermark set horizontally example.'),
        ),
      ],
      sectionProperties: sectionProperties({ references: reference('header', 'default', 'rId102') }),
    },
    {
      rowId: '7.17',
      slug: 'picture-watermarks',
      title: 'Picture watermarks test',
      pages: 2,
      ...headerFooterParts([
        {
          kind: 'header',
          name: 'header2.xml',
          rId: 'rId101',
          xml: headerPart(brandParagraph('Test Document', 11, pictureWatermark(2051, true))),
        },
        {
          kind: 'header',
          name: 'header3.xml',
          rId: 'rId102',
          xml: headerPart(brandParagraph('Test Document', 12, pictureWatermark(2052, false))),
        },
      ]),
      groups: [
        group(
          'Washed-out picture',
          ...items('I am on a page with a washed-out picture watermark example.'),
          sectionBreak({
            references: reference('header', 'default', 'rId101') + reference('footer', 'default', 'rId8'),
          }),
        ),
        group('Picture without washout', ...items('I am on a page with a full-color picture watermark example.')),
      ],
      sectionProperties: sectionProperties({ references: reference('header', 'default', 'rId102') }),
    },
    {
      rowId: '7.18',
      slug: 'page-border-styles',
      title: 'Page border styles test',
      pages: 4,
      groups: [
        group(
          'Single line from the page edge',
          ...items('I am on a page with a 1.5 pt single border, 24 pt from the page edge example.'),
          sectionBreak({ borders: pageBorders(' w:offsetFrom="page"', 'single', 12, 24) }),
        ),
        group(
          'Double line from the text',
          ...items('I am on a page with a blue double border, measured from the text example.'),
          sectionBreak({ borders: pageBorders('', 'double', 6, 4, '1355FF') }),
        ),
        group(
          'Dashed line',
          ...items('I am on a page with a red 1 pt dashed border example.'),
          sectionBreak({ borders: pageBorders(' w:offsetFrom="page"', 'dashed', 8, 24, 'C00000') }),
        ),
        group('Thick-thin line', ...items('I am on a page with a green 3 pt thick-thin border example.')),
      ],
      sectionProperties: sectionProperties({
        borders: pageBorders(' w:offsetFrom="page"', 'thickThinSmallGap', 24, 24, '00A651'),
      }),
    },
    {
      rowId: '7.19',
      slug: 'page-border-art-first-page',
      title: 'Art and first-page borders test',
      pages: 4,
      groups: [
        group(
          'First page only',
          ...items('I am on the first page of a section whose border shows on its first page only.'),
          pageBreak(),
        ),
        group(
          'Second page of the same section',
          ...items('I am on the second page of that section, so I have no border.'),
          sectionBreak({
            borders: pageBorders(' w:display="firstPage" w:offsetFrom="page"', 'single', 18, 24, '1355FF'),
          }),
        ),
        group(
          'All but the first page',
          ...items('I am on the first page of a section whose art border skips its first page.'),
          pageBreak(),
        ),
        group('Art border', ...items('I am on the second page of that section, inside a triangles art border.')),
      ],
      sectionProperties: sectionProperties({
        borders: pageBorders(' w:display="notFirstPage" w:offsetFrom="page"', 'triangles', 16, 24),
      }),
    },
    {
      rowId: '7.20',
      slug: 'line-numbers',
      title: 'Line numbers test',
      pages: 4,
      groups: [
        group(
          'Continuous numbering, every line',
          ...items('I am line-numbered example.', 'I am the next numbered line.', 'I am another numbered line.'),
          plain(['I am a paragraph with line numbers suppressed, so I am skipped.'], {
            pPr: '<w:suppressLineNumbers/>',
          }),
          plain([
            'I am a long paragraph that wraps across three lines, and each of my lines gets its own number in the margin, because line numbers count lines, not paragraphs.',
          ]),
          pageBreak(),
        ),
        group(
          'Numbering continues on the next page',
          ...items('I am on page 2, and my numbers continue from page 1.', 'I am the next numbered line.'),
          sectionBreak({ lineNumbers: '<w:lnNumType w:countBy="1" w:restart="continuous"/>' }),
        ),
        group(
          'Restart each page, count by 2',
          ...items(
            'I am in a new section that restarts its numbers on every page.',
            'Only every second line shows its number.',
            'My numbers sit 0.5 inch from the text.',
            'I am another numbered line.',
            'I am another numbered line.',
          ),
          pageBreak(),
        ),
        group(
          'Numbers restarted on a new page',
          ...items(
            'I am on page 4, and my numbers start again.',
            'I am another numbered line.',
            'I am another numbered line.',
          ),
        ),
      ],
      sectionProperties: sectionProperties({
        lineNumbers: '<w:lnNumType w:countBy="2" w:distance="720" w:restart="newPage"/>',
      }),
    },
    {
      rowId: '7.21',
      slug: 'pleading-paper',
      title: 'Pleading paper test',
      parts: { 'word/header1.xml': PLEADING_HEADER },
      styles: pleadingStyles,
      groups: [
        group(
          'Pleading paper',
          ...items(
            'I am a line on pleading paper example.',
            'My line spacing is exactly 24 pt, so I line up with a number.',
            'The numbers 1 to 26 sit in a header text box.',
            'A double rule runs down the left margin.',
            'A single rule runs down the right margin.',
          ),
          plain([
            'I am a plain paragraph that wraps onto a second and third line, and each line still sits beside its own number in the left margin.',
          ]),
        ),
      ],
      sectionProperties: sectionProperties({ page: pageSetup(...LETTER, { right: 1080, left: 2160 }) }),
    },
    {
      rowId: '7.22',
      slug: 'automatic-hyphenation',
      title: 'Automatic hyphenation test',
      settings: (xml) =>
        replaceOnce(
          xml,
          /(<w:defaultTabStop w:val="720"\/>)/u,
          '$1<w:autoHyphenation/><w:consecutiveHyphenLimit w:val="2"/><w:hyphenationZone w:val="357"/><w:doNotHyphenateCaps/>',
        ),
      groups: [
        group('Hyphenated, justified 3 inch column', plain([HYPHENATION_TEXT], { pPr: NARROW_JUSTIFIED })),
        group(
          'Hyphenation suppressed for this paragraph',
          plain([HYPHENATION_TEXT], { pPr: `<w:suppressAutoHyphens/>${NARROW_JUSTIFIED}` }),
        ),
        group('Words in capitals are not hyphenated', plain([CAPS_TEXT], { pPr: NARROW_JUSTIFIED })),
      ],
    },
    {
      rowId: '7.23',
      slug: 'manual-optional-hyphens',
      title: 'Manual and optional hyphens test',
      groups: [
        group('Optional hyphens in a 1.5 inch column', plain([syllables(LONG_WORDS, SOFT_HYPHEN)], { pPr: NARROW })),
        group('The same words without optional hyphens', plain([syllables(LONG_WORDS, '')], { pPr: NARROW })),
        group('Ordinary hyphens', plain([syllables(COMPOUNDS, '<w:t>-</w:t>')], { pPr: NARROW })),
        group('Nonbreaking hyphens', plain([syllables(COMPOUNDS, NO_BREAK_HYPHEN)], { pPr: NARROW })),
      ],
    },
  ],
  rowsWithoutDocuments: {
    '7.14': "Word's PDF export leaves out the page color, so a Word image cannot show it.",
    '7.15': "Word's PDF export leaves out page fill effects, so a Word image cannot show them.",
  },
};
