import type { InjectionKey, Ref } from 'vue';

export const toolbarControlMarker = (control?: Element | null) =>
  control?.getAttribute('data-item') ?? control?.querySelector('[data-item]')?.getAttribute('data-item');

/** A resize can replace every enclosing trigger before the dropdown returns focus. */
export const TOOLBAR_DROPDOWN_FOCUS_TRIGGER: InjectionKey<(marker?: string | null) => void> =
  Symbol('toolbarDropdownFocusTrigger');

/**
 * Whether the enclosing toolbar dropdown opened while focus was on its trigger, as it is after a
 * keyboard open. A pointer open leaves focus in the document, so content should not take it then.
 */
export const TOOLBAR_DROPDOWN_OPENED_BY_KEYBOARD: InjectionKey<Readonly<Ref<boolean>>> = Symbol(
  'toolbarDropdownOpenedByKeyboard',
);

type FocusOptions = { preventScroll?: boolean };

type FocusTarget = { focus?: unknown };

type RefocusToolbar = {
  superdoc?: FocusTarget | null;
  activeEditor?: FocusTarget | null;
};

export const preventEditorFocusTransfer = (event: Pick<Event, 'target' | 'preventDefault'>) => {
  const target = event?.target;
  if (!(target instanceof Element)) return;
  if (target.closest('input, textarea, [contenteditable="true"]')) return;
  event.preventDefault();
};

export const refocusEditorSurface = (
  superToolbar: RefocusToolbar | null | undefined,
  preferredEditor?: FocusTarget | null,
) => {
  if (typeof preferredEditor?.focus === 'function') {
    preferredEditor.focus();
    return;
  }
  const focusHandle = superToolbar?.superdoc?.focus ?? superToolbar?.activeEditor?.focus;
  if (typeof focusHandle === 'function') {
    const focusOptions: FocusOptions = { preventScroll: true };
    focusHandle.call(superToolbar?.superdoc ?? superToolbar?.activeEditor, focusOptions);
    return;
  }
  const editor = document.querySelector('[data-editor-host="v2"][role="textbox"], .ProseMirror');
  if (editor instanceof HTMLElement) editor.focus({ preventScroll: true });
};
