import {
  BOLD,
  block,
  escapeXml,
  group,
  ITALIC,
  plain,
  replaceOnce,
  run,
  type Paragraph,
  type Run,
  type SectionDocuments,
} from './helpers.mts';

type Edge = 'top' | 'left' | 'bottom' | 'right' | 'insideH' | 'insideV' | 'tl2br' | 'tr2bl';
const EDGES: readonly Edge[] = ['top', 'left', 'bottom', 'right', 'insideH', 'insideV', 'tl2br', 'tr2bl'];
const TBL_PR = [
  'style',
  'tblpPr',
  'overlap',
  'rowBand',
  'colBand',
  'width',
  'jc',
  'spacing',
  'ind',
  'borders',
  'shd',
  'layout',
  'cellMar',
  'look',
] as const;
const TC_PR = [
  'cnf',
  'width',
  'span',
  'hMerge',
  'vMerge',
  'borders',
  'shd',
  'noWrap',
  'mar',
  'textDirection',
  'vAlign',
] as const;

type TblPr = Partial<Record<(typeof TBL_PR)[number], string>>;
type TcPr = Partial<Record<(typeof TC_PR)[number], string>>;
type CellSpec = {
  text?: string;
  runs?: readonly Run[];
  xml?: string;
  jc?: string;
  pPr?: string;
  span?: number;
  tcPr?: TcPr;
};
type Cell = string | CellSpec;
type RowSpec = { cells: readonly Cell[]; trPr?: string; before?: number };
type Row = readonly Cell[] | RowSpec;
type TableSpec = { grid: readonly number[]; rows: readonly Row[]; tblPr?: TblPr; cellWidth?: 'auto' | 'pct' };

const CELL_SPACING = '<w:spacing w:after="0" w:line="240" w:lineRule="auto"/>';
const EXACT_LINES = '<w:spacing w:after="0" w:line="360" w:lineRule="exact"/>';
const FIXED = '<w:tblLayout w:type="fixed"/>';
const AUTOFIT = '<w:tblLayout w:type="autofit"/>';
const AUTO_WIDTH = '<w:tblW w:w="0" w:type="auto"/>';
const V_RESTART = '<w:vMerge w:val="restart"/>';
const V_CONTINUE = '<w:vMerge/>';
const QUARTERS = [2340, 2340, 2340, 2340];
const THIRDS = [3120, 3120, 3120];

const ordered = <K extends string>(order: readonly K[], parts: Partial<Record<K, string>>): string =>
  order.map((key) => parts[key] ?? '').join('');

const tblW = (width: number, type = 'dxa'): string => `<w:tblW w:w="${width}" w:type="${type}"/>`;
const line = (style: string, eighths = 4, color = 'auto'): string =>
  `w:val="${style}" w:sz="${eighths}" w:space="0" w:color="${color}"`;
const borders = (tag: 'tblBorders' | 'tcBorders', spec: Partial<Record<Edge, string>>): string =>
  `<w:${tag}>${EDGES.filter((edge) => spec[edge])
    .map((edge) => `<w:${edge} ${spec[edge]}/>`)
    .join('')}</w:${tag}>`;
const box = (value: string): Partial<Record<Edge, string>> => ({
  top: value,
  left: value,
  bottom: value,
  right: value,
});
const all = (value: string): Partial<Record<Edge, string>> => ({ ...box(value), insideH: value, insideV: value });
const GRID = borders('tblBorders', all(line('single')));
const fill = (color: string): string => `<w:shd w:val="clear" w:color="auto" w:fill="${color}"/>`;
const pattern = (value: string, color: string): string =>
  `<w:shd w:val="${value}" w:color="${color}" w:fill="FFFFFF"/>`;
const vAlign = (value: string): string => `<w:vAlign w:val="${value}"/>`;
const direction = (value: string): string => `<w:textDirection w:val="${value}"/>`;
const height = (twips: number, rule: 'atLeast' | 'exact'): string => `<w:trHeight w:val="${twips}" w:hRule="${rule}"/>`;
const margins = (tag: 'tblCellMar' | 'tcMar', spec: Partial<Record<'top' | 'left' | 'bottom' | 'right', number>>) =>
  `<w:${tag}>${(['top', 'left', 'bottom', 'right'] as const)
    .filter((edge) => spec[edge] !== undefined)
    .map((edge) => `<w:${edge} w:w="${spec[edge]}" w:type="dxa"/>`)
    .join('')}</w:${tag}>`;

function runXml(item: Run): string {
  if (typeof item === 'string') return `<w:r><w:t xml:space="preserve">${escapeXml(item)}</w:t></w:r>`;
  if ('xml' in item) return item.xml;
  return `<w:r><w:rPr>${item.rPr}</w:rPr><w:t xml:space="preserve">${escapeXml(item.text)}</w:t></w:r>`;
}

const paragraphXml = (runs: readonly Run[], pPr = CELL_SPACING): string =>
  `<w:p>${pPr ? `<w:pPr>${pPr}</w:pPr>` : ''}${runs.map(runXml).join('')}</w:p>`;

function cellXml(cell: Cell, width: number, tableWidth: number, mode: TableSpec['cellWidth']): string {
  const spec: CellSpec = typeof cell === 'string' ? { text: cell } : cell;
  const span = spec.span ?? 1;
  const preferred =
    mode === 'auto'
      ? '<w:tcW w:w="0" w:type="auto"/>'
      : mode === 'pct'
        ? `<w:tcW w:w="${Math.round((width / tableWidth) * 5000)}" w:type="pct"/>`
        : `<w:tcW w:w="${width}" w:type="dxa"/>`;
  const properties = ordered(TC_PR, {
    width: preferred,
    ...(span > 1 ? { span: `<w:gridSpan w:val="${span}"/>` } : {}),
    ...spec.tcPr,
  });
  const pPr = spec.pPr ?? CELL_SPACING + (spec.jc ? `<w:jc w:val="${spec.jc}"/>` : '');
  const content =
    spec.xml ??
    (spec.runs
      ? paragraphXml(spec.runs, pPr)
      : (spec.text ?? '')
          .split('\n')
          .map((text) => paragraphXml(text ? [text] : [], pPr))
          .join(''));
  return `<w:tc><w:tcPr>${properties}</w:tcPr>${content}</w:tc>`;
}

function table({ grid, rows, tblPr = {}, cellWidth }: TableSpec): string {
  const total = grid.reduce((sum, width) => sum + width, 0);
  const properties = ordered(TBL_PR, { width: tblW(total), borders: GRID, layout: FIXED, ...tblPr });
  const body = rows.map((row) => {
    const spec: RowSpec = 'cells' in row ? row : { cells: row };
    let column = spec.before ?? 0;
    const cells = spec.cells.map((cell) => {
      const span = typeof cell === 'string' ? 1 : (cell.span ?? 1);
      const width = grid.slice(column, column + span).reduce((sum, value) => sum + value, 0);
      column += span;
      return cellXml(cell, width, total, cellWidth);
    });
    return `<w:tr>${spec.trPr ? `<w:trPr>${spec.trPr}</w:trPr>` : ''}${cells.join('')}</w:tr>`;
  });
  const columns = grid.map((width) => `<w:gridCol w:w="${width}"/>`).join('');
  return `<w:tbl><w:tblPr>${properties}</w:tblPr><w:tblGrid>${columns}</w:tblGrid>${body.join('')}</w:tbl>`;
}

const tbl = (spec: TableSpec): Paragraph => block(table(spec));
const nested = (spec: TableSpec): string => `${table(spec)}${paragraphXml([])}`;
const END = block('<w:p/>');

const bold = (text: string, tcPr: TcPr = {}): Cell => ({ runs: [run(BOLD, text)], tcPr });
const head = (text: string): Cell => bold(text, { shd: fill('D9E2F3') });
const right = (text: string): Cell => ({ text, jc: 'right' });

const field = (instruction: string, result: string): Run => ({
  xml:
    '<w:r><w:fldChar w:fldCharType="begin"/></w:r>' +
    `<w:r><w:instrText xml:space="preserve"> ${escapeXml(instruction)} </w:instrText></w:r>` +
    '<w:r><w:fldChar w:fldCharType="separate"/></w:r>' +
    `<w:r><w:t xml:space="preserve">${escapeXml(result)}</w:t></w:r>` +
    '<w:r><w:fldChar w:fldCharType="end"/></w:r>',
});
const formula = (instruction: string, result: string): Cell => ({ runs: [field(instruction, result)], jc: 'right' });

const ROW_HEIGHT = height(432, 'atLeast');
const HEADER_ROW = `${ROW_HEIGHT}<w:tblHeader/>`;
const lineItems = (count: number): RowSpec[] =>
  Array.from({ length: count }, (_, index) => ({
    trPr: ROW_HEIGHT,
    cells: [`${index + 1}`, `Line item ${index + 1}`, right(`$${(index + 1) * 10}.00`)],
  }));
const LINE_ITEM_GRID = [1440, 5040, 2880];

const TWENTY_LINES: Cell = {
  text: Array.from({ length: 20 }, (_, index) => `Line ${index + 1}`).join('\n'),
  pPr: EXACT_LINES,
};

const ragged = (before: number, after: number, cells: readonly Cell[]): RowSpec => ({
  before,
  cells,
  trPr: [
    before ? `<w:gridBefore w:val="${before}"/>` : '',
    after ? `<w:gridAfter w:val="${after}"/>` : '',
    before ? `<w:wBefore w:w="${before * 2340}" w:type="dxa"/>` : '',
    after ? `<w:wAfter w:w="${after * 2340}" w:type="dxa"/>` : '',
  ].join(''),
});

const look = (options: {
  firstRow?: number;
  lastRow?: number;
  firstColumn?: number;
  lastColumn?: number;
  noHBand?: number;
  noVBand?: number;
}): string => {
  const { firstRow = 0, lastRow = 0, firstColumn = 0, lastColumn = 0, noHBand = 1, noVBand = 1 } = options;
  const flags =
    firstRow * 0x20 + lastRow * 0x40 + firstColumn * 0x80 + lastColumn * 0x100 + noHBand * 0x200 + noVBand * 0x400;
  return (
    `<w:tblLook w:val="${flags.toString(16).toUpperCase().padStart(4, '0')}" w:firstRow="${firstRow}" w:lastRow="${lastRow}" ` +
    `w:firstColumn="${firstColumn}" w:lastColumn="${lastColumn}" w:noHBand="${noHBand}" w:noVBand="${noVBand}"/>`
  );
};

const stylePr = (type: string, rPr: string, tcPr: string): string =>
  `<w:tblStylePr w:type="${type}">${rPr ? `<w:rPr>${rPr}</w:rPr>` : ''}${tcPr ? `<w:tcPr>${tcPr}</w:tcPr>` : ''}</w:tblStylePr>`;

const tableStyle = (styleId: string, name: string, rowBandSize: number): string =>
  `<w:style w:type="table" w:customStyle="1" w:styleId="${styleId}"><w:name w:val="${name}"/>` +
  '<w:basedOn w:val="TableNormal"/><w:uiPriority w:val="59"/><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr>' +
  `<w:tblPr><w:tblStyleRowBandSize w:val="${rowBandSize}"/><w:tblStyleColBandSize w:val="1"/>` +
  `${borders('tblBorders', { top: line('single', 8, '1355FF'), bottom: line('single', 8, '1355FF'), insideH: line('single', 4, 'A6BCF5') })}` +
  '</w:tblPr>' +
  stylePr('firstRow', `${BOLD}<w:color w:val="FFFFFF"/>`, fill('1355FF')) +
  stylePr('lastRow', BOLD, borders('tcBorders', { top: line('double', 4, '1355FF') })) +
  stylePr('firstCol', BOLD, '') +
  stylePr('lastCol', BOLD, fill('FFF2CC')) +
  stylePr('band1Vert', '', fill('FDE9D9')) +
  stylePr('band1Horz', '', fill('E8EEFF')) +
  stylePr('nwCell', '', fill('0B2E8A')) +
  '</w:style>';

const TABLE_STYLES = (xml: string): string =>
  replaceOnce(
    xml,
    /<\/w:styles>/u,
    `${tableStyle('SuperDocTable', 'SuperDoc Table', 1)}${tableStyle('SuperDocTableBands2', 'SuperDoc Table Bands of Two', 2)}</w:styles>`,
  );

const styledTable = (styleId: string, tableLook: string, rows: readonly Row[]): Paragraph =>
  tbl({ grid: QUARTERS, rows, tblPr: { style: `<w:tblStyle w:val="${styleId}"/>`, borders: '', look: tableLook } });

const REGION_ROWS: readonly (readonly [string, ...Cell[]])[] = [
  ['Region', 'Q1', 'Q2', 'Total'],
  ['North', right('10'), right('20'), right('30')],
  ['South', right('15'), right('25'), right('40')],
  ['Total', right('25'), right('45'), right('70')],
];
const MONTHS: readonly (readonly string[])[] = [
  ['January', '12', '9', '14'],
  ['February', '11', '10', '13'],
  ['March', '15', '12', '16'],
  ['April', '14', '13', '15'],
  ['May', '16', '11', '17'],
];
const monthRows = (count: number): readonly Row[] => [
  ['Month', 'North', 'South', 'East'],
  ...MONTHS.slice(0, count).map(([month, ...values]) => [month, ...values.map(right)]),
];

const CNF_FIRST_ROW =
  '<w:cnfStyle w:val="100000000000" w:firstRow="1" w:lastRow="0" w:firstColumn="0" w:lastColumn="0" w:oddVBand="0" ' +
  'w:evenVBand="0" w:oddHBand="0" w:evenHBand="0" w:firstRowFirstColumn="0" w:firstRowLastColumn="0" ' +
  'w:lastRowFirstColumn="0" w:lastRowLastColumn="0"/>';
const CNF_FIRST_COLUMN =
  '<w:cnfStyle w:val="001000000000" w:firstRow="0" w:lastRow="0" w:firstColumn="1" w:lastColumn="0" w:oddVBand="0" ' +
  'w:evenVBand="0" w:oddHBand="0" w:evenHBand="0" w:firstRowFirstColumn="0" w:firstRowLastColumn="0" ' +
  'w:lastRowFirstColumn="0" w:lastRowLastColumn="0"/>';

const WRAP_TEXT =
  'This paragraph wraps around a floating table. Word places a floating table relative to the margin, the page or ' +
  'the paragraph that follows it, and flows the text of that paragraph around the table where there is room. The ' +
  'gap between the table and the text comes from the leftFromText, rightFromText and bottomFromText attributes. ' +
  'Once the paragraph passes the bottom of the table, its lines return to the full width of the text column.';
const OFFSET_TEXT =
  'This paragraph anchors a floating table placed at the left margin, a quarter inch below the top of the ' +
  'paragraph (w:tblpY 360). The text beside the table wraps on its right side, and the lines below the table use ' +
  'the full width of the text column again.';
const floatAt = (position: string): string =>
  `<w:tblpPr w:leftFromText="180" w:rightFromText="180" w:bottomFromText="180" w:vertAnchor="text" w:horzAnchor="margin" ${position}/>`;
const FLOAT_ROWS: readonly Row[] = [
  [head('Floating'), head('table')],
  ['Cell 1', 'Cell 2'],
  ['Cell 3', 'Cell 4'],
];

const JAPANESE_VERTICAL = '縦書きの日本語';

export const section: SectionDocuments = {
  documents: [
    {
      rowId: '6.03',
      slug: 'merge-split-cells',
      title: 'Merge and split cells test',
      groups: [
        group(
          'Horizontal merge (w:gridSpan)',
          tbl({
            grid: QUARTERS,
            rows: [
              [{ text: 'Spans all four columns', span: 4, jc: 'center' }],
              ['A2', { text: 'Spans two columns', span: 2, jc: 'center' }, 'D2'],
              ['A3', 'B3', 'C3', 'D3'],
            ],
          }),
        ),
        group(
          'Vertical merge (w:vMerge)',
          tbl({
            grid: QUARTERS,
            rows: [
              [
                { text: 'Spans three rows', tcPr: { vMerge: V_RESTART } },
                'B1',
                { text: 'Spans two rows', tcPr: { vMerge: V_RESTART } },
                'D1',
              ],
              [{ tcPr: { vMerge: V_CONTINUE } }, 'B2', { tcPr: { vMerge: V_CONTINUE } }, 'D2'],
              [{ tcPr: { vMerge: V_CONTINUE } }, 'B3', 'C3', 'D3'],
            ],
          }),
        ),
        group(
          'Merged block across rows and columns',
          tbl({
            grid: QUARTERS,
            rows: [
              [
                'A1',
                {
                  text: 'Two by two block',
                  span: 2,
                  jc: 'center',
                  tcPr: { vMerge: V_RESTART, shd: fill('D9E2F3'), vAlign: vAlign('center') },
                },
                'D1',
              ],
              ['A2', { span: 2, tcPr: { vMerge: V_CONTINUE, shd: fill('D9E2F3') } }, 'D2'],
              ['A3', 'B3', 'C3', 'D3'],
            ],
          }),
        ),
        group(
          'Legacy horizontal merge (w:hMerge)',
          tbl({
            grid: QUARTERS,
            rows: [
              [
                { text: 'Merged with w:hMerge', tcPr: { hMerge: '<w:hMerge w:val="restart"/>' } },
                { tcPr: { hMerge: '<w:hMerge/>' } },
                'C1',
                'D1',
              ],
              ['A2', 'B2', 'C2', 'D2'],
            ],
          }),
        ),
        group(
          'Continuation cell with its own borders and shading',
          tbl({
            grid: QUARTERS,
            rows: [
              [
                {
                  text: 'Blue border, yellow fill',
                  tcPr: {
                    vMerge: V_RESTART,
                    borders: borders('tcBorders', box(line('single', 18, '1355FF'))),
                    shd: fill('FFF2CC'),
                  },
                },
                'B1',
                'C1',
                'D1',
              ],
              [
                {
                  tcPr: {
                    vMerge: V_CONTINUE,
                    borders: borders('tcBorders', box(line('single', 18, 'C00000'))),
                    shd: fill('E2EFDA'),
                  },
                },
                'B2',
                'C2',
                'D2',
              ],
              ['A3', 'B3', 'C3', 'D3'],
            ],
          }),
          END,
        ),
      ],
    },
    {
      rowId: '6.05',
      slug: 'repeated-header-rows',
      title: 'Header rows repeated on each page test',
      pages: 2,
      groups: [
        group(
          'Header row repeated at the top of page 2 (w:tblHeader)',
          tbl({
            grid: LINE_ITEM_GRID,
            rows: [{ trPr: HEADER_ROW, cells: [head('Row'), head('Description'), head('Amount')] }, ...lineItems(40)],
          }),
          END,
        ),
      ],
    },
    {
      rowId: '6.06',
      slug: 'multiple-header-rows',
      title: 'Sub-header rows test',
      pages: 2,
      groups: [
        group(
          'Two header rows repeated at the top of page 2',
          tbl({
            grid: LINE_ITEM_GRID,
            rows: [
              {
                trPr: HEADER_ROW,
                cells: [
                  {
                    runs: [run(`${BOLD}<w:color w:val="FFFFFF"/>`, 'Quarterly inventory')],
                    span: 3,
                    jc: 'center',
                    tcPr: { shd: fill('1355FF') },
                  },
                ],
              },
              { trPr: HEADER_ROW, cells: [head('Row'), head('Description'), head('Amount')] },
              ...lineItems(40).map((row, index) =>
                index === 9
                  ? { trPr: HEADER_ROW, cells: ['10', 'Row 10 is also marked w:tblHeader', right('$100.00')] }
                  : row,
              ),
            ],
          }),
          END,
        ),
      ],
    },
    {
      rowId: '6.07',
      slug: 'nested-tables',
      title: 'Nested tables test',
      groups: [
        group(
          'Table inside a cell',
          tbl({
            grid: [2340, 4680, 2340],
            rows: [
              ['Outer A1', 'Outer B1', 'Outer C1'],
              [
                'Outer A2',
                {
                  xml:
                    paragraphXml(['Inner table:']) +
                    nested({
                      grid: [2232, 2232],
                      tblPr: { borders: borders('tblBorders', all(line('single', 4, '1355FF'))) },
                      rows: [
                        ['Inner 1', 'Inner 2'],
                        ['Inner 3', 'Inner 4'],
                      ],
                    }),
                },
                'Outer C2',
              ],
            ],
          }),
        ),
        group(
          'Three levels of nesting',
          tbl({
            grid: [2340, 7020],
            rows: [
              [
                'Level 1',
                {
                  xml: nested({
                    grid: [2340, 4464],
                    tblPr: { borders: borders('tblBorders', all(line('single', 8, '1355FF'))) },
                    rows: [
                      [
                        'Level 2',
                        {
                          xml: nested({
                            grid: [2124, 2124],
                            tblPr: { borders: borders('tblBorders', all(line('single', 8, 'F28C28'))) },
                            rows: [['Level 3', 'Level 3']],
                          }),
                        },
                      ],
                    ],
                  }),
                },
              ],
            ],
          }),
        ),
        group(
          'Nested table at 100% of the cell width',
          tbl({
            grid: [4680, 4680],
            rows: [
              [
                'Outer cell',
                {
                  xml: nested({
                    grid: [2232, 2232],
                    tblPr: { width: tblW(5000, 'pct'), layout: '' },
                    cellWidth: 'pct',
                    rows: [
                      [head('Inner'), head('100% wide')],
                      ['Cell 1', 'Cell 2'],
                    ],
                  }),
                },
              ],
            ],
          }),
          END,
        ),
      ],
    },
    {
      rowId: '6.10',
      slug: 'table-formulas',
      title: 'Table formulas test',
      groups: [
        group(
          'Sums of the cells above and to the left',
          tbl({
            grid: QUARTERS,
            rows: [
              [head('Item'), head('Q1'), head('Q2'), head('Total')],
              ['Apples', right('10'), right('20'), formula('=SUM(LEFT)', '30')],
              ['Pears', right('15'), right('25'), formula('=SUM(LEFT)', '40')],
              ['Plums', right('5'), right('5'), formula('=SUM(LEFT)', '10')],
              [bold('Total'), formula('=SUM(ABOVE)', '30'), formula('=SUM(ABOVE)', '50'), formula('=SUM(ABOVE)', '80')],
            ],
          }),
        ),
        group(
          'Cell references, functions and number formats',
          tbl({
            grid: QUARTERS,
            rows: [
              [head('Item'), head('Price'), head('Quantity'), head('Amount')],
              ['Pens', right('1.50'), right('4'), formula('=B2*C2 \\# "0.00"', '6.00')],
              ['Pads', right('3.50'), right('2'), formula('=B3*C3 \\# "0.00"', '7.00')],
              ['Average price', formula('=AVERAGE(B2:B3) \\# "0.00"', '2.50'), '', ''],
              [bold('Total'), '', formula('=SUM(C2:C3)', '6'), formula('=SUM(D2:D3) \\# "$#,##0.00"', '$13.00')],
            ],
          }),
          END,
        ),
      ],
    },
    {
      rowId: '6.11',
      slug: 'fixed-width-tables',
      title: 'Fixed width test',
      groups: [
        group(
          'Fixed 4-inch table (w:tblW 5760 dxa, fixed layout)',
          tbl({
            grid: [1920, 1920, 1920],
            rows: [
              ['Fixed', 'width', 'table'],
              ['1.33 inches', '1.33 inches', '1.33 inches'],
            ],
          }),
        ),
        group(
          'Fixed layout with a long word',
          tbl({
            grid: [1440, 1440, 2880],
            rows: [['Short', 'Pneumonoultramicroscopic', 'Fixed layout keeps each column at its set width.']],
          }),
        ),
        group(
          'The same content with autofit layout',
          tbl({
            grid: [1440, 1440, 2880],
            tblPr: { layout: AUTOFIT },
            rows: [['Short', 'Pneumonoultramicroscopic', 'Autofit layout can widen a column to fit a long word.']],
          }),
          END,
        ),
      ],
    },
    {
      rowId: '6.12',
      slug: 'auto-width-tables',
      title: 'Auto width test',
      groups: [
        group(
          'AutoFit to contents (w:tblW auto)',
          tbl({
            grid: [720, 1980, 1080],
            tblPr: { width: AUTO_WIDTH, layout: '' },
            cellWidth: 'auto',
            rows: [
              [head('ID'), head('Name'), head('Status')],
              ['1', 'SuperDoc Test', 'Active'],
              ['2', 'Second row', 'Paused'],
            ],
          }),
        ),
        group(
          'AutoFit to window (w:tblW 100%)',
          tbl({
            grid: THIRDS,
            tblPr: { width: tblW(5000, 'pct'), layout: '' },
            cellWidth: 'auto',
            rows: [
              [head('ID'), head('Name'), head('Status')],
              ['1', 'SuperDoc Test', 'Active'],
              ['2', 'Second row', 'Paused'],
            ],
          }),
        ),
        group(
          'Auto width with a long sentence',
          tbl({
            grid: [720, 8640],
            tblPr: { width: AUTO_WIDTH, layout: '' },
            cellWidth: 'auto',
            rows: [
              [head('ID'), head('Note')],
              [
                '1',
                'This sentence is long enough that an automatic-width table has to wrap it instead of growing past the right margin.',
              ],
            ],
          }),
          END,
        ),
      ],
    },
    {
      rowId: '6.13',
      slug: 'percent-width-tables',
      title: 'Percent width test',
      groups: [
        group(
          'Half-width table (w:tblW 50%)',
          tbl({
            grid: [1560, 1560, 1560],
            tblPr: { width: tblW(2500, 'pct'), layout: '' },
            cellWidth: 'pct',
            rows: [
              ['50% table', 'One third', 'One third'],
              ['A', 'B', 'C'],
            ],
          }),
        ),
        group(
          'Full width with 20%, 30% and 50% columns',
          tbl({
            grid: [1872, 2808, 4680],
            tblPr: { width: tblW(5000, 'pct'), layout: '' },
            cellWidth: 'pct',
            rows: [
              ['20%', '30%', '50%'],
              ['A', 'B', 'C'],
            ],
          }),
        ),
        group(
          '75% table with a fixed 1-inch first column',
          tbl({
            grid: [1440, 2790, 2790],
            tblPr: { width: tblW(3750, 'pct'), layout: '' },
            rows: [
              [
                { text: '1 inch', tcPr: { width: '<w:tcW w:w="1440" w:type="dxa"/>' } },
                { text: 'Percent', tcPr: { width: '<w:tcW w:w="1987" w:type="pct"/>' } },
                { text: 'Percent', tcPr: { width: '<w:tcW w:w="1987" w:type="pct"/>' } },
              ],
              [
                { text: 'A', tcPr: { width: '<w:tcW w:w="1440" w:type="dxa"/>' } },
                { text: 'B', tcPr: { width: '<w:tcW w:w="1987" w:type="pct"/>' } },
                { text: 'C', tcPr: { width: '<w:tcW w:w="1987" w:type="pct"/>' } },
              ],
            ],
          }),
          END,
        ),
      ],
    },
    {
      rowId: '6.14',
      slug: 'column-widths',
      title: 'Column widths and distribute columns test',
      groups: [
        group(
          'Unequal column widths (1, 3 and 2 inches)',
          tbl({
            grid: [1440, 4320, 2880],
            rows: [
              ['1 inch', '3 inches', '2 inches'],
              ['A', 'B', 'C'],
            ],
          }),
        ),
        group(
          'Columns distributed evenly',
          tbl({
            grid: QUARTERS,
            rows: [
              ['Equal', 'Equal', 'Equal', 'Equal'],
              ['A', 'B', 'C', 'D'],
            ],
          }),
        ),
        group(
          'Column boundaries that differ by row',
          tbl({
            grid: [1560, 1560, 1560, 1560, 1560, 1560],
            rows: [
              [
                { text: 'Two columns', span: 2 },
                { text: 'Two columns', span: 2 },
                { text: 'Two columns', span: 2 },
              ],
              ['One', { text: 'Two columns', span: 2 }, { text: 'Two columns', span: 2 }, 'One'],
              [
                { text: 'Three columns', span: 3 },
                { text: 'Three columns', span: 3 },
              ],
            ],
          }),
        ),
        group(
          'Cell widths (w:tcW) that differ from the grid, autofit layout',
          tbl({
            grid: THIRDS,
            tblPr: { layout: AUTOFIT },
            rows: [1, 2].map((row) =>
              [
                [1440, '1 inch'],
                [2880, '2 inches'],
                [5040, '3.5 inches'],
              ].map(([width, label]) => ({
                text: row === 1 ? `${label} (w:tcW)` : 'Cell',
                tcPr: { width: `<w:tcW w:w="${width}" w:type="dxa"/>` },
              })),
            ),
          }),
          END,
        ),
      ],
    },
    {
      rowId: '6.15',
      slug: 'row-height',
      title: 'Row height test',
      groups: [
        group(
          'Automatic height',
          tbl({
            grid: THIRDS,
            rows: [
              ['One line', 'One line', 'One line'],
              ['Grows to fit', 'Line 1\nLine 2\nLine 3', 'One line'],
            ],
          }),
        ),
        group(
          'At least 0.5 inch (w:hRule atLeast)',
          tbl({
            grid: THIRDS,
            rows: [
              { trPr: height(720, 'atLeast'), cells: ['Short text', 'Stays 0.5 inch', ''] },
              { trPr: height(720, 'atLeast'), cells: ['Four lines', 'Line 1\nLine 2\nLine 3\nLine 4', 'Grows taller'] },
            ],
          }),
        ),
        group(
          'Exactly 0.3 inch (w:hRule exact)',
          tbl({
            grid: THIRDS,
            rows: [
              { trPr: height(432, 'exact'), cells: ['One line fits', '', ''] },
              {
                trPr: height(432, 'exact'),
                cells: ['Three lines', 'Line 1\nLine 2\nLine 3', 'Extra lines are cut off'],
              },
            ],
          }),
        ),
        group(
          'Distributed rows (each at least 0.4 inch)',
          tbl({
            grid: THIRDS,
            rows: [1, 2, 3].map((index) => ({
              trPr: height(576, 'atLeast'),
              cells: [`Row ${index}`, 'Same height', ''],
            })),
          }),
          END,
        ),
      ],
    },
    {
      rowId: '6.16',
      slug: 'cell-margins-spacing',
      title: 'Cell margins and cell spacing test',
      groups: [
        group(
          'Default cell margins (0.075 inch left and right)',
          tbl({
            grid: THIRDS,
            rows: [
              ['Default margins', 'Default margins', 'Default margins'],
              ['A', 'B', 'C'],
            ],
          }),
        ),
        group(
          'Table cell margins of 0.2 inch (w:tblCellMar)',
          tbl({
            grid: THIRDS,
            tblPr: { cellMar: margins('tblCellMar', { top: 288, left: 288, bottom: 288, right: 288 }) },
            rows: [
              ['0.2 inch margins', '0.2 inch margins', '0.2 inch margins'],
              ['A', 'B', 'C'],
            ],
          }),
        ),
        group(
          'One cell with its own margins (w:tcMar)',
          tbl({
            grid: THIRDS,
            rows: [
              [
                'Default margins',
                { text: '0.5 inch left, 0.1 inch top', tcPr: { mar: margins('tcMar', { top: 144, left: 720 }) } },
                'Default margins',
              ],
              ['A', 'B', 'C'],
            ],
          }),
        ),
        group(
          'Spacing between cells (w:tblCellSpacing)',
          tbl({
            grid: THIRDS,
            tblPr: { spacing: '<w:tblCellSpacing w:w="72" w:type="dxa"/>' },
            rows: [
              ['Spaced cells', 'Spaced cells', 'Spaced cells'],
              ['Shaded A', 'Shaded B', 'Shaded C'].map((text) => ({ text, tcPr: { shd: fill('D9E2F3') } })),
            ],
          }),
          END,
        ),
      ],
    },
    {
      rowId: '6.17',
      slug: 'table-alignment-indent',
      title: 'Table alignment and indent test',
      groups: [
        group('Left (default)', tbl({ grid: [1440, 1440, 1440], rows: [['Left', 'aligned', 'table']] })),
        group(
          'Centered (w:jc center)',
          tbl({ grid: [1440, 1440, 1440], tblPr: { jc: '<w:jc w:val="center"/>' }, rows: [['Centered', 'table', '']] }),
        ),
        group(
          'Right (w:jc right)',
          tbl({
            grid: [1440, 1440, 1440],
            tblPr: { jc: '<w:jc w:val="right"/>' },
            rows: [['Right', 'aligned', 'table']],
          }),
        ),
        group(
          'Indented 1 inch (w:tblInd)',
          tbl({
            grid: [1440, 1440, 1440],
            tblPr: { ind: '<w:tblInd w:w="1440" w:type="dxa"/>' },
            rows: [['Indented', '1 inch', '']],
          }),
        ),
        group(
          'Negative indent of 0.5 inch',
          tbl({
            grid: [1440, 1440, 1440],
            tblPr: { ind: '<w:tblInd w:w="-720" w:type="dxa"/>' },
            rows: [['Into the', 'left margin', '']],
          }),
          END,
        ),
      ],
    },
    {
      rowId: '6.18',
      slug: 'inline-table',
      title: 'Inline table test',
      groups: [
        group(
          'Table between paragraphs',
          plain(['This paragraph comes before the table.']),
          tbl({
            grid: THIRDS,
            tblPr: { width: AUTO_WIDTH, layout: '' },
            rows: [
              ['Product', 'Format', 'Status'],
              ['SuperDoc', 'DOCX', 'Editable'],
            ],
          }),
          plain(['This paragraph comes after the table.']),
        ),
        group(
          'Formatted text in cells',
          tbl({
            grid: THIRDS,
            tblPr: { width: AUTO_WIDTH, layout: '' },
            rows: [
              [
                bold('Bold header'),
                { runs: [run(BOLD, 'Centered header')], jc: 'center' },
                { runs: [run(BOLD, 'Right header')], jc: 'right' },
              ],
              [
                'First paragraph\nSecond paragraph',
                { runs: [run(ITALIC, 'Italic, centered')], jc: 'center' },
                right('1,234.56'),
              ],
            ],
          }),
          END,
        ),
      ],
    },
    {
      rowId: '6.19',
      slug: 'floating-table',
      title: 'Floating table test',
      groups: [
        group(
          'Floating at the right margin, text wrapping on the left',
          tbl({
            grid: [1800, 1800],
            tblPr: { tblpPr: floatAt('w:tblpXSpec="right" w:tblpY="1"') },
            rows: FLOAT_ROWS,
          }),
          plain([WRAP_TEXT]),
        ),
        group(
          'Floating at the left margin, offset down 0.25 inch',
          tbl({
            grid: [1800, 1800],
            tblPr: { tblpPr: floatAt('w:tblpXSpec="left" w:tblpY="360"') },
            rows: FLOAT_ROWS,
          }),
          plain([OFFSET_TEXT]),
        ),
        group(
          'Second floating table that may not overlap (w:tblOverlap never)',
          tbl({
            grid: [1800, 1800],
            tblPr: { tblpPr: floatAt('w:tblpXSpec="right" w:tblpY="1"') },
            rows: [
              [head('First'), head('table')],
              ['Cell 1', 'Cell 2'],
            ],
          }),
          plain(['Anchor paragraph of the first floating table.']),
          tbl({
            grid: [1800, 1800],
            tblPr: { tblpPr: floatAt('w:tblpXSpec="right" w:tblpY="1"'), overlap: '<w:tblOverlap w:val="never"/>' },
            rows: [
              [head('Second'), head('table')],
              ['Cell 1', 'Cell 2'],
            ],
          }),
          plain(['Anchor paragraph of the second floating table, which is placed at the same spot as the first.']),
        ),
      ],
    },
    {
      rowId: '6.20',
      slug: 'row-break-across-pages',
      title: 'Allow row to break across pages test',
      pages: 3,
      groups: [
        group(
          'Row that cannot break across pages (w:cantSplit)',
          tbl({
            grid: [2880, 6480],
            rows: [
              { trPr: height(7200, 'exact'), cells: ['Row 1', 'This row is exactly 5 inches tall.'] },
              { trPr: '<w:cantSplit/>', cells: ['Row 2 cannot break', TWENTY_LINES] },
            ],
          }),
        ),
        group(
          'Row that can break across pages (default)',
          tbl({
            grid: [2880, 6480],
            rows: [
              ['Row 1', 'One line'],
              ['Row 2 can break', TWENTY_LINES],
            ],
          }),
          END,
        ),
      ],
    },
    {
      rowId: '6.21',
      slug: 'rows-different-lengths',
      title: 'Rows of different lengths test',
      groups: [
        group(
          'Rows that start later (w:gridBefore)',
          tbl({
            grid: QUARTERS,
            rows: [['A1', 'B1', 'C1', 'D1'], ragged(1, 0, ['B2', 'C2', 'D2']), ragged(2, 0, ['C3', 'D3'])],
          }),
        ),
        group(
          'Rows that end early (w:gridAfter)',
          tbl({
            grid: QUARTERS,
            rows: [['A1', 'B1', 'C1', 'D1'], ragged(0, 1, ['A2', 'B2', 'C2']), ragged(0, 2, ['A3', 'B3'])],
          }),
        ),
        group(
          'A row that starts later and ends early',
          tbl({
            grid: QUARTERS,
            rows: [['A1', 'B1', 'C1', 'D1'], ragged(1, 1, ['B2', 'C2']), ['A3', 'B3', 'C3', 'D3']],
          }),
          END,
        ),
      ],
    },
    {
      rowId: '6.22',
      slug: 'table-style-conditional-formats',
      title: 'Table styles with conditional formats test',
      styles: TABLE_STYLES,
      groups: [
        group(
          'Header row and first column, with w:cnfStyle',
          tbl({
            grid: QUARTERS,
            tblPr: {
              style: '<w:tblStyle w:val="SuperDocTable"/>',
              borders: '',
              look: look({ firstRow: 1, firstColumn: 1 }),
            },
            rows: REGION_ROWS.map(([first, ...rest], index) =>
              index === 0
                ? { trPr: CNF_FIRST_ROW, cells: [first, ...rest] }
                : [{ text: first, tcPr: { cnf: CNF_FIRST_COLUMN } }, ...rest],
            ),
          }),
        ),
        group(
          'Header row, total row and last column',
          styledTable('SuperDocTable', look({ firstRow: 1, lastRow: 1, lastColumn: 1 }), REGION_ROWS),
        ),
        group('The same style with every option off', styledTable('SuperDocTable', look({}), REGION_ROWS)),
        group(
          'Direct cell shading over the header row style',
          styledTable('SuperDocTable', look({ firstRow: 1 }), [
            ['Region', { text: 'Q1', tcPr: { shd: fill('F28C28') } }, 'Q2', 'Total'],
            ['North', right('10'), right('20'), right('30')],
          ]),
          END,
        ),
      ],
    },
    {
      rowId: '6.23',
      slug: 'banded-rows-columns',
      title: 'Banded rows and columns test',
      styles: TABLE_STYLES,
      groups: [
        group('Banded rows', styledTable('SuperDocTable', look({ firstRow: 1, noHBand: 0 }), monthRows(4))),
        group('Banded columns', styledTable('SuperDocTable', look({ firstRow: 1, noVBand: 0 }), monthRows(4))),
        group(
          'Banded rows and columns together',
          styledTable('SuperDocTable', look({ firstRow: 1, noHBand: 0, noVBand: 0 }), monthRows(4)),
        ),
        group(
          'Bands of two rows (w:tblStyleRowBandSize 2)',
          styledTable('SuperDocTableBands2', look({ firstRow: 1, noHBand: 0 }), monthRows(5)),
          END,
        ),
      ],
    },
    {
      rowId: '6.24',
      slug: 'table-borders',
      title: 'Table borders test',
      groups: [
        group(
          'Outside borders only',
          tbl({
            grid: THIRDS,
            tblPr: { borders: borders('tblBorders', box(line('single', 12))) },
            rows: [
              ['A1', 'B1', 'C1'],
              ['A2', 'B2', 'C2'],
            ],
          }),
        ),
        group(
          'Inside borders only',
          tbl({
            grid: THIRDS,
            tblPr: {
              borders: borders('tblBorders', {
                insideH: line('dashed', 8, '1355FF'),
                insideV: line('dashed', 8, '1355FF'),
              }),
            },
            rows: [
              ['A1', 'B1', 'C1'],
              ['A2', 'B2', 'C2'],
            ],
          }),
        ),
        group(
          'A different style on each edge',
          tbl({
            grid: THIRDS,
            tblPr: {
              borders: borders('tblBorders', {
                top: line('single', 24, 'C00000'),
                left: line('dotted', 8),
                bottom: line('double', 6),
                right: line('dashed', 12, '1355FF'),
                insideH: line('single', 4, 'A6A6A6'),
                insideV: line('single', 4, 'A6A6A6'),
              }),
            },
            rows: [
              ['Thick red top', 'Dotted left', 'Dashed blue right'],
              ['Double bottom', 'Gray inside', 'Gray inside'],
            ],
          }),
        ),
        group(
          'Cell borders over table borders (w:tcBorders)',
          tbl({
            grid: THIRDS,
            rows: [
              [
                'A1',
                {
                  text: 'Blue box on this cell',
                  tcPr: { borders: borders('tcBorders', box(line('single', 18, '1355FF'))) },
                },
                'C1',
              ],
              [
                {
                  text: 'Thick red right border',
                  tcPr: { borders: borders('tcBorders', { right: line('single', 24, 'C00000') }) },
                },
                {
                  text: 'Thin green left border',
                  tcPr: { borders: borders('tcBorders', { left: line('single', 4, '00A651') }) },
                },
                'C2',
              ],
            ],
          }),
        ),
        group(
          'Diagonal borders (w:tl2br and w:tr2bl)',
          tbl({
            grid: THIRDS,
            rows: [
              {
                trPr: height(720, 'atLeast'),
                cells: [
                  {
                    text: 'Top left to bottom right',
                    tcPr: { borders: borders('tcBorders', { tl2br: line('single', 8, 'C00000') }) },
                  },
                  {
                    text: 'Top right to bottom left',
                    tcPr: { borders: borders('tcBorders', { tr2bl: line('single', 8, 'C00000') }) },
                  },
                  {
                    text: 'Both diagonals',
                    tcPr: {
                      borders: borders('tcBorders', {
                        tl2br: line('single', 8, '1355FF'),
                        tr2bl: line('single', 8, '1355FF'),
                      }),
                    },
                  },
                ],
              },
            ],
          }),
          END,
        ),
      ],
    },
    {
      rowId: '6.25',
      slug: 'cell-shading',
      title: 'Cell shading test',
      groups: [
        group(
          'Solid cell fills',
          tbl({
            grid: QUARTERS,
            rows: [
              [
                { text: 'Light yellow', tcPr: { shd: fill('FFF2CC') } },
                { text: 'Light blue', tcPr: { shd: fill('D9E2F3') } },
                { text: 'Light green', tcPr: { shd: fill('E2EFDA') } },
                { runs: [run('<w:color w:val="FFFFFF"/>', 'Blue, white text')], tcPr: { shd: fill('1355FF') } },
              ],
            ],
          }),
        ),
        group(
          'Pattern fills',
          tbl({
            grid: QUARTERS,
            rows: [
              [
                { text: '25% blue', tcPr: { shd: pattern('pct25', '1355FF') } },
                { text: '50% gray', tcPr: { shd: pattern('pct50', 'A6A6A6') } },
                { text: 'Red diagonal stripe', tcPr: { shd: pattern('diagStripe', 'C00000') } },
                { text: 'Green cross', tcPr: { shd: pattern('horzCross', '00A651') } },
              ],
            ],
          }),
        ),
        group(
          'Theme fills',
          tbl({
            grid: QUARTERS,
            rows: [
              [
                ['C1E5F5', 'accent1', 'w:themeFillTint="33"', 'Accent 1, lighter 80%'],
                ['FBE2D5', 'accent2', 'w:themeFillTint="33"', 'Accent 2, lighter 80%'],
                ['DAF2D0', 'accent6', 'w:themeFillTint="33"', 'Accent 6, lighter 80%'],
                ['104861', 'accent1', 'w:themeFillShade="BF"', 'Accent 1, darker 25%'],
              ].map(([color, theme, modifier, text]) => ({
                text,
                tcPr: {
                  shd: `<w:shd w:val="clear" w:color="auto" w:fill="${color}" w:themeFill="${theme}" ${modifier}/>`,
                },
              })),
            ],
          }),
        ),
        group(
          'Automatic text color on dark and light fills',
          tbl({
            grid: QUARTERS,
            rows: [
              [
                ['000000', 'Auto on black'],
                ['1F3864', 'Auto on navy'],
                ['C00000', 'Auto on dark red'],
                ['D9E2F3', 'Auto on light blue'],
              ].map(([color, text]) => ({ text, tcPr: { shd: fill(color) } })),
            ],
          }),
        ),
        group(
          'Cell and paragraph shading',
          tbl({
            grid: QUARTERS,
            rows: [
              [
                'No fill',
                { text: 'Cell fill', tcPr: { shd: fill('D9E2F3') } },
                { text: 'Paragraph fill', pPr: `${fill('E2EFDA')}${CELL_SPACING}` },
                'No fill',
              ],
            ],
          }),
          END,
        ),
      ],
    },
    {
      rowId: '6.26',
      slug: 'cell-vertical-alignment',
      title: 'Cell vertical alignment test',
      groups: [
        group(
          'Top, center and bottom in a 1-inch row',
          tbl({
            grid: QUARTERS,
            rows: [
              {
                trPr: height(1440, 'atLeast'),
                cells: [
                  { text: 'Top', tcPr: { vAlign: vAlign('top') } },
                  { text: 'Center', tcPr: { vAlign: vAlign('center') } },
                  { text: 'Bottom', tcPr: { vAlign: vAlign('bottom') } },
                  { text: 'Center, centered across', jc: 'center', tcPr: { vAlign: vAlign('center') } },
                ],
              },
            ],
          }),
        ),
        group(
          'Beside a taller cell',
          tbl({
            grid: QUARTERS,
            rows: [
              [
                'Line 1\nLine 2\nLine 3\nLine 4',
                { text: 'Top', tcPr: { vAlign: vAlign('top') } },
                { text: 'Center', tcPr: { vAlign: vAlign('center') } },
                { text: 'Bottom', tcPr: { vAlign: vAlign('bottom') } },
              ],
            ],
          }),
        ),
        group(
          'Vertically merged cells',
          tbl({
            grid: QUARTERS,
            rows: [
              [
                { text: 'Merged, centered', tcPr: { vMerge: V_RESTART, vAlign: vAlign('center') } },
                'Row 1',
                'Row 1',
                { text: 'Merged, bottom', tcPr: { vMerge: V_RESTART, vAlign: vAlign('bottom') } },
              ],
              [{ tcPr: { vMerge: V_CONTINUE } }, 'Row 2', 'Row 2', { tcPr: { vMerge: V_CONTINUE } }],
              [{ tcPr: { vMerge: V_CONTINUE } }, 'Row 3', 'Row 3', { tcPr: { vMerge: V_CONTINUE } }],
            ],
          }),
          END,
        ),
      ],
    },
    {
      rowId: '6.27',
      slug: 'vertical-cell-text',
      title: 'Vertical cell text test',
      groups: [
        group(
          'Rotated text (btLr and tbRl)',
          tbl({
            grid: QUARTERS,
            rows: [
              {
                trPr: height(2160, 'exact'),
                cells: [
                  'Horizontal (lrTb)',
                  { text: 'Rotated up (btLr)', tcPr: { textDirection: direction('btLr') } },
                  { text: 'Rotated down (tbRl)', tcPr: { textDirection: direction('tbRl') } },
                  {
                    text: 'btLr, centered',
                    jc: 'center',
                    tcPr: { textDirection: direction('btLr'), vAlign: vAlign('center') },
                  },
                ],
              },
            ],
          }),
        ),
        group(
          'East Asian vertical text (tbRlV, lrTbV, tbLrV)',
          tbl({
            grid: QUARTERS,
            rows: [
              {
                trPr: height(2160, 'exact'),
                cells: [
                  `${JAPANESE_VERTICAL} lrTb`,
                  { text: `${JAPANESE_VERTICAL} tbRlV`, tcPr: { textDirection: direction('tbRlV') } },
                  { text: `${JAPANESE_VERTICAL} lrTbV`, tcPr: { textDirection: direction('lrTbV') } },
                  { text: `${JAPANESE_VERTICAL} tbLrV`, tcPr: { textDirection: direction('tbLrV') } },
                ],
              },
            ],
          }),
        ),
        group(
          'Rotated text that wraps',
          tbl({
            grid: QUARTERS,
            rows: [
              {
                trPr: height(1440, 'exact'),
                cells: [
                  {
                    text: 'This rotated text is long enough to wrap onto several lines.',
                    tcPr: { textDirection: direction('btLr') },
                  },
                  {
                    text: 'This rotated text is long enough to wrap onto several lines.',
                    tcPr: { textDirection: direction('tbRl') },
                  },
                  'Horizontal text for comparison',
                  '',
                ],
              },
            ],
          }),
          END,
        ),
      ],
    },
  ],
  rowsWithoutDocuments: {
    '6.01':
      'Inserting and deleting rows and columns are editing commands. A file stores only the resulting table, which the inline table test (6.18) shows.',
    '6.02':
      'Moving rows and columns is an editing command. A file stores only the resulting order of rows and cells, so there is nothing to compare.',
  },
};
