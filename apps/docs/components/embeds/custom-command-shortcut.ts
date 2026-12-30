export const CUSTOM_COMMAND_SHORTCUT = 'Ctrl-Shift-Y';

type CommandShortcutEvent = Pick<KeyboardEvent, 'altKey' | 'ctrlKey' | 'isComposing' | 'key' | 'metaKey' | 'shiftKey'>;

export function matchesCustomCommandShortcut(event: CommandShortcutEvent) {
  if (event.isComposing) return false;
  return event.ctrlKey && event.shiftKey && !event.altKey && !event.metaKey && event.key.toLowerCase() === 'y';
}
