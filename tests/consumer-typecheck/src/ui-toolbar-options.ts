import type { Config } from 'superdoc';

const _fullToolbar: Config = {
  selector: '#editor',
  ui: {
    toolbar: {
      container: '#toolbar',
      fonts: [{ label: 'Inter', key: 'Inter, sans-serif' }],
      customButtons: [
        {
          type: 'button',
          name: 'exportToWorkflow',
          tooltip: 'Export',
          icon: '<svg />',
          command: ({ execute }) => execute('doc.save'),
        },
        {
          type: 'button',
          name: 'clearFormatting',
          tooltip: 'Clear formatting',
          icon: '<svg />',
          command: 'clear-formatting',
        },
        {
          type: 'dropdown',
          name: 'insertTemplate',
          tooltip: 'Insert template',
          label: 'Templates',
          options: [
            { label: 'Invoice', key: 'invoice' },
            { label: 'Contract', key: 'contract' },
          ],
          command: ({ option }) => option?.key,
        },
      ],
      showFormattingMarksButton: true,
      showTableOfContentsButton: true,
    },
  },
};

void _fullToolbar;
