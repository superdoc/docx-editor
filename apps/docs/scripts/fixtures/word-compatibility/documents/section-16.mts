import type { SectionDocuments } from './helpers.mts';

export const section: SectionDocuments = {
  documents: [],
  rowsWithoutDocuments: {
    '17.01':
      'Typing, caret movement and selection are editor behaviors; a file stores the text, not the caret or the selection, so there is nothing to compare.',
    '17.03':
      'Cut, copy and paste are clipboard commands; a file stores the text they leave behind, not the commands, so there is nothing to compare.',
    '17.05':
      'Pasting from other apps is a clipboard behavior; a file stores the pasted content as ordinary paragraphs, runs and tables, so there is nothing to compare.',
    '17.07':
      'Format painter is an editing command that copies formatting; a file stores the formatting it applied, not the command, so there is nothing to compare.',
    '17.08': 'Undo and redo replay editing history, which a file does not store, so there is nothing to compare.',
    '17.09':
      'Find and replace is an editing tool; a file stores only the text it changed, not the search, so there is nothing to compare.',
    '17.11':
      'Keyboard shortcuts are editor bindings; the custom keymaps a Word file can carry (wne:keymaps) change nothing on the page, so there is nothing to compare.',
    '17.12':
      'The context menu is part of the editor interface; a file does not store it, so there is nothing to compare.',
    '17.13':
      'The slash menu is an editor shortcut for inserting content; a file stores only the content it inserts, so there is nothing to compare.',
    '17.14':
      'AutoCorrect and AutoFormat change text as you type; a file stores only the resulting characters and lists, so there is nothing to compare.',
    '17.16':
      'Touch gestures and the on-screen keyboard are ways of editing; a file stores the edits, not how they were made, so there is nothing to compare.',
  },
};
