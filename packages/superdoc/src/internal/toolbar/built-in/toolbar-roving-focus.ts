export const TOOLBAR_FOCUS_STOP_ATTRIBUTE = 'data-sd-focus-stop';
export const TOOLBAR_FOCUS_STOP_SELECTOR = `[${TOOLBAR_FOCUS_STOP_ATTRIBUTE}]`;
const CONTROL_SELECTOR = `${TOOLBAR_FOCUS_STOP_SELECTOR}, input[role="combobox"]`;

const NAVIGATION_ROOT_SELECTOR = '[role="toolbar"], [role="menu"]';
const STANDALONE_BUTTON_GROUP_SELECTOR = '.button-group';

export type ToolbarFocusMove = 'next' | 'previous' | 'first' | 'last';

export const getToolbarNavigationRoot = (element: Element): HTMLElement | null =>
  element.closest<HTMLElement>(NAVIGATION_ROOT_SELECTOR) ??
  element.closest<HTMLElement>(STANDALONE_BUTTON_GROUP_SELECTOR);

export const getToolbarControl = (element: Element | null | undefined): HTMLElement | null =>
  element?.closest<HTMLElement>(CONTROL_SELECTOR) ?? null;

const isEnabledControl = (control: HTMLElement) =>
  control.getAttribute('aria-disabled') !== 'true' && !(control instanceof HTMLInputElement && control.disabled);

const getControls = (root: HTMLElement) =>
  Array.from(root.querySelectorAll<HTMLElement>(CONTROL_SELECTOR)).filter(
    (control) => getToolbarNavigationRoot(control) === root,
  );

export const setToolbarTabStop = (root: HTMLElement, control: HTMLElement | null) => {
  for (const candidate of getControls(root)) {
    const tabIndex = candidate === control ? 0 : -1;
    if (candidate.tabIndex !== tabIndex || !candidate.hasAttribute('tabindex')) candidate.tabIndex = tabIndex;
  }
};

export const ensureToolbarTabStop = (root: HTMLElement): HTMLElement | null => {
  const controls = getControls(root);
  const enabled = controls.filter(isEnabledControl);
  const stop = enabled.find((control) => control.getAttribute('tabindex') === '0') ?? enabled[0] ?? null;
  const settled = controls.every((control) =>
    control === stop ? control.getAttribute('tabindex') === '0' : control.tabIndex < 0,
  );
  if (!settled) setToolbarTabStop(root, stop);
  return stop;
};

export const moveToolbarFocus = (from: Element, move: ToolbarFocusMove): boolean => {
  const root = getToolbarNavigationRoot(from);
  if (!root) return false;
  const enabled = getControls(root).filter(isEnabledControl);
  const current = getToolbarControl(from);
  const index = current ? enabled.indexOf(current) : -1;
  const targets: Record<ToolbarFocusMove, HTMLElement | undefined> = {
    first: enabled[0],
    last: enabled[enabled.length - 1],
    next: enabled[index + 1],
    previous: index > 0 ? enabled[index - 1] : undefined,
  };
  const target = targets[move];
  if (!target || target === current) return false;
  setToolbarTabStop(root, target);
  target.focus();
  return true;
};

export const focusToolbarTabStop = (root: HTMLElement): boolean => {
  const stop = ensureToolbarTabStop(root);
  if (!stop) return false;
  stop.focus();
  return true;
};

const MENU_FOCUS_MOVES: Record<string, ToolbarFocusMove> = {
  ArrowDown: 'next',
  ArrowUp: 'previous',
  Home: 'first',
  End: 'last',
};
const HORIZONTAL_MENU_FOCUS_MOVES: Record<string, ToolbarFocusMove> = {
  ...MENU_FOCUS_MOVES,
  ArrowRight: 'next',
  ArrowLeft: 'previous',
};

export const moveMenuFocusFromKey = (
  event: KeyboardEvent,
  orientation: 'vertical' | 'horizontal' = 'vertical',
): boolean => {
  const move = (orientation === 'horizontal' ? HORIZONTAL_MENU_FOCUS_MOVES : MENU_FOCUS_MOVES)[event.key];
  if (!move || !(event.target instanceof Element)) return false;
  event.preventDefault();
  moveToolbarFocus(event.target, move);
  return true;
};

export const focusMenuControl = (control: HTMLElement | null | undefined): boolean => {
  const root = control && getToolbarNavigationRoot(control);
  if (!control || !root) return false;
  setToolbarTabStop(root, control);
  control.focus();
  return true;
};
