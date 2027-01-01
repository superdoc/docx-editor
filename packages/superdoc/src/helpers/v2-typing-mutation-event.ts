const V2_TYPING_COMMAND_KINDS: ReadonlySet<unknown> = new Set([
  'insert-text',
  'replace-text',
  'plain-text-paste',
  'delete-backward',
  'delete-forward',
  'text.insert',
  'text.replace',
  'text.pastePlain',
  'text.deleteBackward',
  'text.deleteForward',
  'structural.enter',
  'structural:enter-split-paragraph',
  'structural:enter-insert-paragraph-before',
  'structural:enter-insert-paragraph-after',
  'structural:shift-enter-line-break',
  'structural:backspace-boundary-merge-with-previous',
  'structural:delete-boundary-merge-with-next',
  'backspace:boundary-merge-with-previous',
  'backspace:list-remove',
  'backspace:list-outdent',
]);

export const isV2EditableTextMutationEvent = (
  event: { type?: unknown; origin?: unknown; editableCommandKind?: unknown } | null | undefined,
): boolean => {
  if (event?.type !== 'mutation:committed' || event.origin !== 'command') return false;
  return V2_TYPING_COMMAND_KINDS.has(event.editableCommandKind);
};
