import type { FlowBlock, Layout, Measure } from '@superdoc/contracts';

export const simpleBlock: FlowBlock = {
  kind: 'paragraph',
  id: '0-paragraph',
  runs: [
    { text: 'Hello ', fontFamily: 'Arial', fontSize: 16, pmStart: 1, pmEnd: 7 },
    { text: 'world', fontFamily: 'Arial', fontSize: 16, pmStart: 7, pmEnd: 12 },
  ],
};

export const simpleMeasure: Measure = {
  kind: 'paragraph',
  lines: [
    {
      fromRun: 0,
      fromChar: 0,
      toRun: 1,
      toChar: 5,
      width: 120,
      ascent: 12,
      descent: 4,
      lineHeight: 20,
    },
  ],
  totalHeight: 20,
};

export const simpleLayout: Layout = {
  pageSize: { w: 400, h: 500 },
  pages: [
    {
      number: 1,
      fragments: [
        {
          kind: 'para',
          blockId: '0-paragraph',
          fromLine: 0,
          toLine: 1,
          x: 30,
          y: 40,
          width: 300,
          pmStart: 1,
          pmEnd: 12,
        },
      ],
    },
  ],
};

export const columnsLayout: Layout = {
  pageSize: { w: 600, h: 800 },
  columns: { count: 2, gap: 20 },
  pages: [
    {
      number: 1,
      fragments: [
        {
          kind: 'para',
          blockId: '0-paragraph',
          fromLine: 0,
          toLine: 1,
          x: 40,
          y: 40,
          width: 200,
          pmStart: 1,
          pmEnd: 12,
        },
        {
          kind: 'para',
          blockId: '0-paragraph',
          fromLine: 0,
          toLine: 1,
          x: 300,
          y: 40,
          width: 200,
          pmStart: 1,
          pmEnd: 12,
        },
      ],
    },
  ],
};

export const multiLineBlock: FlowBlock = {
  kind: 'paragraph',
  id: 'multi-block',
  runs: [
    { text: 'Line one ', fontFamily: 'Arial', fontSize: 16, pmStart: 1, pmEnd: 10 },
    { text: 'line two text', fontFamily: 'Arial', fontSize: 16, pmStart: 10, pmEnd: 23 },
  ],
};

export const multiLineMeasure: Measure = {
  kind: 'paragraph',
  lines: [
    {
      fromRun: 0,
      fromChar: 0,
      toRun: 0,
      toChar: 9,
      width: 200,
      ascent: 12,
      descent: 4,
      lineHeight: 20,
    },
    {
      fromRun: 1,
      fromChar: 0,
      toRun: 1,
      toChar: 13,
      width: 220,
      ascent: 12,
      descent: 4,
      lineHeight: 20,
    },
  ],
  totalHeight: 40,
};

export const multiLineLayout: Layout = {
  pageSize: { w: 400, h: 500 },
  pages: [
    {
      number: 1,
      fragments: [
        {
          kind: 'para',
          blockId: 'multi-block',
          fromLine: 0,
          toLine: 2,
          x: 30,
          y: 40,
          width: 300,
          pmStart: 1,
          pmEnd: 23,
        },
      ],
    },
  ],
};

export const blocks = [simpleBlock];
export const measures = [simpleMeasure];
export const multiBlocks = [multiLineBlock];
export const multiMeasures = [multiLineMeasure];

export const drawingBlock: FlowBlock = {
  kind: 'drawing',
  id: 'drawing-0',
  drawingKind: 'vectorShape',
  geometry: { width: 60, height: 40, rotation: 0, flipH: false, flipV: false },
  padding: undefined,
  margin: undefined,
  anchor: undefined,
  wrap: undefined,
  attrs: { pmStart: 20, pmEnd: 21 },
};

export const drawingMeasure: Measure = {
  kind: 'drawing',
  drawingKind: 'vectorShape',
  width: 60,
  height: 40,
  scale: 1,
  naturalWidth: 60,
  naturalHeight: 40,
  geometry: { width: 60, height: 40, rotation: 0, flipH: false, flipV: false },
};

export const drawingLayout: Layout = {
  pageSize: { w: 400, h: 500 },
  pages: [
    {
      number: 1,
      fragments: [
        {
          kind: 'drawing',
          blockId: 'drawing-0',
          drawingKind: 'vectorShape',
          x: 50,
          y: 80,
          width: 60,
          height: 40,
          geometry: { width: 60, height: 40, rotation: 0, flipH: false, flipV: false },
          scale: 1,
          pmStart: 20,
          pmEnd: 21,
        },
      ],
    },
  ],
};

export const TABLE_CELL_LINE_HEIGHT = 18;

const tableParagraph = {
  kind: 'paragraph',
  id: 'table-cell-para',
  runs: [{ text: 'Table text', fontFamily: 'Arial', fontSize: 14, pmStart: 1, pmEnd: 11 }],
} as const;

const tableParagraphLine = {
  fromRun: 0,
  fromChar: 0,
  toRun: 0,
  toChar: 10,
  width: 80,
  ascent: 10,
  descent: 4,
  lineHeight: TABLE_CELL_LINE_HEIGHT,
} as const;

export const tableBlock: FlowBlock = {
  kind: 'table',
  id: 'table-0',
  rows: [
    {
      id: 'row-0',
      cells: [
        {
          id: 'cell-0',
          blocks: [tableParagraph],
          attrs: { padding: { top: 2, bottom: 2, left: 4, right: 4 } },
        },
      ],
    },
  ],
};

export const tableMeasure: Measure = {
  kind: 'table',
  rows: [
    {
      height: 24,
      cells: [
        {
          width: 120,
          height: 24,
          gridColumnStart: 0,
          blocks: [
            {
              kind: 'paragraph',
              lines: [tableParagraphLine],
              totalHeight: TABLE_CELL_LINE_HEIGHT,
            },
          ],
        },
      ],
    },
  ],
  columnWidths: [120],
  totalWidth: 120,
  totalHeight: 24,
};

const tablePageFragment = {
  kind: 'table' as const,
  blockId: 'table-0',
  fromRow: 0,
  toRow: 1,
  x: 30,
  y: 60,
  width: 120,
  height: 24,
};

export const tableLayout: Layout = {
  pageSize: { w: 400, h: 500 },
  pages: [
    {
      number: 1,
      fragments: [tablePageFragment],
    },
  ],
};

const tableEmptyParaLineP1 = {
  fromRun: 0,
  fromChar: 0,
  toRun: 0,
  toChar: 10,
  width: 80,
  ascent: 10,
  descent: 4,
  lineHeight: TABLE_CELL_LINE_HEIGHT,
} as const;
const tableEmptyParaLineEmpty = {
  fromRun: 0,
  fromChar: 0,
  toRun: 0,
  toChar: 0,
  width: 0,
  ascent: 10,
  descent: 4,
  lineHeight: TABLE_CELL_LINE_HEIGHT,
} as const;
const tableEmptyParaLineP3 = {
  fromRun: 0,
  fromChar: 0,
  toRun: 0,
  toChar: 9,
  width: 70,
  ascent: 10,
  descent: 4,
  lineHeight: TABLE_CELL_LINE_HEIGHT,
} as const;

export const tableEmptyParaBlock: FlowBlock = {
  kind: 'table',
  id: 'table-empty-para',
  rows: [
    {
      id: 'row-0',
      cells: [
        {
          id: 'cell-0',
          attrs: { padding: { top: 2, bottom: 2, left: 4, right: 4 } },
          blocks: [
            {
              kind: 'paragraph',
              id: 'p1',
              runs: [{ text: 'Table text', fontFamily: 'Arial', fontSize: 14, pmStart: 2, pmEnd: 12 }],
            },
            {
              kind: 'paragraph',
              id: 'p-empty',
              runs: [{ text: '', fontFamily: 'Arial', fontSize: 14, pmStart: 14, pmEnd: 14 }],
            },
            {
              kind: 'paragraph',
              id: 'p3',
              runs: [{ text: 'More text', fontFamily: 'Arial', fontSize: 14, pmStart: 16, pmEnd: 26 }],
            },
          ],
        },
      ],
    },
  ],
};

export const tableEmptyParaMeasure: Measure = {
  kind: 'table',
  rows: [
    {
      height: TABLE_CELL_LINE_HEIGHT * 3 + 4,
      cells: [
        {
          width: 120,
          height: TABLE_CELL_LINE_HEIGHT * 3 + 4,
          gridColumnStart: 0,
          blocks: [
            { kind: 'paragraph', lines: [tableEmptyParaLineP1], totalHeight: TABLE_CELL_LINE_HEIGHT },
            { kind: 'paragraph', lines: [tableEmptyParaLineEmpty], totalHeight: TABLE_CELL_LINE_HEIGHT },
            { kind: 'paragraph', lines: [tableEmptyParaLineP3], totalHeight: TABLE_CELL_LINE_HEIGHT },
          ],
        },
      ],
    },
  ],
  columnWidths: [120],
  totalWidth: 120,
  totalHeight: TABLE_CELL_LINE_HEIGHT * 3 + 4,
};

export const tableEmptyParaLayout: Layout = {
  pageSize: { w: 400, h: 500 },
  pages: [
    {
      number: 1,
      fragments: [
        {
          kind: 'table' as const,
          blockId: 'table-empty-para',
          fromRow: 0,
          toRow: 1,
          x: 30,
          y: 60,
          width: 120,
          height: TABLE_CELL_LINE_HEIGHT * 3 + 4,
        },
      ],
    },
  ],
};

export const bodyEmptyParaBlocks: FlowBlock[] = [
  {
    kind: 'paragraph',
    id: 'body-p1',
    runs: [{ text: 'First line', fontFamily: 'Arial', fontSize: 16, pmStart: 1, pmEnd: 11 }],
  },
  {
    kind: 'paragraph',
    id: 'body-empty',
    runs: [{ text: '', fontFamily: 'Arial', fontSize: 16, pmStart: 13, pmEnd: 13 }],
  },
  {
    kind: 'paragraph',
    id: 'body-p3',
    runs: [{ text: 'Third line', fontFamily: 'Arial', fontSize: 16, pmStart: 15, pmEnd: 25 }],
  },
];

export const bodyEmptyParaMeasures: Measure[] = [
  {
    kind: 'paragraph',
    lines: [{ fromRun: 0, fromChar: 0, toRun: 0, toChar: 10, width: 80, ascent: 12, descent: 4, lineHeight: 20 }],
    totalHeight: 20,
  },
  {
    kind: 'paragraph',
    lines: [{ fromRun: 0, fromChar: 0, toRun: 0, toChar: 0, width: 0, ascent: 12, descent: 4, lineHeight: 20 }],
    totalHeight: 20,
  },
  {
    kind: 'paragraph',
    lines: [{ fromRun: 0, fromChar: 0, toRun: 0, toChar: 10, width: 80, ascent: 12, descent: 4, lineHeight: 20 }],
    totalHeight: 20,
  },
];

export const bodyEmptyParaLayout: Layout = {
  pageSize: { w: 400, h: 500 },
  pages: [
    {
      number: 1,
      fragments: [
        { kind: 'para', blockId: 'body-p1', fromLine: 0, toLine: 1, x: 30, y: 40, width: 300, pmStart: 1, pmEnd: 11 },
        {
          kind: 'para',
          blockId: 'body-empty',
          fromLine: 0,
          toLine: 1,
          x: 30,
          y: 60,
          width: 300,
          pmStart: 13,
          pmEnd: 13,
        },
        { kind: 'para', blockId: 'body-p3', fromLine: 0, toLine: 1, x: 30, y: 80, width: 300, pmStart: 15, pmEnd: 25 },
      ],
    },
  ],
};

export const TABLE_SPACING_BEFORE = 12;
export const TABLE_SPACING_FRAGMENT_Y = 50;

export const tableSpacingBeforeBlock: FlowBlock = {
  ...tableBlock,
  id: 'table-spacing-before',
  rows: [
    {
      ...tableBlock.rows[0],
      cells: [
        {
          ...tableBlock.rows[0].cells[0],
          attrs: { padding: { top: 0, bottom: 0, left: 4, right: 4 } },
          blocks: [
            {
              ...tableParagraph,
              id: 'p1',
              runs: [{ ...tableParagraph.runs[0], text: 'Cell text', pmEnd: 9 }],
              attrs: { spacing: { before: TABLE_SPACING_BEFORE } },
            },
          ],
        },
      ],
    },
  ],
};

export const tableSpacingBeforeMeasure: Measure = {
  kind: 'table',
  rows: [
    {
      height: TABLE_SPACING_BEFORE + TABLE_CELL_LINE_HEIGHT,
      cells: [
        {
          width: 100,
          height: TABLE_SPACING_BEFORE + TABLE_CELL_LINE_HEIGHT,
          gridColumnStart: 0,
          blocks: [
            {
              kind: 'paragraph',
              lines: [{ ...tableParagraphLine, toChar: 8, width: 60, ascent: 12 }],
              totalHeight: TABLE_CELL_LINE_HEIGHT,
            },
          ],
        },
      ],
    },
  ],
  columnWidths: [100],
  totalWidth: 100,
  totalHeight: TABLE_SPACING_BEFORE + TABLE_CELL_LINE_HEIGHT,
};

export const tableSpacingBeforeLayout: Layout = {
  ...tableLayout,
  pages: [
    {
      ...tableLayout.pages[0],
      fragments: [
        {
          ...tablePageFragment,
          blockId: 'table-spacing-before',
          x: 20,
          y: TABLE_SPACING_FRAGMENT_Y,
          width: 100,
          height: TABLE_SPACING_BEFORE + TABLE_CELL_LINE_HEIGHT,
        },
      ],
    },
  ],
};

export const TABLE_ABSORBED_PADDING_TOP = 10;
export const TABLE_ABSORBED_SPACING = 10;
export const TABLE_ABSORBED_FRAGMENT_Y = 50;

export const tableSpacingAbsorbedBlock: FlowBlock = {
  ...tableBlock,
  id: 'table-spacing-absorbed',
  rows: [
    {
      ...tableBlock.rows[0],
      cells: [
        {
          ...tableBlock.rows[0].cells[0],
          attrs: { padding: { top: TABLE_ABSORBED_PADDING_TOP, bottom: 0, left: 4, right: 4 } },
          blocks: [
            {
              ...tableParagraph,
              id: 'p1',
              runs: [{ ...tableParagraph.runs[0], text: 'Cell', pmEnd: 5 }],
              attrs: { spacing: { before: TABLE_ABSORBED_SPACING } },
            },
          ],
        },
      ],
    },
  ],
};

export const tableSpacingAbsorbedMeasure: Measure = {
  kind: 'table',
  rows: [
    {
      height: TABLE_ABSORBED_PADDING_TOP + TABLE_CELL_LINE_HEIGHT,
      cells: [
        {
          width: 100,
          height: TABLE_ABSORBED_PADDING_TOP + TABLE_CELL_LINE_HEIGHT,
          gridColumnStart: 0,
          blocks: [
            {
              kind: 'paragraph',
              lines: [{ ...tableParagraphLine, toChar: 4, width: 40, ascent: 12 }],
              totalHeight: TABLE_CELL_LINE_HEIGHT,
            },
          ],
        },
      ],
    },
  ],
  columnWidths: [100],
  totalWidth: 100,
  totalHeight: TABLE_ABSORBED_PADDING_TOP + TABLE_CELL_LINE_HEIGHT,
};

export const tableSpacingAbsorbedLayout: Layout = {
  ...tableLayout,
  pages: [
    {
      ...tableLayout.pages[0],
      fragments: [
        {
          ...tablePageFragment,
          blockId: 'table-spacing-absorbed',
          x: 20,
          y: TABLE_ABSORBED_FRAGMENT_Y,
          width: 100,
          height: TABLE_ABSORBED_PADDING_TOP + TABLE_CELL_LINE_HEIGHT,
        },
      ],
    },
  ],
};

export const TABLE_PARTIAL_SPACING = 12;
export const TABLE_PARTIAL_FRAGMENT_Y = 40;

export const tableSpacingPartialBlock: FlowBlock = {
  ...tableBlock,
  id: 'table-partial',
  rows: [
    {
      ...tableBlock.rows[0],
      cells: [
        {
          ...tableBlock.rows[0].cells[0],
          attrs: { padding: { top: 0, bottom: 0, left: 4, right: 4 } },
          blocks: [
            {
              kind: 'paragraph',
              id: 'p1',
              runs: [
                { ...tableParagraph.runs[0], text: 'First ', pmEnd: 7 },
                { text: 'second line', fontFamily: 'Arial', fontSize: 14, pmStart: 7, pmEnd: 19 },
              ],
              attrs: { spacing: { before: TABLE_PARTIAL_SPACING } },
            },
          ],
        },
      ],
    },
  ],
};

export const tableSpacingPartialMeasure: Measure = {
  kind: 'table',
  rows: [
    {
      height: TABLE_PARTIAL_SPACING + TABLE_CELL_LINE_HEIGHT * 2,
      cells: [
        {
          width: 100,
          height: TABLE_PARTIAL_SPACING + TABLE_CELL_LINE_HEIGHT * 2,
          gridColumnStart: 0,
          blocks: [
            {
              kind: 'paragraph',
              lines: [
                { ...tableParagraphLine, toChar: 6, width: 50, ascent: 12 },
                {
                  fromRun: 1,
                  fromChar: 0,
                  toRun: 1,
                  toChar: 11,
                  width: 70,
                  ascent: 12,
                  descent: 4,
                  lineHeight: TABLE_CELL_LINE_HEIGHT,
                },
              ],
              totalHeight: TABLE_CELL_LINE_HEIGHT * 2,
            },
          ],
        },
      ],
    },
  ],
  columnWidths: [100],
  totalWidth: 100,
  totalHeight: TABLE_PARTIAL_SPACING + TABLE_CELL_LINE_HEIGHT * 2,
};

export const tableSpacingPartialLayout: Layout = {
  ...tableLayout,
  pages: [
    {
      ...tableLayout.pages[0],
      fragments: [
        {
          ...tablePageFragment,
          blockId: 'table-partial',
          x: 20,
          y: TABLE_PARTIAL_FRAGMENT_Y,
          width: 100,
          height: TABLE_CELL_LINE_HEIGHT,
          partialRow: {
            rowIndex: 0,
            fromLineByCell: [1],
            toLineByCell: [2],
            isFirstPart: false,
            isLastPart: true,
            partialHeight: TABLE_CELL_LINE_HEIGHT,
          },
        },
      ],
    },
  ],
};

export const TABLE_SPACING_AFTER = 15;
export const TABLE_SPACING_AFTER_PADDING_BOTTOM = 10;
const TABLE_SPACING_AFTER_FRAGMENT_Y = 50;
const SPACING_AFTER_EFFECTIVE = TABLE_SPACING_AFTER - TABLE_SPACING_AFTER_PADDING_BOTTOM;

export const tableSpacingAfterBlock: FlowBlock = {
  ...tableBlock,
  id: 'table-spacing-after',
  rows: [
    {
      ...tableBlock.rows[0],
      cells: [
        {
          ...tableBlock.rows[0].cells[0],
          attrs: { padding: { top: 0, bottom: TABLE_SPACING_AFTER_PADDING_BOTTOM, left: 4, right: 4 } },
          blocks: [
            {
              ...tableParagraph,
              id: 'p1',
              runs: [{ ...tableParagraph.runs[0], text: 'First', pmStart: 1, pmEnd: 6 }],
              attrs: { spacing: { after: TABLE_SPACING_AFTER } },
            },
            {
              ...tableParagraph,
              id: 'p2',
              runs: [{ ...tableParagraph.runs[0], text: 'Second', pmStart: 7, pmEnd: 13 }],
            },
          ],
        },
      ],
    },
  ],
};

const spacingAfterTotalHeight =
  TABLE_CELL_LINE_HEIGHT * 2 + SPACING_AFTER_EFFECTIVE + TABLE_SPACING_AFTER_PADDING_BOTTOM;

export const tableSpacingAfterMeasure: Measure = {
  kind: 'table',
  rows: [
    {
      height: spacingAfterTotalHeight,
      cells: [
        {
          width: 100,
          height: spacingAfterTotalHeight,
          gridColumnStart: 0,
          blocks: [
            {
              kind: 'paragraph',
              lines: [{ ...tableParagraphLine, toChar: 5, width: 50, ascent: 12 }],
              totalHeight: TABLE_CELL_LINE_HEIGHT,
            },
            {
              kind: 'paragraph',
              lines: [{ ...tableParagraphLine, fromRun: 0, fromChar: 0, toChar: 6, width: 55, ascent: 12 }],
              totalHeight: TABLE_CELL_LINE_HEIGHT,
            },
          ],
        },
      ],
    },
  ],
  columnWidths: [100],
  totalWidth: 100,
  totalHeight: spacingAfterTotalHeight,
};

export const tableSpacingAfterLayout: Layout = {
  ...tableLayout,
  pages: [
    {
      ...tableLayout.pages[0],
      fragments: [
        {
          ...tablePageFragment,
          blockId: 'table-spacing-after',
          x: 20,
          y: TABLE_SPACING_AFTER_FRAGMENT_Y,
          width: 100,
          height: spacingAfterTotalHeight,
        },
      ],
    },
  ],
};

export const TABLE_INLINE_IMAGE_HEIGHT = 24;
export const TABLE_MIXED_BLOCK_FRAGMENT_Y = 60;

export const tableMixedBlockSelectionBlock: FlowBlock = {
  ...tableBlock,
  id: 'table-mixed-blocks',
  rows: [
    {
      ...tableBlock.rows[0],
      cells: [
        {
          ...tableBlock.rows[0].cells[0],
          attrs: { padding: { top: 0, bottom: 0, left: 4, right: 4 } },
          blocks: [
            {
              ...tableParagraph,
              id: 'mixed-p1',
              runs: [{ ...tableParagraph.runs[0], text: 'Top', pmStart: 1, pmEnd: 4 }],
            },
            {
              kind: 'image',
              id: 'mixed-img',
              src: 'test.png',
              width: 24,
              height: TABLE_INLINE_IMAGE_HEIGHT,
            },
            {
              ...tableParagraph,
              id: 'mixed-p2',
              runs: [{ ...tableParagraph.runs[0], text: 'Bottom', pmStart: 5, pmEnd: 11 }],
            },
          ],
        },
      ],
    },
  ],
};

const tableMixedBlockTotalHeight = TABLE_CELL_LINE_HEIGHT * 2 + TABLE_INLINE_IMAGE_HEIGHT;

export const tableMixedBlockSelectionMeasure: Measure = {
  kind: 'table',
  rows: [
    {
      height: tableMixedBlockTotalHeight,
      cells: [
        {
          width: 100,
          height: tableMixedBlockTotalHeight,
          gridColumnStart: 0,
          blocks: [
            {
              kind: 'paragraph',
              lines: [{ ...tableParagraphLine, toChar: 3, width: 32, ascent: 12 }],
              totalHeight: TABLE_CELL_LINE_HEIGHT,
            },
            {
              kind: 'image',
              width: 24,
              height: TABLE_INLINE_IMAGE_HEIGHT,
            },
            {
              kind: 'paragraph',
              lines: [{ ...tableParagraphLine, toChar: 6, width: 52, ascent: 12 }],
              totalHeight: TABLE_CELL_LINE_HEIGHT,
            },
          ],
        },
      ],
    },
  ],
  columnWidths: [100],
  totalWidth: 100,
  totalHeight: tableMixedBlockTotalHeight,
};

export const tableMixedBlockSelectionLayout: Layout = {
  ...tableLayout,
  pages: [
    {
      ...tableLayout.pages[0],
      fragments: [
        {
          ...tablePageFragment,
          blockId: 'table-mixed-blocks',
          x: 20,
          y: TABLE_MIXED_BLOCK_FRAGMENT_Y,
          width: 100,
          height: tableMixedBlockTotalHeight,
        },
      ],
    },
  ],
};

const rowspanTableParagraph = {
  kind: 'paragraph',
  id: 'rowspan-cell-para',
  runs: [{ text: 'Cell', fontFamily: 'Arial', fontSize: 14, pmStart: 1, pmEnd: 5 }],
} as const;

export const rowspanTableBlock: FlowBlock = {
  kind: 'table',
  id: 'rowspan-table-0',
  rows: [
    {
      id: 'row-0',
      cells: [
        {
          id: 'cell-a',
          blocks: [rowspanTableParagraph],
          attrs: { rowspan: 2, padding: { top: 2, bottom: 2, left: 4, right: 4 } },
        },
        { id: 'cell-b', blocks: [rowspanTableParagraph], attrs: { padding: { top: 2, bottom: 2, left: 4, right: 4 } } },
        { id: 'cell-c', blocks: [rowspanTableParagraph], attrs: { padding: { top: 2, bottom: 2, left: 4, right: 4 } } },
      ],
    },
    {
      id: 'row-1',
      cells: [
        { id: 'cell-d', blocks: [rowspanTableParagraph], attrs: { padding: { top: 2, bottom: 2, left: 4, right: 4 } } },
        { id: 'cell-e', blocks: [rowspanTableParagraph], attrs: { padding: { top: 2, bottom: 2, left: 4, right: 4 } } },
      ],
    },
  ],
};

export const rowspanTableMeasure: Measure = {
  kind: 'table',
  rows: [
    {
      height: 24,
      cells: [
        {
          width: 100,
          height: 48,
          gridColumnStart: 0,
          colSpan: 1,
          rowSpan: 2,
          blocks: [
            {
              kind: 'paragraph',
              lines: [
                { fromRun: 0, fromChar: 0, toRun: 0, toChar: 4, width: 40, ascent: 10, descent: 4, lineHeight: 18 },
              ],
              totalHeight: 18,
            },
          ],
        },
        {
          width: 100,
          height: 24,
          gridColumnStart: 1,
          blocks: [
            {
              kind: 'paragraph',
              lines: [
                { fromRun: 0, fromChar: 0, toRun: 0, toChar: 4, width: 40, ascent: 10, descent: 4, lineHeight: 18 },
              ],
              totalHeight: 18,
            },
          ],
        },
        {
          width: 100,
          height: 24,
          gridColumnStart: 2,
          blocks: [
            {
              kind: 'paragraph',
              lines: [
                { fromRun: 0, fromChar: 0, toRun: 0, toChar: 4, width: 40, ascent: 10, descent: 4, lineHeight: 18 },
              ],
              totalHeight: 18,
            },
          ],
        },
      ],
    },
    {
      height: 24,
      cells: [
        {
          width: 100,
          height: 24,
          gridColumnStart: 1,
          blocks: [
            {
              kind: 'paragraph',
              lines: [
                { fromRun: 0, fromChar: 0, toRun: 0, toChar: 4, width: 40, ascent: 10, descent: 4, lineHeight: 18 },
              ],
              totalHeight: 18,
            },
          ],
        },
        {
          width: 100,
          height: 24,
          gridColumnStart: 2,
          blocks: [
            {
              kind: 'paragraph',
              lines: [
                { fromRun: 0, fromChar: 0, toRun: 0, toChar: 4, width: 40, ascent: 10, descent: 4, lineHeight: 18 },
              ],
              totalHeight: 18,
            },
          ],
        },
      ],
    },
  ],
  columnWidths: [100, 100, 100],
  totalWidth: 300,
  totalHeight: 48,
};

export const rowspanTableLayout: Layout = {
  pageSize: { w: 400, h: 500 },
  pages: [
    {
      number: 1,
      fragments: [
        {
          kind: 'table',
          blockId: 'rowspan-table-0',
          fromRow: 0,
          toRow: 2,
          x: 30,
          y: 60,
          width: 300,
          height: 48,
        },
      ],
    },
  ],
};

export function buildTableFixtures(
  opts: {
    cellWidth?: number;
    cellHeight?: number;
    lineHeight?: number;
    pmStart?: number;
    pmEnd?: number;
    text?: string;
    blockId?: string;
  } = {},
): { block: FlowBlock; measure: Measure } {
  const {
    cellWidth = 200,
    cellHeight = 80,
    lineHeight = 18,
    pmStart = 50,
    pmEnd = 59,
    text = 'Cell text',
    blockId = 'table-block',
  } = opts;

  const block: FlowBlock = {
    kind: 'table',
    id: blockId,
    rows: [
      {
        id: 'row-0',
        cells: [
          {
            id: 'cell-0',
            blocks: [
              {
                kind: 'paragraph' as const,
                id: `${blockId}-para`,
                runs: [{ text, fontFamily: 'Arial', fontSize: 14, pmStart, pmEnd }],
              },
            ],
            attrs: { padding: { top: 2, bottom: 2, left: 4, right: 4 } },
          },
        ],
      },
    ],
  };

  const measure: Measure = {
    kind: 'table',
    rows: [
      {
        height: cellHeight,
        cells: [
          {
            width: cellWidth,
            height: cellHeight,
            gridColumnStart: 0,
            blocks: [
              {
                kind: 'paragraph',
                lines: [
                  {
                    fromRun: 0,
                    fromChar: 0,
                    toRun: 0,
                    toChar: text.length,
                    width: 70,
                    ascent: 10,
                    descent: 4,
                    lineHeight,
                  },
                ],
                totalHeight: lineHeight,
              },
            ],
          },
        ],
      },
    ],
    columnWidths: [cellWidth],
    totalWidth: cellWidth,
    totalHeight: cellHeight,
  };

  return { block, measure };
}

export function buildTableWithListFixtures(
  opts: {
    markerText?: string;
    markerWidth?: number;
    cellWidth?: number;
    pmStart?: number;
    pmEnd?: number;
    text?: string;
    blockId?: string;
  } = {},
): { block: FlowBlock; measure: Measure } {
  const {
    markerText = '1.',
    markerWidth = 18,
    cellWidth = 200,
    pmStart = 50,
    pmEnd = 59,
    text = 'List text',
    blockId = 'table-list-block',
  } = opts;

  const block: FlowBlock = {
    kind: 'table',
    id: blockId,
    rows: [
      {
        id: 'row-0',
        cells: [
          {
            id: 'cell-0',
            blocks: [
              {
                kind: 'paragraph' as const,
                id: `${blockId}-para`,
                runs: [{ text, fontFamily: 'Arial', fontSize: 14, pmStart, pmEnd }],
                attrs: {
                  wordLayout: {
                    marker: {
                      markerText,
                      justification: 'right',
                      suffix: 'tab' as const,
                      run: { fontFamily: 'Arial', fontSize: 14, bold: false, italic: false },
                    },
                    gutter: { widthPx: markerWidth },
                  },
                  indent: { left: 36, hanging: markerWidth },
                },
              },
            ],
            attrs: { padding: { top: 2, bottom: 2, left: 4, right: 4 } },
          },
        ],
      },
    ],
  };

  const measure: Measure = {
    kind: 'table',
    rows: [
      {
        height: 24,
        cells: [
          {
            width: cellWidth,
            height: 24,
            gridColumnStart: 0,
            blocks: [
              {
                kind: 'paragraph',
                lines: [
                  {
                    fromRun: 0,
                    fromChar: 0,
                    toRun: 0,
                    toChar: text.length,
                    width: 70,
                    ascent: 10,
                    descent: 4,
                    lineHeight: 18,
                  },
                ],
                totalHeight: 18,
              },
            ],
          },
        ],
      },
    ],
    columnWidths: [cellWidth],
    totalWidth: cellWidth,
    totalHeight: 24,
  };

  return { block, measure };
}

export function buildTableWithSdtFixtures(
  opts: {
    cellWidth?: number;
    pmStart?: number;
    pmEnd?: number;
    text?: string;
    blockId?: string;
  } = {},
): { block: FlowBlock; measure: Measure } {
  const { cellWidth = 200, pmStart = 50, pmEnd = 59, text = 'SDT text', blockId = 'table-sdt-block' } = opts;

  const block: FlowBlock = {
    kind: 'table',
    id: blockId,
    rows: [
      {
        id: 'row-0',
        cells: [
          {
            id: 'cell-0',
            blocks: [
              {
                kind: 'paragraph' as const,
                id: `${blockId}-para`,
                runs: [
                  {
                    text,
                    fontFamily: 'Arial',
                    fontSize: 14,
                    pmStart,
                    pmEnd,
                    sdt: { id: 'sdt-1', tag: 'field', alias: 'Field' },
                  },
                ],
              },
            ],
            attrs: { padding: { top: 2, bottom: 2, left: 4, right: 4 } },
          },
        ],
      },
    ],
  };

  const measure: Measure = {
    kind: 'table',
    rows: [
      {
        height: 24,
        cells: [
          {
            width: cellWidth,
            height: 24,
            gridColumnStart: 0,
            blocks: [
              {
                kind: 'paragraph',
                lines: [
                  {
                    fromRun: 0,
                    fromChar: 0,
                    toRun: 0,
                    toChar: text.length,
                    width: 60,
                    ascent: 10,
                    descent: 4,
                    lineHeight: 18,
                  },
                ],
                totalHeight: 18,
              },
            ],
          },
        ],
      },
    ],
    columnWidths: [cellWidth],
    totalWidth: cellWidth,
    totalHeight: 24,
  };

  return { block, measure };
}
