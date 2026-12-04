import { escapeXml, group, item, plain, rawRun, type Run, type SectionDocuments } from './helpers.mts';

export const inch = (value: number): number => Math.round(value * 914400);

const NAMESPACES = {
  wp: 'http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing',
  a: 'http://schemas.openxmlformats.org/drawingml/2006/main',
  pic: 'http://schemas.openxmlformats.org/drawingml/2006/picture',
  wps: 'http://schemas.microsoft.com/office/word/2010/wordprocessingShape',
  wpg: 'http://schemas.microsoft.com/office/word/2010/wordprocessingGroup',
  wpc: 'http://schemas.microsoft.com/office/word/2010/wordprocessingCanvas',
  a14: 'http://schemas.microsoft.com/office/drawing/2010/main',
};
const DRAWING_NAMESPACES = Object.entries(NAMESPACES)
  .map(([prefix, uri]) => `xmlns:${prefix}="${uri}"`)
  .join(' ');
export const VML_NAMESPACES =
  'xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w10="urn:schemas-microsoft-com:office:word"';

export const GRAPHIC = {
  picture: 'http://schemas.openxmlformats.org/drawingml/2006/picture',
  shape: 'http://schemas.microsoft.com/office/word/2010/wordprocessingShape',
  group: 'http://schemas.microsoft.com/office/word/2010/wordprocessingGroup',
  canvas: 'http://schemas.microsoft.com/office/word/2010/wordprocessingCanvas',
  chart: 'http://schemas.openxmlformats.org/drawingml/2006/chart',
};

const MEDIA_CONTENT_TYPES: Readonly<Record<string, string>> = {
  jpg: 'image/jpeg',
  gif: 'image/gif',
  bmp: 'image/bmp',
  tif: 'image/tiff',
  svg: 'image/svg+xml',
  emf: 'image/x-emf',
  wmf: 'image/x-wmf',
  webp: 'image/webp',
  heic: 'image/heic',
  avif: 'image/avif',
};

export const MEDIA = [
  'grid.png',
  'photo.jpg',
  'ball.jpg',
  'circle.png',
  'triangle.png',
  'letter-f.png',
  'tag-page.png',
  'tag-margin.png',
  'tag-column.png',
  'tag-paragraph.png',
  'tag-line.png',
  'tag-character.png',
  'square-1.png',
  'square-2.png',
  'square-3.png',
  'format-png.png',
  'format-jpeg.jpg',
  'format-gif.gif',
  'format-bmp.bmp',
  'format-bmp-8bit.bmp',
  'format-tiff.tif',
  'format-tiff-lzw.tif',
  'format-tiff-packbits.tif',
  'format-tiff-deflate.tif',
  'format-svg.svg',
  'format-svg-fallback.png',
  'format-emf.emf',
  'format-wmf.wmf',
  'format-webp.webp',
  'format-heif.heic',
  'format-avif.avif',
  'embedded-preview.png',
  'embedded-icon.png',
  'photo-saturation.jpg',
  'photo-pencil-sketch.jpg',
  'photo-blur.jpg',
  'photo-paint-brush.jpg',
  'photo-glow-edges.jpg',
  'photo-mosaic-bubbles.jpg',
  'ball-background-removed.png',
] as const;
export type MediaName = (typeof MEDIA)[number];

export const mediaId = (name: MediaName): string => `rId${101 + MEDIA.indexOf(name)}`;

export function mediaFields(
  names: readonly MediaName[],
  extra: { files?: Record<string, string>; relationships?: string; contentTypes?: string } = {},
) {
  const extensions = [...new Set(names.map((name) => name.slice(name.lastIndexOf('.') + 1)))].filter(
    (extension) => extension in MEDIA_CONTENT_TYPES,
  );
  return {
    files: { ...Object.fromEntries(names.map((name) => [`word/media/${name}`, `media/${name}`])), ...extra.files },
    relationships:
      names
        .map(
          (name) =>
            `<Relationship Id="${mediaId(name)}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/${name}"/>`,
        )
        .join('') + (extra.relationships ?? ''),
    contentTypes:
      extensions
        .map((extension) => `<Default Extension="${extension}" ContentType="${MEDIA_CONTENT_TYPES[extension]}"/>`)
        .join('') + (extra.contentTypes ?? ''),
  };
}

export function idCounter(start: number): () => number {
  let next = start;
  return () => next++;
}

export type DocPr = { id: number; name: string; descr?: string; title?: string; children?: string };

const docPrXml = ({ id, name, descr, title, children }: DocPr): string => {
  const attributes = `id="${id}" name="${escapeXml(name)}"${descr === undefined ? '' : ` descr="${escapeXml(descr)}"`}${
    title === undefined ? '' : ` title="${escapeXml(title)}"`
  }`;
  return children ? `<wp:docPr ${attributes}>${children}</wp:docPr>` : `<wp:docPr ${attributes}/>`;
};

type Extent = { cx: number; cy: number; effect?: readonly [number, number, number, number] };

const graphicXml = (uri: string, content: string): string =>
  `<a:graphic><a:graphicData uri="${uri}">${content}</a:graphicData></a:graphic>`;

const effectExtentXml = (effect: Extent['effect'] = [0, 0, 0, 0]): string =>
  `<wp:effectExtent l="${effect[0]}" t="${effect[1]}" r="${effect[2]}" b="${effect[3]}"/>`;

export function inlineDrawing(
  uri: string,
  content: string,
  extent: Extent,
  docPr: DocPr,
  frameLocks = '<a:graphicFrameLocks noChangeAspect="1"/>',
): Run {
  return rawRun(
    `<w:r><w:drawing ${DRAWING_NAMESPACES}><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${extent.cx}" cy="${extent.cy}"/>${effectExtentXml(extent.effect)}${docPrXml(docPr)}<wp:cNvGraphicFramePr>${frameLocks}</wp:cNvGraphicFramePr>${graphicXml(uri, content)}</wp:inline></w:drawing></w:r>`,
  );
}

export type Position = readonly [relativeFrom: string, alignOrOffset: string | number];

const positionXml = (axis: 'H' | 'V', [relativeFrom, value]: Position): string =>
  `<wp:position${axis} relativeFrom="${relativeFrom}">${
    typeof value === 'number' ? `<wp:posOffset>${value}</wp:posOffset>` : `<wp:align>${value}</wp:align>`
  }</wp:position${axis}>`;

export type Anchor = {
  h: Position;
  v: Position;
  wrap: string;
  behind?: boolean;
  z?: number;
  dist?: readonly [number, number, number, number];
};

export const WRAP = {
  none: '<wp:wrapNone/>',
  square: '<wp:wrapSquare wrapText="bothSides"/>',
  topAndBottom: '<wp:wrapTopAndBottom/>',
};

export function anchorDrawing(uri: string, content: string, extent: Extent, docPr: DocPr, anchor: Anchor): Run {
  const [distT, distB, distL, distR] = anchor.dist ?? [0, 0, 114300, 114300];
  const relativeHeight = anchor.z ?? 251658240 + docPr.id;
  return rawRun(
    `<w:r><w:drawing ${DRAWING_NAMESPACES}><wp:anchor distT="${distT}" distB="${distB}" distL="${distL}" distR="${distR}" simplePos="0" relativeHeight="${relativeHeight}" behindDoc="${
      anchor.behind ? 1 : 0
    }" locked="0" layoutInCell="1" allowOverlap="1"><wp:simplePos x="0" y="0"/>${positionXml('H', anchor.h)}${positionXml(
      'V',
      anchor.v,
    )}<wp:extent cx="${extent.cx}" cy="${extent.cy}"/>${effectExtentXml(extent.effect)}${anchor.wrap}${docPrXml(
      docPr,
    )}<wp:cNvGraphicFramePr/>${graphicXml(uri, content)}</wp:anchor></w:drawing></w:r>`,
  );
}

export type PictureOptions = {
  blipEffects?: string;
  blipExtensions?: string;
  srcRect?: string;
  rot?: number;
  flipH?: boolean;
  flipV?: boolean;
  spPrExtra?: string;
  cNvPrChildren?: string;
  lockAspect?: boolean;
  blipId?: string;
  offset?: readonly [number, number];
};

export function pictureXml(media: MediaName, cx: number, cy: number, id: number, options: PictureOptions = {}): string {
  const transform = `${options.rot ? ` rot="${options.rot}"` : ''}${options.flipH ? ' flipH="1"' : ''}${
    options.flipV ? ' flipV="1"' : ''
  }`;
  const cNvPr = options.cNvPrChildren
    ? `<pic:cNvPr id="${id}" name="${media}">${options.cNvPrChildren}</pic:cNvPr>`
    : `<pic:cNvPr id="${id}" name="${media}"/>`;
  const locks =
    options.lockAspect === false ? '<pic:cNvPicPr/>' : '<pic:cNvPicPr><a:picLocks noChangeAspect="1"/></pic:cNvPicPr>';
  const extensions = options.blipExtensions ? `<a:extLst>${options.blipExtensions}</a:extLst>` : '';
  return `<pic:pic><pic:nvPicPr>${cNvPr}${locks}</pic:nvPicPr><pic:blipFill><a:blip r:embed="${
    options.blipId ?? mediaId(media)
  }">${options.blipEffects ?? ''}${extensions}</a:blip>${options.srcRect ?? ''}<a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm${transform}><a:off x="${
    options.offset?.[0] ?? 0
  }" y="${options.offset?.[1] ?? 0}"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom>${
    options.spPrExtra ?? ''
  }</pic:spPr></pic:pic>`;
}

const nextId = idCounter(100);

type InlinePictureOptions = PictureOptions & {
  descr?: string;
  title?: string;
  docPrChildren?: string;
  effect?: Extent['effect'];
};

function picture(media: MediaName, width: number, height: number, options: InlinePictureOptions = {}): Run {
  const id = nextId();
  const cx = inch(width);
  const cy = inch(height);
  return inlineDrawing(
    GRAPHIC.picture,
    pictureXml(media, cx, cy, id, options),
    { cx, cy, effect: options.effect },
    { id, name: `Picture ${id}`, descr: options.descr, title: options.title, children: options.docPrChildren },
    options.lockAspect === false ? '<a:graphicFrameLocks/>' : undefined,
  );
}

function floating(media: MediaName, width: number, height: number, anchor: Anchor, options: PictureOptions = {}): Run {
  const id = nextId();
  const cx = inch(width);
  const cy = inch(height);
  return anchorDrawing(
    GRAPHIC.picture,
    pictureXml(media, cx, cy, id, options),
    { cx, cy },
    { id, name: `Picture ${id}` },
    anchor,
  );
}

export const T_75_SHAPETYPE =
  '<v:shapetype id="_x0000_t75" coordsize="21600,21600" o:spt="75" o:preferrelative="t" path="m@4@5l@4@11@9@11@9@5xe" filled="f" stroked="f"><v:stroke joinstyle="miter"/><v:formulas><v:f eqn="if lineDrawn pixelLineWidth 0"/><v:f eqn="sum @0 1 0"/><v:f eqn="sum 0 0 @1"/><v:f eqn="prod @2 1 2"/><v:f eqn="prod @3 21600 pixelWidth"/><v:f eqn="prod @3 21600 pixelHeight"/><v:f eqn="sum @0 0 1"/><v:f eqn="prod @6 1 2"/><v:f eqn="prod @7 21600 pixelWidth"/><v:f eqn="sum @8 21600 0"/><v:f eqn="prod @7 21600 pixelHeight"/><v:f eqn="sum @10 21600 0"/></v:formulas><v:path o:extrusionok="f" gradientshapeok="t" o:connecttype="rect"/><o:lock v:ext="edit" aspectratio="t"/></v:shapetype>';

const WRAP_SENTENCE = 'I am body text that flows around the picture so the wrap is easy to see.';
const wrapText = (sentences: number): string => Array.from({ length: sentences }, () => WRAP_SENTENCE).join(' ');
const spacedAfter = (twips: number) => `<w:spacing w:after="${twips}"/>`;

const polygonXml = (points: readonly (readonly [number, number])[], edited: boolean): string => {
  const [[startX, startY], ...rest] = points;
  const lines = [...rest, points[0]].map(([x, y]) => `<wp:lineTo x="${x}" y="${y}"/>`).join('');
  return `<wp:wrapPolygon edited="${edited ? 1 : 0}"><wp:start x="${startX}" y="${startY}"/>${lines}</wp:wrapPolygon>`;
};

const CIRCLE_POLYGON = polygonXml(
  Array.from({ length: 16 }, (_, index) => {
    const angle = (index / 16) * 2 * Math.PI - Math.PI / 2;
    return [Math.round(10800 + 10800 * Math.cos(angle)), Math.round(10800 + 10800 * Math.sin(angle))] as const;
  }),
  false,
);

const rotatedEffect = (size: number, degrees: number): Extent['effect'] => {
  const radians = (degrees * Math.PI) / 180;
  const bound = size * (Math.abs(Math.cos(radians)) + Math.abs(Math.sin(radians)));
  const pad = inch((bound - size) / 2);
  return [pad, pad, pad, pad];
};

const outline = (width: number, fill: string, extra = '') =>
  `<a:ln w="${width}"><a:solidFill><a:srgbClr val="${fill}"/></a:solidFill>${extra}</a:ln>`;

const halfLine = (width: number): Extent['effect'] => [width / 2, width / 2, width / 2, width / 2];

const imageEffect = (effect: string) =>
  `<a:ext uri="{BEBA8EAE-BF5A-486C-A8C5-ECC9F3942E4B}"><a14:imgProps><a14:imgLayer><a14:imgEffect>${effect}</a14:imgEffect></a14:imgLayer></a14:imgProps></a:ext>`;

const PHOTO: [number, number] = [0.72, 0.45];
const SMALL_PHOTO: [number, number] = [0.96, 0.6];
const CARD: [number, number] = [1.6, 1];

const card = (media: MediaName, options: InlinePictureOptions = {}) => picture(media, ...CARD, options);
const formatItem = (media: MediaName, label: string) => item('I am a ', card(media), ` ${label} picture example.`);

const croppedGroup = (): Run => {
  const id = nextId();
  const pictureId = nextId();
  const ellipseId = nextId();
  const cx = inch(1.2);
  const cy = inch(0.8);
  const content =
    `<wpg:wgp><wpg:cNvGrpSpPr/><wpg:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/><a:chOff x="0" y="0"/><a:chExt cx="${cx}" cy="${cy}"/></a:xfrm></wpg:grpSpPr>` +
    pictureXml('grid.png', cx, cy, pictureId, { srcRect: '<a:srcRect l="50000" b="50000"/>' }) +
    `<wps:wsp><wps:cNvPr id="${ellipseId}" name="Oval ${ellipseId}"/><wps:cNvSpPr/><wps:spPr><a:xfrm><a:off x="${inch(0.96)}" y="${inch(
      0.04,
    )}"/><a:ext cx="${inch(0.2)}" cy="${inch(0.2)}"/></a:xfrm><a:prstGeom prst="ellipse"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill>${outline(
      12700,
      '1F2937',
    )}</wps:spPr><wps:bodyPr/></wps:wsp></wpg:wgp>`;
  return inlineDrawing(GRAPHIC.group, content, { cx, cy }, { id, name: `Group ${id}` }, '');
};

const videoPicture = (): Run => {
  const id = nextId();
  const cx = inch(3.2);
  const cy = inch(2);
  const html =
    '<iframe width="560" height="315" src="https://www.superdoc.dev/" frameborder="0" allowfullscreen></iframe>';
  const link = '<a:hlinkClick r:id="rId200"/>';
  return inlineDrawing(
    GRAPHIC.picture,
    pictureXml('photo.jpg', cx, cy, id, {
      cNvPrChildren: `${link}<a:extLst><a:ext uri="{C809E66F-F1BF-436E-b5F7-EEA9579F0CBA}"><wp15:webVideoPr xmlns:wp15="http://schemas.microsoft.com/office/word/2012/wordprocessingDrawing" embeddedHtml="${escapeXml(
        html,
      )}" h="315" w="560"/></a:ext></a:extLst>`,
    }),
    { cx, cy },
    { id, name: `Video ${id}`, descr: 'Online video (SuperDoc website player)', children: link },
  );
};

const vmlPicture = (media: MediaName, widthPt: number, heightPt: number, shapetype = ''): Run => {
  const id = nextId();
  return rawRun(
    `<w:r><w:pict ${VML_NAMESPACES}>${shapetype}<v:shape id="_x0000_i${id}" type="#_x0000_t75" style="width:${widthPt}pt;height:${heightPt}pt"><v:imagedata r:id="${mediaId(
      media,
    )}" o:title=""/></v:shape></w:pict></w:r>`,
  );
};

export const section: SectionDocuments = {
  documents: [
    {
      rowId: '11.01',
      slug: 'inline-images',
      title: 'Inline images test',
      ...mediaFields(['grid.png']),
      groups: [
        group(
          'In a line of text',
          item('I am ', picture('grid.png', 0.6, 0.4), ' an inline picture example.'),
          item('I am a small ', picture('grid.png', 0.3, 0.2), ' inline picture on the baseline example.'),
          item(
            'I am ',
            picture('grid.png', 0.45, 0.3),
            ' two ',
            picture('grid.png', 0.45, 0.3),
            ' inline pictures example.',
          ),
        ),
        group(
          'On its own line',
          plain([picture('grid.png', 2.4, 1.6)], { pPr: '<w:jc w:val="center"/>' }),
          plain([picture('grid.png', 1.5, 1)]),
        ),
        group(
          'Several in one paragraph',
          plain([
            picture('grid.png', 1.2, 0.8),
            ' ',
            picture('grid.png', 1.2, 0.8),
            ' ',
            picture('grid.png', 1.2, 0.8),
          ]),
        ),
      ],
    },
    {
      rowId: '11.02',
      slug: 'top-and-bottom-wrap',
      title: 'Block images (top-and-bottom wrap) test',
      ...mediaFields(['grid.png']),
      groups: [
        group(
          'Centered in the column',
          plain([
            floating('grid.png', 2.1, 1.4, {
              h: ['column', 'center'],
              v: ['paragraph', inch(0.3)],
              wrap: WRAP.topAndBottom,
            }),
            wrapText(4),
          ]),
        ),
        group(
          'Left aligned with space above and below',
          plain([
            floating('grid.png', 1.5, 1, {
              h: ['margin', 'left'],
              v: ['paragraph', inch(0.2)],
              wrap: WRAP.topAndBottom,
              dist: [inch(0.15), inch(0.15), 0, 0],
            }),
            wrapText(3),
          ]),
        ),
        group(
          'Right aligned',
          plain([
            floating('grid.png', 1.5, 1, { h: ['margin', 'right'], v: ['paragraph', 0], wrap: WRAP.topAndBottom }),
            wrapText(2),
          ]),
        ),
      ],
    },
    {
      rowId: '11.03',
      slug: 'floating-image-positions',
      title: 'Floating image positions test',
      ...mediaFields([
        'tag-page.png',
        'tag-margin.png',
        'tag-column.png',
        'tag-paragraph.png',
        'tag-line.png',
        'tag-character.png',
      ]),
      groups: [
        group(
          'Relative to the page',
          plain([
            floating('tag-page.png', 0.9, 0.36, { h: ['page', 'right'], v: ['paragraph', 0], wrap: WRAP.square }),
            'I am a paragraph whose tag is aligned to the right edge of the page, out in the margin.',
          ]),
        ),
        group(
          'Relative to the margin',
          plain([
            floating('tag-margin.png', 0.9, 0.36, { h: ['margin', 'right'], v: ['paragraph', 0], wrap: WRAP.square }),
            'I am a paragraph whose tag is aligned to the right margin, so my text wraps to its left side.',
          ]),
        ),
        group(
          'Relative to the column',
          plain([
            floating('tag-column.png', 0.9, 0.36, { h: ['column', 'center'], v: ['paragraph', 0], wrap: WRAP.square }),
            'I am a paragraph whose tag is centered in the column, so my text wraps on both sides of it.',
          ]),
        ),
        group(
          'Relative to the paragraph',
          plain([
            floating('tag-paragraph.png', 0.9, 0.36, {
              h: ['margin', 'left'],
              v: ['paragraph', inch(0.2)],
              wrap: WRAP.square,
            }),
            'I am a paragraph whose tag starts 0.2 inch below my first line, at the left margin, with text wrapping beside it.',
          ]),
        ),
        group(
          'Relative to the line',
          plain([
            rawRun('<w:r><w:t>I am line one.</w:t><w:br/><w:t>I am line two.</w:t><w:br/></w:r>'),
            floating('tag-line.png', 0.9, 0.36, { h: ['margin', inch(4.6)], v: ['line', 0], wrap: WRAP.none }),
            'I am line three, and my tag is level with me.',
          ]),
        ),
        group(
          'Relative to the character',
          plain(
            [
              'I am the text that the tag follows:',
              floating('tag-character.png', 0.9, 0.36, {
                h: ['character', inch(0.1)],
                v: ['line', 0],
                wrap: WRAP.none,
              }),
            ],
            { pPr: spacedAfter(480) },
          ),
        ),
      ],
    },
    {
      rowId: '11.04',
      slug: 'text-wrap-styles',
      title: 'Text wrap styles test',
      ...mediaFields(['circle.png']),
      groups: [
        group(
          'Square',
          plain([
            floating('circle.png', 0.85, 0.85, { h: ['margin', 'left'], v: ['paragraph', 0], wrap: WRAP.square }),
            wrapText(3),
          ]),
        ),
        group(
          'Tight',
          plain([
            floating('circle.png', 0.85, 0.85, {
              h: ['margin', 'left'],
              v: ['paragraph', 0],
              wrap: `<wp:wrapTight wrapText="bothSides">${CIRCLE_POLYGON}</wp:wrapTight>`,
            }),
            wrapText(3),
          ]),
        ),
        group(
          'Through',
          plain([
            floating('circle.png', 0.85, 0.85, {
              h: ['margin', 'left'],
              v: ['paragraph', 0],
              wrap: `<wp:wrapThrough wrapText="bothSides">${CIRCLE_POLYGON}</wp:wrapThrough>`,
            }),
            wrapText(3),
          ]),
        ),
        group(
          'Behind text',
          plain([
            floating('circle.png', 0.85, 0.85, {
              h: ['column', 'center'],
              v: ['paragraph', 0],
              wrap: WRAP.none,
              behind: true,
            }),
            wrapText(3),
          ]),
        ),
        group(
          'In front of text',
          plain([
            floating('circle.png', 0.85, 0.85, { h: ['column', 'center'], v: ['paragraph', 0], wrap: WRAP.none }),
            wrapText(3),
          ]),
        ),
      ],
    },
    {
      rowId: '11.05',
      slug: 'wrap-polygon',
      title: 'Edit wrap points test',
      ...mediaFields(['triangle.png', 'grid.png', 'square-2.png']),
      groups: [
        group(
          'Triangle wrap points',
          plain([
            floating('triangle.png', 1.3, 1.3, {
              h: ['margin', 'left'],
              v: ['paragraph', 0],
              wrap: `<wp:wrapTight wrapText="bothSides">${polygonXml(
                [
                  [10800, 0],
                  [21600, 21600],
                  [0, 21600],
                ],
                true,
              )}</wp:wrapTight>`,
            }),
            wrapText(6),
          ]),
        ),
        group(
          'Wrap points wider than the picture',
          plain([
            floating('grid.png', 1.5, 1, {
              h: ['margin', 'left'],
              v: ['paragraph', 0],
              wrap: `<wp:wrapTight wrapText="bothSides">${polygonXml(
                [
                  [0, 0],
                  [0, 21600],
                  [36000, 21600],
                  [36000, 0],
                ],
                true,
              )}</wp:wrapTight>`,
            }),
            wrapText(5),
          ]),
        ),
        group(
          'Diamond wrap points on a square picture',
          plain([
            floating('square-2.png', 1.2, 1.2, {
              h: ['column', 'center'],
              v: ['paragraph', 0],
              wrap: `<wp:wrapTight wrapText="bothSides">${polygonXml(
                [
                  [10800, 0],
                  [21600, 10800],
                  [10800, 21600],
                  [0, 10800],
                ],
                true,
              )}</wp:wrapTight>`,
            }),
            wrapText(6),
          ]),
        ),
      ],
    },
    {
      rowId: '11.06',
      slug: 'z-order',
      title: 'Z-order test',
      ...mediaFields(['square-1.png', 'square-2.png', 'square-3.png']),
      groups: [
        group(
          'Stacking set by z-order, not document order',
          plain(
            [
              'I am three overlapping pictures stored in the order 1, 2, 3; square 1 has the highest z-order, so it is in front.',
              floating('square-1.png', 1, 1, {
                h: ['column', inch(0.5)],
                v: ['paragraph', inch(0.6)],
                wrap: WRAP.none,
                z: 251661312,
              }),
              floating('square-2.png', 1, 1, {
                h: ['column', inch(1.1)],
                v: ['paragraph', inch(0.9)],
                wrap: WRAP.none,
                z: 251660288,
              }),
              floating('square-3.png', 1, 1, {
                h: ['column', inch(1.7)],
                v: ['paragraph', inch(1.2)],
                wrap: WRAP.none,
                z: 251659264,
              }),
            ],
            { pPr: spacedAfter(2700) },
          ),
        ),
        group(
          'Behind and in front of text',
          plain([
            floating('square-2.png', 0.9, 0.9, {
              h: ['column', inch(0.8)],
              v: ['paragraph', 0],
              wrap: WRAP.none,
              behind: true,
            }),
            floating('square-3.png', 0.9, 0.9, { h: ['column', inch(4.2)], v: ['paragraph', 0], wrap: WRAP.none }),
            'I am text with square 2 behind me on the left and square 3 in front of me on the right. ',
            wrapText(3),
          ]),
        ),
      ],
    },
    {
      rowId: '11.07',
      slug: 'png-jpeg-gif',
      title: 'PNG, JPEG and GIF test',
      ...mediaFields(['format-png.png', 'format-jpeg.jpg', 'format-gif.gif']),
      groups: [
        group(
          'PNG',
          formatItem('format-png.png', 'PNG'),
          plain(['I am a PNG with transparent corners on a shaded paragraph: ', card('format-png.png')], {
            pPr: '<w:shd w:val="clear" w:color="auto" w:fill="FFF2CC"/>',
          }),
        ),
        group('JPEG', formatItem('format-jpeg.jpg', 'JPEG')),
        group('GIF', formatItem('format-gif.gif', 'GIF')),
      ],
    },
    {
      rowId: '11.08',
      slug: 'bmp',
      title: 'BMP test',
      ...mediaFields(['format-bmp.bmp', 'format-bmp-8bit.bmp']),
      groups: [
        group(
          'BMP',
          formatItem('format-bmp.bmp', '24-bit BMP'),
          formatItem('format-bmp-8bit.bmp', '8-bit palette BMP'),
        ),
      ],
    },
    {
      rowId: '11.09',
      slug: 'tiff',
      title: 'TIFF test',
      ...mediaFields(['format-tiff.tif', 'format-tiff-lzw.tif', 'format-tiff-packbits.tif', 'format-tiff-deflate.tif']),
      groups: [
        group(
          'TIFF compression',
          formatItem('format-tiff.tif', 'uncompressed TIFF'),
          formatItem('format-tiff-lzw.tif', 'LZW-compressed TIFF'),
          formatItem('format-tiff-packbits.tif', 'PackBits-compressed TIFF'),
          formatItem('format-tiff-deflate.tif', 'Deflate-compressed TIFF'),
        ),
      ],
    },
    {
      rowId: '11.10',
      slug: 'svg-png-fallback',
      title: 'SVG with PNG fallback test',
      ...mediaFields(['format-svg-fallback.png', 'format-svg.svg']),
      groups: [
        group(
          'SVG picture with a PNG fallback',
          item(
            'I am an SVG picture whose fallback PNG says "PNG fallback": ',
            card('format-svg-fallback.png', {
              blipExtensions: `<a:ext uri="{96DAC541-7B7A-43D3-8B79-37D633B846F1}"><asvg:svgBlip xmlns:asvg="http://schemas.microsoft.com/office/drawing/2016/SVG/main" r:embed="${mediaId(
                'format-svg.svg',
              )}"/></a:ext>`,
            }),
          ),
        ),
        group(
          'Enlarged to 3 times its size',
          plain([
            picture('format-svg-fallback.png', 4.8, 3, {
              blipExtensions: `<a:ext uri="{96DAC541-7B7A-43D3-8B79-37D633B846F1}"><asvg:svgBlip xmlns:asvg="http://schemas.microsoft.com/office/drawing/2016/SVG/main" r:embed="${mediaId(
                'format-svg.svg',
              )}"/></a:ext>`,
            }),
          ]),
        ),
      ],
    },
    {
      rowId: '11.11',
      slug: 'emf-wmf',
      title: 'EMF and WMF test',
      ...mediaFields(['format-emf.emf', 'format-wmf.wmf']),
      groups: [
        group(
          'EMF',
          formatItem('format-emf.emf', 'EMF'),
          item('I am the same ', picture('format-emf.emf', 2.4, 1.5), ' EMF enlarged example.'),
        ),
        group('WMF', formatItem('format-wmf.wmf', 'WMF')),
        group(
          'Legacy VML pictures (v:imagedata)',
          item('I am a ', vmlPicture('format-emf.emf', 86.4, 54, T_75_SHAPETYPE), ' VML EMF picture example.'),
          item('I am a ', vmlPicture('format-wmf.wmf', 86.4, 54), ' VML WMF picture example.'),
        ),
      ],
    },
    {
      rowId: '11.13',
      slug: 'webp-heif-avif',
      title: 'WebP, HEIF and AVIF test',
      ...mediaFields(['format-webp.webp', 'format-heif.heic', 'format-avif.avif']),
      groups: [
        group(
          'Newer picture formats',
          formatItem('format-webp.webp', 'WebP'),
          formatItem('format-heif.heic', 'HEIF'),
          formatItem('format-avif.avif', 'AVIF'),
        ),
      ],
    },
    {
      rowId: '11.15',
      slug: 'image-cropping',
      title: 'Image cropping test',
      ...mediaFields(['grid.png']),
      groups: [
        group('Uncropped', item('I am the whole ', picture('grid.png', 1.2, 0.8), ' picture example.')),
        group(
          'Cropped pictures',
          item(
            'I am ',
            picture('grid.png', 0.6, 0.8, { srcRect: '<a:srcRect r="50000"/>' }),
            ' cropped to A and C example.',
          ),
          item(
            'I am ',
            picture('grid.png', 0.6, 0.4, { srcRect: '<a:srcRect l="50000" b="50000"/>' }),
            ' cropped to B example.',
          ),
          item(
            'I am ',
            picture('grid.png', 1.2, 0.8, { srcRect: '<a:srcRect l="25000" t="25000" r="25000" b="25000"/>' }),
            ' cropped to the middle and enlarged example.',
          ),
          item(
            'I am ',
            picture('grid.png', 1.44, 0.8, { srcRect: '<a:srcRect l="-10000" r="-10000"/>' }),
            ' with a negative crop that adds space example.',
          ),
        ),
        group(
          'Cropped picture in a group',
          item('I am a group with ', croppedGroup(), ' a picture cropped to B example.'),
        ),
      ],
    },
    {
      rowId: '11.16',
      slug: 'resize-scale',
      title: 'Resize, scale and aspect ratio test',
      ...mediaFields(['grid.png']),
      groups: [
        group(
          'Scaled with the aspect ratio kept',
          plain([
            '0.75 × 0.5 in ',
            picture('grid.png', 0.75, 0.5),
            '   1.5 × 1 in ',
            picture('grid.png', 1.5, 1),
            '   3 × 2 in ',
            picture('grid.png', 3, 2),
          ]),
        ),
        group(
          'Stretched without the aspect ratio lock',
          plain([
            '3 × 1 in ',
            picture('grid.png', 3, 1, { lockAspect: false }),
            '   0.75 × 1.5 in ',
            picture('grid.png', 0.75, 1.5, { lockAspect: false }),
          ]),
        ),
      ],
    },
    {
      rowId: '11.17',
      slug: 'rotate-flip',
      title: 'Rotate and flip test',
      ...mediaFields(['letter-f.png']),
      groups: [
        group('Original', item('I am the original ', picture('letter-f.png', 0.8, 0.8), ' picture example.')),
        group(
          'Rotated',
          plain([
            '45° ',
            picture('letter-f.png', 0.8, 0.8, { rot: 2700000, effect: rotatedEffect(0.8, 45) }),
            '     90° ',
            picture('letter-f.png', 0.8, 0.8, { rot: 5400000 }),
            '     180° ',
            picture('letter-f.png', 0.8, 0.8, { rot: 10800000 }),
          ]),
        ),
        group(
          'Flipped',
          plain([
            'Horizontal ',
            picture('letter-f.png', 0.8, 0.8, { flipH: true }),
            '     Vertical ',
            picture('letter-f.png', 0.8, 0.8, { flipV: true }),
            '     Both ',
            picture('letter-f.png', 0.8, 0.8, { flipH: true, flipV: true }),
          ]),
        ),
        group(
          'Floating, rotated 30° with square wrap',
          plain([
            floating(
              'letter-f.png',
              0.9,
              0.9,
              { h: ['margin', 'left'], v: ['paragraph', inch(0.1)], wrap: WRAP.square },
              { rot: 1800000 },
            ),
            wrapText(4),
          ]),
        ),
      ],
    },
    {
      rowId: '11.18',
      slug: 'picture-adjustments',
      title: 'Picture adjustments test',
      ...mediaFields(['photo.jpg', 'grid.png', 'photo-saturation.jpg']),
      groups: [
        group(
          'Brightness and contrast',
          item('I am the original ', picture('photo.jpg', ...PHOTO), ' picture example.'),
          item(
            'I am ',
            picture('photo.jpg', ...PHOTO, { blipEffects: '<a:lum bright="40000"/>' }),
            ' 40% brighter example.',
          ),
          item(
            'I am ',
            picture('photo.jpg', ...PHOTO, { blipEffects: '<a:lum contrast="40000"/>' }),
            ' 40% more contrast example.',
          ),
          item(
            'I am ',
            picture('photo.jpg', ...PHOTO, { blipEffects: '<a:lum bright="70000" contrast="-70000"/>' }),
            ' washed out example.',
          ),
        ),
        group(
          'Color',
          item('I am ', picture('photo.jpg', ...PHOTO, { blipEffects: '<a:grayscl/>' }), ' grayscale example.'),
          item(
            'I am ',
            picture('photo.jpg', ...PHOTO, { blipEffects: '<a:biLevel thresh="50000"/>' }),
            ' black and white example.',
          ),
          item(
            'I am ',
            picture('photo.jpg', ...PHOTO, {
              blipEffects:
                '<a:duotone><a:schemeClr val="accent1"><a:shade val="45000"/><a:satMod val="135000"/></a:schemeClr><a:prstClr val="white"/></a:duotone>',
            }),
            ' recolored with Accent 1 example.',
          ),
          item(
            'I am ',
            picture('photo-saturation.jpg', ...PHOTO, {
              blipExtensions: imageEffect('<a14:saturation sat="300000"/>'),
            }),
            ' 300% saturation example.',
          ),
        ),
        group(
          'Transparency',
          item(
            'I am ',
            picture('photo.jpg', ...PHOTO, { blipEffects: '<a:alphaModFix amt="50000"/>' }),
            ' 50% transparent example.',
          ),
          item(
            'I am ',
            picture('grid.png', 0.75, 0.5, {
              blipEffects:
                '<a:clrChange><a:clrFrom><a:srgbClr val="F28C28"/></a:clrFrom><a:clrTo><a:srgbClr val="F28C28"><a:alpha val="0"/></a:srgbClr></a:clrTo></a:clrChange>',
            }),
            ' with orange set as the transparent color example.',
          ),
        ),
      ],
    },
    {
      rowId: '11.19',
      slug: 'artistic-effects',
      title: 'Artistic effects and background removal test',
      ...mediaFields([
        'photo.jpg',
        'ball.jpg',
        'photo-pencil-sketch.jpg',
        'photo-blur.jpg',
        'photo-paint-brush.jpg',
        'photo-glow-edges.jpg',
        'photo-mosaic-bubbles.jpg',
        'ball-background-removed.png',
      ]),
      groups: [
        group(
          'Artistic effects',
          item('I am the original ', picture('photo.jpg', ...PHOTO), ' picture example.'),
          item(
            'I am ',
            picture('photo-pencil-sketch.jpg', ...PHOTO, {
              blipExtensions: imageEffect('<a14:artisticPencilSketch/>'),
            }),
            ' pencil sketch example.',
          ),
          item(
            'I am ',
            picture('photo-blur.jpg', ...PHOTO, { blipExtensions: imageEffect('<a14:artisticBlur/>') }),
            ' blur example.',
          ),
          item(
            'I am ',
            picture('photo-paint-brush.jpg', ...PHOTO, { blipExtensions: imageEffect('<a14:artisticPaintBrush/>') }),
            ' paint brush example.',
          ),
          item(
            'I am ',
            picture('photo-glow-edges.jpg', ...PHOTO, { blipExtensions: imageEffect('<a14:artisticGlowEdges/>') }),
            ' glow edges example.',
          ),
          item(
            'I am ',
            picture('photo-mosaic-bubbles.jpg', ...PHOTO, {
              blipExtensions: imageEffect('<a14:artisticMosiaicBubbles/>'),
            }),
            ' mosaic bubbles example.',
          ),
        ),
        group(
          'Remove background',
          item('I am the original ', picture('ball.jpg', 1.2, 0.8), ' picture example.'),
          item(
            'I am ',
            picture('ball-background-removed.png', 1.2, 0.8, {
              blipExtensions: imageEffect('<a14:backgroundRemoval t="15000" b="75000" l="30000" r="70000"/>'),
            }),
            ' with the background removed example.',
          ),
        ),
      ],
    },
    {
      rowId: '11.20',
      slug: 'picture-borders',
      title: 'Picture borders and frames test',
      ...mediaFields(['photo.jpg']),
      groups: [
        group(
          'Outlines',
          item(
            'I am a ',
            picture('photo.jpg', ...SMALL_PHOTO, { spPrExtra: outline(12700, '000000'), effect: halfLine(12700) }),
            ' 1 pt black border example.',
          ),
          item(
            'I am a ',
            picture('photo.jpg', ...SMALL_PHOTO, { spPrExtra: outline(38100, '1355FF'), effect: halfLine(38100) }),
            ' 3 pt blue border example.',
          ),
          item(
            'I am a ',
            picture('photo.jpg', ...SMALL_PHOTO, {
              spPrExtra: outline(25400, 'FF0000', '<a:prstDash val="dash"/>'),
              effect: halfLine(25400),
            }),
            ' 2 pt red dashed border example.',
          ),
          item(
            'I am a ',
            picture('photo.jpg', ...SMALL_PHOTO, {
              spPrExtra: outline(38100, 'F28C28', '<a:prstDash val="sysDot"/><a:round/>').replace(
                '<a:ln ',
                '<a:ln cap="rnd" ',
              ),
              effect: halfLine(38100),
            }),
            ' 3 pt orange round-dot border example.',
          ),
        ),
        group(
          'Frames',
          item(
            'I am a ',
            picture('photo.jpg', ...SMALL_PHOTO, {
              spPrExtra: outline(76200, '1F3864').replace('<a:ln ', '<a:ln cmpd="dbl" '),
              effect: halfLine(76200),
            }),
            ' 6 pt double frame example.',
          ),
          item(
            'I am a ',
            picture('photo.jpg', ...SMALL_PHOTO, {
              spPrExtra: outline(101600, '1F2937').replace('<a:ln ', '<a:ln cmpd="thickThin" '),
              effect: halfLine(101600),
            }),
            ' 8 pt thick-thin frame example.',
          ),
          item(
            'I am a ',
            picture('photo.jpg', ...SMALL_PHOTO, {
              spPrExtra:
                '<a:ln w="88900" cap="sq"><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill><a:miter lim="800000"/></a:ln><a:effectLst><a:outerShdw blurRad="55000" dist="18000" dir="5400000" algn="tl" rotWithShape="0"><a:srgbClr val="000000"><a:alpha val="40000"/></a:srgbClr></a:outerShdw></a:effectLst>',
              effect: [44450, 44450, 44450, 101600],
            }),
            ' simple white frame with a shadow example.',
          ),
        ),
      ],
    },
    {
      rowId: '11.21',
      slug: 'picture-effects',
      title: 'Picture effects test',
      ...mediaFields(['photo.jpg']),
      groups: [
        group(
          'Shadow, reflection, glow and soft edges',
          item(
            'I am a ',
            picture('photo.jpg', ...SMALL_PHOTO, {
              spPrExtra:
                '<a:effectLst><a:outerShdw blurRad="63500" dist="38100" dir="2700000" algn="tl" rotWithShape="0"><a:prstClr val="black"><a:alpha val="40000"/></a:prstClr></a:outerShdw></a:effectLst>',
              effect: [36500, 36500, 90500, 90500],
            }),
            ' shadow example.',
          ),
          item(
            'I am a ',
            picture('photo.jpg', ...SMALL_PHOTO, {
              spPrExtra:
                '<a:effectLst><a:reflection blurRad="6350" stA="52000" endA="300" endPos="35000" dir="5400000" sy="-100000" algn="bl" rotWithShape="0"/></a:effectLst>',
              effect: [0, 0, 0, inch(0.22)],
            }),
            ' reflection example.',
          ),
          item(
            'I am a ',
            picture('photo.jpg', ...SMALL_PHOTO, {
              spPrExtra:
                '<a:effectLst><a:glow rad="101600"><a:srgbClr val="1355FF"><a:alpha val="40000"/></a:srgbClr></a:glow></a:effectLst>',
              effect: [101600, 101600, 101600, 101600],
            }),
            ' glow example.',
          ),
          item(
            'I am a ',
            picture('photo.jpg', ...SMALL_PHOTO, { spPrExtra: '<a:effectLst><a:softEdge rad="63500"/></a:effectLst>' }),
            ' soft edges example.',
          ),
        ),
        group(
          'Bevel and 3-D rotation',
          item(
            'I am a ',
            picture('photo.jpg', ...SMALL_PHOTO, {
              spPrExtra:
                '<a:scene3d><a:camera prst="orthographicFront"/><a:lightRig rig="threePt" dir="t"/></a:scene3d><a:sp3d><a:bevelT w="63500" h="63500"/></a:sp3d>',
            }),
            ' bevel example.',
          ),
          item(
            'I am a ',
            picture('photo.jpg', ...SMALL_PHOTO, {
              spPrExtra: '<a:scene3d><a:camera prst="perspectiveLeft"/><a:lightRig rig="threePt" dir="t"/></a:scene3d>',
              effect: [0, 50800, 0, 50800],
            }),
            ' 3-D perspective rotation example.',
          ),
        ),
      ],
    },
    {
      rowId: '11.23',
      slug: 'alt-text-decorative',
      title: 'Alt text and decorative test',
      ...mediaFields(['grid.png']),
      groups: [
        group(
          'Alt text',
          item(
            'I am a ',
            picture('grid.png', 1.2, 0.8, {
              descr: 'Four colored squares labeled A, B, C and D',
              title: 'Lettered grid',
            }),
            ' picture with alt text and a title example.',
          ),
          item('I am a ', picture('grid.png', 1.2, 0.8), ' picture with no alt text example.'),
        ),
        group(
          'Marked as decorative',
          item(
            'I am a ',
            picture('grid.png', 1.2, 0.8, {
              docPrChildren:
                '<a:extLst><a:ext uri="{C183D7F6-B498-43B3-948B-1728B52AA6E4}"><adec:decorative xmlns:adec="http://schemas.microsoft.com/office/drawing/2017/decorative" val="1"/></a:ext></a:extLst>',
            }),
            ' decorative picture example.',
          ),
        ),
      ],
    },
    {
      rowId: '11.25',
      slug: 'online-video',
      title: 'Online video test',
      ...mediaFields(['photo.jpg'], {
        relationships:
          '<Relationship Id="rId200" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="https://www.superdoc.dev/" TargetMode="External"/>',
      }),
      groups: [
        group(
          'Online video',
          plain(['I am an online video with a poster picture and an embedded web player link:']),
          plain([videoPicture()], { pPr: '<w:jc w:val="center"/>' }),
        ),
      ],
    },
  ],
  rowsWithoutDocuments: {
    '11.14':
      'A linked picture points to a file outside the document, and these test files embed everything so they open the same anywhere.',
    '11.26':
      'A 3-D model needs a glTF model part plus Word’s renderer settings, which this test set does not generate yet.',
    '11.27': 'Ink is drawn with a pen in Word and stored as InkML, which this test set does not generate yet.',
  },
};
