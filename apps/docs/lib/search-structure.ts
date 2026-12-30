import {
  defaultStringifier,
  remarkStructure,
  remarkStructureDefaultOptions,
  type StringifyOptions,
  type StructureOptions,
  type StructuredData,
} from 'fumadocs-core/mdx-plugins';

type MdastProcessor = ThisParameterType<typeof remarkStructure>;
type MdastTransformer = ReturnType<typeof remarkStructure>;
type MdastNode = Parameters<NonNullable<StringifyOptions['stringify']>>[0];
type MdastTable = Extract<MdastNode, { type: 'table' }>;
type MdastTableRow = MdastTable['children'][number];

const rowCellSeparator = ' · ';
const tableIndexedByRows = ' ';
const ignoredStructuredContent = { addContent() {} };

function findTables(node: MdastNode, tables: MdastTable[]): MdastTable[] {
  if (node.type === 'table') tables.push(node);
  else if ('children' in node) for (const child of node.children) findTables(child, tables);
  return tables;
}

function rowSearchEntry(this: MdastProcessor, row: MdastTableRow): string {
  const stringifyCell = defaultStringifier({});
  return row.children
    .map((cell) => stringifyCell.call(this, cell, ignoredStructuredContent).trim())
    .filter((text) => text.length > 0)
    .join(rowCellSeparator);
}

function tableRowEntries(this: MdastProcessor, table: MdastTable) {
  const [, ...bodyRows] = table.children;
  return bodyRows
    .map((row) => rowSearchEntry.call(this, row))
    .filter((content) => content.length > 0)
    .map((content) => ({ heading: undefined, content }));
}

export function remarkSearchTableRows(this: MdastProcessor): MdastTransformer {
  return (tree) => {
    for (const table of findTables(tree, [])) {
      table.data = { ...table.data, structuredData: { contents: tableRowEntries.call(this, table) } };
    }
  };
}

const blockTypes = [...remarkStructureDefaultOptions.types.filter((type) => type !== 'tableCell'), 'table'];

function isSearchBlock(node: MdastNode): boolean {
  if (node.type === 'blockquote') return !node.children.some((child) => child.type === 'table');
  return blockTypes.includes(node.type);
}

export const searchStructureOptions: StructureOptions = {
  types: isSearchBlock,
  stringify: {
    stringify: (node) => (node.type === 'table' ? tableIndexedByRows : undefined),
  },
};

export function groupYjsSearchParagraphs(url: string, data: StructuredData): StructuredData {
  if (!url.startsWith('/editor/collaboration/yjs-')) return data;

  const contents: StructuredData['contents'] = [];
  for (const entry of data.contents) {
    const last = contents.at(-1);
    if (
      last &&
      last.heading === entry.heading &&
      last.content.length + 1 + entry.content.length <= 600 &&
      !last.content.includes(rowCellSeparator) &&
      !entry.content.includes(rowCellSeparator)
    ) {
      last.content += '\n' + entry.content;
    } else {
      contents.push({ ...entry });
    }
  }
  return { ...data, contents };
}
