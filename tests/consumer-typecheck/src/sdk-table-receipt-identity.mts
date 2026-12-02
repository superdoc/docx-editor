import { createSuperDocClient } from '../../../packages/sdk/langs/node/dist/index.js';

declare const client: ReturnType<typeof createSuperDocClient>;
declare const document: Awaited<ReturnType<typeof client.open>>;

const cell = { kind: 'block', nodeType: 'tableCell', nodeId: 'tc:1' } as const;
const cellChange = await document.tables.setCellProperties({
  target: cell,
  verticalAlign: 'center',
  changeMode: 'tracked',
});
const updatedCell: string | undefined = cellChange.updated?.[0]?.entityId;
const replacedCell = cellChange.remappedRefs?.[0];
updatedCell satisfies string | undefined;
replacedCell?.from satisfies object | undefined;
replacedCell?.to satisfies object | undefined;

const row = { kind: 'block', nodeType: 'tableRow', nodeId: 'tr:1' } as const;
const rowChange = await document.tables.setRowOptions({ target: row, repeatHeader: true, changeMode: 'tracked' });
const rowRemaps: ReadonlyArray<{ from: object; to: object }> | undefined = rowChange.remappedRefs;
rowRemaps satisfies ReadonlyArray<{ from: object; to: object }> | undefined;

const table = { kind: 'block', nodeType: 'table', nodeId: 'tbl:1' } as const;
const distributed = await document.tables.distributeRows({ target: table, changeMode: 'tracked' });
distributed.updated?.[0]?.entityId satisfies string | undefined;
distributed.remappedRefs satisfies ReadonlyArray<{ from: object; to: object }> | undefined;
