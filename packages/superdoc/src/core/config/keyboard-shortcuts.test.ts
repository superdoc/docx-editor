import { describe, expect, it } from 'vite-plus/test';
import {
  compileKeyboardShortcuts as compileShortcuts,
  getBuiltInKeyboardShortcuts,
  type KeyboardShortcutsConfig,
} from './keyboard-shortcuts.js';

function key(key: string, options?: KeyboardEventInit): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { key, ...options });
  const getModifierState = event.getModifierState.bind(event);
  return Object.assign(event, {
    getModifierState: (modifier: string) =>
      modifier === 'AltGraph' ? (options?.modifierAltGraph ?? false) : getModifierState(modifier),
  });
}

function compileKeyboardShortcuts(...options: Parameters<typeof compileShortcuts>) {
  const resolve = compileShortcuts(...options);
  return (...input: Parameters<typeof resolve>) => resolve(...input)?.bindingId ?? null;
}

describe('built-in keyboard shortcuts', () => {
  it('reserves Ctrl+Shift+E for tracking and keeps center available and rebindable', () => {
    const resolve = compileShortcuts(undefined, false);
    const chord = key('E', { code: 'KeyE', ctrlKey: true, shiftKey: true });
    expect(resolve(chord)).toMatchObject({ bindingId: 'tracked-changes-toggle' });
    expect(resolve(key('e', { code: 'KeyE', ctrlKey: true }))).toMatchObject({ bindingId: 'text-align-center' });
    expect(compileShortcuts({ bindings: { 'tracked-changes-toggle': false } }, false)(chord)).toBeNull();
    expect(compileShortcuts({ bindings: { 'tracked-changes-toggle': 'F8' } }, false)(chord)).toBeNull();
    expect(compileShortcuts({ bindings: { 'tracked-changes-toggle': 'F8' } }, false)(key('F8'))).toMatchObject({
      bindingId: 'tracked-changes-toggle',
    });
    expect(
      compileShortcuts(
        { bindings: { 'tracked-changes-toggle': false, 'text-align-center': 'Ctrl+Shift+E' } },
        false,
      )(chord),
    ).toMatchObject({ bindingId: 'text-align-center' });
    expect(resolve(key('E', { code: 'KeyE', ctrlKey: true, shiftKey: true, altKey: true }))).toBeNull();
  });
  it.each([true, false])('preserves explicit bindings that overlap the new defaults (Mac: %s)', (mac) => {
    const mod = { metaKey: mac, ctrlKey: !mac };
    const center = compileShortcuts({ bindings: { 'text-align-center': 'Mod+Shift+E' } }, mac);
    expect(center(key('E', { code: 'KeyE', ...mod, shiftKey: true }))).toMatchObject({
      bindingId: 'text-align-center',
    });
    const bold = compileShortcuts({ bindings: { bold: 'Mod+E' } }, mac);
    expect(bold(key('e', { code: 'KeyE', ...mod }))).toMatchObject({ bindingId: 'bold' });
    expect(bold(key('E', { code: 'KeyE', ctrlKey: true, shiftKey: true }))?.bindingId ?? null).toBe(
      mac ? null : 'tracked-changes-toggle',
    );
  });

  it('still rejects collisions between explicit bindings, including equivalent defaults', () => {
    expect(() =>
      compileShortcuts(
        {
          bindings: {
            'text-align-center': 'Mod+Shift+E',
            'tracked-changes-toggle': 'Ctrl+Shift+E',
          },
        },
        false,
      ),
    ).toThrow(/conflict/);
    expect(() =>
      compileShortcuts(
        {
          bindings: {
            bold: 'Mod+E',
            'text-align-center': 'Mod+E',
          },
        },
        false,
      ),
    ).toThrow(/conflict/);
  });

  it('publishes immutable, unique bindings and unbound additions', () => {
    const catalog = getBuiltInKeyboardShortcuts();
    expect(Object.isFrozen(catalog)).toBe(true);
    expect(catalog.every(Object.isFrozen)).toBe(true);
    expect(new Set(catalog.map((row) => row.bindingId)).size).toBe(catalog.length);
    for (const id of ['header-focus', 'footer-focus', 'total-page-count-insert', 'collapse-selection']) {
      expect(catalog.find((row) => row.bindingId === id)?.defaultChord).toBeNull();
    }
  });

  it('moves one binding, snapshots options and preserves exact legacy aliases', () => {
    const bindings = { 'insert-page-break': 'Alt+Shift+P', 'clear-formatting': false as const };
    const mac = compileKeyboardShortcuts({ bindings }, true);
    const other = compileKeyboardShortcuts(undefined, false);
    bindings['insert-page-break'] = 'Alt+Shift+Q';
    expect(mac(key('Enter', { metaKey: true }))).toBeNull();
    expect(mac(key('Enter', { ctrlKey: true }))).toBe('insert-page-break-alternate-mod');
    expect(mac(key('Enter', { ctrlKey: true, metaKey: true }))).toBe('insert-page-break-ctrl-meta');
    expect(mac(key('π', { code: 'KeyP', altKey: true, shiftKey: true }))).toBe('insert-page-break');
    expect(mac(key('π', { code: 'KeyP', altKey: true, shiftKey: true, modifierAltGraph: true }))).toBeNull();
    expect(mac(key('c', { code: 'KeyC', metaKey: true, altKey: true }))).toBeNull();
    expect(other(key('c', { code: 'KeyC', ctrlKey: true, altKey: true }))).toBe('clear-formatting');
  });

  it('resolves the command recorded for a binding', () => {
    const resolve = compileShortcuts(undefined, false);
    expect(resolve(key('F10', { shiftKey: true }))).toMatchObject({
      bindingId: 'context-menu-open-shift-f10',
      commandId: 'context-menu-open',
    });
  });

  it('advertises primary default history keys on each platform', () => {
    expect(compileShortcuts(undefined, true).ariaHistoryShortcuts).toBe('Meta+Z Meta+Shift+Z Meta+Y');
    expect(compileShortcuts(undefined, false).ariaHistoryShortcuts).toBe('Control+Z Control+Shift+Z Control+Y');
  });

  it('advertises only active, representable history chords on the current platform', () => {
    const config: KeyboardShortcutsConfig = {
      disabledCommands: ['redo'],
      bindings: {
        undo: 'Shift+F8',
        'undo-alternate-mod': false,
        'undo-ctrl-meta': false,
        'undo-alt': 'Alt+Q',
        'undo-alternate-mod-alt': false,
        'undo-ctrl-meta-alt': 'Mod+F9',
        'fields-update': false,
      },
    };
    expect(compileShortcuts(config, true).ariaHistoryShortcuts).toBe('Shift+F8 Meta+F9');
    expect(compileShortcuts(config, false).ariaHistoryShortcuts).toBe('Shift+F8 Control+F9');
    expect(compileShortcuts({ disabledCommands: ['undo', 'redo'] }, false).ariaHistoryShortcuts).toBe('');
  });

  it('advertises the active chord that moves focus out of the document', () => {
    expect(compileShortcuts(undefined, true).ariaFocusShortcuts).toBe('Meta+Alt+Shift+M');
    expect(compileShortcuts(undefined, false).ariaFocusShortcuts).toBe('Control+Alt+Shift+M');
    expect(compileShortcuts({ bindings: { 'toolbar-focus': 'Alt+F10' } }, false).ariaFocusShortcuts).toBe('Alt+F10');
    expect(compileShortcuts({ disabledCommands: ['toolbar-focus'] }, false).ariaFocusShortcuts).toBe('');
  });

  it("selects the table with Word's Alt+5 on the numeric keypad (Num Lock off) and leaves macOS unbound like Word", () => {
    const windows = compileShortcuts(undefined, false);
    const mac = compileShortcuts(undefined, true);
    const keypadFive = (options: KeyboardEventInit = {}) => key('Clear', { code: 'Numpad5', altKey: true, ...options });
    expect(windows(keypadFive())).toMatchObject({ bindingId: 'select-table', commandId: 'select-table' });
    expect(windows(key('Unidentified', { code: 'Numpad5', altKey: true }))).toMatchObject({
      commandId: 'select-table',
    });
    expect(windows(key('Unidentified', { code: 'Numpad6', altKey: true }))).toBeNull();
    expect(windows(key('Clear', { code: 'Numpad5' }))).toBeNull();
    expect(windows(key('5', { code: 'Numpad5', altKey: true }))).toBeNull();
    expect(windows(key('5', { code: 'Digit5', altKey: true }))).toBeNull();
    expect(mac(keypadFive())).toBeNull();
    expect(getBuiltInKeyboardShortcuts().find((row) => row.bindingId === 'select-table-mac')).toMatchObject({
      defaultChord: null,
      platform: 'mac',
      suggestedChord: 'Ctrl+Shift+T',
    });
    const macBound = compileShortcuts({ bindings: { 'select-table-mac': 'Ctrl+Shift+T' } }, true);
    expect(macBound(key('T', { code: 'KeyT', ctrlKey: true, shiftKey: true }))).toMatchObject({
      commandId: 'select-table',
    });
    expect(compileShortcuts({ disabledCommands: ['select-table'] }, false)(keypadFive())).toBeNull();
    expect(() => compileShortcuts({ bindings: { 'select-table': 'Clear' } }, false)).toThrow(/select-table/);
  });

  it('uses the default chord when a binding override is undefined', () => {
    const resolve = compileKeyboardShortcuts({ bindings: { bold: undefined } }, false);
    expect(resolve(key('b', { code: 'KeyB', ctrlKey: true }))).toBe('bold');
  });

  it.each([true, false])('keeps ordinary logical clipboard keys open on the Mac map: %s', (mac) => {
    const resolve = compileKeyboardShortcuts(
      { bindings: { bold: 'Mod+Q', italic: 'AlternateMod+Q', underline: 'Mod+Shift+Q', link: 'Mod+Alt+Q' } },
      mac,
    );
    const mod = { metaKey: mac, ctrlKey: !mac };
    const alternateMod = { metaKey: !mac, ctrlKey: mac };
    for (const logical of ['c', 'x', 'v']) {
      for (const repeat of [false, true]) {
        expect.soft(resolve(key(logical, { ...mod, code: 'KeyQ', repeat }))).toBeNull();
      }
    }
    expect(resolve(key('q', { ...mod, code: 'KeyQ' }))).toBe('bold');
    expect(resolve(key('q', mod))).toBe('bold');
    expect(resolve(key('v', { ...alternateMod, code: 'KeyQ' }))).toBe('italic');
    expect(resolve(key('c', { ...mod, code: 'KeyQ', shiftKey: true }))).toBe('underline');
    expect(resolve(key('x', { ...mod, code: 'KeyQ', altKey: true }))).toBe('link');
    for (const config of [undefined, { bindings: { bold: '  MOD + b  ' } }]) {
      expect(compileKeyboardShortcuts(config, mac)(key('v', { ...mod, code: 'KeyB' }))).toBe('bold');
    }
  });

  it.each([
    ['v', 'KeyH', 'paste-match-destination', 'highlight-color'],
    ['y', 'KeyH', 'redo-y-shift', 'highlight-color'],
    ['f', 'KeyE', 'find-shift', 'find-shift'],
    ['z', 'KeyH', 'redo', 'redo'],
  ])('resolves logical %s from %s at the edit root', (logical, code, ordinary, editRoot) => {
    const equivalent: KeyboardShortcutsConfig = {
      bindings: {
        'paste-match-destination': ' Shift + MOD + v ',
        'redo-y-shift': ' Shift + MOD + y ',
        'find-shift': ' Shift + MOD + f ',
        'highlight-color': ' Shift + MOD + h ',
        'text-align-center': ' MOD + e ',
      },
    };
    for (const config of [undefined, equivalent]) {
      const resolve = compileKeyboardShortcuts(config, false);
      const event = key(logical, { code, ctrlKey: true, shiftKey: true });
      expect(resolve(event)).toBe(ordinary);
      expect(resolve(event, 'edit-root')).toBe(editRoot);
    }
  });

  it('keeps the logical owners when a physical default is disabled or replaced', () => {
    const resolve = compileKeyboardShortcuts(
      {
        bindings: {
          'highlight-color': false,
          bold: 'Mod+Shift+H',
          'text-align-center': false,
          'tracked-changes-toggle': false,
          'text-align-right': 'Mod+Shift+E',
        },
      },
      true,
    );
    const modShift = { metaKey: true, shiftKey: true };
    expect(resolve(key('v', { ...modShift, code: 'KeyH' }), 'edit-root')).toBe('paste-match-destination');
    expect(resolve(key('y', { ...modShift, code: 'KeyH' }), 'edit-root')).toBe('redo-y-shift');
    expect(resolve(key('f', { ...modShift, code: 'KeyE' }), 'edit-root')).toBe('find-shift');
    expect(resolve(key('h', { ...modShift, code: 'KeyH' }), 'edit-root')).toBe('bold');
    expect(resolve(key('e', { ...modShift, code: 'KeyE' }), 'edit-root')).toBe('text-align-right');
  });

  it.each([undefined, 'Mod+Z', 'mod+z', ' MOD + z '])('preserves logical undo and redo on QWERTZ for %s', (undo) => {
    const resolve = compileKeyboardShortcuts(undo === undefined ? undefined : { bindings: { undo } }, false);
    expect(resolve(key('z', { code: 'KeyY', ctrlKey: true }))).toBe('undo');
    expect(resolve(key('y', { code: 'KeyZ', ctrlKey: true }))).toBe('redo-y');
  });

  it('preserves logical matching for reordered modifiers and requires the exact set', () => {
    const resolve = compileKeyboardShortcuts({ bindings: { 'undo-ctrl-meta-alt': 'Alt+Meta+Ctrl+Z' } }, true);
    expect(resolve(key('z', { code: 'KeyY', ctrlKey: true, metaKey: true, altKey: true }))).toBe('undo-ctrl-meta-alt');
    expect(resolve(key('z', { code: 'KeyY', ctrlKey: true, metaKey: true }))).toBe('undo-ctrl-meta');
  });

  it('compares the effective default on each platform', () => {
    const config: KeyboardShortcutsConfig = { bindings: { undo: 'Ctrl+Z', 'undo-alternate-mod': false } };
    const windows = compileKeyboardShortcuts(config, false);
    const mac = compileKeyboardShortcuts(config, true);
    const logicalZ = key('z', { code: 'KeyY', ctrlKey: true });
    const physicalZ = key('w', { code: 'KeyZ', ctrlKey: true });
    expect(windows(logicalZ)).toBe('undo');
    expect(windows(physicalZ)).toBeNull();
    expect(mac(logicalZ)).toBeNull();
    expect(mac(physicalZ)).toBe('undo');
  });

  it('disables every alias by command and allows a swap of distinct actions', () => {
    const resolve = compileKeyboardShortcuts(
      {
        disabledCommands: ['linked-style', 'insert-page-break'],
        bindings: {
          'insert-page-break': 'Alt+P',
          'text-align-left': 'Mod+Shift+R',
          'text-align-right': 'Mod+Shift+L',
        },
      },
      true,
    );
    expect(resolve(key('Enter', { ctrlKey: true, metaKey: true }))).toBeNull();
    expect(resolve(key('p', { altKey: true }))).toBeNull();
    expect(resolve(key('¡', { code: 'Digit1', altKey: true, metaKey: true }))).toBeNull();
    expect(resolve(key('L', { shiftKey: true, metaKey: true }))).toBe('text-align-right');
  });

  it('detects cross-platform collisions and rejects keys reserved for input', () => {
    expect(() => compileKeyboardShortcuts({ bindings: { bold: 'Ctrl+Alt+C' } }, true)).toThrow(
      /bold.*clear-formatting/,
    );
    expect(() => compileKeyboardShortcuts({ bindings: { undo: 'Ctrl+Z' } }, false)).toThrow(
      /undo.*undo-alternate-mod.*Mac/,
    );
    for (const chord of [
      'B',
      'Shift+B',
      'Mod+Tab',
      'Escape',
      'Shift+ArrowLeft',
      'Mod+Ctrl+Meta+B',
      'Mod+C',
      'Ctrl+V',
    ]) {
      expect(() => compileKeyboardShortcuts({ bindings: { bold: chord } }, true)).toThrow(/bold/);
    }
    const resolve = compileKeyboardShortcuts({ bindings: { 'collapse-selection': 'escape' } }, true);
    expect(resolve(key('Escape'))).toBe('collapse-selection');
    expect(resolve(key('Escape', { isComposing: true }))).toBeNull();
  });
});
