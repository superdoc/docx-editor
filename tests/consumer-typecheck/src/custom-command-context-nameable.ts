import { createSuperDocUI } from 'superdoc/ui';
import type { CustomCommandContext, CustomCommandRegistration, WorkflowReceipt } from 'superdoc/ui';

function insertClauseHeading(context: CustomCommandContext): WorkflowReceipt {
  return context.insertText('Clause ');
}

function applyLabel(context: CustomCommandContext<{ label: string }>): WorkflowReceipt {
  return context.insertText(context.payload?.label ?? '');
}

function isEditable(context: CustomCommandContext): boolean {
  return context.documentMode === 'editing' && context.doc !== null;
}

const registration: CustomCommandRegistration = {
  id: 'insert-clause-heading',
  execute: insertClauseHeading,
  getState: (context) => ({ enabled: isEditable(context), supported: true }),
};

const ui = createSuperDocUI({ superdoc: { activeEditor: null } });
ui.commands.register(registration);
ui.commands.register({ id: 'apply-label', execute: applyLabel });

void applyLabel;
