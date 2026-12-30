type ShortcutPlatform = 'all' | 'non-mac' | 'mac';
type ShortcutKeyMatching = 'physical' | 'event-key';

function binding<const Id extends string, const Command extends string>(
  bindingId: Id,
  commandId: Command,
  defaultChord: string | null,
  eligibility: string,
  options: {
    platform?: ShortcutPlatform;
    keyMatching?: ShortcutKeyMatching;
    suggestedChord?: string;
  } = {},
) {
  return Object.freeze({
    bindingId,
    commandId,
    defaultChord,
    eligibility,
    platform: options.platform ?? 'all',
    keyMatching: options.keyMatching ?? 'physical',
    suggestedChord: options.suggestedChord ?? null,
  });
}

function aliases<const Command extends string, const Suffix extends string>(
  commandId: Command,
  eligibility: string,
  chords: readonly (readonly [suffix: Suffix, chord: string])[],
) {
  return chords.map(([suffix, chord]) => binding(`${commandId}-${suffix}`, commandId, chord, eligibility, logical));
}

const logical = { keyMatching: 'event-key' } as const;
const authoring = 'Available in editing or suggesting mode when the command supports the current selection.';
const stage = 'Focused document surface; editing or suggesting mode.';
const history = 'Focused document surface or editor chrome, when history is available.';
const selectAll = 'Focused document surface, including viewing when selection is available.';
const selectTable = 'Focused body text in editing or suggesting mode, with the selection inside one table.';
const paste = 'Focused document text in editing or suggesting mode with clipboard access.';
const find =
  'Enabled Find with a ready editor, focused in SuperDoc or owned by the active instance when the page has ambient focus.';
const menu = 'Enabled context menu on a focused document surface in editing or suggesting mode.';
const story = 'Focused body selection on a rendered page with an existing editable header or footer.';

const builtInKeyboardShortcuts = Object.freeze([
  binding('bold', 'bold', 'Mod+B', authoring),
  binding('italic', 'italic', 'Mod+I', authoring),
  binding('underline', 'underline', 'Mod+U', authoring),
  binding('strikethrough', 'strikethrough', 'Mod+Shift+X', authoring),
  binding('highlight-color', 'highlight-color', 'Mod+Shift+H', authoring),
  binding('numbered-list', 'numbered-list', 'Mod+Shift+7', authoring),
  binding('bullet-list', 'bullet-list', 'Mod+Shift+8', authoring),
  binding('clear-formatting', 'clear-formatting', 'Mod+Alt+C', authoring),
  ...([1, 2, 3, 4, 5, 6] as const).map((level) =>
    binding(`linked-style-heading-${level}`, 'linked-style', `Mod+Alt+${level}`, authoring),
  ),
  binding('text-align-left', 'text-align', 'Mod+Shift+L', authoring),
  binding('text-align-center', 'text-align', 'Mod+E', authoring),
  binding('tracked-changes-toggle', 'tracked-changes-toggle', 'Ctrl+Shift+E', authoring, { platform: 'non-mac' }),
  binding('text-align-right', 'text-align', 'Mod+Shift+R', authoring),
  binding('text-align-justify', 'text-align', 'Mod+Shift+J', authoring),
  binding('link', 'link', 'Mod+K', 'Available in authoring mode when the built-in link workflow is available.'),
  binding('undo', 'undo', 'Mod+Z', history, logical),
  ...aliases('undo', stage, [
    ['alternate-mod', 'AlternateMod+Z'],
    ['ctrl-meta', 'Ctrl+Meta+Z'],
    ['alt', 'Mod+Alt+Z'],
    ['alternate-mod-alt', 'AlternateMod+Alt+Z'],
    ['ctrl-meta-alt', 'Ctrl+Meta+Alt+Z'],
  ]),
  binding('redo', 'redo', 'Mod+Shift+Z', history, logical),
  ...aliases('redo', stage, [
    ['alternate-mod', 'AlternateMod+Shift+Z'],
    ['ctrl-meta', 'Ctrl+Meta+Shift+Z'],
    ['alt', 'Mod+Alt+Shift+Z'],
    ['alternate-mod-alt', 'AlternateMod+Alt+Shift+Z'],
    ['ctrl-meta-alt', 'Ctrl+Meta+Alt+Shift+Z'],
    ['y-alternate-mod', 'AlternateMod+Y'],
    ['y-ctrl-meta', 'Ctrl+Meta+Y'],
    ['y-shift', 'Mod+Shift+Y'],
    ['y-alternate-mod-shift', 'AlternateMod+Shift+Y'],
    ['y-ctrl-meta-shift', 'Ctrl+Meta+Shift+Y'],
    ['y-alt', 'Mod+Alt+Y'],
    ['y-alternate-mod-alt', 'AlternateMod+Alt+Y'],
    ['y-ctrl-meta-alt', 'Ctrl+Meta+Alt+Y'],
    ['y-alt-shift', 'Mod+Alt+Shift+Y'],
    ['y-alternate-mod-alt-shift', 'AlternateMod+Alt+Shift+Y'],
    ['y-ctrl-meta-alt-shift', 'Ctrl+Meta+Alt+Shift+Y'],
  ]),
  binding(
    'redo-y',
    'redo',
    'Mod+Y',
    'Focused document surface, or editor chrome on Windows and Linux, when history is available.',
    logical,
  ),
  binding('select-all', 'select-all', 'Mod+A', selectAll, logical),
  ...aliases('select-all', selectAll, [
    ['alternate-mod', 'AlternateMod+A'],
    ['ctrl-meta', 'Ctrl+Meta+A'],
  ]),
  binding('select-table', 'select-table', 'Alt+Clear', selectTable, { platform: 'non-mac' }),
  binding('select-table-mac', 'select-table', null, selectTable, { platform: 'mac', suggestedChord: 'Ctrl+Shift+T' }),
  binding('indent-increase', 'indent-increase', 'Mod+M', stage, logical),
  ...aliases('indent-increase', stage, [
    ['alternate-mod', 'AlternateMod+M'],
    ['ctrl-meta', 'Ctrl+Meta+M'],
  ]),
  binding('indent-decrease', 'indent-decrease', 'Mod+Shift+M', stage, logical),
  ...aliases('indent-decrease', stage, [
    ['alternate-mod', 'AlternateMod+Shift+M'],
    ['ctrl-meta', 'Ctrl+Meta+Shift+M'],
  ]),
  binding('insert-page-break', 'insert-page-break', 'Mod+Enter', stage, logical),
  ...aliases('insert-page-break', stage, [
    ['alternate-mod', 'AlternateMod+Enter'],
    ['ctrl-meta', 'Ctrl+Meta+Enter'],
  ]),
  binding('paste-match-destination', 'paste-match-destination', 'Mod+Shift+V', paste, logical),
  ...aliases('paste-match-destination', paste, [
    ['alternate-mod', 'AlternateMod+Shift+V'],
    ['ctrl-meta', 'Ctrl+Meta+Shift+V'],
  ]),
  binding(
    'toolbar-focus',
    'toolbar-focus',
    'Mod+Alt+Shift+M',
    'Built-in toolbar when mounted; otherwise the document frame, so Tab can leave the document.',
  ),
  binding(
    'fields-update',
    'fields-update',
    'F9',
    'Editing or suggesting mode with available reference workflows.',
    logical,
  ),
  binding(
    'page-number-insert',
    'page-number-insert',
    'Mod+Shift+Alt+P',
    'Editable header or footer text when the PAGE command is enabled.',
  ),
  binding('total-page-count-insert', 'total-page-count-insert', null, 'Editable header or footer text.', {
    suggestedChord: 'Mod+Shift+Alt+C',
  }),
  binding('header-focus', 'header-focus', null, story, { suggestedChord: 'Ctrl+Alt+H' }),
  binding('footer-focus', 'footer-focus', null, story, { suggestedChord: 'Ctrl+Alt+F' }),
  binding('find', 'find', 'Mod+F', find, logical),
  ...aliases('find', find, [
    ['alternate-mod', 'AlternateMod+F'],
    ['ctrl-meta', 'Ctrl+Meta+F'],
    ['shift', 'Mod+Shift+F'],
    ['alternate-mod-shift', 'AlternateMod+Shift+F'],
    ['ctrl-meta-shift', 'Ctrl+Meta+Shift+F'],
  ]),
  binding('context-menu-open', 'context-menu-open', 'ContextMenu', menu, logical),
  ...aliases('context-menu-open', menu, [
    ['shift-context-menu', 'Shift+ContextMenu'],
    ['shift-f10', 'Shift+F10'],
  ]),
  binding(
    'collapse-selection',
    'collapse-selection',
    null,
    'Focused document surface with an ordinary text range, after overlay dismissal.',
    { suggestedChord: 'Escape' },
  ),
]);

export type BuiltInKeyboardShortcut = (typeof builtInKeyboardShortcuts)[number];

export type BuiltInKeyboardShortcutBindingId = BuiltInKeyboardShortcut['bindingId'];

export type BuiltInKeyboardShortcutCommandId = BuiltInKeyboardShortcut['commandId'];

export interface KeyboardShortcutsConfig {
  readonly disabledCommands?: readonly BuiltInKeyboardShortcutCommandId[];
  readonly bindings?: Readonly<Partial<Record<BuiltInKeyboardShortcutBindingId, string | false>>>;
}

export function getBuiltInKeyboardShortcuts(): readonly BuiltInKeyboardShortcut[] {
  return builtInKeyboardShortcuts;
}

const CTRL = 1;
const META = 2;
const ALT = 4;
const SHIFT = 8;
const letterOrDigit = /^[a-z0-9]$/;

function isOrdinaryClipboardChord(key: string, mask: number, mac: boolean) {
  return /^[cvx]$/.test(key) && mask === (mac ? META : CTRL);
}

function invalidChord(chord: string, bindingId: BuiltInKeyboardShortcutBindingId) {
  return new Error(`SuperDoc: invalid keyboard shortcut "${chord}" for "${bindingId}"`);
}

function parseChord(chord: string, { bindingId, commandId }: BuiltInKeyboardShortcut, isMac: boolean) {
  const parts = chord
    .trim()
    .toLowerCase()
    .split('+')
    .map((part) => part.trim());
  const key = parts.pop() ?? '';
  const invalid = () => invalidChord(chord, bindingId);
  let mask = 0;
  for (const modifier of parts) {
    let bit: number;
    if (modifier === 'ctrl') bit = CTRL;
    else if (modifier === 'meta') bit = META;
    else if (modifier === 'alt') bit = ALT;
    else if (modifier === 'shift') bit = SHIFT;
    else if (modifier === 'mod') bit = isMac ? META : CTRL;
    else if (modifier === 'alternatemod') bit = isMac ? CTRL : META;
    else throw invalid();
    if (mask & bit) throw invalid();
    mask |= bit;
  }
  if (letterOrDigit.test(key)) {
    if (!(mask & (CTRL | META | ALT))) throw invalid();
  } else if (key === 'escape') {
    if (mask || commandId !== 'collapse-selection') throw invalid();
  } else if (key === 'enter') {
    if (!mask || mask & (ALT | SHIFT)) throw invalid();
  } else if (key === 'contextmenu') {
    if (mask & ~SHIFT) throw invalid();
  } else if (key === 'clear') {
    if (!mask) throw invalid();
  } else if (!/^f(?:[1-9]|1[0-9]|2[0-4])$/.test(key)) throw invalid();
  return { key, mask, signature: `${mask}:${key}` };
}

function ariaChord(key: string, mask: number) {
  const modifiers = [
    ...(mask & CTRL ? ['Control'] : []),
    ...(mask & META ? ['Meta'] : []),
    ...(mask & ALT ? ['Alt'] : []),
    ...(mask & SHIFT ? ['Shift'] : []),
  ];
  const ariaKey = key === 'enter' ? 'Enter' : key === 'contextmenu' ? 'ContextMenu' : key.toUpperCase();
  return [...modifiers, ariaKey].join('+');
}

type KeyboardShortcutResolver = {
  (event: KeyboardEvent, owner?: 'edit-root'): BuiltInKeyboardShortcut | null;
  readonly isCommandEnabled: (commandId: string) => boolean;
  readonly ariaHistoryShortcuts: string;
  readonly ariaFocusShortcuts: string;
};

type CompiledShortcut = {
  binding: BuiltInKeyboardShortcut;
  replacement: boolean;
};

export const keyboardShortcutResolverKey = Symbol('SuperDoc keyboard shortcut resolver');

export function compileKeyboardShortcuts(
  config: KeyboardShortcutsConfig | undefined,
  isMac: boolean,
): KeyboardShortcutResolver {
  const disabled = new Set<string>(config?.disabledCommands);
  const overrides = new Map(Object.entries(config?.bindings ?? {}));
  for (const id of disabled) {
    if (!builtInKeyboardShortcuts.some((row) => row.commandId === id)) {
      throw new Error(`SuperDoc: unknown keyboard shortcut command "${id}"`);
    }
  }
  for (const [id, value] of overrides) {
    if (!builtInKeyboardShortcuts.some((row) => row.bindingId === id)) {
      throw new Error(`SuperDoc: unknown keyboard shortcut binding "${id}"`);
    }
    if (value !== undefined && value !== false && typeof value !== 'string') {
      throw new Error(`SuperDoc: invalid keyboard shortcut for "${id}"`);
    }
  }
  function compilePlatform(mac: boolean) {
    const explicit = new Set(
      builtInKeyboardShortcuts.flatMap((row) => {
        const chord = overrides.get(row.bindingId);
        return disabled.has(row.commandId) || row.platform === (mac ? 'non-mac' : 'mac') || typeof chord !== 'string'
          ? []
          : [parseChord(chord, row, mac).signature];
      }),
    );
    const occupied = new Map<string, BuiltInKeyboardShortcutBindingId>();
    const physical = new Map<string, CompiledShortcut>();
    const eventKey = new Map<string, CompiledShortcut>();
    const ariaHistoryKeys: string[] = [];
    const ariaFocusKeys: string[] = [];
    for (const row of builtInKeyboardShortcuts) {
      if (disabled.has(row.commandId) || row.platform === (mac ? 'non-mac' : 'mac')) continue;
      const override = overrides.get(row.bindingId);
      const chord = override ?? row.defaultChord;
      if (chord === false || chord == null) continue;
      const { key, mask, signature } = parseChord(chord, row, mac);
      if (
        override === undefined &&
        (row.bindingId === 'text-align-center' || row.bindingId === 'tracked-changes-toggle') &&
        explicit.has(signature)
      )
        continue;
      const replacement =
        override !== undefined &&
        (row.defaultChord === null || parseChord(row.defaultChord, row, mac).signature !== signature);
      if (replacement && isOrdinaryClipboardChord(key, mask, mac)) {
        throw invalidChord(chord, row.bindingId);
      }
      const previous = occupied.get(signature);
      if (previous) {
        throw new Error(
          `SuperDoc: keyboard shortcuts "${previous}" and "${row.bindingId}" conflict on ${mac ? 'Mac' : 'Windows/Linux'} (${chord})`,
        );
      }
      occupied.set(signature, row.bindingId);
      const matches = letterOrDigit.test(key) && (replacement || row.keyMatching === 'physical') ? physical : eventKey;
      matches.set(signature, { binding: row, replacement });
      const isHistory = row.commandId === 'undo' || row.commandId === 'redo';
      const isPrimaryHistory = row.bindingId === 'undo' || row.bindingId === 'redo' || row.bindingId === 'redo-y';
      if (isHistory && matches === eventKey && (isPrimaryHistory || replacement))
        ariaHistoryKeys.push(ariaChord(key, mask));
      if (row.commandId === 'toolbar-focus') ariaFocusKeys.push(ariaChord(key, mask));
    }
    return {
      physical,
      eventKey,
      ariaHistoryShortcuts: ariaHistoryKeys.join(' '),
      ariaFocusShortcuts: ariaFocusKeys.join(' '),
    };
  }
  const mac = compilePlatform(true);
  const other = compilePlatform(false);
  const { physical, eventKey, ariaHistoryShortcuts, ariaFocusShortcuts } = isMac ? mac : other;
  const resolve = (event: KeyboardEvent, owner?: 'edit-root') => {
    if (
      event.defaultPrevented ||
      event.isComposing ||
      event.keyCode === 229 ||
      event.key === 'Dead' ||
      event.key === 'Process' ||
      event.getModifierState?.('AltGraph')
    )
      return null;
    const mask =
      (event.ctrlKey ? CTRL : 0) | (event.metaKey ? META : 0) | (event.altKey ? ALT : 0) | (event.shiftKey ? SHIFT : 0);
    const eventKeyName = event.key?.toLowerCase() ?? '';
    const key = eventKeyName === 'unidentified' && event.code === 'Numpad5' ? 'clear' : eventKeyName;
    const physicalKey = /^(?:Key([A-Z])|Digit([0-9]))$/.exec(event.code);
    const logical = eventKey.get(`${mask}:${key}`);
    const positional = physical.get(`${mask}:${(physicalKey?.[1] ?? physicalKey?.[2])?.toLowerCase() ?? key}`);
    if (owner === 'edit-root' && logical && positional && !logical.replacement && !positional.replacement) {
      if (
        positional.binding.bindingId === 'highlight-color' &&
        (logical.binding.bindingId === 'paste-match-destination' || logical.binding.bindingId === 'redo-y-shift')
      ) {
        return positional.binding;
      }
    }
    if (logical) return logical.binding;
    if (positional?.replacement && isOrdinaryClipboardChord(key, mask, isMac)) return null;
    return positional?.binding ?? null;
  };
  return Object.assign(resolve, {
    isCommandEnabled: (commandId: string) => !disabled.has(commandId),
    ariaHistoryShortcuts,
    ariaFocusShortcuts,
  });
}
