import { block, escapeXml, group, item, plain, rawRun, type Run, type SectionDocuments } from './helpers.mts';
import {
  GRAPHIC,
  idCounter,
  inch,
  inlineDrawing,
  mediaFields,
  mediaId,
  T_75_SHAPETYPE,
  VML_NAMESPACES,
} from './section-11.mts';

const nextId = idCounter(2000);

const BLUE = '1355FF';
const ORANGE = 'F28C28';
const GREEN = '00A651';
const PURPLE = '7B2FBE';
const GRAY = 'D9D9D9';

const solid = (color: string, transform = '') =>
  `<a:solidFill><a:srgbClr val="${color}">${transform}</a:srgbClr></a:solidFill>`;
const fillSpPr = (color: string, transform = '') => `<c:spPr>${solid(color, transform)}</c:spPr>`;
const lineSpPr = (color: string) => `<c:spPr><a:ln w="28575" cap="rnd">${solid(color)}<a:round/></a:ln></c:spPr>`;
const marker = (color: string) =>
  `<c:marker><c:symbol val="circle"/><c:size val="6"/><c:spPr>${solid(color)}<a:ln w="9525">${solid(color)}</a:ln></c:spPr></c:marker>`;

const points = (values: readonly (string | number)[]) =>
  `<c:ptCount val="${values.length}"/>${values.map((value, index) => `<c:pt idx="${index}"><c:v>${escapeXml(String(value))}</c:v></c:pt>`).join('')}`;
const strRef = (formula: string, values: readonly string[]) =>
  `<c:strRef><c:f>${formula}</c:f><c:strCache>${points(values)}</c:strCache></c:strRef>`;
const numRef = (formula: string, values: readonly number[]) =>
  `<c:numRef><c:f>${formula}</c:f><c:numCache><c:formatCode>General</c:formatCode>${points(values)}</c:numCache></c:numRef>`;

type Series = { name: string; color: string; values: readonly number[] };

const QUARTERS = ['Q1', 'Q2', 'Q3', 'Q4'];
const NORTH: Series = { name: 'North', color: BLUE, values: [12, 15, 18, 21] };
const SOUTH: Series = { name: 'South', color: ORANGE, values: [9, 13, 11, 16] };
const COLUMNS = 'BCDEFG';

const seriesHead = (series: Series, index: number) =>
  `<c:idx val="${index}"/><c:order val="${index}"/><c:tx>${strRef(`Sheet1!$${COLUMNS[index]}$1`, [series.name])}</c:tx>`;
const categories = (labels: readonly string[]) =>
  `<c:cat>${strRef(`Sheet1!$A$2:$A$${labels.length + 1}`, labels)}</c:cat>`;
const values = (series: Series, index: number) =>
  `<c:val>${numRef(`Sheet1!$${COLUMNS[index]}$2:$${COLUMNS[index]}$${series.values.length + 1}`, series.values)}</c:val>`;

const barSeries = (series: Series, index: number) =>
  `<c:ser>${seriesHead(series, index)}${fillSpPr(series.color)}<c:invertIfNegative val="0"/>${categories(QUARTERS)}${values(
    series,
    index,
  )}</c:ser>`;
const lineSeries = (series: Series, index: number) =>
  `<c:ser>${seriesHead(series, index)}${lineSpPr(series.color)}${marker(series.color)}${categories(QUARTERS)}${values(
    series,
    index,
  )}<c:smooth val="0"/></c:ser>`;
const areaSeries = (series: Series, index: number) =>
  `<c:ser>${seriesHead(series, index)}${fillSpPr(series.color, '<a:alpha val="70000"/>')}${categories(QUARTERS)}${values(
    series,
    index,
  )}</c:ser>`;

const AXIS_LINE = `<c:spPr><a:ln w="9525">${solid('BFBFBF')}</a:ln></c:spPr>`;
const GRIDLINES = `<c:majorGridlines><c:spPr><a:ln w="9525">${solid(GRAY)}</a:ln></c:spPr></c:majorGridlines>`;
const AXIS_IDS = '<c:axId val="111"/><c:axId val="222"/>';

const categoryAxis = (position: string) =>
  `<c:catAx><c:axId val="111"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="${position}"/><c:numFmt formatCode="General" sourceLinked="1"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/>${AXIS_LINE}<c:crossAx val="222"/><c:crosses val="autoZero"/><c:auto val="1"/><c:lblAlgn val="ctr"/><c:lblOffset val="100"/><c:noMultiLvlLbl val="0"/></c:catAx>`;
const valueAxis = (id: number, crossId: number, position: string, crossBetween = 'between', gridlines = true) =>
  `<c:valAx><c:axId val="${id}"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="${position}"/>${
    gridlines ? GRIDLINES : ''
  }<c:numFmt formatCode="General" sourceLinked="1"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/><c:spPr><a:ln><a:noFill/></a:ln></c:spPr><c:crossAx val="${crossId}"/><c:crosses val="autoZero"/><c:crossBetween val="${crossBetween}"/></c:valAx>`;
const AXES = categoryAxis('b') + valueAxis(222, 111, 'l');

const textProperties = (size: number, extra = '') =>
  `<c:txPr><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="${size}"${extra}/></a:pPr><a:endParaRPr lang="en-US"/></a:p></c:txPr>`;

function chartSpace(title: string, plotArea: string, legendPosition = 'b'): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><c:date1904 val="0"/><c:lang val="en-US"/><c:roundedCorners val="0"/><c:chart><c:title><c:tx><c:rich><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="1100" b="1"/></a:pPr><a:r><a:rPr lang="en-US" sz="1100" b="1"/><a:t>${escapeXml(
    title,
  )}</a:t></a:r></a:p></c:rich></c:tx><c:overlay val="0"/></c:title><c:autoTitleDeleted val="0"/><c:plotArea><c:layout/>${plotArea}</c:plotArea><c:legend><c:legendPos val="${legendPosition}"/><c:overlay val="0"/></c:legend><c:plotVisOnly val="1"/><c:dispBlanksAs val="gap"/></c:chart><c:spPr>${solid(
    'FFFFFF',
  )}<a:ln w="9525">${solid(GRAY)}</a:ln></c:spPr>${textProperties(900)}</c:chartSpace>`;
}

const SHARE_LABELS = ['Direct', 'Search', 'Social', 'Email'];
const SHARE: Series = { name: 'Visits', color: BLUE, values: [40, 25, 20, 15] };
const SLICE_COLORS = [BLUE, ORANGE, GREEN, PURPLE];

const slices = () =>
  SLICE_COLORS.map(
    (color, index) =>
      `<c:dPt><c:idx val="${index}"/><c:bubble3D val="0"/><c:spPr>${solid(color)}<a:ln w="19050">${solid('FFFFFF')}</a:ln></c:spPr></c:dPt>`,
  ).join('');
const percentLabels = `<c:dLbls><c:numFmt formatCode="0%" sourceLinked="0"/><c:spPr><a:noFill/><a:ln><a:noFill/></a:ln></c:spPr>${textProperties(
  900,
  ' b="1"',
).replace(
  '<a:defRPr sz="900" b="1"/>',
  `<a:defRPr sz="900" b="1">${solid('FFFFFF')}</a:defRPr>`,
)}<c:showLegendKey val="0"/><c:showVal val="0"/><c:showCatName val="0"/><c:showSerName val="0"/><c:showPercent val="1"/><c:showBubbleSize val="0"/><c:showLeaderLines val="1"/></c:dLbls>`;
const shareSeries = (labels: string) =>
  `<c:ser>${seriesHead(SHARE, 0)}${slices()}${labels}${categories(SHARE_LABELS)}${values(SHARE, 0)}</c:ser>`;

const SCATTER_X = [1, 2, 3, 4, 5, 6];
const SCATTER_Y = [2.1, 3.9, 6.2, 7.8, 10.1, 12.2];

const CHARTS: readonly { title: string; xml: string }[] = [
  {
    title: 'Clustered column',
    xml: chartSpace(
      'Clustered column',
      `<c:barChart><c:barDir val="col"/><c:grouping val="clustered"/><c:varyColors val="0"/>${barSeries(NORTH, 0)}${barSeries(
        SOUTH,
        1,
      )}<c:gapWidth val="150"/>${AXIS_IDS}</c:barChart>${AXES}`,
    ),
  },
  {
    title: 'Stacked bar',
    xml: chartSpace(
      'Stacked bar',
      `<c:barChart><c:barDir val="bar"/><c:grouping val="stacked"/><c:varyColors val="0"/>${barSeries(NORTH, 0)}${barSeries(
        SOUTH,
        1,
      )}<c:gapWidth val="80"/><c:overlap val="100"/>${AXIS_IDS}</c:barChart>${categoryAxis('l')}${valueAxis(222, 111, 'b')}`,
    ),
  },
  {
    title: 'Line with markers',
    xml: chartSpace(
      'Line with markers',
      `<c:lineChart><c:grouping val="standard"/><c:varyColors val="0"/>${lineSeries(NORTH, 0)}${lineSeries(
        SOUTH,
        1,
      )}<c:marker val="1"/>${AXIS_IDS}</c:lineChart>${AXES}`,
    ),
  },
  {
    title: 'Area',
    xml: chartSpace(
      'Area',
      `<c:areaChart><c:grouping val="standard"/><c:varyColors val="0"/>${areaSeries(NORTH, 0)}${areaSeries(
        SOUTH,
        1,
      )}${AXIS_IDS}</c:areaChart>${AXES}`,
    ),
  },
  {
    title: 'Pie with percentages',
    xml: chartSpace(
      'Pie with percentages',
      `<c:pieChart><c:varyColors val="1"/>${shareSeries(percentLabels)}<c:firstSliceAng val="0"/></c:pieChart>`,
      'r',
    ),
  },
  {
    title: 'Doughnut',
    xml: chartSpace(
      'Doughnut',
      `<c:doughnutChart><c:varyColors val="1"/>${shareSeries('')}<c:firstSliceAng val="0"/><c:holeSize val="50"/></c:doughnutChart>`,
      'r',
    ),
  },
  {
    title: 'Scatter with trendline',
    xml: chartSpace(
      'Scatter with trendline',
      `<c:scatterChart><c:scatterStyle val="lineMarker"/><c:varyColors val="0"/><c:ser>${seriesHead(
        { name: 'Samples', color: PURPLE, values: SCATTER_Y },
        0,
      )}<c:spPr><a:ln w="25400" cap="rnd"><a:noFill/><a:round/></a:ln></c:spPr>${marker(
        PURPLE,
      )}<c:trendline><c:spPr><a:ln w="19050" cap="rnd">${solid(
        ORANGE,
      )}<a:prstDash val="sysDash"/></a:ln></c:spPr><c:trendlineType val="linear"/><c:dispRSqr val="0"/><c:dispEq val="0"/></c:trendline><c:xVal>${numRef(
        'Sheet1!$A$2:$A$7',
        SCATTER_X,
      )}</c:xVal><c:yVal>${numRef('Sheet1!$B$2:$B$7', SCATTER_Y)}</c:yVal><c:smooth val="0"/></c:ser>${AXIS_IDS}</c:scatterChart>${valueAxis(
        111,
        222,
        'b',
        'midCat',
        false,
      )}${valueAxis(222, 111, 'l', 'midCat')}`,
    ),
  },
  {
    title: 'Column and line combo',
    xml: chartSpace(
      'Column and line combo',
      `<c:barChart><c:barDir val="col"/><c:grouping val="clustered"/><c:varyColors val="0"/>${barSeries(
        NORTH,
        0,
      )}<c:gapWidth val="150"/>${AXIS_IDS}</c:barChart><c:lineChart><c:grouping val="standard"/><c:varyColors val="0"/>${lineSeries(
        { ...SOUTH, name: 'Target' },
        1,
      )}<c:marker val="1"/>${AXIS_IDS}</c:lineChart>${AXES}`,
    ),
  },
];

const chartRun = (index: number): Run => {
  const id = nextId();
  return inlineDrawing(
    GRAPHIC.chart,
    `<c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" r:id="rId${201 + index}"/>`,
    { cx: inch(3.1), cy: inch(1.6) },
    { id, name: `Chart ${id}`, descr: CHARTS[index].title },
    '',
  );
};
const chartPair = (first: number) =>
  plain([chartRun(first), ' ', chartRun(first + 1)], { pPr: '<w:spacing w:line="240" w:lineRule="auto"/>' });

const MATH_NAMESPACE = 'xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"';
const MATH_FONT = '<w:rPr><w:rFonts w:ascii="Cambria Math" w:hAnsi="Cambria Math"/></w:rPr>';
const r = (text: string, upright = false) =>
  `<m:r>${upright ? '<m:rPr><m:sty m:val="p"/></m:rPr>' : ''}${MATH_FONT}<m:t>${escapeXml(text)}</m:t></m:r>`;
const sup = (base: string, exponent: string) => `<m:sSup><m:e>${base}</m:e><m:sup>${exponent}</m:sup></m:sSup>`;
const sub = (base: string, subscript: string) => `<m:sSub><m:e>${base}</m:e><m:sub>${subscript}</m:sub></m:sSub>`;
const frac = (numerator: string, denominator: string) =>
  `<m:f><m:num>${numerator}</m:num><m:den>${denominator}</m:den></m:f>`;
const sqrt = (radicand: string) =>
  `<m:rad><m:radPr><m:degHide m:val="1"/></m:radPr><m:deg/><m:e>${radicand}</m:e></m:rad>`;
const nthRoot = (degree: string, radicand: string) => `<m:rad><m:deg>${degree}</m:deg><m:e>${radicand}</m:e></m:rad>`;
const nary = (character: string, lower: string, upper: string, body: string, limits = 'undOvr') =>
  `<m:nary><m:naryPr><m:chr m:val="${character}"/><m:limLoc m:val="${limits}"/></m:naryPr><m:sub>${lower}</m:sub><m:sup>${upper}</m:sup><m:e>${body}</m:e></m:nary>`;
const delim = (content: string, begin?: string, end?: string) =>
  `<m:d>${
    begin === undefined
      ? ''
      : `<m:dPr><m:begChr m:val="${escapeXml(begin)}"/><m:endChr m:val="${escapeXml(end ?? '')}"/></m:dPr>`
  }<m:e>${content}</m:e></m:d>`;
const matrix = (rows: readonly (readonly string[])[]) =>
  `<m:m>${rows.map((row) => `<m:mr>${row.map((cell) => `<m:e>${cell}</m:e>`).join('')}</m:mr>`).join('')}</m:m>`;
const equationArray = (rows: readonly string[]) =>
  `<m:eqArr>${rows.map((row) => `<m:e>${row}</m:e>`).join('')}</m:eqArr>`;
const limit = (name: string, below: string, argument: string) =>
  `<m:func><m:fName><m:limLow><m:e>${r(name, true)}</m:e><m:lim>${below}</m:lim></m:limLow></m:fName><m:e>${argument}</m:e></m:func>`;
const hat = (base: string) => `<m:acc><m:accPr><m:chr m:val="̂"/></m:accPr><m:e>${base}</m:e></m:acc>`;
const inlineMath = (...parts: string[]): Run => rawRun(`<m:oMath ${MATH_NAMESPACE}>${parts.join('')}</m:oMath>`);
const displayMath = (...parts: string[]) =>
  block(`<w:p><m:oMathPara ${MATH_NAMESPACE}><m:oMath>${parts.join('')}</m:oMath></m:oMathPara></w:p>`);

const oleObject = (
  aspect: 'Content' | 'Icon',
  preview: 'embedded-preview.png' | 'embedded-icon.png',
  relationship: string,
) => {
  const id = nextId();
  const [width, height] = aspect === 'Content' ? [270, 67.5] : [60, 75];
  return rawRun(
    `<w:r><w:object w:dxaOrig="${width * 20}" w:dyaOrig="${height * 20}" ${VML_NAMESPACES}>${
      aspect === 'Content' ? T_75_SHAPETYPE : ''
    }<v:shape id="_x0000_i${id}" type="#_x0000_t75" style="width:${width}pt;height:${height}pt" o:ole=""><v:imagedata r:id="${mediaId(
      preview,
    )}" o:title=""/></v:shape><o:OLEObject Type="Embed" ProgID="Word.Document.12" ShapeID="_x0000_i${id}" DrawAspect="${aspect}" ObjectID="_${
      1800000000 + id
    }" r:id="${relationship}"><o:FieldCodes>\\s</o:FieldCodes></o:OLEObject></w:object></w:r>`,
  );
};

const PACKAGE_RELATIONSHIP = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/package';

export const section: SectionDocuments = {
  documents: [
    {
      rowId: '13.01',
      slug: 'charts',
      title: 'Charts test',
      parts: Object.fromEntries(CHARTS.map((chart, index) => [`word/charts/chart${index + 1}.xml`, chart.xml])),
      relationships: CHARTS.map(
        (_, index) =>
          `<Relationship Id="rId${201 + index}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/chart" Target="charts/chart${
            index + 1
          }.xml"/>`,
      ).join(''),
      contentTypes: CHARTS.map(
        (_, index) =>
          `<Override PartName="/word/charts/chart${index + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawingml.chart+xml"/>`,
      ).join(''),
      groups: [
        group('Column, bar, line and area', chartPair(0), chartPair(2)),
        group('Pie, doughnut, scatter and combo', chartPair(4), chartPair(6)),
      ],
    },
    {
      rowId: '13.05',
      slug: 'math-equations',
      title: 'Math equations (OMML) test',
      groups: [
        group(
          'Inline equations',
          item(
            'I am ',
            inlineMath(sup(r('a'), r('2')), r('+'), sup(r('b'), r('2')), r('='), sup(r('c'), r('2'))),
            ' inline example.',
          ),
          item('I am ', inlineMath(r('y='), frac(r('1'), r('2')), r('x')), ' inline fraction example.'),
          item(
            'I am ',
            inlineMath(sqrt(r('x+1')), r('+'), sub(r('x'), r('i')), r('+'), hat(r('v'))),
            ' inline radical, subscript and accent example.',
          ),
        ),
        group(
          'Display equations',
          displayMath(
            r('x='),
            frac(r('−b±') + sqrt(sup(r('b'), r('2')) + r('−4ac')), r('2a')),
            r(',   '),
            nthRoot(r('3'), r('27')),
            r('=3'),
          ),
        ),
        group(
          'Sums, integrals and limits',
          displayMath(
            nary('∑', r('i=1'), r('n'), r('i')),
            r('='),
            frac(r('n') + delim(r('n+1')), r('2')),
            r(',   '),
            nary('∫', r('0'), r('1'), sup(r('x'), r('2')) + r('dx'), 'subSup'),
            r('='),
            frac(r('1'), r('3')),
          ),
          displayMath(limit('lim', r('n→∞'), sup(delim(r('1+') + frac(r('1'), r('n'))), r('n'))), r('=e')),
        ),
        group(
          'Matrices and brackets',
          displayMath(
            r('A='),
            delim(
              matrix([
                [r('1'), r('2')],
                [r('3'), r('4')],
              ]),
            ),
            r(',  '),
            delim(
              matrix([
                [r('a'), r('b')],
                [r('c'), r('d')],
              ]),
              '|',
              '|',
            ),
            r('=ad−bc'),
          ),
          displayMath(r('f'), delim(r('x')), r('='), delim(equationArray([r('x,  x≥0'), r('−x,  x<0')]), '{', '')),
        ),
      ],
    },
    {
      rowId: '13.09',
      slug: 'embedded-object',
      title: 'Embedded objects (OLE) test',
      ...mediaFields(['embedded-preview.png', 'embedded-icon.png'], {
        files: {
          'word/embeddings/Microsoft_Word_Document.docx': 'media/embedded.docx',
          'word/embeddings/Microsoft_Word_Document1.docx': 'media/embedded.docx',
        },
        relationships:
          `<Relationship Id="rId300" Type="${PACKAGE_RELATIONSHIP}" Target="embeddings/Microsoft_Word_Document.docx"/>` +
          `<Relationship Id="rId301" Type="${PACKAGE_RELATIONSHIP}" Target="embeddings/Microsoft_Word_Document1.docx"/>`,
        contentTypes:
          '<Default Extension="docx" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document"/>',
      }),
      groups: [
        group(
          'Embedded Word document shown as content',
          plain(['I am an embedded Word document that shows its first lines:']),
          plain([oleObject('Content', 'embedded-preview.png', 'rId300')]),
        ),
        group(
          'Embedded Word document shown as an icon',
          item('I am an embedded Word document shown as an icon: ', oleObject('Icon', 'embedded-icon.png', 'rId301')),
        ),
      ],
    },
  ],
  rowsWithoutDocuments: {
    '13.02':
      'Modern charts are stored as chartex parts tied to Word’s chart engine, which this test set does not generate yet.',
    '13.03':
      'Editing chart data is an app action; a chart displays from the values cached in the file, which the Charts test covers.',
    '13.04':
      'SmartArt needs a matching set of data, layout, style, color and drawing parts, which this test set does not generate yet.',
    '13.08':
      'Equation Editor 3.0 and MathType objects need a binary OLE equation stream, which this test set cannot generate.',
  },
};
