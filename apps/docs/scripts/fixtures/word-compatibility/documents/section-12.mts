import { escapeXml, group, item, plain, rawRun, type Run, type SectionDocuments } from './helpers.mts';
import {
  type Anchor,
  anchorDrawing,
  GRAPHIC,
  idCounter,
  inch,
  inlineDrawing,
  mediaFields,
  mediaId,
  pictureXml,
  T_75_SHAPETYPE,
  VML_NAMESPACES,
  WRAP,
} from './section-11.mts';

const nextId = idCounter(1000);

const BLUE = '1355FF';
const ORANGE = 'F28C28';
const GREEN = '00A651';
const PURPLE = '7B2FBE';
const RED = 'E11D48';
const TEAL = '0E7490';
const INK = '1F2937';

const solid = (color: string, transform = '') =>
  `<a:solidFill><a:srgbClr val="${color}">${transform}</a:srgbClr></a:solidFill>`;
const line = (width: number, color: string, extra = '', attributes = '') =>
  `<a:ln w="${width}"${attributes}>${solid(color)}${extra}</a:ln>`;
const preset = (name: string, guides = '') => `<a:prstGeom prst="${name}"><a:avLst>${guides}</a:avLst></a:prstGeom>`;
const guide = (name: string, value: number) => `<a:gd name="${name}" fmla="val ${value}"/>`;
const NO_LINE = '<a:ln><a:noFill/></a:ln>';
const OUTLINE = line(12700, INK);

const BODY = (anchor = 'ctr', extra = '') =>
  `<wps:bodyPr rot="0" vert="horz" wrap="square" lIns="91440" tIns="45720" rIns="91440" bIns="45720" anchor="${anchor}" anchorCtr="0"${extra}><a:noAutofit/></wps:bodyPr>`;

type ShapeOptions = {
  geometry: string;
  fill?: string;
  line?: string;
  effects?: string;
  style?: string;
  text?: string;
  bodyPr?: string;
  rot?: number;
  flipH?: boolean;
  flipV?: boolean;
  connector?: string;
  textBox?: boolean;
  nvId?: number;
  offset?: readonly [number, number];
};

function shapeXml(cx: number, cy: number, options: ShapeOptions): string {
  const nv = options.nvId === undefined ? '' : `<wps:cNvPr id="${options.nvId}" name="Shape ${options.nvId}"/>`;
  const nonVisual =
    options.connector !== undefined
      ? `<wps:cNvCnPr>${options.connector}</wps:cNvCnPr>`
      : options.textBox
        ? '<wps:cNvSpPr txBox="1"/>'
        : '<wps:cNvSpPr/>';
  const transform = `${options.rot ? ` rot="${options.rot}"` : ''}${options.flipH ? ' flipH="1"' : ''}${
    options.flipV ? ' flipV="1"' : ''
  }`;
  const [x, y] = options.offset ?? [0, 0];
  const text = options.text ? `<wps:txbx><w:txbxContent>${options.text}</w:txbxContent></wps:txbx>` : '';
  return `<wps:wsp>${nv}${nonVisual}<wps:spPr><a:xfrm${transform}><a:off x="${x}" y="${y}"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm>${
    options.geometry
  }${options.fill ?? ''}${options.line ?? ''}${options.effects ?? ''}</wps:spPr>${options.style ?? ''}${text}${
    options.bodyPr ?? BODY()
  }</wps:wsp>`;
}

function floatingShape(width: number, height: number, anchor: Anchor, options: ShapeOptions): Run {
  const id = nextId();
  const cx = inch(width);
  const cy = inch(height);
  return anchorDrawing(GRAPHIC.shape, shapeXml(cx, cy, options), { cx, cy }, { id, name: `Shape ${id}` }, anchor);
}

function inlineShape(width: number, height: number, options: ShapeOptions): Run {
  const id = nextId();
  const cx = inch(width);
  const cy = inch(height);
  return inlineDrawing(GRAPHIC.shape, shapeXml(cx, cy, options), { cx, cy }, { id, name: `Shape ${id}` }, '');
}

const shapeRow = (shapes: readonly ShapeOptions[], width: number, height: number, pitch: number, caption = '') =>
  plain([
    ...shapes.map((options, index) =>
      floatingShape(
        width,
        height,
        { h: ['column', inch(index * pitch)], v: ['paragraph', 0], wrap: WRAP.topAndBottom },
        options,
      ),
    ),
    ...(caption ? [caption] : []),
  ]);

const filled = (geometry: string, color: string, extra: Partial<ShapeOptions> = {}): ShapeOptions => ({
  geometry,
  fill: solid(color),
  line: OUTLINE,
  ...extra,
});

const paragraphXml = (text: string, rPr = '', pPr = '<w:jc w:val="center"/>') =>
  `<w:p><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/>${pPr}</w:pPr><w:r>${
    rPr ? `<w:rPr>${rPr}</w:rPr>` : ''
  }<w:t xml:space="preserve">${escapeXml(text)}</w:t></w:r></w:p>`;
const WHITE_BOLD = '<w:b/><w:bCs/><w:color w:val="FFFFFF"/>';

const path = (w: number, h: number, commands: string, attributes = '') =>
  `<a:path w="${w}" h="${h}"${attributes}>${commands}</a:path>`;
const point = (x: number, y: number) => `<a:pt x="${x}" y="${y}"/>`;
const moveTo = (x: number, y: number) => `<a:moveTo>${point(x, y)}</a:moveTo>`;
const lineTo = (...points: number[]) =>
  Array.from(
    { length: points.length / 2 },
    (_, index) => `<a:lnTo>${point(points[index * 2], points[index * 2 + 1])}</a:lnTo>`,
  ).join('');
const cubicTo = (x1: number, y1: number, x2: number, y2: number, x: number, y: number) =>
  `<a:cubicBezTo>${point(x1, y1)}${point(x2, y2)}${point(x, y)}</a:cubicBezTo>`;
const quadTo = (x1: number, y1: number, x: number, y: number) =>
  `<a:quadBezTo>${point(x1, y1)}${point(x, y)}</a:quadBezTo>`;
const arcTo = (radiusW: number, radiusH: number, start: number, sweep: number) =>
  `<a:arcTo wR="${radiusW}" hR="${radiusH}" stAng="${start * 60000}" swAng="${sweep * 60000}"/>`;
const CLOSE = '<a:close/>';
const custom = (paths: string) =>
  `<a:custGeom><a:avLst/><a:gdLst/><a:ahLst/><a:cxnLst/><a:rect l="l" t="t" r="r" b="b"/><a:pathLst>${paths}</a:pathLst></a:custGeom>`;

const labeledLine = (label: string, lineXml: string) =>
  plain([
    label,
    floatingShape(
      3,
      0,
      { h: ['column', inch(2)], v: ['paragraph', inch(0.1)], wrap: WRAP.none },
      {
        geometry: preset('line'),
        line: lineXml,
      },
    ),
  ]);

const ARROW_LINE = (ends: string) => line(19050, INK, ends);

const textBox = (
  width: number,
  height: number,
  anchor: Anchor | null,
  options: Partial<ShapeOptions> & { text: string },
) => {
  const shape: ShapeOptions = { geometry: preset('rect'), textBox: true, bodyPr: BODY('t'), ...options };
  return anchor ? floatingShape(width, height, anchor, shape) : inlineShape(width, height, shape);
};

const boxText = (title: string, body: string) =>
  paragraphXml(title, '<w:b/><w:bCs/>', '<w:jc w:val="left"/>') + paragraphXml(body, '', '<w:jc w:val="left"/>');

const WRAP_SENTENCE = 'I am body text that flows around the object so the wrap is easy to see.';
const wrapText = (sentences: number): string => Array.from({ length: sentences }, () => WRAP_SENTENCE).join(' ');

const wordArtRun = (text: string, effects: string) =>
  `<w:p><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/><w:jc w:val="center"/></w:pPr><w:r><w:rPr><w:rFonts w:ascii="Arial Black" w:hAnsi="Arial Black"/><w:b/><w:bCs/><w:color w:val="${BLUE}"/><w:sz w:val="72"/><w:szCs w:val="72"/>${effects}</w:rPr><w:t>${escapeXml(
    text,
  )}</w:t></w:r></w:p>`;

const wordArtBody = (warp: string) =>
  `<wps:bodyPr rot="0" spcFirstLastPara="0" vertOverflow="overflow" horzOverflow="overflow" vert="horz" wrap="square" lIns="91440" tIns="45720" rIns="91440" bIns="45720" numCol="1" spcCol="0" rtlCol="0" fromWordArt="1" anchor="ctr" anchorCtr="0" forceAA="0" compatLnSpc="1"><a:prstTxWarp prst="${warp}"><a:avLst/></a:prstTxWarp><a:noAutofit/></wps:bodyPr>`;

const wordArt = (width: number, height: number, text: string, effects: string, warp = 'textNoShape') =>
  plain([
    floatingShape(
      width,
      height,
      { h: ['column', 'center'], v: ['paragraph', 0], wrap: WRAP.topAndBottom },
      {
        geometry: preset('rect'),
        fill: '<a:noFill/>',
        line: NO_LINE,
        textBox: true,
        text: wordArtRun(text, effects),
        bodyPr: wordArtBody(warp),
      },
    ),
  ]);

const GRADIENT_TEXT =
  '<w14:shadow w14:blurRad="38100" w14:dist="19050" w14:dir="2700000" w14:sx="100000" w14:sy="100000" w14:kx="0" w14:ky="0" w14:algn="tl"><w14:srgbClr w14:val="000000"><w14:alpha w14:val="60000"/></w14:srgbClr></w14:shadow><w14:textFill><w14:gradFill><w14:gsLst><w14:gs w14:pos="0"><w14:srgbClr w14:val="1355FF"/></w14:gs><w14:gs w14:pos="100000"><w14:srgbClr w14:val="9333EA"/></w14:gs></w14:gsLst><w14:lin w14:ang="0" w14:scaled="0"/></w14:gradFill></w14:textFill>';
const OUTLINE_TEXT =
  '<w14:textOutline w14:w="19050" w14:cap="flat" w14:cmpd="sng" w14:algn="ctr"><w14:solidFill><w14:srgbClr w14:val="1355FF"/></w14:solidFill><w14:prstDash w14:val="solid"/><w14:round/></w14:textOutline><w14:textFill><w14:noFill/></w14:textFill>';
const ORANGE_TEXT =
  '<w14:textOutline w14:w="9525" w14:cap="flat" w14:cmpd="sng" w14:algn="ctr"><w14:solidFill><w14:srgbClr w14:val="B45309"/></w14:solidFill><w14:prstDash w14:val="solid"/><w14:round/></w14:textOutline><w14:textFill><w14:solidFill><w14:srgbClr w14:val="F28C28"/></w14:solidFill></w14:textFill>';

const T_202_SHAPETYPE =
  '<v:shapetype id="_x0000_t202" coordsize="21600,21600" o:spt="202" path="m,l,21600r21600,l21600,xe"><v:stroke joinstyle="miter"/><v:path gradientshapeok="t" o:connecttype="rect"/></v:shapetype>';
const T_136_SHAPETYPE =
  '<v:shapetype id="_x0000_t136" coordsize="21600,21600" o:spt="136" adj="10800" path="m@7,l@8,m@5,21600l@6,21600e"><v:formulas><v:f eqn="sum #0 0 10800"/><v:f eqn="prod #0 2 1"/><v:f eqn="sum 21600 0 @1"/><v:f eqn="sum 0 0 @2"/><v:f eqn="sum 21600 0 @3"/><v:f eqn="if @0 @3 0"/><v:f eqn="if @0 21600 @1"/><v:f eqn="if @0 0 @2"/><v:f eqn="if @0 @4 21600"/><v:f eqn="mid @5 @6"/><v:f eqn="mid @8 @5"/><v:f eqn="mid @7 @8"/><v:f eqn="mid @6 @7"/><v:f eqn="sum @6 0 @5"/></v:formulas><v:path textpathok="t" o:connecttype="custom" o:connectlocs="@9,0;@10,10800;@11,21600;@12,10800" o:connectangles="270,180,90,0"/><v:textpath on="t" fitshape="t"/><v:handles><v:h position="#0,bottomRight" xrange="6629,14971"/></v:handles><o:lock v:ext="edit" text="t" shapetype="t"/></v:shapetype>';

const pict = (content: string): Run => rawRun(`<w:r><w:pict ${VML_NAMESPACES}>${content}</w:pict></w:r>`);
const vmlId = () => {
  const id = nextId();
  return `id="_x0000_s${id}" o:spid="_x0000_s${id}"`;
};
const absolute = (left: number, top: number, width: number, height: number, z: number, extra = '') =>
  `position:absolute;margin-left:${left}pt;margin-top:${top}pt;width:${width}pt;height:${height}pt;z-index:${z};mso-position-horizontal-relative:text;mso-position-vertical-relative:text${extra}`;
const vmlTextbox = (text: string) =>
  `<v:textbox inset="7.2pt,3.6pt,7.2pt,3.6pt"><w:txbxContent>${text}</w:txbxContent></v:textbox>`;
const W10_WRAP = (type: string) => `<w10:wrap type="${type}"/>`;

function groupShapes(width: number, height: number, childWidth: number, childHeight: number, children: string): string {
  return `<wpg:wgp><wpg:cNvGrpSpPr/><wpg:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${inch(width)}" cy="${inch(
    height,
  )}"/><a:chOff x="0" y="0"/><a:chExt cx="${inch(childWidth)}" cy="${inch(childHeight)}"/></a:xfrm></wpg:grpSpPr>${children}</wpg:wgp>`;
}

const groupChildren = (): string =>
  shapeXml(inch(1.2), inch(1), { ...filled(preset('rect'), BLUE), nvId: nextId(), offset: [0, inch(0.15)] }) +
  shapeXml(inch(1), inch(1), {
    ...filled(preset('ellipse'), ORANGE),
    nvId: nextId(),
    offset: [inch(1.5), inch(0.15)],
  }) +
  pictureXml('grid.png', inch(1.5), inch(1), nextId(), { offset: [inch(2.8), inch(0.15)] });

function groupDrawing(width: number, height: number, anchor: Anchor): Run {
  const id = nextId();
  return anchorDrawing(
    GRAPHIC.group,
    groupShapes(width, height, 4.3, 1.3, groupChildren()),
    { cx: inch(width), cy: inch(height) },
    { id, name: `Group ${id}` },
    anchor,
  );
}

function canvasDrawing(): Run {
  const id = nextId();
  const startId = nextId();
  const endId = nextId();
  const content =
    `<wpc:wpc><wpc:bg>${solid('F1F5F9')}</wpc:bg><wpc:whole>${line(9525, '94A3B8')}</wpc:whole>` +
    shapeXml(inch(1.3), inch(0.7), {
      ...filled(preset('roundRect'), BLUE),
      nvId: startId,
      offset: [inch(0.3), inch(0.35)],
      text: paragraphXml('Start', WHITE_BOLD),
    }) +
    shapeXml(inch(1.3), inch(0.7), {
      ...filled(preset('ellipse'), GREEN),
      nvId: endId,
      offset: [inch(2.7), inch(0.35)],
      text: paragraphXml('End', WHITE_BOLD),
    }) +
    shapeXml(inch(1.1), 0, {
      geometry: preset('straightConnector1'),
      line: ARROW_LINE('<a:tailEnd type="triangle"/>'),
      nvId: nextId(),
      offset: [inch(1.6), inch(0.7)],
      connector: `<a:stCxn id="${startId}" idx="3"/><a:endCxn id="${endId}" idx="2"/>`,
    }) +
    '</wpc:wpc>';
  return inlineDrawing(GRAPHIC.canvas, content, { cx: inch(4.3), cy: inch(1.4) }, { id, name: `Canvas ${id}` }, '');
}

export const section: SectionDocuments = {
  documents: [
    {
      rowId: '12.01',
      slug: 'preset-shapes',
      title: 'Preset shapes test',
      groups: [
        group(
          'Basic shapes',
          shapeRow(
            [
              filled(preset('rect'), BLUE),
              filled(preset('roundRect'), ORANGE),
              filled(preset('ellipse'), GREEN),
              filled(preset('triangle'), PURPLE),
              filled(preset('diamond'), RED),
              filled(preset('hexagon'), TEAL),
            ],
            0.8,
            0.65,
            1.1,
            'I am a rectangle, rounded rectangle, oval, triangle, diamond and hexagon example.',
          ),
        ),
        group(
          'Arrows, stars and symbols',
          shapeRow(
            [
              filled(preset('rightArrow'), BLUE),
              filled(preset('leftRightArrow'), ORANGE),
              filled(preset('chevron'), GREEN),
              filled(preset('star5'), PURPLE),
              filled(preset('heart'), RED),
              filled(preset('lightningBolt'), TEAL),
            ],
            0.8,
            0.65,
            1.1,
            'I am a right arrow, left-right arrow, chevron, star, heart and lightning bolt example.',
          ),
        ),
        group(
          'Callouts and complex shapes',
          shapeRow(
            [
              filled(preset('wedgeRectCallout'), BLUE),
              filled(preset('cloud'), ORANGE),
              filled(preset('smileyFace'), 'FFD43B'),
              filled(preset('sun'), 'FFB000'),
              filled(preset('moon'), PURPLE),
              filled(preset('can'), TEAL),
            ],
            0.8,
            0.65,
            1.1,
            'I am a callout, cloud, smiley face, sun, moon and cylinder example.',
          ),
        ),
        group(
          'Adjusted shapes',
          shapeRow(
            [
              filled(preset('roundRect', guide('adj', 50000)), BLUE),
              filled(preset('star5', `${guide('adj', 10000)}${guide('hf', 105146)}${guide('vf', 110557)}`), ORANGE),
              filled(preset('triangle', guide('adj', 0)), GREEN),
              filled(preset('rightArrow', `${guide('adj1', 20000)}${guide('adj2', 100000)}`), PURPLE),
              filled(preset('donut', guide('adj', 12000)), RED),
              filled(preset('chevron', guide('adj', 20000)), TEAL),
            ],
            0.8,
            0.65,
            1.1,
            'I am a pill, thin star, right triangle, long arrow, thin donut and shallow chevron example.',
          ),
        ),
        group(
          'In line with text',
          item('I am an inline ', inlineShape(0.3, 0.3, filled(preset('star5'), ORANGE)), ' star shape example.'),
        ),
      ],
    },
    {
      rowId: '12.02',
      slug: 'freeform-shapes',
      title: 'Custom geometry and freeform shapes test',
      groups: [
        group(
          'Straight segments',
          shapeRow(
            [
              filled(
                custom(
                  path(
                    1400,
                    1000,
                    moveTo(600, 0) + lineTo(1100, 0, 800, 400, 1200, 400, 400, 1000, 600, 550, 200, 550) + CLOSE,
                  ),
                ),
                ORANGE,
              ),
              {
                geometry: custom(
                  path(
                    1400,
                    1000,
                    moveTo(0, 800) + lineTo(280, 200, 560, 800, 840, 200, 1120, 800, 1400, 200),
                    ' fill="none"',
                  ),
                ),
                line: line(38100, BLUE),
              },
              filled(
                custom(
                  path(1400, 1000, moveTo(0, 450) + lineTo(700, 0, 1400, 450, 1400, 1000, 0, 1000) + CLOSE) +
                    path(1400, 1000, moveTo(560, 1000) + lineTo(560, 650, 840, 650, 840, 1000) + CLOSE),
                ),
                GREEN,
              ),
            ],
            1.4,
            1,
            1.8,
            'I am a closed lightning shape, an open zigzag line and a house with a door path example.',
          ),
        ),
        group(
          'Curves',
          shapeRow(
            [
              filled(
                custom(
                  path(
                    1400,
                    1000,
                    moveTo(0, 500) +
                      cubicTo(350, 100, 700, 900, 1050, 500) +
                      cubicTo(1200, 330, 1300, 330, 1400, 400) +
                      lineTo(1400, 1000, 0, 1000) +
                      CLOSE,
                  ),
                ),
                TEAL,
              ),
              {
                geometry: custom(
                  path(1400, 1000, moveTo(0, 900) + cubicTo(200, 0, 1200, 1000, 1400, 100), ' fill="none"'),
                ),
                line: line(38100, PURPLE),
              },
              filled(
                custom(
                  path(
                    1400,
                    1000,
                    moveTo(700, 0) +
                      quadTo(1400, 0, 1300, 500) +
                      quadTo(1200, 1000, 700, 950) +
                      quadTo(0, 1000, 150, 500) +
                      quadTo(250, 0, 700, 0) +
                      CLOSE,
                  ),
                ),
                RED,
              ),
            ],
            1.4,
            1,
            1.8,
            'I am a filled wave, an open S curve and a rounded blob made of curves example.',
          ),
        ),
        group(
          'Arcs and several paths',
          shapeRow(
            [
              filled(
                custom(path(1400, 1000, moveTo(700, 500) + lineTo(1133, 250) + arcTo(500, 500, -30, -300) + CLOSE)),
                'FFB000',
              ),
              filled(
                custom(
                  path(1400, 1000, moveTo(100, 200) + lineTo(700, 200, 700, 800, 100, 800) + CLOSE) +
                    path(1400, 1000, moveTo(1350, 500) + arcTo(300, 300, 0, 360) + CLOSE),
                ),
                BLUE,
              ),
              {
                geometry: custom(path(1400, 1000, moveTo(200, 900) + arcTo(500, 500, 180, 180), ' fill="none"')),
                line: line(38100, GREEN),
              },
            ],
            1.4,
            1,
            1.8,
            'I am a pie wedge made with an arc, a shape with two paths and an open half circle example.',
          ),
        ),
      ],
    },
    {
      rowId: '12.03',
      slug: 'lines-arrows-connectors',
      title: 'Lines, arrows and connectors test',
      groups: [
        group(
          'Line styles',
          labeledLine('Solid 1 pt', line(12700, INK)),
          labeledLine('Thick 4.5 pt', line(57150, BLUE)),
          labeledLine('Dashed 2 pt', line(25400, RED, '<a:prstDash val="dash"/>')),
          labeledLine('Round dots 2 pt', line(25400, GREEN, '<a:prstDash val="sysDot"/><a:round/>', ' cap="rnd"')),
          labeledLine('Dash-dot 2 pt', line(25400, PURPLE, '<a:prstDash val="dashDot"/>')),
          labeledLine('Double 4.5 pt', line(57150, INK, '', ' cmpd="dbl"')),
        ),
        group(
          'Arrowheads',
          labeledLine('Arrow at the end', ARROW_LINE('<a:tailEnd type="triangle"/>')),
          labeledLine('Arrows at both ends', ARROW_LINE('<a:headEnd type="arrow"/><a:tailEnd type="arrow"/>')),
          labeledLine('Stealth arrow', ARROW_LINE('<a:tailEnd type="stealth"/>')),
          labeledLine('Oval and diamond ends', ARROW_LINE('<a:headEnd type="oval"/><a:tailEnd type="diamond"/>')),
          labeledLine('Large arrowhead', ARROW_LINE('<a:tailEnd type="triangle" w="lg" len="lg"/>')),
        ),
        group(
          'Connectors',
          plain(
            [
              'I am a straight connector, an elbow connector, a curved connector and a line drawn upward example.',
              ...[
                { geometry: preset('straightConnector1'), connector: '' },
                { geometry: preset('bentConnector3'), connector: '' },
                { geometry: preset('curvedConnector3'), connector: '' },
                { geometry: preset('line'), flipV: true },
              ].map((options, index) =>
                floatingShape(
                  1.3,
                  0.8,
                  { h: ['column', inch(index * 1.7)], v: ['paragraph', inch(0.4)], wrap: WRAP.none },
                  {
                    ...options,
                    line: ARROW_LINE('<a:tailEnd type="triangle"/>'),
                  },
                ),
              ),
            ],
            { pPr: '<w:spacing w:after="1600"/>' },
          ),
        ),
      ],
    },
    {
      rowId: '12.04',
      slug: 'shape-fill-outline',
      title: 'Shape fill, outline and effects test',
      ...mediaFields(['photo.jpg', 'grid.png']),
      groups: [
        group(
          'Solid and gradient fills',
          shapeRow(
            [
              filled(preset('roundRect'), BLUE),
              filled(preset('roundRect'), ORANGE, { fill: solid(ORANGE, '<a:alpha val="50000"/>') }),
              filled(preset('roundRect'), BLUE, {
                fill: `<a:gradFill rotWithShape="1"><a:gsLst><a:gs pos="0"><a:srgbClr val="${BLUE}"/></a:gs><a:gs pos="100000"><a:srgbClr val="${PURPLE}"/></a:gs></a:gsLst><a:lin ang="0" scaled="0"/></a:gradFill>`,
              }),
              filled(preset('roundRect'), BLUE, {
                fill: `<a:gradFill rotWithShape="1"><a:gsLst><a:gs pos="0"><a:srgbClr val="FFFFFF"/></a:gs><a:gs pos="100000"><a:srgbClr val="${GREEN}"/></a:gs></a:gsLst><a:path path="circle"><a:fillToRect l="50000" t="50000" r="50000" b="50000"/></a:path></a:gradFill>`,
              }),
            ],
            1.2,
            0.75,
            1.6,
            'I am a solid, 50% transparent, linear gradient and radial gradient fill example.',
          ),
        ),
        group(
          'Picture and pattern fills',
          shapeRow(
            [
              filled(preset('roundRect'), BLUE, {
                fill: `<a:blipFill dpi="0" rotWithShape="1"><a:blip r:embed="${mediaId('photo.jpg')}"/><a:srcRect/><a:stretch><a:fillRect/></a:stretch></a:blipFill>`,
              }),
              filled(preset('roundRect'), BLUE, {
                fill: `<a:blipFill dpi="0" rotWithShape="1"><a:blip r:embed="${mediaId('grid.png')}"/><a:srcRect/><a:tile tx="0" ty="0" sx="20000" sy="20000" flip="none" algn="tl"/></a:blipFill>`,
              }),
              filled(preset('roundRect'), BLUE, {
                fill: `<a:pattFill prst="dkUpDiag"><a:fgClr><a:srgbClr val="${BLUE}"/></a:fgClr><a:bgClr><a:srgbClr val="FFFFFF"/></a:bgClr></a:pattFill>`,
              }),
              filled(preset('roundRect'), BLUE, {
                fill: `<a:pattFill prst="smCheck"><a:fgClr><a:srgbClr val="${GREEN}"/></a:fgClr><a:bgClr><a:srgbClr val="E2EFDA"/></a:bgClr></a:pattFill>`,
              }),
            ],
            1.2,
            0.75,
            1.6,
            'I am a picture, tiled picture, diagonal pattern and checker pattern fill example.',
          ),
        ),
        group(
          'Outlines',
          shapeRow(
            [
              { geometry: preset('roundRect'), fill: '<a:noFill/>', line: line(12700, INK) },
              { geometry: preset('roundRect'), fill: solid('D9E2F3'), line: line(76200, BLUE) },
              {
                geometry: preset('roundRect'),
                fill: solid('FFF2CC'),
                line: line(28575, RED, '<a:prstDash val="lgDash"/>'),
              },
              {
                geometry: preset('roundRect'),
                fill: solid('FFFFFF'),
                line: `<a:ln w="57150"><a:gradFill><a:gsLst><a:gs pos="0"><a:srgbClr val="${ORANGE}"/></a:gs><a:gs pos="100000"><a:srgbClr val="${PURPLE}"/></a:gs></a:gsLst><a:lin ang="0" scaled="0"/></a:gradFill></a:ln>`,
              },
            ],
            1.2,
            0.75,
            1.6,
            'I am a no-fill, 6 pt, long dash and gradient outline example.',
          ),
        ),
        group(
          'Effects and theme styles',
          shapeRow(
            [
              filled(preset('roundRect'), BLUE, {
                effects:
                  '<a:effectLst><a:outerShdw blurRad="76200" dist="50800" dir="2700000" algn="tl" rotWithShape="0"><a:prstClr val="black"><a:alpha val="45000"/></a:prstClr></a:outerShdw></a:effectLst>',
              }),
              filled(preset('roundRect'), ORANGE, {
                effects: `<a:effectLst><a:glow rad="101600"><a:srgbClr val="${ORANGE}"><a:alpha val="40000"/></a:srgbClr></a:glow></a:effectLst>`,
              }),
              filled(preset('roundRect'), GREEN, { effects: '<a:effectLst><a:softEdge rad="63500"/></a:effectLst>' }),
              {
                geometry: preset('roundRect'),
                style:
                  '<wps:style><a:lnRef idx="2"><a:schemeClr val="accent1"><a:shade val="50000"/></a:schemeClr></a:lnRef><a:fillRef idx="1"><a:schemeClr val="accent1"/></a:fillRef><a:effectRef idx="0"><a:schemeClr val="accent1"/></a:effectRef><a:fontRef idx="minor"><a:schemeClr val="lt1"/></a:fontRef></wps:style>',
              },
            ],
            1.2,
            0.75,
            1.6,
            'I am a shadow, glow, soft edges and theme style (Accent 1) shape example.',
          ),
        ),
      ],
    },
    {
      rowId: '12.05',
      slug: 'text-in-shapes',
      title: 'Text inside shapes test',
      groups: [
        group(
          'Text centered in shapes',
          shapeRow(
            [
              filled(preset('ellipse'), BLUE, { text: paragraphXml('Oval', WHITE_BOLD) }),
              filled(preset('rightArrow'), ORANGE, { text: paragraphXml('Next', WHITE_BOLD) }),
              filled(preset('roundRect'), GREEN, {
                text: paragraphXml('Two lines', WHITE_BOLD) + paragraphXml('of text', WHITE_BOLD),
              }),
              filled(preset('hexagon'), PURPLE, { text: paragraphXml('Hexagon', WHITE_BOLD) }),
            ],
            1.4,
            0.8,
            1.65,
          ),
        ),
        group(
          'Vertical anchoring',
          shapeRow(
            (['t', 'ctr', 'b'] as const).map((anchor, index) =>
              filled(preset('rect'), 'D9E2F3', {
                line: line(12700, BLUE),
                text: paragraphXml(['Top', 'Middle', 'Bottom'][index]),
                bodyPr: BODY(anchor),
              }),
            ),
            1.8,
            0.9,
            2.2,
          ),
        ),
        group(
          'Rotated text, insets and wrapping',
          shapeRow(
            [
              filled(preset('rect'), 'FFF2CC', {
                line: line(12700, ORANGE),
                text: paragraphXml('Rotated'),
                bodyPr: `<wps:bodyPr rot="0" vert="vert270" wrap="square" lIns="91440" tIns="45720" rIns="91440" bIns="45720" anchor="ctr" anchorCtr="0"><a:noAutofit/></wps:bodyPr>`,
              }),
              filled(preset('rect'), 'E2EFDA', {
                line: line(12700, GREEN),
                text: paragraphXml('Wide insets', '', '<w:jc w:val="left"/>'),
                bodyPr: `<wps:bodyPr rot="0" vert="horz" wrap="square" lIns="365760" tIns="182880" rIns="91440" bIns="45720" anchor="t" anchorCtr="0"><a:noAutofit/></wps:bodyPr>`,
              }),
              filled(preset('rect'), 'F3E8FF', {
                line: line(12700, PURPLE),
                text: paragraphXml('I am a longer sentence that wraps inside the shape.', '', '<w:jc w:val="left"/>'),
                bodyPr: BODY('t'),
              }),
            ],
            1.8,
            0.9,
            2.2,
          ),
        ),
      ],
    },
    {
      rowId: '12.06',
      slug: 'groups-canvases',
      title: 'Groups and drawing canvases test',
      ...mediaFields(['grid.png']),
      groups: [
        group(
          'Group of shapes and a picture',
          plain([
            groupDrawing(4.3, 1.3, { h: ['column', 'left'], v: ['paragraph', 0], wrap: WRAP.topAndBottom }),
            'I am a group of a rectangle, an oval and a picture example.',
          ]),
        ),
        group(
          'Group scaled to half size',
          plain([
            groupDrawing(2.15, 0.65, { h: ['column', 'left'], v: ['paragraph', 0], wrap: WRAP.topAndBottom }),
            'I am the same group scaled to half size example.',
          ]),
        ),
        group(
          'Drawing canvas',
          plain([canvasDrawing()]),
          plain(['I am a drawing canvas with two shapes and a connector example.']),
        ),
      ],
    },
    {
      rowId: '12.07',
      slug: 'drawingml-text-boxes',
      title: 'Text boxes (DrawingML) test',
      groups: [
        group(
          'Floating text box with square wrap',
          plain([
            textBox(
              2.3,
              1.1,
              { h: ['margin', 'right'], v: ['paragraph', 0], wrap: WRAP.square },
              {
                fill: solid('FFF2CC'),
                line: line(12700, BLUE),
                text: boxText('Text box', 'I am text inside a floating text box.'),
              },
            ),
            wrapText(5),
          ]),
        ),
        group(
          'Theme-colored text box',
          plain([
            textBox(
              2.3,
              1,
              { h: ['margin', 'left'], v: ['paragraph', 0], wrap: WRAP.square },
              {
                fill: '<a:solidFill><a:schemeClr val="accent1"><a:lumMod val="20000"/><a:lumOff val="80000"/></a:schemeClr></a:solidFill>',
                line: '<a:ln w="19050"><a:solidFill><a:schemeClr val="accent1"/></a:solidFill></a:ln>',
                text: boxText('Accent 1', 'I am a text box with a theme fill and border.'),
              },
            ),
            wrapText(4),
          ]),
        ),
        group(
          'In line with text, no fill or border',
          plain([
            'Before ',
            textBox(4, 0.4, null, {
              fill: '<a:noFill/>',
              line: NO_LINE,
              text: paragraphXml(
                'I am an inline text box with no fill or border.',
                '<w:i/><w:iCs/>',
                '<w:jc w:val="left"/>',
              ),
            }),
            ' after.',
          ]),
        ),
        group(
          'Rotated text box',
          plain([
            textBox(
              2.6,
              0.8,
              { h: ['column', 'center'], v: ['paragraph', inch(0.1)], wrap: WRAP.topAndBottom },
              {
                rot: 21300000,
                fill: solid('E2EFDA'),
                line: line(19050, GREEN),
                text: boxText('Rotated', 'I am a text box turned 5 degrees.'),
              },
            ),
          ]),
        ),
      ],
    },
    {
      rowId: '12.08',
      slug: 'vml-text-boxes',
      title: 'Text boxes (VML) test',
      groups: [
        group(
          'Floating VML text box',
          plain([
            pict(
              `${T_202_SHAPETYPE}<v:shape ${vmlId()} type="#_x0000_t202" style="position:absolute;margin-left:0;margin-top:0;width:180pt;height:76pt;z-index:251659264;mso-position-horizontal:right;mso-position-horizontal-relative:margin;mso-position-vertical-relative:paragraph" fillcolor="#fff2cc" strokecolor="#1355ff" strokeweight="1pt">${vmlTextbox(
                boxText('VML text box', 'I am text inside a legacy text box.'),
              )}${W10_WRAP('square')}</v:shape>`,
            ),
            wrapText(5),
          ]),
        ),
        group(
          'Rounded VML text box',
          plain([
            pict(
              `<v:roundrect ${vmlId()} arcsize="20%" style="position:absolute;margin-left:0;margin-top:0;width:200pt;height:58pt;z-index:251660288;mso-position-horizontal:left;mso-position-horizontal-relative:margin;mso-position-vertical-relative:paragraph" fillcolor="#e2efda" strokecolor="#00a651" strokeweight="1.5pt">${vmlTextbox(
                boxText('Rounded', 'I am a rounded legacy text box.'),
              )}${W10_WRAP('square')}</v:roundrect>`,
            ),
            wrapText(4),
          ]),
        ),
        group(
          'In line with text',
          plain([
            pict(
              `<v:rect ${vmlId()} style="width:300pt;height:36pt" fillcolor="#d9e2f3" strokecolor="#1f3864">${vmlTextbox(
                paragraphXml('I am an inline legacy text box.', '', '<w:jc w:val="left"/>'),
              )}</v:rect>`,
            ),
          ]),
        ),
      ],
    },
    {
      rowId: '12.10',
      slug: 'drawingml-wordart',
      title: 'WordArt (DrawingML) test',
      groups: [
        group(
          'WordArt fill and outline',
          wordArt(6, 0.9, 'Gradient WordArt', GRADIENT_TEXT),
          wordArt(6, 0.9, 'Outlined WordArt', OUTLINE_TEXT),
        ),
        group(
          'Warped WordArt',
          wordArt(4, 1.3, 'Arched WordArt', ORANGE_TEXT, 'textArchUp'),
          wordArt(4.6, 1, 'Wavy WordArt', GRADIENT_TEXT, 'textWave1'),
        ),
      ],
    },
    {
      rowId: '12.11',
      slug: 'vml-text-paths',
      title: 'VML text paths test',
      groups: [
        group(
          'Legacy WordArt',
          plain([
            pict(
              `${T_136_SHAPETYPE}<v:shape ${vmlId()} type="#_x0000_t136" style="width:288pt;height:44pt" fillcolor="#1355ff" strokecolor="#0b2d80" strokeweight="1pt"><v:shadow on="t" color="#9ca3af" offset="3pt,3pt"/><v:textpath style="font-family:&quot;Arial Black&quot;;v-text-kern:t" trim="t" fitpath="t" string="Legacy WordArt"/></v:shape>`,
            ),
          ]),
        ),
        group(
          'Rotated with a gradient fill',
          plain(
            [
              pict(
                `<v:shape ${vmlId()} type="#_x0000_t136" style="${absolute(
                  72,
                  10,
                  252,
                  48,
                  251660288,
                  ';rotation:-8',
                )}" fillcolor="#f28c28" stroked="f"><v:fill type="gradient" color2="#7b2fbe" angle="90"/><v:textpath style="font-family:&quot;Arial&quot;;font-weight:bold;v-text-kern:t" trim="t" fitpath="t" string="Rotated text path"/>${W10_WRAP(
                  'topAndBottom',
                )}</v:shape>`,
              ),
            ],
            { pPr: '<w:spacing w:after="240"/>' },
          ),
        ),
        group(
          'Watermark style behind text',
          plain([
            pict(
              `<v:shape ${vmlId()} type="#_x0000_t136" style="position:absolute;margin-left:0;margin-top:6pt;width:360pt;height:72pt;rotation:340;z-index:-251655168;mso-position-horizontal:center;mso-position-horizontal-relative:margin;mso-position-vertical-relative:paragraph" o:allowincell="f" fillcolor="silver" stroked="f"><v:fill opacity=".5"/><v:textpath style="font-family:&quot;Arial&quot;;font-size:1pt" string="CONFIDENTIAL"/></v:shape>`,
            ),
            wrapText(5),
          ]),
        ),
      ],
    },
    {
      rowId: '12.12',
      slug: 'vml-shapes-images',
      title: 'VML shapes and images test',
      ...mediaFields(['grid.png', 'photo.jpg']),
      groups: [
        group(
          'Basic VML shapes',
          plain([
            pict(
              `<v:rect ${vmlId()} style="${absolute(0, 0, 64, 44, 251659264)}" fillcolor="#1355ff" strokecolor="#1f2937" strokeweight="1pt">${W10_WRAP(
                'topAndBottom',
              )}</v:rect>`,
            ),
            pict(
              `<v:roundrect ${vmlId()} arcsize="25%" style="${absolute(84, 0, 64, 44, 251660288)}" fillcolor="#f28c28" strokecolor="#1f2937" strokeweight="1pt">${W10_WRAP(
                'topAndBottom',
              )}</v:roundrect>`,
            ),
            pict(
              `<v:oval ${vmlId()} style="${absolute(168, 0, 64, 44, 251661312)}" fillcolor="#00a651" strokecolor="#1f2937" strokeweight="1pt">${W10_WRAP(
                'topAndBottom',
              )}</v:oval>`,
            ),
            pict(
              `<v:line ${vmlId()} style="position:absolute;z-index:251662336;mso-position-horizontal-relative:text;mso-position-vertical-relative:text" from="252pt,44pt" to="316pt,0" strokecolor="#1f2937" strokeweight="2pt"><v:stroke endarrow="block"/>${W10_WRAP(
                'topAndBottom',
              )}</v:line>`,
            ),
            pict(
              `<v:polyline ${vmlId()} style="position:absolute;z-index:251663360;mso-position-horizontal-relative:text;mso-position-vertical-relative:text" points="336pt,44pt,357pt,0,378pt,44pt,400pt,0" filled="f" strokecolor="#7b2fbe" strokeweight="2pt">${W10_WRAP(
                'topAndBottom',
              )}</v:polyline>`,
            ),
            'I am a rectangle, rounded rectangle, oval, arrow line and polyline example.',
          ]),
        ),
        group(
          'VML group',
          plain([
            pict(
              `<v:group ${vmlId()} style="${absolute(
                0,
                0,
                216,
                64,
                251664384,
              )}" coordorigin="0,0" coordsize="2160,640"><v:rect ${vmlId()} style="position:absolute;left:0;top:0;width:640;height:640" fillcolor="#1355ff" strokecolor="#1f2937"/><v:oval ${vmlId()} style="position:absolute;left:760;top:0;width:640;height:640" fillcolor="#f28c28" strokecolor="#1f2937"/><v:roundrect ${vmlId()} arcsize="30%" style="position:absolute;left:1520;top:0;width:640;height:640" fillcolor="#00a651" strokecolor="#1f2937"/>${W10_WRAP(
                'topAndBottom',
              )}</v:group>`,
            ),
            'I am a VML group of a rectangle, an oval and a rounded rectangle example.',
          ]),
        ),
        group(
          'VML pictures',
          item(
            'I am an inline ',
            pict(
              `${T_75_SHAPETYPE}<v:shape ${vmlId()} type="#_x0000_t75" style="width:72pt;height:48pt"><v:imagedata r:id="${mediaId(
                'grid.png',
              )}" o:title=""/></v:shape>`,
            ),
            ' VML picture example.',
          ),
          item(
            'I am a ',
            pict(
              `<v:shape ${vmlId()} type="#_x0000_t75" style="width:36pt;height:48pt"><v:imagedata r:id="${mediaId(
                'grid.png',
              )}" o:title="" cropright="32768f"/></v:shape>`,
            ),
            ' VML picture cropped to its left half example.',
          ),
          plain([
            pict(
              `<v:shape ${vmlId()} type="#_x0000_t75" style="position:absolute;margin-left:0;margin-top:0;width:96pt;height:60pt;z-index:251665408;mso-position-horizontal:left;mso-position-horizontal-relative:margin;mso-position-vertical-relative:paragraph"><v:imagedata r:id="${mediaId(
                'photo.jpg',
              )}" o:title=""/>${W10_WRAP('square')}</v:shape>`,
            ),
            'I am a floating VML picture with square wrap. ',
            wrapText(3),
          ]),
        ),
      ],
    },
  ],
  rowsWithoutDocuments: {},
};
