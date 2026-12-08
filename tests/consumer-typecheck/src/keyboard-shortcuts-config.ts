import { getBuiltInKeyboardShortcuts } from 'superdoc';
import type {
  BuiltInKeyboardShortcut,
  BuiltInKeyboardShortcutBindingId,
  BuiltInKeyboardShortcutCommandId,
  Config,
  KeyboardShortcutsConfig,
} from 'superdoc';

const shortcuts: KeyboardShortcutsConfig = {
  disabledCommands: ['insert-page-break', 'linked-style'],
  bindings: { 'clear-formatting': false, 'paste-match-destination': 'F8', 'collapse-selection': 'Escape' },
};
const config: Config = { selector: '#editor', keyboardShortcuts: shortcuts };
const catalog: readonly BuiltInKeyboardShortcut[] = getBuiltInKeyboardShortcuts();
for (const row of catalog) {
  const bindingId: BuiltInKeyboardShortcutBindingId = row.bindingId;
  const commandId: BuiltInKeyboardShortcutCommandId = row.commandId;
  const chord: string | null = row.defaultChord;
  const platform: 'all' | 'non-mac' | 'mac' = row.platform;
  const eligibility: string = row.eligibility;
  void [bindingId, commandId, chord, platform, eligibility];
}

const unknownBinding: 'application-owned' extends keyof NonNullable<KeyboardShortcutsConfig['bindings']>
  ? true
  : false = false;
const unknownCommand: 'application-owned' extends BuiltInKeyboardShortcutCommandId ? true : false = false;
const aliasesBelongToCommands: 'find-alternate-mod' extends BuiltInKeyboardShortcutCommandId ? true : false = false;
void [config, unknownBinding, unknownCommand, aliasesBelongToCommands];
