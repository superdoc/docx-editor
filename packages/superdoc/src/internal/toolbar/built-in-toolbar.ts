import { EventEmitter } from 'eventemitter3';
import { executeFirstPartyCommandAsync } from '../../public/ui/create-super-doc-ui.js';
import { STYLE_CATALOG_READ_FAILED } from '../../public/ui/styles-handle.js';
import { shallowRef } from 'vue';
import type { App, Component, ComponentPublicInstance, Ref } from 'vue';
import { vClickOutside } from '@superdoc/common';
import { createVueApp } from '../../core/vue-feature-flags.js';
import type {
  Editor,
  SuperDoc,
  SuperDocExceptionToolbarPayload,
  ToolbarCustomButton,
  ToolbarFontOption,
} from '../../core/types/index.js';
import type {
  BorrowedSuperDocUI,
  CommandState,
  CustomCommandRegistrationResult,
  SelectionCapture,
  StyleCatalogItem,
  ToolbarSnapshotSlice,
} from '../../public/ui/types.js';

import {
  ALL_BUILT_IN_TOOLBAR_ITEM_NAMES,
  TABLE_ACTION_COMMAND_IDS,
  tableActionCommandId,
  getBuiltInToolbarItem,
  resolveBuiltInItemCommandId,
} from './compatibility-catalog.js';
import { TOOLBAR_ITEM_ALIASES } from './toolbar-item-aliases.js';
import { isThenable } from '../../helpers/object-guards.js';
import { createImageFilePicker, resolveImageSrc } from './image-upload.js';

import Toolbar from './built-in/Toolbar.vue';
import { makeDefaultItems, withLinkHref } from './built-in/default-items.js';
import { useToolbarItem } from './built-in/use-toolbar-item.js';
import type { ToolbarItem, ToolbarItemOption } from './built-in/use-toolbar-item.js';
import { toolbarIcons } from './built-in/toolbarIcons.js';
import { normalizeIconOverrides } from '@superdoc/common/icons/registry';
import { localizedToolbarTexts, toolbarTexts } from './built-in/toolbarTexts.js';
import { mapFontFamilyOptionsToToolbar, TOOLBAR_FONTS } from './built-in/constants.js';
import { normalizeFontOption } from './built-in/font-options.js';
import { renderColorOptions } from './built-in/color-dropdown-helpers.js';
import { findElementBySelector } from './built-in/general.js';
import { HIGH_CONTRAST_MODE_KEY, type HighContrastMode } from '../../composables/use-high-contrast-mode.js';
import { SUPERDOC_I18N_KEY } from '../../composables/use-superdoc-i18n.js';
import type { SuperDocI18n } from '../../core/i18n/create-i18n.js';
import { mergeDefined } from '../../core/config/merge-defined.js';
import { configuredUiFontFamily } from '../../core/theme/default-ui-font-family.js';
import { PORTAL_TARGET_KEY, type PortalTarget } from '../../core/theme/theme-scope.js';

export type { ToolbarItem, ToolbarItemOption };

export type ToolbarCommandItem = Pick<ToolbarItem, 'name'> &
  Partial<Pick<ToolbarItem, 'type' | 'command' | 'isCustomToolbarItem'>>;

type ToolbarCommandCallback = (context: {
  item: ToolbarCommandItem;
  argument?: unknown;
  option?: unknown;
  [key: string]: unknown;
}) => unknown;

type CustomButtonPayload = { argument?: unknown; option?: unknown };

type ToolbarGroupComposition = Record<string, string[]>;

type ImageFilePicker = ReturnType<typeof createImageFilePicker>;

type ExecuteCommandOptions = {
  firstParty?: boolean;
  reportUnhandled?: boolean;
  onSettled?: () => void;
  onError?: (error: unknown) => void;
};

type BuiltInToolbarConfig = {
  selector: string | HTMLElement | null;
  element?: string | HTMLElement | null;
  toolbarGroups: string[];
  role: string;
  icons: Record<string, unknown>;
  texts: Record<string, unknown>;
  fonts: readonly ToolbarFontOption[] | null;
  hideButtons: boolean;
  responsiveToContainer: boolean;
  mode: string;
  excludeItems: readonly string[];
  toolbarButtonsExclude: readonly string[];
  groups: string[] | ToolbarGroupComposition | null;
  customButtons: readonly ToolbarCustomButton[];
  showFormattingMarksButton: boolean;
  showTableOfContentsButton: boolean;
  showWatermarkButton: boolean;
  showPageNumberButton: boolean;
  showCommentsLayoutButton: boolean;
  uiDisplayFallbackFont?: string;
};

type ToolbarSuperDoc = Partial<
  Pick<
    SuperDoc,
    | 'activeEditor'
    | 'config'
    | 'ui'
    | 'uiConfig'
    | 'getCommentsLayout'
    | 'fonts'
    | 'on'
    | 'off'
    | 'emit'
    | 'focus'
    | 'toggleRuler'
    | 'toggleFormattingMarks'
    | 'setShowFormattingMarks'
  >
>;

type BuiltInToolbarOptions = {
  superdoc?: ToolbarSuperDoc | null;
  editor?: Editor | null;
  selector?: string | HTMLElement | null;
  element?: string | HTMLElement | null;
  role?: string;
  isDev?: boolean;
  hideButtons?: boolean;
  responsiveToContainer?: boolean;
  uiDisplayFallbackFont?: string;
  portalTarget?: Ref<PortalTarget>;
  highContrastMode: HighContrastMode;
  i18n: SuperDocI18n;
  [option: string]: unknown;
};

type DocumentModeUi = { label: string; icon: string | undefined };

type ToolbarSelectedValue = ToolbarItem['selectedValue']['value'];

function toSelectedValue(value: unknown): ToolbarSelectedValue {
  return typeof value === 'string' || typeof value === 'number' || value === null ? value : undefined;
}

function zoomOptionKey(zoomPercent: unknown): number | null {
  const percent = typeof zoomPercent === 'number' ? zoomPercent : Number.parseFloat(String(zoomPercent));
  return Number.isFinite(percent) ? percent / 100 : null;
}

function nonEmptyString(value: unknown): string | undefined {
  return typeof value === 'string' && value ? value : undefined;
}

function isToolbarCommandCallback(value: unknown): value is ToolbarCommandCallback {
  return typeof value === 'function';
}

function describeError(error: unknown): string {
  const message =
    (typeof error === 'object' || typeof error === 'function') && error !== null && 'message' in error
      ? error.message
      : undefined;
  return `${message ?? String(error)}`;
}

type ListenerTarget = Pick<Document, 'addEventListener' | 'removeEventListener'>;

function isListenerTarget(value: unknown): value is ListenerTarget {
  return (
    typeof value === 'object' &&
    value !== null &&
    'addEventListener' in value &&
    typeof value.addEventListener === 'function' &&
    'removeEventListener' in value &&
    typeof value.removeEventListener === 'function'
  );
}

function hasClosest(target: EventTarget | null): target is EventTarget & Pick<Element, 'closest'> {
  return target !== null && 'closest' in target && typeof target.closest === 'function';
}

function executeCommand(
  ui: BorrowedSuperDocUI | null,
  commandId: string,
  argument: unknown,
  options: ExecuteCommandOptions = {},
): boolean {
  if (!ui?.commands || !commandId) return false;
  if (typeof ui.commands.has === 'function' && !ui.commands.has(commandId)) return false;
  const execute: ((id: string, payload?: unknown) => unknown) | undefined =
    typeof ui.commands.executeAsync === 'function' ? ui.commands.executeAsync : ui.commands.execute;
  if (typeof execute !== 'function') return false;
  const result = options.firstParty
    ? executeFirstPartyCommandAsync(ui, commandId, argument)
    : argument === undefined
      ? execute.call(ui.commands, commandId)
      : execute.call(ui.commands, commandId, argument);
  const reportFailure = (settled: unknown) => {
    if (!options.reportUnhandled || settled !== false) return;
    options.onError?.(
      new Error(
        `[superdoc toolbar] Command "${commandId}" did not run. Check that it is enabled and has the required input.`,
      ),
    );
  };
  if (isThenable(result)) {
    void Promise.resolve(result).then(
      (settled) => {
        reportFailure(settled);
        options.onSettled?.();
      },
      (error) => {
        options.onError?.(error);
        options.onSettled?.();
      },
    );
  } else {
    reportFailure(result);
    options.onSettled?.();
  }
  return true;
}

const PAGE_NUMBER_COMMAND_IDS = ['page-numbers-apply', 'page-number-insert'];

const V1_ENABLED_ON_SELECTION_REASON = new Set([
  'bold',
  'italic',
  'underline',
  'strike',
  'color',
  'highlight',
  'link',
  'clearFormatting',
  'textAlign',
  'list',
  'numberedlist',
  'indentleft',
  'indentright',
  'lineHeight',
  'linkedStyles',
]);
const V1_ENABLED_ON_EMPTY_REASON = new Set(['list', 'numberedlist']);

function shouldKeepEnabledForV1ToolbarParity(name: string, commandState: CommandState | undefined): boolean {
  if (name === 'fontFamily' || name === 'fontSize')
    return (
      commandState?.reason !== 'content-control-locked' &&
      commandState?.reason !== 'document-readonly' &&
      commandState?.reason !== 'deleted-text-formatting-unsupported'
    );
  if (
    V1_ENABLED_ON_EMPTY_REASON.has(name) &&
    commandState?.disabled &&
    commandState?.supported !== false &&
    commandState?.reason == null
  ) {
    return true;
  }
  if (!V1_ENABLED_ON_SELECTION_REASON.has(name)) return false;
  const reason = commandState?.reason;
  return reason === 'range-selection-required' || reason === 'selection-required';
}

function isToolbarSurface(target: EventTarget | null): boolean {
  return Boolean(
    hasClosest(target) &&
    target.closest('[data-editor-ui-surface], .toolbar-dropdown-menu, .sd-toolbar-dropdown-menu, .sd-tooltip-content'),
  );
}

function isSelectionKey(e: KeyboardEvent): boolean {
  return ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown'].includes(e.key);
}

const RESERVED_TOOLBAR_ITEM_NAMES = new Set([
  ...ALL_BUILT_IN_TOOLBAR_ITEM_NAMES,
  ...Object.keys(TOOLBAR_ITEM_ALIASES),
  'ai',
  'overflow',
  'tableOfContents',
]);

export class BuiltInToolbar extends EventEmitter {
  config: BuiltInToolbarConfig = {
    selector: null,
    toolbarGroups: ['left', 'center', 'right'],
    role: 'editor',
    icons: { ...toolbarIcons },
    texts: { ...toolbarTexts },
    fonts: null,
    hideButtons: true,
    responsiveToContainer: false,
    mode: 'docx',
    excludeItems: [],
    toolbarButtonsExclude: [],
    groups: null,
    customButtons: [],
    showFormattingMarksButton: false,
    showTableOfContentsButton: false,
    showWatermarkButton: false,
    showPageNumberButton: false,
    showCommentsLayoutButton: false,
  };

  toolbarItems: ToolbarItem[] = [];
  #formattingRefusalTooltips = new WeakMap<ToolbarItem, string | undefined>();
  overflowItems: ToolbarItem[] = [];
  pendingSelectionCapture: SelectionCapture | null | undefined = undefined;
  #imagePicker: ImageFilePicker | null = null;
  #groupItems = new Map<string, ToolbarItem[]>();
  #highlightOptions = new WeakMap<ToolbarItem, ToolbarItemOption[]>();
  #painterListenersDetach: (() => void) | null = null;
  isDev = false;
  role = 'editor';
  superdoc: ToolbarSuperDoc | null | undefined = undefined;
  toolbarContainer: HTMLElement | null = null;
  toolbar: ComponentPublicInstance | null = null;
  _detachFontsChanged: (() => void) | null = null;
  _linkedStyleOptions = shallowRef<readonly StyleCatalogItem[]>([]);
  _linkedStyleOptionsLoading = shallowRef(false);
  declare app?: App | null;
  declare activeEditor: Editor | null;
  declare ui: BorrowedSuperDocUI | null;
  declare snapshot: Partial<Pick<ToolbarSnapshotSlice, 'commands' | 'copyFormatActive'>> | null;
  declare _unsubscribeController: (() => void) | null;
  declare _unsubscribeStyles: (() => void) | null;
  declare _detachFormatPainterModeChange: (() => void) | null;
  declare _detachCommentsLayout: (() => void) | null;
  declare _customCommandRegs: Map<string, CustomCommandRegistrationResult<CustomButtonPayload>>;
  declare _reportedInvalidCustomItems: Set<string>;
  declare _lastFontOptionsSignature: string;

  readonly #highContrastMode: HighContrastMode;

  readonly #i18n: SuperDocI18n;

  #restoreHostFont: (() => void) | null = null;

  constructor(config: BuiltInToolbarOptions) {
    super();
    this.#highContrastMode = config.highContrastMode;
    this.#i18n = config.i18n;

    this.config = { ...this.config, ...config };
    this.toolbarItems = [];
    this.overflowItems = [];
    this.isDev = config.isDev || false;
    this.superdoc = config.superdoc;
    this.role = config.role || 'editor';
    this.toolbarContainer = null;

    this.config.icons = { ...toolbarIcons, ...normalizeIconOverrides(config.icons) };
    this.config.texts = mergeDefined(localizedToolbarTexts(this.#i18n.t), config.texts);
    this.config.hideButtons = config.hideButtons ?? true;
    this.config.responsiveToContainer = config.responsiveToContainer ?? false;

    this.activeEditor = config.editor ?? this.superdoc?.activeEditor ?? null;

    this.ui = null;
    this.snapshot = null;
    this._unsubscribeController = null;
    this._unsubscribeStyles = null;
    this._detachFormatPainterModeChange = null;
    this._detachCommentsLayout = null;
    this._customCommandRegs = new Map();
    this._reportedInvalidCustomItems = new Set();
    this._lastFontOptionsSignature = '';

    if (!this.config.selector && this.config.element) {
      this.config.selector = this.config.element;
    }

    this.toolbarContainer = findElementBySelector(this.config.selector);
    const uiFontFamily = configuredUiFontFamily(this.config.uiDisplayFallbackFont);
    if (this.toolbarContainer && uiFontFamily) {
      const { style } = this.toolbarContainer;
      const previous = style.getPropertyValue('--sd-ui-font-family');
      const priority = style.getPropertyPriority('--sd-ui-font-family');
      style.setProperty('--sd-ui-font-family', uiFontFamily);
      this.#restoreHostFont = () =>
        previous
          ? style.setProperty('--sd-ui-font-family', previous, priority)
          : style.removeProperty('--sd-ui-font-family');
    }

    try {
      this.#initController();
      this.#initToolbarGroups();
      this.#makeToolbarItems();
      this.#bindHostEvents();

      this._lastFontOptionsSignature = this.#fontOptionsSignature();

      if (!this.toolbarContainer) {
        this.updateToolbarState();
        return;
      }

      this.app = createVueApp(Toolbar as Component);
      this.app.directive('click-outside', vClickOutside);
      this.app.config.globalProperties.$toolbar = this;
      this.app.provide(HIGH_CONTRAST_MODE_KEY, this.#highContrastMode);
      this.app.provide(SUPERDOC_I18N_KEY, this.#i18n);
      if (config.portalTarget) this.app.provide(PORTAL_TARGET_KEY, config.portalTarget);
      this.toolbar = this.app.mount(this.toolbarContainer);

      this.updateToolbarState();
    } catch (error) {
      try {
        this.destroy();
      } catch {}
      throw error;
    }
  }

  #initController() {
    const ui = this.superdoc?.ui ?? null;
    this.ui = ui;
    if (!ui) return;
    this.snapshot = ui.toolbar.getSnapshot();
    this._unsubscribeController = ui.toolbar.subscribe(() => {
      this.snapshot = ui.toolbar.getSnapshot();
      this.#refreshOpenLinkedStyleOptions();
      this.updateToolbarState();
    });
    this._unsubscribeStyles = ui.styles.subscribe(() => this.#refreshOpenLinkedStyleOptions());
    this._detachFormatPainterModeChange = ui.formatPainter.onModeChange((mode) => {
      if (mode === 'armed' || mode === 'persistent') {
        this.#armFormatPainterListeners();
      } else {
        this.#disarmFormatPainterListeners();
      }
    });
    const superdoc = this.superdoc;
    const onCommentsLayoutChange = () => this.updateToolbarState();
    superdoc?.on?.('comments-layout-change', onCommentsLayoutChange);
    this._detachCommentsLayout = () => superdoc?.off?.('comments-layout-change', onCommentsLayoutChange);
  }

  #destroyController() {
    this._unsubscribeController?.();
    this._unsubscribeController = null;
    this._unsubscribeStyles?.();
    this._unsubscribeStyles = null;
    this._detachFormatPainterModeChange?.();
    this._detachFormatPainterModeChange = null;
    this._detachCommentsLayout?.();
    this._detachCommentsLayout = null;
    this.#disarmFormatPainterListeners();
    for (const reg of this._customCommandRegs.values()) {
      try {
        reg.unregister?.();
      } catch {}
    }
    this._customCommandRegs.clear();
    this.ui = null;
    this.snapshot = null;
  }

  #bindHostEvents() {
    if (!this.superdoc || typeof this.superdoc.on !== 'function' || typeof this.superdoc.off !== 'function') return;
    const handleFontsChanged = () => {
      const signature = this.#fontOptionsSignature();
      if (signature !== this._lastFontOptionsSignature) {
        this._lastFontOptionsSignature = signature;
        if (!this.#refreshFontFamilyOptions()) this.#rebuildToolbarItems();
      }
      this.updateToolbarState();
    };
    this.superdoc.on('fonts-changed', handleFontsChanged);
    this._detachFontsChanged = () => {
      this.superdoc?.off?.('fonts-changed', handleFontsChanged);
    };
  }

  #destroyHostEvents() {
    this._detachFontsChanged?.();
    this._detachFontsChanged = null;
  }

  #initToolbarGroups() {
    if (Array.isArray(this.config.groups)) {
      this.config.toolbarGroups = this.config.groups;
      this.config.groups = null;
      return;
    }
    if (this.config.groups && !Array.isArray(this.config.groups) && Object.keys(this.config.groups).length) {
      this.config.toolbarGroups = Object.keys(this.config.groups);
    }
  }

  getAvailableWidth() {
    const documentWidth = document.documentElement.clientWidth;
    const containerWidth = this.toolbarContainer?.offsetWidth ?? 0;
    return this.config.responsiveToContainer ? containerWidth : documentWidth;
  }

  #resolveToolbarFonts(configFonts: readonly ToolbarFontOption[] | null) {
    if (configFonts) return configFonts;
    const options = this.superdoc?.fonts?.getFontFamilyOptions?.() ?? [];
    return mapFontFamilyOptionsToToolbar(options);
  }

  #makeToolbarItems() {
    const availableWidth = this.getAvailableWidth();
    const selectedCustomOptions = new Map(
      this.#getAllToolbarItems()
        .filter((item) => item.isCustomToolbarItem && item.type === 'dropdown')
        .map((item): [string, ToolbarSelectedValue] => [item.name.value, item.selectedValue.value]),
    );
    const groups = this.config.groups;
    const groupComposition = groups && !Array.isArray(groups) && Object.keys(groups).length > 0 ? groups : null;
    const configuredItemNames = groupComposition
      ? new Set(Object.values(groupComposition).flatMap((items) => items))
      : null;
    const excludedItemNames = new Set([
      ...(this.config.excludeItems ?? []),
      ...(this.config.toolbarButtonsExclude ?? []),
    ]);

    const customItems = this.config.customButtons || [];
    const takenNames = new Set(RESERVED_TOOLBAR_ITEM_NAMES);
    const customToolbarItems = customItems
      .map((item, index) => {
        try {
          if (item?.name && takenNames.has(item.name)) {
            throw new Error(
              `Toolbar item name "${item.name}" is already taken by another item, so this entry is skipped.`,
            );
          }
          const prepared = this.#prepareCustomButton(item);
          if (selectedCustomOptions.has(prepared.name.value)) {
            prepared.selectedValue.value = selectedCustomOptions.get(prepared.name.value);
          }
          takenNames.add(prepared.name?.value);
          return prepared;
        } catch (error) {
          const identity = item?.name ?? `<unnamed@${index}>`;
          const signature = `${identity}::${describeError(error)}`;
          if (!this._reportedInvalidCustomItems.has(signature)) {
            this._reportedInvalidCustomItems.add(signature);
            this.#emitCommandException(error, item?.name ?? null);
          }
          return null;
        }
      })
      .filter((item) => item !== null);
    const configuredGroups = new Set(groupComposition ? Object.keys(groupComposition) : []);
    const layoutCustomItems = groupComposition
      ? customToolbarItems.filter((item) => configuredGroups.has(item.group?.value || 'center'))
      : customToolbarItems;

    let allConfigItems: string[] | null = null;
    if (groupComposition) {
      const groupedItems = Object.values(groupComposition).flatMap((item) => item);
      const groupedCustomItems = customToolbarItems
        .filter((item) => configuredGroups.has(item.group?.value || 'center'))
        .map((item) => item.name.value);
      allConfigItems = [...new Set([...groupedItems, ...groupedCustomItems])];
    }

    const defaultItemsInput = {
      superToolbar: this,
      toolbarIcons: this.config.icons,
      toolbarTexts: this.config.texts,
      t: this.#i18n.t,
      formatNumber: this.#i18n.formatNumber,
      toolbarFonts: this.#resolveToolbarFonts(this.config.fonts),
      hideButtons: this.config.hideButtons,
      availableWidth,
      role: this.role,
      isDev: this.isDev,
      configuredItemNames,
      configuredItemOrder: allConfigItems,
      excludedItemNames,
      additionalItems: layoutCustomItems as never[],
    };
    const { defaultItems, overflowItems }: { defaultItems: ToolbarItem[]; overflowItems: ToolbarItem[] } =
      makeDefaultItems(defaultItemsInput);

    if (allConfigItems === null) {
      allConfigItems = [
        ...defaultItems.map((item) => item.name.value),
        ...overflowItems.map((item) => item.name.value),
      ];
    }

    const configuredOverflowItems = overflowItems.filter(
      (item) => allConfigItems.includes(item.name.value) && !excludedItemNames.has(item.name.value),
    );
    const visibleItemNames = configuredOverflowItems.length ? [...allConfigItems, 'overflow'] : allConfigItems;
    const filteredItems = defaultItems
      .filter((item) => visibleItemNames.includes(item.name.value))
      .filter((item) => !excludedItemNames.has(item.name.value));

    if (groupComposition) {
      const orderIndex = new Map(allConfigItems.map((name, index) => [name, index]));
      const rank = (item: ToolbarItem) => orderIndex.get(item.name.value) ?? Number.MAX_SAFE_INTEGER;

      const overflowTrigger = filteredItems.find((item) => item.name.value === 'overflow');
      const originalIndex = new Map(filteredItems.map((item, index) => [item, index]));
      const reordered = filteredItems.filter((item) => item !== overflowTrigger);
      reordered.sort((a, b) => rank(a) - rank(b));
      if (overflowTrigger) {
        const triggerOriginalIndex = originalIndex.get(overflowTrigger) ?? -1;
        const insertAt = reordered.findIndex((item) => (originalIndex.get(item) ?? -1) > triggerOriginalIndex);
        if (insertAt === -1) reordered.push(overflowTrigger);
        else reordered.splice(insertAt, 0, overflowTrigger);
      }
      filteredItems.splice(0, filteredItems.length, ...reordered);

      configuredOverflowItems.sort((a, b) => rank(a) - rank(b));
    }

    if (groupComposition) {
      for (const [group, names] of Object.entries(groupComposition)) {
        for (const item of filteredItems) {
          if (names.includes(item.name.value)) item.group.value = group;
        }
      }
    }

    this.toolbarItems = filteredItems;
    this.overflowItems = configuredOverflowItems;
  }

  #prepareCustomButton(config: ToolbarCustomButton): ToolbarItem {
    const item: ToolbarItem = useToolbarItem({ ...config });
    item.isCustomToolbarItem = true;
    const callback = config.command;
    if (isToolbarCommandCallback(callback) && this.ui?.commands?.register) {
      const id = `__builtin_toolbar__${config.name}`;
      if (!this._customCommandRegs.has(id)) {
        const reg = this.ui.commands.register<CustomButtonPayload>({
          id,
          execute: (context) => {
            const payload: CustomButtonPayload =
              context?.payload && typeof context.payload === 'object' ? context.payload : {};
            try {
              const result = callback({ ...context, item, argument: payload.argument, option: payload.option });
              if (isThenable(result)) {
                return Promise.resolve(result).catch((error) => {
                  this.#emitCommandException(error, config.name);
                  return false;
                });
              }
              return result;
            } catch (error) {
              this.#emitCommandException(error, config.name);
              return false;
            }
          },
        });
        this._customCommandRegs.set(id, reg);
      }
    }
    return item;
  }

  #rebuildToolbarItems() {
    this.#makeToolbarItems();
    this.emit('toolbar-items-changed');
  }

  #refreshFontFamilyOptions(): boolean {
    const items = this.#getAllToolbarItems().filter((item) => item.name.value === 'fontFamily');
    if (!items.length) return false;
    const options = (this.#resolveToolbarFonts(this.config.fonts) ?? TOOLBAR_FONTS).map(normalizeFontOption);
    for (const item of items) item.nestedOptions.value = options.map((option) => ({ ...option }));
    return true;
  }

  #fontOptionsSignature() {
    if (this.config.fonts) return 'custom-fonts';
    const options = this.superdoc?.fonts?.getFontFamilyOptions?.() ?? [];
    return JSON.stringify(options.map((option) => [option.label, option.value, option.previewFamily]));
  }

  getToolbarItemByGroup(groupName: string): ToolbarItem[] {
    const items = this.toolbarItems.filter((item) => (item.group?.value || 'center') === groupName);
    const previous = this.#groupItems.get(groupName);
    if (previous?.length === items.length && previous.every((item, index) => item === items[index])) return previous;
    if (this.#groupItems.size >= 32) this.#groupItems.clear();
    this.#groupItems.set(groupName, items);
    return items;
  }

  getToolbarItemByName(name: string): ToolbarItem | undefined {
    return this.#getAllToolbarItems().find((item) => item.name.value === name);
  }

  #getAllToolbarItems(): ToolbarItem[] {
    return [...this.toolbarItems, ...this.overflowItems];
  }

  getLinkedStyleOptions(): readonly StyleCatalogItem[] {
    this.#refreshLinkedStyleOptions();
    return this._linkedStyleOptions.value;
  }

  isLinkedStyleOptionsLoading(): boolean {
    return this._linkedStyleOptionsLoading.value;
  }

  #refreshOpenLinkedStyleOptions() {
    if (this.getToolbarItemByName('linkedStyles')?.expand.value) this.#refreshLinkedStyleOptions();
  }

  #refreshLinkedStyleOptions() {
    const allStyles = this.ui?.styles?.getCatalog?.({ includePreview: true });
    const catalog = this.ui?.styles?.getCatalog?.({ view: 'quickGallery', includePreview: true });
    const options = catalog?.items ?? this.ui?.styles?.getQuickGallery?.() ?? [];
    const stylesSlice = this.ui?.styles?.getSnapshot?.();
    const catalogReadFailed = stylesSlice?.diagnostics.some(({ code }) => code === STYLE_CATALOG_READ_FAILED);
    this._linkedStyleOptionsLoading.value =
      options.length === 0 &&
      !catalog &&
      !catalogReadFailed &&
      (stylesSlice?.status === 'pending' || stylesSlice?.status === 'stale');
    const activeStyleId = this.ui?.styles?.getActiveParagraphStyle?.()?.styleId;
    const activeStyle =
      activeStyleId && !options.some((style) => style.id === activeStyleId)
        ? allStyles?.styles?.find(
            (style) => style.id === activeStyleId && (style.type === 'paragraph' || style.type === 'linked'),
          )
        : null;
    const nextOptions = activeStyle ? [activeStyle, ...options] : options;
    const previousOptions = this._linkedStyleOptions.value;
    if (
      nextOptions.length !== previousOptions.length ||
      nextOptions.some((style, index) => style !== previousOptions[index])
    ) {
      this._linkedStyleOptions.value = nextOptions;
    }
  }

  getActiveLinkedStyleId(): string | null {
    return this.ui?.styles?.getActiveParagraphStyle?.()?.styleId ?? null;
  }

  async updateLinkedStyleToMatchSelection(styleId: string) {
    if (!styleId || typeof this.ui?.styles?.updateToMatchSelection !== 'function') return null;
    try {
      return await this.ui.styles.updateToMatchSelection({ styleId });
    } catch (error) {
      this.#emitCommandException(error, 'linkedStyles');
      return null;
    } finally {
      this.updateToolbarState();
    }
  }

  setActiveEditor(editor: Editor | null) {
    this.activeEditor = editor;
    const signature = this.#fontOptionsSignature();
    if (signature !== this._lastFontOptionsSignature) {
      this._lastFontOptionsSignature = signature;
      this.#rebuildToolbarItems();
    }
    if (this.ui) this.snapshot = this.ui.toolbar.getSnapshot();
    this.updateToolbarState();
  }

  onToolbarResize = () => {
    this.#makeToolbarItems();
    this.updateToolbarState();
  };

  #hostRoutedActive(name: string): boolean {
    if (name === 'ruler') return Boolean(this.superdoc?.config?.rulers);
    if (name === 'formattingMarks') {
      return Boolean(this.superdoc?.config?.layoutEngineOptions?.showFormattingMarks);
    }
    return false;
  }

  #canRunHostAction(name: string): boolean {
    if (name === 'watermark') {
      return this.ui?.document?.getSnapshot?.().ready === true && typeof this.ui?.watermark?.open === 'function';
    }
    if (name === 'ruler') return typeof this.superdoc?.toggleRuler === 'function';
    if (name === 'formattingMarks') {
      return (
        typeof this.superdoc?.toggleFormattingMarks === 'function' ||
        typeof this.superdoc?.setShowFormattingMarks === 'function'
      );
    }
    return false;
  }

  #syncDocumentModeUi() {
    const documentModeItem = this.getToolbarItemByName('documentMode');
    if (!documentModeItem) return;

    const snapshotMode = this.snapshot?.commands?.['document-mode']?.value;
    const mode = String(snapshotMode || 'editing').toLowerCase();
    const texts = this.config.texts || {};
    const icons = this.config.icons || {};
    const { t } = this.#i18n;
    const editing: DocumentModeUi = {
      label: nonEmptyString(texts.documentEditingMode) ?? t('toolbar.documentEditingMode'),
      icon: nonEmptyString(icons.documentEditingMode) ?? nonEmptyString(icons.documentMode),
    };
    const map: Readonly<Record<string, DocumentModeUi | undefined>> = {
      editing,
      suggesting: {
        label: nonEmptyString(texts.documentSuggestingMode) ?? t('toolbar.documentSuggestingMode'),
        icon: nonEmptyString(icons.documentSuggestingMode) ?? nonEmptyString(icons.documentMode),
      },
      viewing: {
        label: nonEmptyString(texts.documentViewingMode) ?? t('toolbar.documentViewingMode'),
        icon: nonEmptyString(icons.documentViewingMode) ?? nonEmptyString(icons.documentMode),
      },
    };

    const next = map[mode] || editing;
    if (documentModeItem.label?.value !== undefined) documentModeItem.label.value = next.label;
    if (documentModeItem.defaultLabel?.value !== undefined) documentModeItem.defaultLabel.value = next.label;
    if (documentModeItem.icon?.value !== undefined && next.icon) documentModeItem.icon.value = next.icon;
  }

  #updateHighlightColors() {
    const highlightItem = this.toolbarItems.find((item) => item.name.value === 'highlight');
    if (!highlightItem) return;
    let options = this.#highlightOptions.get(highlightItem);
    if (!options) {
      options = [
        {
          key: 'color',
          type: 'render',
          rendersMenu: true,
          render: () => renderColorOptions(this, highlightItem, this.#i18n.t, true),
        },
      ];
      this.#highlightOptions.set(highlightItem, options);
    }
    highlightItem.nestedOptions.value = options;
  }

  #isFontPickerMixedState(commandState: CommandState | undefined): boolean {
    return Boolean(commandState) && commandState?.disabled === false && commandState?.value == null;
  }

  #applyFontFeedback(item: ToolbarItem) {
    const commandId = resolveBuiltInItemCommandId(item.name.value);
    const commandState = commandId ? this.snapshot?.commands?.[commandId] : undefined;
    if (commandState?.value != null) {
      item.activate({ [item.name.value]: commandState.value });
    } else if (this.#isFontPickerMixedState(commandState)) {
      item.activate({}, true);
    } else {
      item.deactivate();
    }
  }

  isCommandEnabled(commandId: string | undefined): boolean {
    if (!commandId) return false;
    const commandState = this.snapshot?.commands?.[commandId];
    return Boolean(commandState && !commandState.disabled);
  }

  #applyHeadlessState(item: ToolbarItem): boolean {
    const name = item.name.value;

    if (item.isCustomToolbarItem && typeof item.command === 'string') {
      const commandState = this.snapshot?.commands?.[item.command];
      item.setDisabled(item.initiallyDisabled || !this.isCommandEnabled(item.command));
      if (commandState?.active) item.activate();
      else item.deactivate();
      return true;
    }

    if (name === 'tableActions') {
      item.setDisabled(!TABLE_ACTION_COMMAND_IDS.some((commandId) => this.isCommandEnabled(commandId)));
      return true;
    }

    if (name === 'search') {
      item.setDisabled(this.superdoc?.uiConfig?.search?.enabled !== true);
      return true;
    }

    if (name === 'commentsLayout') {
      const layout = this.superdoc?.getCommentsLayout?.();
      item.setDisabled(!layout || this.superdoc?.uiConfig?.comments.enabled !== true);
      if (layout) {
        item.selectedValue.value = layout.requested;
        const effectiveLabel =
          layout.effective === 'sidebar'
            ? (nonEmptyString(this.config.texts.commentsLayoutSidebar) ?? this.#i18n.t('toolbar.commentsLayoutSidebar'))
            : (nonEmptyString(this.config.texts.commentsLayoutInline) ?? this.#i18n.t('toolbar.commentsLayoutInline'));
        const autoLabel =
          nonEmptyString(this.config.texts.commentsLayoutAuto) ?? this.#i18n.t('toolbar.commentsLayoutAuto');
        item.label.value = layout.requested === 'auto' ? `${autoLabel} (${effectiveLabel})` : effectiveLabel;
      }
      return true;
    }

    if (name === 'pageNumber') {
      const pageNumberStates = PAGE_NUMBER_COMMAND_IDS.map((commandId) => this.snapshot?.commands?.[commandId]);
      const suggesting = this.ui?.document?.getSnapshot?.()?.mode === 'suggesting';
      item.setDisabled(!suggesting && !pageNumberStates.some((state) => state && !state.disabled));
      return true;
    }

    const entry = getBuiltInToolbarItem(name);
    if (entry?.disposition === 'host-routed') {
      item.setDisabled(!this.#canRunHostAction(name));
      if (this.#hostRoutedActive(name)) item.activate();
      else item.deactivate();
      return true;
    }

    const commandId = resolveBuiltInItemCommandId(name);
    if (!commandId) return false;

    const commandState = this.snapshot?.commands?.[commandId];
    if (commandState?.reason === 'deleted-text-formatting-unsupported') {
      if (!this.#formattingRefusalTooltips.has(item)) this.#formattingRefusalTooltips.set(item, item.tooltip.value);
      item.tooltip.value = this.#i18n.t('toolbar.deletedTextFormattingUnsupported');
    } else if (this.#formattingRefusalTooltips.has(item)) {
      item.tooltip.value = this.#formattingRefusalTooltips.get(item);
      this.#formattingRefusalTooltips.delete(item);
    }
    if (
      (name === 'list' || name === 'numberedlist') &&
      item.attributes.value.ariaBusy !== Boolean(commandState?.pending)
    ) {
      item.attributes.value = { ...item.attributes.value, ariaBusy: Boolean(commandState?.pending) };
    }
    if (shouldKeepEnabledForV1ToolbarParity(name, commandState)) item.setDisabled(false);
    else item.setDisabled(Boolean(commandState?.disabled));

    const handlers: { default: () => void; [name: string]: (() => void) | undefined } = {
      textAlign: () => {
        if (commandState?.value) item.activate({ textAlign: commandState.value });
        else item.deactivate();
      },
      lineHeight: () => {
        item.selectedValue.value = toSelectedValue(commandState?.value) ?? '';
      },
      zoom: () => {
        if (commandState?.value != null) {
          const value = typeof commandState.value === 'number' ? `${commandState.value}%` : String(commandState.value);
          item.onActivate({ zoom: value });
        }
        item.selectedValue.value = zoomOptionKey(commandState?.value);
      },
      measurementUnit: () => {
        if (commandState?.value != null) {
          item.onActivate({ measurementUnit: String(commandState.value) });
        }
        item.selectedValue.value = commandState?.value != null ? String(commandState.value) : null;
      },
      documentMode: () => {
        this.#syncDocumentModeUi();
      },
      link: () => {
        item.active.value = Boolean(commandState?.active);
        const href = commandState?.value ?? null;
        if (
          href
            ? item.attributes.value?.href !== href
            : Object.prototype.hasOwnProperty.call(item.attributes.value ?? {}, 'href')
        ) {
          item.attributes.value = withLinkHref(item.attributes.value, href);
        }
      },
      fontFamily: () => this.#applyFontFeedback(item),
      fontSize: () => this.#applyFontFeedback(item),
      color: () => {
        if (commandState?.value != null) item.activate({ color: commandState.value });
        else item.deactivate();
      },
      highlight: () => {
        if (commandState?.value != null) item.activate({ color: commandState.value });
        else item.deactivate();
      },
      linkedStyles: () => {
        const value = commandState?.value;
        const styleValue = typeof value === 'object' && value !== null ? value : null;
        const styleId =
          typeof value === 'string' ? value : styleValue && 'styleId' in styleValue ? styleValue.styleId : undefined;
        const styleName = styleValue ? ('styleName' in styleValue ? styleValue.styleName : undefined) : null;
        if (styleId) item.activate({ styleId, styleName });
        else item.label.value = nonEmptyString(this.config.texts?.formatText) ?? this.#i18n.t('toolbar.formatText');
      },
      list: () => {
        if (commandState?.active) {
          item.activate();
          item.selectedValue.value = toSelectedValue(commandState.value);
        } else {
          item.deactivate();
          item.selectedValue.value = null;
        }
      },
      numberedlist: () => {
        if (commandState?.active) {
          item.activate();
          item.selectedValue.value = toSelectedValue(commandState.value);
        } else {
          item.deactivate();
          item.selectedValue.value = null;
        }
      },
      default: () => {
        if (commandState?.active) item.activate();
        else item.deactivate();
      },
    };

    (handlers[name] ?? handlers.default)();
    return true;
  }

  updateToolbarState() {
    this.#syncDocumentModeUi();
    this.#updateHighlightColors();

    const snapshotMode = this.snapshot?.commands?.['document-mode']?.value;
    const currentMode = snapshotMode || 'editing';
    const ready = Boolean(this.snapshot) && (this.superdoc?.activeEditor ?? this.activeEditor);

    if (!ready) {
      this.getToolbarItemByName('fontFamily')?.deactivate();
      this.getToolbarItemByName('fontSize')?.deactivate();
    }

    if (!ready || currentMode === 'viewing') {
      this.#deactivateAll();
      this.#getAllToolbarItems().forEach((item) => {
        const usesDirectCommand = item.isCustomToolbarItem && typeof item.command === 'string';
        if (ready && (item.name.value === 'fontFamily' || item.name.value === 'fontSize'))
          this.#applyFontFeedback(item);
        if (item.allowWithoutEditor?.value || usesDirectCommand) this.#applyHeadlessState(item);
      });
    } else {
      this.#getAllToolbarItems().forEach((item) => {
        if (!this.#applyHeadlessState(item)) item.resetDisabled();
      });
    }

    const overflow = this.getToolbarItemByName('overflow');
    overflow?.setDisabled(!this.overflowItems.some((item) => item.type !== 'separator' && !item.disabled.value));

    const copyFormatItem = this.getToolbarItemByName('copyFormat');
    if (copyFormatItem) {
      if (this.snapshot?.copyFormatActive) copyFormatItem.activate();
      else copyFormatItem.deactivate();
    }

    this.emit('toolbar-state-change');
  }

  #deactivateAll() {
    this.#getAllToolbarItems().forEach((item) => {
      const { allowWithoutEditor } = item;
      if (allowWithoutEditor?.value) return;
      item.setDisabled(true);
    });
  }

  #runHostAction(name: string, argument: unknown): boolean {
    const superdoc = this.superdoc;
    if (name === 'watermark') {
      if (!this.#canRunHostAction(name) || !this.ui) return false;
      const result = this.ui.watermark.open();
      if (!result.ok) throw new Error(`[superdoc toolbar] Watermark dialog unavailable: ${result.reason}`);
      return true;
    }
    if (name === 'ruler') {
      if (typeof superdoc?.toggleRuler === 'function') {
        superdoc.toggleRuler();
        return true;
      }
      return false;
    }
    if (name === 'formattingMarks') {
      if (typeof argument === 'boolean' && typeof superdoc?.setShowFormattingMarks === 'function') {
        superdoc.setShowFormattingMarks(argument);
        return true;
      }
      if (typeof superdoc?.toggleFormattingMarks === 'function') {
        superdoc.toggleFormattingMarks();
        return true;
      }
    }
    return false;
  }

  #executeControllerCommand(item: ToolbarCommandItem, argument: unknown): boolean {
    const name = item?.name?.value;
    if (!name) return false;
    const callbacks: ExecuteCommandOptions = {
      firstParty: true,
      onSettled: () => this.updateToolbarState(),
      onError: (error) => this.#emitCommandException(error, name),
    };

    if (name === 'image' && argument == null) {
      return this.#startImagePick();
    }

    if (name === 'tableActions') {
      const tableAction =
        typeof argument === 'object' && argument !== null && 'command' in argument ? argument.command : undefined;
      const commandId = typeof tableAction === 'string' ? tableActionCommandId(tableAction) : undefined;
      if (!commandId) return false;
      return executeCommand(this.ui, commandId, undefined, callbacks);
    }

    const entry = getBuiltInToolbarItem(name);
    if (entry?.disposition === 'unsupported') {
      return true;
    }

    const commandId = resolveBuiltInItemCommandId(name);
    if (!commandId) return false;
    return executeCommand(this.ui, commandId, argument, callbacks);
  }

  #startImagePick(): boolean {
    const commandState = this.snapshot?.commands?.['image'];
    if (commandState?.disabled) return true;
    if (!this.#imagePicker) {
      this.#imagePicker = createImageFilePicker({
        ownerDocument: this.toolbarContainer?.ownerDocument ?? document,
        onPick: async (file) => {
          const src = await resolveImageSrc(file, this.superdoc?.config?.handleImageUpload);
          executeCommand(
            this.ui,
            'image',
            { src },
            {
              firstParty: true,
              onSettled: () => this.updateToolbarState(),
              onError: (error) => this.#emitCommandException(error, 'image'),
            },
          );
        },
        onError: (error) => this.#emitCommandException(error, 'image'),
      });
    }
    this.#imagePicker.open();
    return true;
  }

  #armFormatPainterListeners() {
    if (this.#painterListenersDetach) return;
    const editorContainer = this.superdoc?.activeEditor?.container;
    const container: ListenerTarget = isListenerTarget(editorContainer) ? editorContainer : document;

    const onPointerDown = (e: PointerEvent) => {
      if (isToolbarSurface(e.target)) return;
      this.ui?.formatPainter.setPointerSelecting(true);
    };
    const onPointerUp = (e: PointerEvent) => {
      this.ui?.formatPainter.setPointerSelecting(false);
      if (isToolbarSurface(e.target)) return;
      void this.ui?.formatPainter.notifyPointerUp();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        this.ui?.formatPainter.cancel();
        return;
      }
      if (isSelectionKey(e)) this.ui?.formatPainter.setKeyboardSelecting(true);
    };
    const onKeyUp = () => {
      this.ui?.formatPainter.setKeyboardSelecting(false);
      void this.ui?.formatPainter.notifyKeyUp();
    };

    container.addEventListener('pointerdown', onPointerDown);
    container.addEventListener('pointerup', onPointerUp);
    container.addEventListener('keydown', onKeyDown);
    container.addEventListener('keyup', onKeyUp);

    this.#painterListenersDetach = () => {
      container.removeEventListener('pointerdown', onPointerDown);
      container.removeEventListener('pointerup', onPointerUp);
      container.removeEventListener('keydown', onKeyDown);
      container.removeEventListener('keyup', onKeyUp);
    };
  }

  #disarmFormatPainterListeners() {
    if (this.#painterListenersDetach) {
      this.#painterListenersDetach();
      this.#painterListenersDetach = null;
    }
  }

  #emitCommandException(originalError: unknown, name: string | null | undefined) {
    const error = originalError instanceof Error ? originalError : new Error(String(originalError));
    const payload: SuperDocExceptionToolbarPayload = {
      error,
      originalError,
      itemName: name ?? null,
      editor: this.superdoc?.activeEditor ?? this.activeEditor ?? null,
    };
    const hostPayload = { ...payload };
    this.emit('exception', payload);
    this.superdoc?.emit?.('exception', hostPayload);
  }

  emitCommand({ item, argument, option }: { item: ToolbarCommandItem; argument?: unknown; option?: unknown }) {
    const name = item?.name?.value;
    const { command } = item;

    const hasArgument = argument !== null && argument !== undefined;
    const isDropdownOpen = item?.type === 'dropdown' && !hasArgument;
    const isFontCommand = command === 'setFontFamily' || command === 'setFontSize';
    if (isDropdownOpen && isFontCommand) {
      return;
    }

    if (name === 'search') {
      this.superdoc?.emit?.('search:open');
      return;
    }

    try {
      const entry = getBuiltInToolbarItem(name);

      if (entry?.disposition === 'host-routed') {
        this.#runHostAction(name, argument);
        this.updateToolbarState();
        return;
      }

      if (isToolbarCommandCallback(command)) {
        const id = `__builtin_toolbar__${name}`;
        if (this._customCommandRegs.has(id) && this.ui?.commands?.execute) {
          this.ui.commands.execute(id, { argument, option });
        } else {
          const result = command({ item, argument, option, ui: this.ui, superdoc: this.superdoc });
          if (isThenable(result)) {
            void Promise.resolve(result).catch((error) => this.#emitCommandException(error, name));
          }
        }
        this.updateToolbarState();
        return;
      }

      if (item?.isCustomToolbarItem && typeof command === 'string') {
        const handled = executeCommand(this.ui, command, argument, {
          onSettled: () => this.updateToolbarState(),
          onError: (error) => this.#emitCommandException(error, name),
          reportUnhandled: true,
        });
        if (!handled) throw new Error(`[superdoc toolbar] Command not handled: ${String(command)}`);
        this.updateToolbarState();
        return;
      }

      const handled = this.#executeControllerCommand(item, argument);
      if (!handled && command) {
        throw new Error(`[superdoc toolbar] Command not handled: ${String(command)}`);
      }
      this.updateToolbarState();
    } catch (originalError) {
      this.#emitCommandException(originalError, name);
    }
  }

  destroy() {
    this.#restoreHostFont?.();
    this.#restoreHostFont = null;
    this.#disarmFormatPainterListeners();
    this.#imagePicker?.destroy();
    this.#imagePicker = null;
    this.#destroyHostEvents();
    this.#destroyController();
    this.app?.unmount();
    this.app = null;
    this.toolbar = null;
  }
}

export function createBuiltInToolbar(config: BuiltInToolbarOptions): BuiltInToolbar {
  return new BuiltInToolbar(config);
}
