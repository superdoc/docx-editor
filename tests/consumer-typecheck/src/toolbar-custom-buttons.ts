import type { Config, ToolbarCustomButton } from 'superdoc';

const _button: Config = {
  selector: '#editor',
  ui: {
    toolbar: {
      container: '#toolbar',
      customButtons: [{ type: 'button', name: 'save', icon: '<svg />', command: () => {} }],
    },
  },
};

const _stringCommand: Config = {
  selector: '#editor',
  ui: {
    toolbar: {
      container: '#toolbar',
      customButtons: [{ type: 'button', name: 'b', icon: '<svg />', command: 'bold' }],
    },
  },
};

const _dropdown: Config = {
  selector: '#editor',
  ui: {
    toolbar: {
      container: '#toolbar',
      customButtons: [
        {
          type: 'dropdown',
          name: 'pick',
          label: 'Pick one',
          options: [
            { label: 'Alpha', key: 'alpha' },
            { label: 'Beta', key: 'beta' },
          ],
          command: ({ option }) => option?.key,
        },
      ],
    },
  },
};

const _dropdownExtras: Config = {
  selector: '#editor',
  ui: {
    toolbar: {
      container: '#toolbar',
      customButtons: [
        {
          type: 'dropdown',
          name: 'styled',
          label: 'Styled',
          hasCaret: true,
          dropdownValueKey: 'key',
          dropdownStyles: 'min-width: 200px',
          selectedValue: 'alpha',
          isWide: true,
          attributes: { className: 'my-dropdown', ariaLabel: 'Pick a style' },
          options: [
            { label: 'Alpha', key: 'alpha', icon: '<svg />' },
            { label: 'Beta', key: 'beta', icon: (option) => `<svg data-k="${option.key}" />` },
          ],
        },
      ],
    },
  },
};

const _renderRow: Config = {
  selector: '#editor',
  ui: {
    toolbar: {
      container: '#toolbar',
      customButtons: [
        {
          type: 'dropdown',
          name: 'withRender',
          label: 'Mixed',
          options: [
            { label: 'Alpha', key: 'alpha' },
            { type: 'action', label: 'Save', key: 'save' },
            { type: 'render', render: () => null },
            { label: 'Gamma', key: 'gamma', icon: () => ({ tag: 'svg' }) },
            { label: 'Delta', key: 'delta', class: 'my-row', props: { 'data-test': 'delta' } },
          ],
        },
      ],
    },
  },
};

const _separator: Config = {
  selector: '#editor',
  ui: { toolbar: { container: '#toolbar', customButtons: [{ type: 'separator', name: 'div1' }] } },
};

const _buttonWithoutIcon: Config = {
  selector: '#editor',
  ui: {
    toolbar: {
      container: '#toolbar',
      // @ts-expect-error a button needs `icon`; `defaultLabel` alone renders nothing (#1098).
      customButtons: [{ type: 'button', name: 'invisible', defaultLabel: 'Save', command: () => {} }],
    },
  },
};

const rowData = [
  { id: 'alpha', title: 'Alpha' },
  { id: 'beta', title: 'Beta' },
];

const _rowsFromMap: Config = {
  selector: '#editor',
  ui: {
    toolbar: {
      container: '#toolbar',
      customButtons: [
        {
          type: 'dropdown',
          name: 'mapped',
          label: 'Mapped',
          dropdownValueKey: 'key',
          options: rowData.map((row) => ({ label: row.title, key: row.id })),
          command: ({ option }) => option?.key,
        },
      ],
    },
  },
};

declare const preparedRows: { label: string; key: string }[];

const _rowsFromVariable: Config = {
  selector: '#editor',
  ui: {
    toolbar: {
      container: '#toolbar',
      customButtons: [{ type: 'dropdown', name: 'fromVar', label: 'From var', options: preparedRows }],
    },
  },
};

const _dropdownWithoutRows: Config = {
  selector: '#editor',
  ui: {
    toolbar: {
      container: '#toolbar',
      customButtons: [{ type: 'dropdown', name: 'empty', label: 'Empty', options: [] }],
    },
  },
};

const _topLevelOptions: Config = {
  selector: '#editor',
  ui: {
    toolbar: {
      container: '#toolbar',
      // @ts-expect-error `options` constructs and then renders nothing: `ButtonGroup` has no branch for it.
      customButtons: [{ type: 'options', name: 'opts', options: [{ label: 'A', key: 'a' }] }],
    },
  },
};

const _topLevelOverflow: Config = {
  selector: '#editor',
  ui: {
    toolbar: {
      container: '#toolbar',
      // @ts-expect-error `overflow` draws from a list `customButtons` cannot populate.
      customButtons: [{ type: 'overflow', name: 'more', label: 'More' }],
    },
  },
};

const _activeState: Config = {
  selector: '#editor',
  ui: {
    toolbar: {
      container: '#toolbar',
      // @ts-expect-error `active` is discarded: `useToolbarItem` hard-codes the initial state to false.
      customButtons: [{ type: 'button', name: 'toggle', icon: '<svg />', active: true, command: () => {} }],
    },
  },
};

const _activeIcon: Config = {
  selector: '#editor',
  ui: {
    toolbar: {
      container: '#toolbar',
      // @ts-expect-error `activeIcon` has no toolbar reader at all.
      customButtons: [{ type: 'button', name: 'toggle', icon: '<svg />', activeIcon: '<svg />', command: () => {} }],
    },
  },
};

const _dropdownNoTrigger: Config = {
  selector: '#editor',
  ui: {
    toolbar: {
      container: '#toolbar',
      // @ts-expect-error a dropdown needs `icon` or `label` for its trigger (#1098).
      customButtons: [{ type: 'dropdown', name: 'blank', defaultLabel: 'Nope', options: [{ label: 'A', key: 'a' }] }],
    },
  },
};

const _buttonLabelAndRowValue: Config = {
  selector: '#editor',
  ui: {
    toolbar: {
      container: '#toolbar',
      customButtons: [
        { type: 'button', name: 'save', icon: '<svg />', label: 'Save', command: () => {} },
        {
          type: 'dropdown',
          name: 'spacing',
          label: 'Spacing',
          dropdownValueKey: 'value',
          options: [{ label: 'Double', key: 'double', value: 2 }],
          command: 'setLineHeight',
        },
      ],
    },
  },
};

const _renderRowWithoutRenderer: Config = {
  selector: '#editor',
  ui: {
    toolbar: {
      container: '#toolbar',
      customButtons: [
        // @ts-expect-error a `type: 'render'` row needs a callable `render` (#1098).
        { type: 'dropdown', name: 'blankRender', label: 'Blank', options: [{ type: 'render' }] },
      ],
    },
  },
};

const _readonlyRows: Config = {
  selector: '#editor',
  ui: {
    toolbar: {
      container: '#toolbar',
      customButtons: [
        {
          type: 'dropdown',
          name: 'frozen',
          dropdownStyles: [{ minWidth: '180px' }] as const,
          label: 'Frozen',
          options: [{ label: 'Alpha', key: 'alpha' }] as const,
        },
      ],
    },
  },
};

const _numericKeys: Config = {
  selector: '#editor',
  ui: {
    toolbar: {
      container: '#toolbar',
      customButtons: [
        {
          type: 'dropdown',
          name: 'zoomish',
          label: 'Zoom',
          selectedValue: 1,
          command: ({ option }) => (typeof option?.key === 'number' ? option.key * 100 : 0),
          options: [
            { label: '50%', key: 0.5 },
            { label: '100%', key: 1 },
          ],
        },
      ],
    },
  },
};

const _malformedRow: Config = {
  selector: '#editor',
  ui: {
    toolbar: {
      container: '#toolbar',
      customButtons: [
        // @ts-expect-error a row needs both `label` and `key`; `key` is what reaches the command.
        { type: 'dropdown', name: 'rows', label: 'Rows', options: [{ label: 'No key' }] },
      ],
    },
  },
};

const _caretOnlyDropdown: Config = {
  selector: '#editor',
  ui: {
    toolbar: {
      container: '#toolbar',
      customButtons: [
        {
          type: 'dropdown',
          name: 'compact',
          hasCaret: true,
          attributes: { ariaLabel: 'Pick one' },
          options: [{ label: 'Alpha', key: 'alpha' }],
        },
      ],
    },
  },
};

const _vueClassBinding: Config = {
  selector: '#editor',
  ui: {
    toolbar: {
      container: '#toolbar',
      customButtons: [
        {
          type: 'button',
          name: 'compactBtn',
          icon: '<svg />',
          attributes: { className: ['compact', { active: true, muted: false }], ariaLabel: 'Compact' },
          command: () => {},
        },
      ],
    },
  },
};

const preassembled: ToolbarCustomButton[] = [
  { type: 'button', name: 'saveVar', icon: '<svg />', command: () => {} },
  { type: 'separator', name: 'sepVar' },
];

const _annotatedArray: Config = {
  selector: '#editor',
  ui: { toolbar: { container: '#toolbar', customButtons: preassembled } },
};

const asConstEntries = [
  { type: 'button', name: 'saveConst', icon: '<svg />', command: () => {} },
  { type: 'separator', name: 'sepConst' },
] as const;

const _asConstArray: Config = {
  selector: '#editor',
  ui: { toolbar: { container: '#toolbar', customButtons: asConstEntries } },
};

export {
  _annotatedArray,
  _asConstArray,
  _caretOnlyDropdown,
  _vueClassBinding,
  _button,
  _stringCommand,
  _dropdown,
  _dropdownExtras,
  _renderRow,
  _separator,
  _buttonWithoutIcon,
  _dropdownWithoutRows,
  _rowsFromMap,
  _rowsFromVariable,
  _topLevelOptions,
  _topLevelOverflow,
  _activeState,
  _activeIcon,
  _readonlyRows,
  _numericKeys,
  _malformedRow,
  _renderRowWithoutRenderer,
  _dropdownNoTrigger,
  _buttonLabelAndRowValue,
};
