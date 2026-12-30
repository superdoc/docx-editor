import { getCommandDescriptor } from '../../public/ui/commands.js';

type ToolbarGroup = 'left' | 'center' | 'right';

type ToolbarItemDisposition = 'controller-routed' | 'host-routed' | 'shell-owned' | 'unsupported' | 'unresolved';

interface BuiltInToolbarItemEntry {
  readonly name: string;
  readonly commandId: string | null;
  readonly instanceMethod: string | null;
  readonly disposition: ToolbarItemDisposition;
  readonly group: ToolbarGroup;
  readonly memberCommandIds?: readonly string[];
  readonly note?: string;
}

export const TABLE_ACTION_COMMAND_IDS_BY_OPTION = {
  addRowBefore: 'table-add-row-before',
  addRowAfter: 'table-add-row-after',
  deleteRow: 'table-delete-row',
  addColumnBefore: 'table-add-column-before',
  addColumnAfter: 'table-add-column-after',
  deleteColumn: 'table-delete-column',
  deleteTable: 'table-delete',
  deleteCellAndTableBorders: 'table-remove-borders',
  mergeCells: 'table-merge-cells',
  splitCell: 'table-split-cell',
  fixTables: 'table-fix',
} as const satisfies Record<string, string>;

export const TABLE_ACTION_COMMAND_IDS: readonly string[] = Object.values(TABLE_ACTION_COMMAND_IDS_BY_OPTION);

export function tableActionCommandId(option: string): string | undefined {
  return (TABLE_ACTION_COMMAND_IDS_BY_OPTION as Readonly<Record<string, string | undefined>>)[option];
}

const ROUTED_TABLE_ACTION_COMMAND_IDS = TABLE_ACTION_COMMAND_IDS.filter(
  (commandId) => getCommandDescriptor(commandId)?.disposition === 'routed',
);

const UNCATALOGED_ITEM_COMMAND_IDS: Readonly<Record<string, string | undefined>> = {
  tableOfContents: 'table-of-contents-insert',
};

export const BUILT_IN_TOOLBAR_CATALOG: readonly BuiltInToolbarItemEntry[] = [
  { name: 'bold', commandId: 'bold', instanceMethod: null, disposition: 'controller-routed', group: 'center' },
  { name: 'italic', commandId: 'italic', instanceMethod: null, disposition: 'controller-routed', group: 'center' },
  {
    name: 'underline',
    commandId: 'underline',
    instanceMethod: null,
    disposition: 'controller-routed',
    group: 'center',
  },
  {
    name: 'strike',
    commandId: 'strikethrough',
    instanceMethod: null,
    disposition: 'controller-routed',
    group: 'center',
  },
  {
    name: 'clearFormatting',
    commandId: 'clear-formatting',
    instanceMethod: null,
    disposition: 'controller-routed',
    group: 'center',
  },
  {
    name: 'copyFormat',
    commandId: 'copy-format',
    instanceMethod: null,
    disposition: 'controller-routed',
    group: 'center',
  },

  {
    name: 'fontFamily',
    commandId: 'font-family',
    instanceMethod: null,
    disposition: 'controller-routed',
    group: 'center',
  },
  { name: 'fontSize', commandId: 'font-size', instanceMethod: null, disposition: 'controller-routed', group: 'center' },
  { name: 'color', commandId: 'text-color', instanceMethod: null, disposition: 'controller-routed', group: 'center' },
  {
    name: 'highlight',
    commandId: 'highlight-color',
    instanceMethod: null,
    disposition: 'controller-routed',
    group: 'center',
  },

  {
    name: 'textAlign',
    commandId: 'text-align',
    instanceMethod: null,
    disposition: 'controller-routed',
    group: 'center',
  },
  { name: 'list', commandId: 'bullet-list', instanceMethod: null, disposition: 'controller-routed', group: 'center' },
  {
    name: 'numberedlist',
    commandId: 'numbered-list',
    instanceMethod: null,
    disposition: 'controller-routed',
    group: 'center',
  },
  {
    name: 'indentleft',
    commandId: 'indent-decrease',
    instanceMethod: null,
    disposition: 'controller-routed',
    group: 'center',
  },
  {
    name: 'indentright',
    commandId: 'indent-increase',
    instanceMethod: null,
    disposition: 'controller-routed',
    group: 'center',
  },
  {
    name: 'lineHeight',
    commandId: 'line-height',
    instanceMethod: null,
    disposition: 'controller-routed',
    group: 'center',
  },
  {
    name: 'linkedStyles',
    commandId: 'linked-style',
    instanceMethod: null,
    disposition: 'controller-routed',
    group: 'center',
  },

  { name: 'link', commandId: 'link', instanceMethod: null, disposition: 'controller-routed', group: 'center' },
  { name: 'image', commandId: 'image', instanceMethod: null, disposition: 'controller-routed', group: 'center' },
  {
    name: 'watermark',
    commandId: null,
    instanceMethod: 'ui.watermark.open',
    disposition: 'host-routed',
    group: 'center',
    note: 'Opens the watermark dialog via ui.watermark.open.',
  },
  {
    name: 'pageNumber',
    commandId: 'page-numbers-apply',
    instanceMethod: null,
    disposition: 'controller-routed',
    group: 'center',
    note: 'The popover routes section numbering and header or footer inserts to page number commands.',
  },
  { name: 'table', commandId: 'table-insert', instanceMethod: null, disposition: 'controller-routed', group: 'center' },
  {
    name: 'tableActions',
    commandId: null,
    instanceMethod: null,
    disposition: 'shell-owned',
    group: 'center',
    memberCommandIds: ROUTED_TABLE_ACTION_COMMAND_IDS,
    note: 'The dropdown routes its commands through ui.tables and requires a table selection.',
  },

  { name: 'undo', commandId: 'undo', instanceMethod: null, disposition: 'controller-routed', group: 'left' },
  { name: 'redo', commandId: 'redo', instanceMethod: null, disposition: 'controller-routed', group: 'left' },
  {
    name: 'search',
    commandId: null,
    instanceMethod: null,
    disposition: 'shell-owned',
    group: 'right',
    note: 'Opens Find and Replace via search:open. The host search session blocks replacement in read-only mode.',
  },
  { name: 'zoom', commandId: 'zoom', instanceMethod: null, disposition: 'controller-routed', group: 'right' },
  {
    name: 'measurementUnit',
    commandId: 'measurement-unit',
    instanceMethod: null,
    disposition: 'controller-routed',
    group: 'right',
  },
  {
    name: 'commentsLayout',
    commandId: null,
    instanceMethod: null,
    disposition: 'shell-owned',
    group: 'right',
    note: 'Sets the local layout via ui.comments.setLayout.',
  },
  {
    name: 'ruler',
    commandId: null,
    instanceMethod: 'toggleRuler',
    disposition: 'host-routed',
    group: 'right',
    note: 'Calls SuperDoc.toggleRuler() like the controller command.',
  },
  {
    name: 'formattingMarks',
    commandId: null,
    instanceMethod: 'toggleFormattingMarks',
    disposition: 'host-routed',
    group: 'right',
    note: 'Calls SuperDoc.toggleFormattingMarks() directly.',
  },
  {
    name: 'documentMode',
    commandId: 'document-mode',
    instanceMethod: null,
    disposition: 'controller-routed',
    group: 'right',
  },

  {
    name: 'acceptTrackedChangeBySelection',
    commandId: 'track-changes-accept-selection',
    instanceMethod: null,
    disposition: 'controller-routed',
    group: 'right',
  },
  {
    name: 'rejectTrackedChangeOnSelection',
    commandId: 'track-changes-reject-selection',
    instanceMethod: null,
    disposition: 'controller-routed',
    group: 'right',
  },

  {
    name: 'customButtons',
    commandId: null,
    instanceMethod: null,
    disposition: 'shell-owned',
    group: 'center',
    note: 'The shell renders and runs host-defined buttons.',
  },
];

const CATALOG_BY_NAME: ReadonlyMap<string, BuiltInToolbarItemEntry> = new Map(
  BUILT_IN_TOOLBAR_CATALOG.map((entry) => [entry.name, entry]),
);

export const ALL_BUILT_IN_TOOLBAR_ITEM_NAMES: readonly string[] = BUILT_IN_TOOLBAR_CATALOG.map((entry) => entry.name);

export function getBuiltInToolbarItem(name: string): BuiltInToolbarItemEntry | null {
  return CATALOG_BY_NAME.get(name) ?? null;
}

export function listBuiltInToolbarItemsByGroup(group: ToolbarGroup): BuiltInToolbarItemEntry[] {
  return BUILT_IN_TOOLBAR_CATALOG.filter((entry) => entry.group === group);
}

export function resolveToolbarCommandId(name: string): string | null {
  const entry = CATALOG_BY_NAME.get(name);
  return entry?.disposition === 'controller-routed' ? entry.commandId : null;
}

export function resolveBuiltInItemCommandId(name: string): string | null {
  return resolveToolbarCommandId(name) ?? UNCATALOGED_ITEM_COMMAND_IDS[name] ?? null;
}

export function assertCatalogAlignedWithController(): void {
  const seen = new Set<string>();
  for (const entry of BUILT_IN_TOOLBAR_CATALOG) {
    if (seen.has(entry.name)) {
      throw new Error(`toolbar compatibility catalog: duplicate item name "${entry.name}"`);
    }
    seen.add(entry.name);

    if (entry.disposition === 'controller-routed') {
      if (!entry.commandId) {
        throw new Error(`toolbar compatibility catalog: "${entry.name}" is controller-routed but has no commandId`);
      }
      const descriptor = getCommandDescriptor(entry.commandId);
      if (!descriptor) {
        throw new Error(
          `toolbar compatibility catalog: "${entry.name}" maps to unknown controller command "${entry.commandId}"`,
        );
      }
      if (descriptor.disposition !== 'routed') {
        throw new Error(
          `toolbar compatibility catalog: "${entry.name}" maps to non-routed controller command ` +
            `"${entry.commandId}" (controller disposition "${descriptor.disposition}")`,
        );
      }
      continue;
    }

    if (entry.commandId) {
      throw new Error(
        `toolbar compatibility catalog: "${entry.name}" is ${entry.disposition} and must not carry a commandId`,
      );
    }
    if (entry.disposition === 'host-routed' && !entry.instanceMethod) {
      throw new Error(`toolbar compatibility catalog: host-routed "${entry.name}" needs an instanceMethod`);
    }
    if (!entry.note) {
      throw new Error(`toolbar compatibility catalog: ${entry.disposition} "${entry.name}" needs an explanatory note`);
    }
    for (const memberId of entry.memberCommandIds ?? []) {
      if (!getCommandDescriptor(memberId)) {
        throw new Error(
          `toolbar compatibility catalog: "${entry.name}" references unknown member command "${memberId}"`,
        );
      }
    }
  }
}
