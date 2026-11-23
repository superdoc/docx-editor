import { toolbar } from './toolbar.js';
import { comments } from './comments.js';
import { search } from './search.js';
import { passwordPrompt } from './passwordPrompt.js';
import { watermark } from './watermark.js';
import { linkInput } from './linkInput.js';
import { pageNumber } from './pageNumber.js';
import { contextMenu } from './contextMenu.js';
import { tableActions } from './tableActions.js';
import { pasteOptions } from './pasteOptions.js';
import { proofing } from './proofing.js';
import { dialogs } from './dialogs.js';
import { loading } from './loading.js';
import { headerFooter } from './headerFooter.js';
import { trackChanges } from './trackChanges.js';
import { common } from './common.js';
import type { LocaleMessages } from '../types.js';

export const ptBR = {
  toolbar,
  comments,
  search,
  passwordPrompt,
  watermark,
  linkInput,
  pageNumber,
  contextMenu,
  tableActions,
  pasteOptions,
  proofing,
  dialogs,
  loading,
  headerFooter,
  trackChanges,
  common,
} satisfies LocaleMessages;
