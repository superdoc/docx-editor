import { common } from './common.js';
import { contextMenu } from './contextMenu.js';
import { tableActions } from './tableActions.js';
import { pasteOptions } from './pasteOptions.js';
import { proofing } from './proofing.js';
import { loading } from './loading.js';
import { headerFooter } from './headerFooter.js';
import { linkInput } from './linkInput.js';
import { tableProperties } from './tableProperties.js';
import { cellBackground } from './cellBackground.js';
import { colors } from './colors.js';
import { bookmark } from './bookmark.js';
import { crossReference } from './crossReference.js';
import { splitCell } from './splitCell.js';
import { untrackedTableChange } from './untrackedTableChange.js';
import { collaborators } from './collaborators.js';
import { editor } from './editor.js';

export const uiStrings = {
  common,
  contextMenu,
  tableActions,
  pasteOptions,
  proofing,
  loading,
  headerFooter,
  linkInput,
  tableProperties,
  cellBackground,
  colors,
  bookmark,
  crossReference,
  splitCell,
  untrackedTableChange,
  collaborators,
  editor,
};

export type UiStrings = typeof uiStrings;
