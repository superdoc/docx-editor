import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { DOMWrapper, flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { defineComponent, h, nextTick } from 'vue';
import ButtonGroup from './ButtonGroup.vue';
import StyleButtonsList from './StyleButtonsList.vue';
import { useToolbarItem, type ToolbarItem } from './use-toolbar-item.js';
import { TOOLBAR_FONTS, TOOLBAR_FONT_SIZES } from './constants.js';
import { TOOLBAR_FOCUS_STOP_SELECTOR } from './toolbar-roving-focus.js';
import { globalPropertiesWith } from '../../../test-support/global-properties.js';
import { BuiltInToolbar } from '../built-in-toolbar.js';
import { createHighContrastMode } from '../../../composables/use-high-contrast-mode.js';
import { ENGLISH_I18N } from '../../../core/i18n/create-i18n.js';

let wrapper: VueWrapper | null;

const makeFontControls = () => {
  const fontFamily = useToolbarItem({
    type: 'dropdown',
    name: 'fontFamily',
    command: 'setFontFamily',
    label: 'Arial',
    defaultLabel: 'Arial',
    hasCaret: true,
    hasInlineTextInput: true,
    inlineTextInputVisible: true,
    isWide: true,
    attributes: { ariaLabel: 'Font family' },
    options: TOOLBAR_FONTS.map((option) => ({ ...option })),
  });
  const separator = useToolbarItem({ type: 'separator', name: 'separator', isNarrow: true });
  const fontSize = useToolbarItem({
    type: 'dropdown',
    name: 'fontSize',
    command: 'setFontSize',
    label: '12',
    defaultLabel: '12',
    hasCaret: true,
    hasInlineTextInput: true,
    inlineTextInputVisible: true,
    isWide: true,
    attributes: { ariaLabel: 'Font size' },
    options: TOOLBAR_FONT_SIZES,
  });
  return [fontFamily, separator, fontSize];
};

const makeBulletList = () => {
  const bulletList: ToolbarItem = useToolbarItem({
    type: 'dropdown',
    name: 'list',
    command: 'toggleBulletListStyle',
    splitButton: true,
    splitButtonCommand: 'toggleBulletList',
    hasCaret: true,
    attributes: { ariaLabel: 'Bulleted list' },
    options: [
      {
        type: 'render',
        key: 'bullet-style-buttons',
        render: () =>
          h(StyleButtonsList, {
            buttons: [
              { key: 'disc', icon: '<svg></svg>', ariaLabel: 'Disc' },
              { key: 'circle', icon: '<svg></svg>', ariaLabel: 'Circle' },
            ],
          }),
      },
    ],
  });
  return bulletList;
};

const mountGroup = (toolbarItems: ToolbarItem[]) => {
  wrapper = mount(ButtonGroup, {
    props: { toolbarItems, overflowItems: [], position: 'center' },
    attachTo: document.body,
    global: {
      config: {
        globalProperties: globalPropertiesWith({
          $toolbar: { toolbarItems, overflowItems: [] },
        }),
      },
    },
  });
  return wrapper;
};

const mountOverflowGroup = (attachTo: HTMLElement = document.body, additionalItems: ToolbarItem[] = []) => {
  const overflow = useToolbarItem({
    type: 'overflow',
    name: 'overflow',
    attributes: { ariaLabel: 'Overflow items' },
  });
  const bold = useToolbarItem({
    type: 'button',
    name: 'bold',
    command: 'bold',
    defaultLabel: 'Bold',
    attributes: { ariaLabel: 'Bold' },
  });
  const zoom = useToolbarItem({
    type: 'dropdown',
    name: 'zoom',
    command: 'setZoom',
    label: '100%',
    defaultLabel: '100%',
    hasCaret: true,
    attributes: { ariaLabel: 'Zoom' },
    options: [{ label: '125%', key: 1.25, props: { 'data-item': 'btn-zoom-option' } }],
  });
  const toolbarItems = [overflow];
  const overflowItems = [bold, zoom, ...additionalItems];
  const emitCommand = vi.fn();

  wrapper = mount(ButtonGroup, {
    props: { toolbarItems, overflowItems, position: 'right', onCommand: emitCommand },
    attachTo,
    global: {
      config: {
        globalProperties: globalPropertiesWith({
          $toolbar: { emitCommand, toolbarItems, overflowItems },
        }),
      },
    },
  });
  return { emitCommand, wrapper };
};

beforeEach(() => {
  vi.spyOn(Date, 'now').mockReturnValue(Date.now());
});

afterEach(() => {
  vi.restoreAllMocks();
  wrapper?.unmount();
  wrapper = null;
  Object.defineProperty(document, 'fullscreenElement', { configurable: true, value: null });
  document.body.innerHTML = '';
});

describe('ButtonGroup button activation', () => {
  it('consumes Enter when opening a surface so its newly focused button is not activated', async () => {
    const item = useToolbarItem({
      type: 'button',
      name: 'watermark',
      defaultLabel: 'Watermark',
      attributes: { ariaLabel: 'Watermark' },
    });
    mountGroup([item]);
    const button = wrapper!.get<HTMLElement>('[aria-label="Watermark"]');
    const dispatched = new Promise<KeyboardEvent>((resolve) => {
      button.element.addEventListener('keydown', resolve, { once: true, capture: true });
    });
    await button.trigger('keydown', { key: 'Enter' });
    const event = await dispatched;

    expect(wrapper!.emitted('command')).toEqual([[{ item }]]);
    expect(event.defaultPrevented).toBe(true);
  });

  it('forwards the static argument of a button created with one', async () => {
    const item = useToolbarItem({
      type: 'button',
      name: 'rtl',
      command: 'setTextDirection',
      argument: { direction: 'rtl' },
      defaultLabel: 'Right to left',
      attributes: { ariaLabel: 'Right to left' },
    });
    mountGroup([item]);

    await wrapper!.get('[aria-label="Right to left"]').trigger('click');

    expect(wrapper!.emitted('command')).toEqual([[{ item, argument: { direction: 'rtl' } }]]);
  });
});

describe('ButtonGroup font-family combobox wiring', () => {
  it.each(['fontFamily', 'fontSize'])('keeps the %s tooltip clear of its open list', async (name) => {
    const item = makeFontControls().find((control) => control.name.value === name)!;
    item.tooltip.value = name;
    const group = mountGroup([item]);
    const trigger = group.get('.sd-tooltip-trigger');
    const tooltip = () => document.body.querySelector('.sd-tooltip-content');
    vi.useFakeTimers();
    try {
      await trigger.trigger('mouseenter');
      await vi.advanceTimersByTimeAsync(150);
      expect(tooltip()?.textContent).toContain(name);

      item.expand.value = true;
      await nextTick();
      expect(document.body.querySelector('[role="listbox"]')).not.toBeNull();
      expect(tooltip()).toBeNull();
      await trigger.trigger('mouseenter');
      await vi.advanceTimersByTimeAsync(150);
      expect(tooltip()).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('renders the editable combobox for the font-family item', () => {
    mountGroup(makeFontControls());

    const combobox = document.body.querySelector('[data-item="btn-fontFamily"] input[role="combobox"]');
    expect(combobox).not.toBeNull();
    expect(combobox?.getAttribute('aria-label')).toBe('Font family');
  });

  it('renders the editable combobox for the font-size item', () => {
    mountGroup(makeFontControls());

    const combobox = document.body.querySelector('[data-item="btn-fontSize"] input[role="combobox"]');
    expect(combobox).not.toBeNull();
    expect(combobox?.getAttribute('aria-label')).toBe('Font size');
  });

  it('moves focus from the font-family combobox to the font-size field on Tab', async () => {
    mountGroup(makeFontControls());

    const combobox = wrapper!.get<HTMLElement>('[data-item="btn-fontFamily"] input[role="combobox"]');
    combobox.element.focus();
    await combobox.trigger('keydown', { key: 'Tab' });
    await nextTick();

    const fontSizeInput = document.getElementById('inlineTextInput-fontSize')!;
    expect(fontSizeInput).not.toBeNull();
    expect(document.activeElement).toBe(fontSizeInput);
  });

  it('moves focus from the font-size field back to the font-family combobox on Shift+Tab', async () => {
    mountGroup(makeFontControls());

    const fontSizeInput = document.getElementById('inlineTextInput-fontSize')!;
    fontSizeInput.focus();
    await new DOMWrapper(fontSizeInput).trigger('keydown', {
      key: 'Tab',
      shiftKey: true,
    });
    await nextTick();
    await new Promise((resolve) => requestAnimationFrame(resolve));

    const combobox = document.getElementById('inlineTextInput-fontFamily');
    expect(combobox).not.toBeNull();
    expect(document.activeElement).toBe(combobox);
  });

  it('moves focus from the font-size combobox to the editor on Tab (Word chain end)', async () => {
    const editor = document.createElement('div');
    editor.className = 'ProseMirror';
    editor.tabIndex = -1;
    document.body.appendChild(editor);

    mountGroup(makeFontControls());

    const fontSizeInput = document.getElementById('inlineTextInput-fontSize')!;
    fontSizeInput.focus();
    await new DOMWrapper(fontSizeInput).trigger('keydown', { key: 'Tab' });
    await nextTick();

    expect(document.activeElement).toBe(editor);
    editor.remove();
  });

  it('ends the Tab chain at the font-size field even when a later toolbar control could take focus', async () => {
    const editor = document.createElement('div');
    editor.className = 'ProseMirror';
    editor.tabIndex = -1;
    document.body.appendChild(editor);

    const bold = useToolbarItem({
      type: 'button',
      name: 'bold',
      command: 'bold',
      defaultLabel: 'Bold',
      attributes: { ariaLabel: 'Bold' },
    });
    mountGroup([...makeFontControls(), bold]);

    const boldButton = document.body.querySelector('[data-item="btn-bold"]');
    expect(boldButton).not.toBeNull();

    const fontSizeInput = document.getElementById('inlineTextInput-fontSize')!;
    fontSizeInput.focus();
    await new DOMWrapper(fontSizeInput).trigger('keydown', { key: 'Tab' });
    await nextTick();

    expect(document.activeElement).toBe(editor);
    editor.remove();
  });
});

describe('ButtonGroup overflow menu', () => {
  it('closes overflow and focuses its durable trigger before opening the Watermark dialog', async () => {
    const watermark = useToolbarItem({
      type: 'button',
      name: 'watermark',
      defaultLabel: 'Watermark',
      attributes: { ariaLabel: 'Watermark' },
    });
    const { emitCommand } = mountOverflowGroup(document.body, [watermark]);
    const trigger = wrapper!.get('[aria-label="Overflow items"]');
    await trigger.trigger('click');
    await nextTick();
    const button = document.body.querySelector<HTMLElement>('[aria-label="Watermark"]')!;
    button.focus();
    let focusAtCommand;
    emitCommand.mockImplementation(() => {
      focusAtCommand = document.activeElement;
    });

    await new DOMWrapper(button).trigger('keydown', { key: 'Enter' });
    await nextTick();

    expect(emitCommand).toHaveBeenCalledOnce();
    expect(focusAtCommand).toBe(trigger.element);
    expect(document.body.querySelector('.sd-toolbar-overflow-menu')).toBeNull();
  });

  it('keeps pointer actions from taking focus away from the editor', async () => {
    const editor = document.createElement('div');
    editor.tabIndex = -1;
    document.body.appendChild(editor);
    editor.focus();

    mountOverflowGroup();
    await wrapper!.get('[aria-label="Overflow items"]').trigger('click');
    await nextTick();

    const bold = document.body.querySelector<HTMLElement>('[aria-label="Bold"]')!;
    const mouseDown = new MouseEvent('mousedown', { bubbles: true, cancelable: true });

    expect(bold.dispatchEvent(mouseDown)).toBe(false);
    expect(mouseDown.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(editor);
  });

  it('renders the menu outside the toolbar host so clipping containers cannot hide it', async () => {
    mountOverflowGroup();

    await wrapper!.get('[aria-label="Overflow items"]').trigger('click');
    await nextTick();

    const menu = document.body.querySelector<HTMLElement>('.sd-toolbar-overflow-menu')!;
    expect(menu).not.toBeNull();
    expect(wrapper!.element.contains(menu)).toBe(false);
    expect(menu.style.position).toBe('fixed');
  });

  it('keeps the menu inside the browser fullscreen element', async () => {
    const fullscreenRoot = document.createElement('section');
    document.body.append(fullscreenRoot);
    Object.defineProperty(document, 'fullscreenElement', { configurable: true, value: fullscreenRoot });

    const overflow = useToolbarItem({
      type: 'overflow',
      name: 'overflow',
      attributes: { ariaLabel: 'Overflow items' },
    });
    const bold = useToolbarItem({
      type: 'button',
      name: 'bold',
      command: 'bold',
      defaultLabel: 'Bold',
      attributes: { ariaLabel: 'Bold' },
    });
    const toolbarItems = [overflow];
    const overflowItems = [bold];

    wrapper = mount(ButtonGroup, {
      props: { toolbarItems, overflowItems, position: 'right' },
      attachTo: fullscreenRoot,
      global: {
        config: {
          globalProperties: globalPropertiesWith({
            $toolbar: { emitCommand: vi.fn(), toolbarItems, overflowItems },
          }),
        },
      },
    });

    await wrapper.get('[aria-label="Overflow items"]').trigger('click');
    await nextTick();

    const menu = fullscreenRoot.querySelector('.sd-toolbar-overflow-menu');
    expect(menu).not.toBeNull();
    expect(wrapper.element.contains(menu)).toBe(false);
  });

  it('moves an open menu when the browser enters and exits fullscreen', async () => {
    const fullscreenRoot = document.createElement('section');
    document.body.append(fullscreenRoot);
    mountOverflowGroup(fullscreenRoot);

    await wrapper!.get('[aria-label="Overflow items"]').trigger('click');
    await nextTick();
    const menu = document.body.querySelector<HTMLElement>('.sd-toolbar-overflow-menu')!;
    expect(menu).not.toBeNull();
    expect(fullscreenRoot.contains(menu)).toBe(false);

    Object.defineProperty(document, 'fullscreenElement', { configurable: true, value: fullscreenRoot });
    document.dispatchEvent(new Event('fullscreenchange'));
    await nextTick();
    await nextTick();

    expect(fullscreenRoot.contains(menu)).toBe(true);

    Object.defineProperty(document, 'fullscreenElement', { configurable: true, value: null });
    document.dispatchEvent(new Event('fullscreenchange'));
    await nextTick();
    await nextTick();

    expect(fullscreenRoot.contains(menu)).toBe(false);
  });

  it('keeps teleported controls interactive and closes the menu with Escape', async () => {
    const { emitCommand } = mountOverflowGroup();
    const trigger = wrapper!.get('[aria-label="Overflow items"]');

    await trigger.trigger('keydown', { key: 'Enter' });
    await nextTick();
    const bold = document.body.querySelector<HTMLElement>('[aria-label="Bold"]')!;
    expect(bold).not.toBeNull();
    await new DOMWrapper(bold).trigger('click');
    await nextTick();

    expect(emitCommand).toHaveBeenCalledTimes(1);

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    await nextTick();

    expect(document.body.querySelector('.sd-toolbar-overflow-menu')).toBeNull();
  });

  it('keeps nested dropdown controls usable inside the overflow panel', async () => {
    const { emitCommand } = mountOverflowGroup();

    await wrapper!.get('[aria-label="Overflow items"]').trigger('click');
    await nextTick();

    const zoom = document.body.querySelector<HTMLElement>('[aria-label="Zoom"]')!;
    zoom.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    await new DOMWrapper(zoom).trigger('click');
    await nextTick();

    expect(document.body.querySelector('.sd-toolbar-overflow-menu')).not.toBeNull();
    const zoom125 = document.body.querySelector<HTMLElement>('[data-item="btn-zoom-option"]')!;
    expect(zoom125).not.toBeNull();

    zoom125.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    await new DOMWrapper(zoom125).trigger('click');
    await nextTick();

    expect(emitCommand).toHaveBeenCalledWith(
      expect.objectContaining({
        argument: '125%',
        option: expect.objectContaining({ label: '125%', key: 1.25 }),
      }),
    );
    expect(document.body.querySelector('.sd-toolbar-overflow-menu')).not.toBeNull();
  });
});

const advanceClockPastVueListenerAttachTime = () => {
  let now = Date.now();
  vi.mocked(Date.now).mockImplementation(() => (now += 1));
};

describe('ButtonGroup toolbar keyboard model', () => {
  beforeEach(advanceClockPastVueListenerAttachTime);

  const makeButtons = (names: string[], disabledNames: string[] = []) =>
    names.map((name) =>
      useToolbarItem({
        type: 'button',
        name,
        command: name,
        defaultLabel: name,
        disabled: disabledNames.includes(name),
        attributes: { ariaLabel: name },
      }),
    );
  const controls = () => [...document.body.querySelectorAll<HTMLElement>(TOOLBAR_FOCUS_STOP_SELECTOR)];
  const control = (name: string) => document.body.querySelector<HTMLElement>(`[aria-label="${name}"]`)!;
  const tabStops = () =>
    [...document.body.querySelectorAll<HTMLElement>(`${TOOLBAR_FOCUS_STOP_SELECTOR}, input[role="combobox"]`)].filter(
      (element) => element.tabIndex >= 0,
    );
  const press = (target: EventTarget, key: string, init: KeyboardEventInit = {}) => {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
    target.dispatchEvent(event);
    return event;
  };
  const mountToolbarGroups = (...groups: ToolbarItem[][]) => {
    const groupProps = (toolbarItems: ToolbarItem[]) => ({ toolbarItems, overflowItems: [], position: 'left' });
    wrapper = mount(
      defineComponent({
        render: () =>
          h(
            'div',
            { role: 'toolbar', 'aria-label': 'Toolbar' },
            groups.map((items) => h(ButtonGroup, groupProps(items))),
          ),
      }),
      {
        attachTo: document.body,
        global: {
          config: { globalProperties: globalPropertiesWith({ $toolbar: { toolbarItems: [], overflowItems: [] } }) },
        },
      },
    );
  };

  it('puts the roving tabindex on the element that carries the role and name', () => {
    mountGroup(makeButtons(['bold', 'italic']));
    const [bold, italic] = controls();

    expect(bold.getAttribute('role')).toBe('button');
    expect(tabStops()).toEqual([bold]);
    expect(document.body.querySelector('.sd-toolbar-item-ctn[tabindex]')).toBeNull();
    expect(document.body.querySelector('.button-group')?.hasAttribute('role')).toBe(false);

    bold.focus();
    expect(press(bold, 'ArrowRight').defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(italic);
    expect(tabStops()).toEqual([italic]);

    press(italic, 'ArrowLeft');
    expect(document.activeElement).toBe(bold);
    expect(tabStops()).toEqual([bold]);

    press(bold, 'ArrowLeft');
    expect(document.activeElement).toBe(bold);
  });

  it('keeps one Tab stop for the whole toolbar and moves across groups with arrows, Home and End', () => {
    mountToolbarGroups(makeButtons(['bold', 'italic']), makeButtons(['underline', 'strike'], ['underline']));

    expect(tabStops()).toEqual([control('bold')]);

    control('italic').focus();
    expect(tabStops()).toEqual([control('italic')]);
    press(control('italic'), 'ArrowRight');
    expect(document.activeElement).toBe(control('strike'));

    press(control('strike'), 'Home');
    expect(document.activeElement).toBe(control('bold'));
    press(control('bold'), 'End');
    expect(document.activeElement).toBe(control('strike'));
    expect(tabStops()).toEqual([control('strike')]);
  });

  it('lets Tab and Shift+Tab leave the toolbar natively', () => {
    mountToolbarGroups(makeButtons(['bold']), makeButtons(['italic']));
    control('bold').focus();

    expect(press(control('bold'), 'Tab').defaultPrevented).toBe(false);
    expect(press(control('bold'), 'Tab', { shiftKey: true }).defaultPrevented).toBe(false);
    expect(document.activeElement).toBe(control('bold'));
  });

  it('moves the Tab stop off a control once it becomes disabled', async () => {
    const items = makeButtons(['bold', 'italic']);
    mountGroup(items);
    expect(tabStops()).toEqual([control('bold')]);

    items[0].setDisabled(true);
    await nextTick();

    expect(tabStops()).toEqual([control('italic')]);
  });

  it('leaves a font combobox with the arrow keys only once the caret reaches its edge', () => {
    mountToolbarGroups([...makeButtons(['undo']), ...makeFontControls(), ...makeButtons(['bold'])]);
    const fontFamily = document.getElementById('inlineTextInput-fontFamily') as HTMLInputElement;
    const fontSize = document.getElementById('inlineTextInput-fontSize') as HTMLInputElement;
    expect(tabStops()).toEqual([control('undo')]);

    fontFamily.focus();
    fontFamily.setSelectionRange(0, fontFamily.value.length);
    expect(press(fontFamily, 'ArrowRight').defaultPrevented).toBe(false);
    expect(document.activeElement).toBe(fontFamily);

    fontFamily.setSelectionRange(fontFamily.value.length, fontFamily.value.length);
    press(fontFamily, 'ArrowRight');
    expect(document.activeElement).toBe(fontSize);
    expect(tabStops()).toEqual([fontSize]);

    fontSize.setSelectionRange(fontSize.value.length, fontSize.value.length);
    press(fontSize, 'ArrowRight');
    expect(document.activeElement).toBe(control('bold'));

    press(control('bold'), 'Home');
    expect(document.activeElement).toBe(control('undo'));
  });

  it('keeps modified arrow keys in a font field for text editing', () => {
    mountToolbarGroups([...makeButtons(['undo']), ...makeFontControls()]);
    const fontSize = document.getElementById('inlineTextInput-fontSize') as HTMLInputElement;
    fontSize.focus();
    fontSize.setSelectionRange(0, 0);

    for (const modifier of ['ctrlKey', 'altKey', 'metaKey', 'shiftKey']) {
      expect(press(fontSize, 'ArrowLeft', { [modifier]: true }).defaultPrevented).toBe(false);
      expect(document.activeElement).toBe(fontSize);
    }
    press(fontSize, 'ArrowLeft');
    expect(document.activeElement).toBe(document.getElementById('inlineTextInput-fontFamily'));
  });

  it("hands Tab at the end of the font Tab chain to this toolbar's editor when two editors share the page", async () => {
    const createV2Editor = () => {
      const stage = document.createElement('div');
      stage.dataset.role = 'v2-stage';
      stage.dataset.editorHost = 'v2';
      stage.setAttribute('role', 'textbox');
      stage.tabIndex = 0;
      const ime = document.createElement('textarea');
      ime.className = 'ts-ime';
      ime.dataset.v2ImeHost = 'true';
      ime.tabIndex = -1;
      stage.append(ime);
      document.body.append(stage);
      return { stage, ime };
    };
    const otherEditor = createV2Editor();
    const ownEditor = createV2Editor();
    const toolbarItems = makeFontControls();
    wrapper = mount(ButtonGroup, {
      props: { toolbarItems, overflowItems: [], position: 'center' },
      attachTo: document.body,
      global: {
        config: {
          globalProperties: globalPropertiesWith({
            $toolbar: { toolbarItems, overflowItems: [], superdoc: { focus: () => ownEditor.ime.focus() } },
          }),
        },
      },
    });

    const fontSize = document.getElementById('inlineTextInput-fontSize')!;
    fontSize.focus();
    await new DOMWrapper(fontSize).trigger('keydown', { key: 'Tab' });
    await nextTick();

    expect(document.activeElement).toBe(ownEditor.ime);
    expect(otherEditor.stage.contains(document.activeElement)).toBe(false);
  });

  it('announces dropdown triggers as menu buttons and options as checked menu radios', async () => {
    const lineHeight = useToolbarItem({
      type: 'dropdown',
      name: 'lineHeight',
      command: 'setLineHeight',
      hasCaret: true,
      selectedValue: '1',
      attributes: { ariaLabel: 'Line height' },
      options: [
        { label: '1.0', key: '1' },
        { label: '2.0', key: '2' },
      ],
    });
    mountGroup([lineHeight]);
    const trigger = control('Line height');

    expect(trigger.getAttribute('aria-haspopup')).toBe('menu');
    expect(trigger.getAttribute('aria-expanded')).toBe('false');

    trigger.focus();
    press(trigger, 'Enter');
    await nextTick();

    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    const options = [...document.body.querySelectorAll<HTMLElement>('.toolbar-dropdown-option')];
    expect(options.map((option) => [option.getAttribute('role'), option.getAttribute('aria-checked')])).toEqual([
      ['menuitemradio', 'true'],
      ['menuitemradio', 'false'],
    ]);
  });

  it('leaves the menu role to a rendered option that draws its own menu', async () => {
    const renderMenu = () =>
      h('div', { role: 'menu', 'aria-label': 'Table actions' }, [h('button', { role: 'menuitem' }, 'Add row')]);
    const tableActions = useToolbarItem({
      type: 'dropdown',
      name: 'tableActions',
      attributes: { ariaLabel: 'Table actions' },
      options: [{ type: 'render', key: 'actions', rendersMenu: true, render: renderMenu }],
    });
    const bulletList = makeBulletList();
    mountGroup([tableActions, bulletList]);

    const trigger = control('Table actions');
    trigger.focus();
    press(trigger, 'Enter');
    await nextTick();

    const surface = document.body.querySelector<HTMLElement>('[data-sd-part="dropdown-menu"]')!;
    const wrapperOption = surface.querySelector<HTMLElement>('.toolbar-dropdown-option')!;
    expect(surface.hasAttribute('role')).toBe(false);
    expect([wrapperOption.getAttribute('role'), wrapperOption.getAttribute('aria-label')]).toEqual([null, null]);
    expect(surface.querySelector('[role="menu"]')?.getAttribute('aria-label')).toBe('Table actions');

    bulletList.expand.value = true;
    tableActions.expand.value = false;
    await nextTick();
    const listSurface = document.body.querySelector<HTMLElement>('[data-sd-part="dropdown-menu"]')!;
    expect(listSurface.getAttribute('role')).toBe('menu');
    expect(listSurface.querySelector('.toolbar-dropdown-option')?.getAttribute('role')).toBe('menuitem');
  });

  it.each(['textAlign', 'list', 'numberedlist', 'color', 'highlight'])(
    'opens the built-in %s options as one menu named after its control, with no menu item inside another',
    async (name) => {
      const toolbar = new BuiltInToolbar({
        highContrastMode: createHighContrastMode(),
        i18n: ENGLISH_I18N,
        hideButtons: false,
      });
      try {
        const item = toolbar.toolbarItems.find((candidate) => candidate.name.value === name)!;
        mountGroup([item]);
        item.expand.value = true;
        await flushPromises();

        const surface = document.body.querySelector<HTMLElement>('[data-sd-part="dropdown-menu"]')!;
        const menus = Array.from(surface.querySelectorAll('[role="menu"]'));
        expect(surface.hasAttribute('role')).toBe(false);
        expect(menus.map((menu) => menu.getAttribute('aria-label'))).toEqual([item.attributes.value.ariaLabel]);
        expect(surface.querySelector('[role^="menuitem"] [role^="menuitem"]')).toBeNull();
        expect(menus[0].querySelectorAll('[role^="menuitem"]').length).toBeGreaterThan(1);
      } finally {
        toolbar.destroy();
      }
    },
  );

  const mountSplitToolbar = () => {
    const [bold, italic] = makeButtons(['bold', 'italic']);
    const bulletList = makeBulletList();
    const onCommand = vi.fn();
    const groupProps = (toolbarItems: ToolbarItem[]) => ({
      toolbarItems,
      overflowItems: [],
      position: 'left',
      onCommand,
    });
    wrapper = mount(
      defineComponent({
        render: () =>
          h('div', { role: 'toolbar', 'aria-label': 'Toolbar' }, [
            h(ButtonGroup, groupProps([bold, bulletList])),
            h(ButtonGroup, groupProps([italic])),
          ]),
      }),
      {
        attachTo: document.body,
        global: {
          config: { globalProperties: globalPropertiesWith({ $toolbar: { toolbarItems: [], overflowItems: [] } }) },
        },
      },
    );
    return { bulletList, onCommand };
  };
  const commandNames = (onCommand: ReturnType<typeof vi.fn>) =>
    onCommand.mock.calls.map(([payload]) => (payload as { item: ToolbarItem }).item.command);

  it('gives a split button two named stops: a pressed toggle and a menu button for its options', async () => {
    const { bulletList } = mountSplitToolbar();
    const main = control('Bulleted list');
    const caret = control('Bulleted list options');

    expect(main.getAttribute('role')).toBe('button');
    expect(main.getAttribute('aria-pressed')).toBe('false');
    expect(main.hasAttribute('aria-haspopup')).toBe(false);
    expect(main.hasAttribute('aria-expanded')).toBe(false);
    expect(caret.getAttribute('role')).toBe('button');
    expect(caret.getAttribute('aria-haspopup')).toBe('menu');
    expect(caret.getAttribute('aria-expanded')).toBe('false');
    expect(caret.hasAttribute('aria-pressed')).toBe(false);
    const wrapperElement = main.closest('.sd-toolbar-item')!;
    expect(wrapperElement.hasAttribute('role')).toBe(false);
    expect(wrapperElement.hasAttribute('tabindex')).toBe(false);
    expect(wrapperElement.getAttribute('data-sd-part')).toBe('toolbar-item');
    expect(wrapperElement.hasAttribute('data-sd-focus-stop')).toBe(false);

    bulletList.activate();
    await nextTick();
    expect(main.getAttribute('aria-pressed')).toBe('true');

    bulletList.setDisabled(true);
    await nextTick();
    expect(main.getAttribute('aria-disabled')).toBe('true');
    expect(caret.getAttribute('aria-disabled')).toBe('true');
  });

  it('reaches both parts of a split button with the arrow keys, Home and End', () => {
    mountSplitToolbar();
    const main = control('Bulleted list');
    const caret = control('Bulleted list options');

    expect(controls()).toEqual([control('bold'), main, caret, control('italic')]);
    control('bold').focus();
    press(control('bold'), 'ArrowRight');
    expect(document.activeElement).toBe(main);
    expect(tabStops()).toEqual([main]);
    press(main, 'ArrowRight');
    expect(document.activeElement).toBe(caret);
    expect(tabStops()).toEqual([caret]);
    press(caret, 'ArrowRight');
    expect(document.activeElement).toBe(control('italic'));
    press(control('italic'), 'ArrowLeft');
    expect(document.activeElement).toBe(caret);
    press(caret, 'ArrowLeft');
    expect(document.activeElement).toBe(main);
    press(main, 'End');
    expect(document.activeElement).toBe(control('italic'));
    press(control('italic'), 'Home');
    expect(document.activeElement).toBe(control('bold'));
  });

  it.each(['Enter', ' '])(
    'toggles the list without opening its menu when %j is pressed on the main part',
    async (key) => {
      const { bulletList, onCommand } = mountSplitToolbar();
      const main = control('Bulleted list');
      main.focus();

      expect(press(main, key).defaultPrevented).toBe(true);
      await nextTick();

      expect(commandNames(onCommand)).toEqual(['toggleBulletList']);
      expect(bulletList.expand.value).toBe(false);
      expect(control('Bulleted list options').getAttribute('aria-expanded')).toBe('false');
      expect(document.activeElement).toBe(main);
    },
  );

  it.each(['Enter', ' ', 'ArrowDown'])(
    'opens the options menu and focuses its first item when %j is pressed on the caret',
    async (key) => {
      const { onCommand } = mountSplitToolbar();
      const caret = control('Bulleted list options');
      caret.focus();

      expect(press(caret, key).defaultPrevented).toBe(true);
      await flushPromises();

      expect(caret.getAttribute('aria-expanded')).toBe('true');
      expect(document.activeElement?.getAttribute('aria-label')).toBe('Disc');
      expect(document.activeElement?.closest('[role="menu"]')).not.toBeNull();
      expect(onCommand).not.toHaveBeenCalled();
    },
  );

  it.each(['Escape', 'Tab'])('uses the toolbar Tab stop on %s when the open dropdown is disabled', async (key) => {
    const { bulletList } = mountSplitToolbar();
    const caret = control('Bulleted list options');
    caret.focus();
    press(caret, 'Enter');
    await flushPromises();
    const option = control('Disc');
    expect(document.activeElement).toBe(option);
    bulletList.setDisabled(true);
    await nextTick();
    expect(tabStops()).toContain(control('bold'));

    expect(press(option, key).defaultPrevented).toBe(key === 'Escape');
    await new Promise((resolve) => requestAnimationFrame(resolve));
    expect(caret.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(control('bold'));
    expect(tabStops()).toEqual([control('bold')]);
  });

  it('returns focus to the caret when Escape closes the options menu', async () => {
    mountSplitToolbar();
    const caret = control('Bulleted list options');
    caret.focus();
    press(caret, 'Enter');
    await flushPromises();
    const firstItem = document.activeElement as HTMLElement;
    expect(firstItem.getAttribute('aria-label')).toBe('Disc');

    press(firstItem, 'Escape');
    await nextTick();
    await new Promise((resolve) => requestAnimationFrame(resolve));

    expect(caret.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(caret);
    expect(tabStops()).toEqual([caret]);
  });

  it('returns focus to the caret when Escape closes a menu a pointer opened while focus was outside the toolbar', async () => {
    const { onCommand } = mountSplitToolbar();
    const outside = document.body.appendChild(document.createElement('button'));
    outside.focus();
    const caret = control('Bulleted list options');
    caret.click();
    await flushPromises();
    expect(caret.getAttribute('aria-expanded')).toBe('true');

    press(document.activeElement as HTMLElement, 'Escape');
    await nextTick();
    await new Promise((resolve) => requestAnimationFrame(resolve));

    expect(caret.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(caret);
    press(caret, 'Enter');
    await flushPromises();
    expect(caret.getAttribute('aria-expanded')).toBe('true');
    expect(onCommand).not.toHaveBeenCalled();
  });
});

describe('ButtonGroup overflow menu keyboard model', () => {
  beforeEach(advanceClockPastVueListenerAttachTime);

  it('lists both parts of a split button as menu items and opens its options from the caret', async () => {
    const { emitCommand } = mountOverflowGroup(document.body, [makeBulletList()]);
    await wrapper!.get('[aria-label="Overflow items"]').trigger('click');
    await nextTick();
    const zoom = document.body.querySelector<HTMLElement>('[aria-label="Zoom"]')!;
    const main = document.body.querySelector<HTMLElement>('[aria-label="Bulleted list"]')!;
    const caret = document.body.querySelector<HTMLElement>('[aria-label="Bulleted list options"]')!;
    expect(main.closest('[role="menu"]')).not.toBeNull();
    expect([main.getAttribute('role'), main.getAttribute('aria-checked')]).toEqual(['menuitemcheckbox', 'false']);
    expect([caret.getAttribute('role'), caret.getAttribute('aria-haspopup')]).toEqual(['menuitem', 'menu']);

    zoom.focus();
    zoom.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
    expect(document.activeElement).toBe(main);
    main.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    expect(emitCommand).toHaveBeenCalledWith(
      expect.objectContaining({ item: expect.objectContaining({ command: 'toggleBulletList' }) }),
    );
    main.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
    expect(document.activeElement).toBe(caret);

    caret.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    await flushPromises();
    expect(caret.getAttribute('aria-expanded')).toBe('true');
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Disc');
  });

  it('closes the menu when the font Tab chain hands focus to the editor from inside it', async () => {
    mountOverflowGroup(document.body, makeFontControls());
    await wrapper!.get('[aria-label="Overflow items"]').trigger('click');
    await nextTick();
    const fontSize = document.getElementById('inlineTextInput-fontSize')!;
    const panel = fontSize.closest('[role="toolbar"]')!;
    const trigger = wrapper!.get('[aria-label="Overflow items"]');
    expect(panel.getAttribute('aria-label')).toBe('Overflow items');
    expect(trigger.attributes('aria-controls')).toBe(panel.id);
    expect(trigger.attributes('aria-haspopup')).toBeUndefined();
    expect(panel.querySelector('[role^="menuitem"]')).toBeNull();
    expect(panel.querySelector('[aria-label="Bold"]')?.getAttribute('role')).toBe('button');

    fontSize.focus();
    await new DOMWrapper(fontSize).trigger('keydown', { key: 'Tab' });
    await nextTick();

    expect(document.body.querySelector('.sd-toolbar-overflow-menu')).toBeNull();
  });

  const openOverflowFromKeyboard = async () => {
    const trigger = wrapper!.get<HTMLElement>('[aria-label="Overflow items"]').element;
    trigger.focus();
    trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    await nextTick();
    await nextTick();
    return trigger;
  };
  const pressKey = (target: EventTarget, key: string, init: KeyboardEventInit = {}) => {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
    target.dispatchEvent(event);
    return event;
  };

  it('moves through both font fields with Up and Down without opening their lists', async () => {
    const italic = useToolbarItem({
      type: 'button',
      name: 'italic',
      command: 'italic',
      defaultLabel: 'Italic',
      attributes: { ariaLabel: 'Italic' },
    });
    mountOverflowGroup(document.body, [...makeFontControls(), italic]);
    await openOverflowFromKeyboard();
    const menu = document.body.querySelector<HTMLElement>('.sd-toolbar-overflow-menu')!;
    const fontFamily = document.getElementById('inlineTextInput-fontFamily') as HTMLInputElement;
    const fontSize = document.getElementById('inlineTextInput-fontSize') as HTMLInputElement;
    const zoom = menu.querySelector<HTMLElement>('[aria-label="Zoom"]')!;

    pressKey(document.activeElement!, 'ArrowDown');
    expect(document.activeElement).toBe(zoom);
    pressKey(zoom, 'ArrowDown');
    expect(document.activeElement).toBe(fontFamily);

    fontFamily.setSelectionRange(0, fontFamily.value.length);
    expect(pressKey(fontFamily, 'ArrowDown').defaultPrevented).toBe(true);
    await nextTick();
    expect(document.activeElement).toBe(fontSize);
    expect(document.body.querySelector('[role="listbox"]')).toBeNull();

    fontSize.setSelectionRange(0, fontSize.value.length);
    pressKey(fontSize, 'ArrowDown');
    await nextTick();
    expect(document.activeElement).toBe(menu.querySelector('[aria-label="Italic"]'));

    pressKey(document.activeElement!, 'ArrowUp');
    await nextTick();
    expect(document.activeElement).toBe(fontSize);
    expect(document.body.querySelector('[role="listbox"]')).toBeNull();
    expect(document.body.querySelector('.sd-toolbar-overflow-menu')).not.toBeNull();

    pressKey(fontSize, 'ArrowDown', { altKey: true });
    await nextTick();
    await nextTick();
    expect(fontSize.getAttribute('aria-expanded')).toBe('true');
    expect(document.activeElement?.getAttribute('role')).toBe('option');
  });

  it('closes the overflow and its nested menu on Tab from a nested option and continues from the trigger', async () => {
    mountOverflowGroup();
    const trigger = await openOverflowFromKeyboard();
    const zoom = document.body.querySelector<HTMLElement>('.sd-toolbar-overflow-menu [aria-label="Zoom"]')!;
    pressKey(document.activeElement!, 'ArrowDown');
    expect(document.activeElement).toBe(zoom);
    pressKey(zoom, 'Enter');
    await flushPromises();
    const option = document.body.querySelector<HTMLElement>('[data-item="btn-zoom-option"]')!;
    expect(document.activeElement).toBe(option);

    const tab = pressKey(option, 'Tab', { shiftKey: true });
    await nextTick();

    expect(tab.defaultPrevented).toBe(false);
    expect(document.activeElement).toBe(trigger);
    expect(document.body.querySelector('.sd-toolbar-overflow-menu')).toBeNull();
    expect(document.body.querySelector('[data-item="btn-zoom-option"]')).toBeNull();
  });

  it('exposes a named menu that takes focus when opened from the keyboard and lets Tab leave it', async () => {
    mountOverflowGroup();
    const trigger = wrapper!.get<HTMLElement>('[aria-label="Overflow items"]').element;
    expect(trigger.getAttribute('aria-haspopup')).toBe('menu');

    trigger.focus();
    trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    await nextTick();
    await nextTick();

    const menu = document.body.querySelector<HTMLElement>('.sd-toolbar-overflow-menu')!;
    expect(menu.getAttribute('role')).toBe('menu');
    expect(menu.getAttribute('aria-label')).toBe('Overflow items');
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    const bold = menu.querySelector<HTMLElement>('[aria-label="Bold"]')!;
    const zoom = menu.querySelector<HTMLElement>('[aria-label="Zoom"]')!;
    expect(bold.getAttribute('role')).toBe('menuitem');
    expect(zoom.getAttribute('role')).toBe('menuitem');
    expect(zoom.getAttribute('aria-haspopup')).toBe('menu');
    expect(document.activeElement).toBe(bold);

    bold.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
    expect(document.activeElement).toBe(zoom);

    const tab = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
    zoom.dispatchEvent(tab);
    await nextTick();

    expect(tab.defaultPrevented).toBe(false);
    expect(document.activeElement).toBe(trigger);
    expect(document.body.querySelector('.sd-toolbar-overflow-menu')).toBeNull();
  });
});
