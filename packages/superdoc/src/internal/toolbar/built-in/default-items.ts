import { h } from 'vue';
import type { Component } from 'vue';
import type {
  HeaderFooterKind,
  HeaderFooterPageNumberAlignment,
  SelectionInfo,
  SelectionTarget,
  TextTarget,
} from '@superdoc/document-api';

import { sanitizeNumber } from './helpers';
import { normalizeFontOption } from './font-options.js';
import { useToolbarItem } from './use-toolbar-item';
import type { ToolbarItemAttributes, ToolbarItemOption } from './use-toolbar-item';
import AlignmentButtons from './AlignmentButtons.vue';
import StyleButtonsList from './StyleButtonsList.vue';
import { localizedBulletStyleButtons, numberedStyleButtons } from './list-style-buttons.js';
import DocumentMode from './DocumentMode.vue';
import LinkedStyle from './LinkedStyle.vue';
import ToolbarLinkPopover from './ToolbarLinkPopover.vue';
import AIWriter from './AIWriter.vue';
import { renderColorOptions } from './color-dropdown-helpers.js';
import { refocusEditorSurface } from './toolbar-focus-helpers.js';
import ToolbarInsertTableGrid from './ToolbarInsertTableGrid.vue';
import TableActions from './TableActions.vue';
import PageNumberMenu from './PageNumberMenu.vue';
import { flashPageNumberRegions } from './page-number-feedback.js';
import { scrollToElement } from './scroll-helpers.js';
import { executeFirstPartyCommandAsync, readFirstPartyPageNumbers } from '../../../public/ui/create-super-doc-ui.js';

import checkIconSvg from '@superdoc/common/icons/check.svg?raw';
import { RESPONSIVE_BREAKPOINTS, TOOLBAR_FONTS, TOOLBAR_FONT_SIZES } from './constants.js';
import { tableActionCommandId } from '../compatibility-catalog.js';
import type { BuiltInToolbar, ToolbarItem } from '../built-in-toolbar.js';
import type { CommandExecutionResult, SelectionSlice } from '../../../public/ui/types.js';
import { isPlainObject } from '../../../helpers/object-guards.js';
import { isCommentsLayout } from '../../../helpers/comment-small-screen.js';
import { toolbarIcons as builtInToolbarIcons } from './toolbarIcons.js';
import { toolbarTexts as builtInToolbarTexts } from './toolbarTexts.js';
import { labelGrowthPx } from './label-growth.js';
import { styleDisplayName } from '../../../core/i18n/style-display-name.js';
import type { SuperDocNumberFormatter, SuperDocTranslate } from '../../../core/i18n/create-i18n.js';

type DefaultItemsToolbar = Pick<
  BuiltInToolbar,
  | 'config'
  | 'ui'
  | 'superdoc'
  | 'activeEditor'
  | 'pendingSelectionCapture'
  | 'emitCommand'
  | 'isCommandEnabled'
  | 'getLinkedStyleOptions'
  | 'isLinkedStyleOptionsLoading'
  | 'getActiveLinkedStyleId'
  | 'updateLinkedStyleToMatchSelection'
>;

type ToolbarStrings = Readonly<Partial<Record<string, string>>>;

interface DefaultItemsInput {
  superToolbar: DefaultItemsToolbar;
  toolbarIcons: Readonly<Record<string, unknown>>;
  toolbarTexts: Readonly<Record<string, unknown>>;
  t: SuperDocTranslate;
  formatNumber: SuperDocNumberFormatter;
  toolbarFonts?: readonly FontOption[] | null;
  hideButtons: boolean;
  availableWidth: number;
  role: string;
  isDev?: boolean;
  configuredItemNames?: ReadonlySet<string> | null;
  configuredItemOrder?: readonly string[] | null;
  excludedItemNames?: ReadonlySet<string> | null;
  additionalItems?: readonly ToolbarItem[];
}

type FontOption = {
  label: string;
  key: string;
  value?: string;
  props?: { style?: { fontFamily?: string; [key: string]: unknown }; [key: string]: unknown };
};

type SelectionSnapshot = SelectionSlice | SelectionInfo;

interface RememberedPageNumberChoice {
  position: 'top' | 'bottom';
  alignment: HeaderFooterPageNumberAlignment | null;
  showOnFirstPage: boolean;
}

type PageNumberMenuOutcome =
  | { action: 'apply'; choice: RememberedPageNumberChoice }
  | { action: 'remove'; kinds: HeaderFooterKind[] }
  | { action: 'cursor' };

interface DocumentModeOption {
  label: string | undefined;
  value: string;
  icon: string | undefined;
  description: string | undefined;
}

const SEPARATOR_WIDTH = 20;
const LINKED_STYLES_WIDTH = 140;
const DEFAULT_CONTROL_WIDTH = 32;
const TOOLBAR_ITEM_GAP = 2;
const MIN_TARGET_SIZE = 24;
const FONT_FAMILY_WIDTH = 122;
const FONT_SIZE_WIDTH = 62;
const SPLIT_BUTTON_WIDTH = 2 * MIN_TARGET_SIZE + TOOLBAR_ITEM_GAP;

const controlSizes: ReadonlyMap<string, number> = new Map([
  ['separator', SEPARATOR_WIDTH],
  ['zoom', 71],
  ['measurementUnit', 52],
  ['commentsLayout', 142],
  ['fontFamily', FONT_FAMILY_WIDTH + TOOLBAR_ITEM_GAP],
  ['fontSize', FONT_SIZE_WIDTH + TOOLBAR_ITEM_GAP],
  ['list', SPLIT_BUTTON_WIDTH],
  ['numberedlist', SPLIT_BUTTON_WIDTH],
  ['textAlign', 40],
  ['documentMode', 47],
  ['default', DEFAULT_CONTROL_WIDTH],
]);

function stringEntries(
  record: Readonly<Record<string, unknown>>,
  builtIn: Readonly<Record<string, string>>,
): ToolbarStrings {
  const strings: Partial<Record<string, string>> = { ...builtIn };
  for (const [key, value] of Object.entries(record)) {
    if (typeof value === 'string') strings[key] = value;
  }
  return strings;
}

const closeDropdown = (dropdown: Pick<ToolbarItem, 'expand'>) => {
  dropdown.expand.value = false;
};

const getToolbarItemWidth = (item: ToolbarItem): number => {
  const configuredWidth = item.layoutWidth?.value;
  if (typeof configuredWidth === 'number' && Number.isFinite(configuredWidth) && configuredWidth > 0) {
    return configuredWidth;
  }
  if (item.type === 'separator') return SEPARATOR_WIDTH;
  return controlSizes.get(item.name.value) || DEFAULT_CONTROL_WIDTH;
};

const collapseSeparatorRun = (items: ToolbarItem[]) => {
  const result: ToolbarItem[] = [];
  for (const item of items) {
    if (item.type === 'separator') {
      const previous = result[result.length - 1];
      if (!previous || previous.type === 'separator') continue;
    }
    result.push(item);
  }
  while (result.length && result[result.length - 1].type === 'separator') {
    result.pop();
  }
  return result;
};

const normalizeSeparators = (items: ToolbarItem[]) => {
  const byGroup = new Map<string, ToolbarItem[]>();
  for (const item of items) {
    const group = item.group?.value || 'center';
    const groupItems = byGroup.get(group);
    if (groupItems) groupItems.push(item);
    else byGroup.set(group, [item]);
  }

  const kept = new Set<ToolbarItem>();
  for (const groupItems of byGroup.values()) {
    for (const item of collapseSeparatorRun(groupItems)) kept.add(item);
  }

  return items.filter((item) => kept.has(item));
};

const normalizeSeparatorsIgnoringOverflow = (items: ToolbarItem[]) => {
  const overflowTrigger = items.find((item) => item.type === 'overflow');
  const withoutOverflow = items.filter((item) => item !== overflowTrigger);
  const kept = new Set(normalizeSeparators(withoutOverflow));
  return items.filter((item) => item === overflowTrigger || kept.has(item));
};

export function withLinkHref(attributes: ToolbarItemAttributes, href: unknown): ToolbarItemAttributes {
  const next = { ...attributes };
  if (href) next.href = href;
  else delete next.href;
  return next;
}

function selectionTargetFromTextTarget(target: TextTarget | null | undefined): SelectionTarget | null {
  const segments = Array.isArray(target?.segments) ? target.segments : [];
  if (!target || target.kind !== 'text' || !segments.length) return null;
  const first = segments[0];
  const last = segments[segments.length - 1];
  if (!first?.blockId || !last?.blockId || !first.range || !last.range) return null;
  const story = target.story;
  return {
    kind: 'selection',
    start: {
      kind: 'text',
      blockId: first.blockId,
      offset: first.range.start ?? 0,
      ...(story ? { story } : {}),
    },
    end: {
      kind: 'text',
      blockId: last.blockId,
      offset: last.range.end ?? 0,
      ...(story ? { story } : {}),
    },
    ...(story ? { story } : {}),
  };
}

function quotedTextOf(selection: SelectionSnapshot | null | undefined): string | undefined {
  return selection && 'quotedText' in selection ? selection.quotedText : undefined;
}

function selectionText(selection: SelectionSnapshot | null): string {
  const quotedText = quotedTextOf(selection);
  if (typeof quotedText === 'string') return quotedText;
  if (selection && 'text' in selection && typeof selection.text === 'string') return selection.text;
  return '';
}

function currentSelectionSnapshot(superToolbar: DefaultItemsToolbar): SelectionSnapshot | null {
  return superToolbar.ui?.selection?.get?.() ?? superToolbar.ui?.selection?.current?.() ?? null;
}

function readMember(value: unknown, key: string): unknown {
  return isPlainObject(value) ? value[key] : undefined;
}

function configuredAiModule(superToolbar: DefaultItemsToolbar): unknown {
  return readMember(readMember(readMember(readMember(superToolbar.config, 'superdoc'), 'config'), 'modules'), 'ai');
}

function hasAiModule(superToolbar: DefaultItemsToolbar) {
  return Boolean(configuredAiModule(superToolbar) || superToolbar.superdoc?.config?.modules?.ai);
}

function aiModuleConfig(superToolbar: DefaultItemsToolbar): unknown {
  return configuredAiModule(superToolbar) ?? superToolbar.superdoc?.config?.modules?.ai ?? {};
}

const LINE_HEIGHT_LABEL_FORMAT: Intl.NumberFormatOptions = { minimumFractionDigits: 2, maximumFractionDigits: 2 };

export const makeDefaultItems = ({
  superToolbar,
  toolbarIcons: configuredIcons,
  toolbarTexts: configuredTexts,
  t,
  formatNumber,
  toolbarFonts,
  hideButtons,
  availableWidth,
  role,
  isDev = false,
  configuredItemNames,
  configuredItemOrder,
  excludedItemNames,
  additionalItems = [],
}: DefaultItemsInput): { defaultItems: ToolbarItem[]; overflowItems: ToolbarItem[] } => {
  const toolbarIcons = stringEntries(configuredIcons, builtInToolbarIcons);
  const toolbarTexts = stringEntries(configuredTexts, builtInToolbarTexts);
  const bold = useToolbarItem({
    type: 'button',
    name: 'bold',
    pressable: true,
    command: 'toggleBold',
    icon: toolbarIcons.bold,
    tooltip: toolbarTexts.bold,
    attributes: {
      ariaLabel: t('toolbar.bold'),
    },
  });

  const fontOptions: FontOption[] = (toolbarFonts ?? TOOLBAR_FONTS).map(normalizeFontOption);
  const isFontOption = (option: ToolbarItemOption): option is FontOption =>
    typeof option.label === 'string' && typeof option.key === 'string';
  const currentFontOptions = (): FontOption[] => fontButton.nestedOptions.value.filter(isFontOption);
  const fontButton = useToolbarItem({
    type: 'dropdown',
    name: 'fontFamily',
    tooltip: toolbarTexts.fontFamily,
    command: 'setFontFamily',
    defaultLabel: 'Arial',
    label: '',
    selectedValue: '',
    markName: 'textStyle',
    labelAttr: 'fontFamily',
    hasCaret: true,
    hasInlineTextInput: true,
    inlineTextInputVisible: true,
    isWide: true,
    style: { width: `${FONT_FAMILY_WIDTH}px` },
    suppressActiveHighlight: true,
    attributes: {
      ariaLabel: t('toolbar.fontFamily'),
    },
    options: fontOptions,
    onActivate: ({ fontFamily } = {}, isMultiple = false) => {
      if (isMultiple) {
        fontButton.label.value = '';
        fontButton.selectedValue.value = '';
        return;
      }

      if (typeof fontFamily !== 'string' || !fontFamily) return;
      const family = fontFamily.split(',')[0];
      const optionValue = (option: FontOption) => option.value ?? option.label;
      const options = currentFontOptions();
      const defaultFont = options.find((option) => optionValue(option) === fontButton.defaultLabel.value);
      const foundFont = options.find((option) => optionValue(option) === family);
      if (foundFont) {
        fontButton.label.value = foundFont.label;
        fontButton.selectedValue.value = foundFont.key;
      } else if (defaultFont) {
        fontButton.label.value = family;
        fontButton.selectedValue.value = defaultFont.key;
      } else {
        fontButton.label.value = family;
        fontButton.selectedValue.value = '';
      }
    },
    onDeactivate: () => {
      fontButton.label.value = '';
      fontButton.selectedValue.value = '';
    },
  });

  const aiButton = useToolbarItem({
    type: 'dropdown',
    name: 'ai',
    dropdownStyles: {
      padding: 0,
      outline: 'none',
    },
    tooltip: toolbarTexts.ai,
    icon: toolbarIcons.ai,
    hideLabel: true,
    hasCaret: false,
    isWide: true,
    suppressActiveHighlight: true,
    attributes: {
      ariaLabel: t('toolbar.aiAriaLabel'),
    },
    options: [
      {
        type: 'render',
        key: 'ai',
        render: () => renderAiDropdown(aiButton),
      },
    ],
  });

  function renderAiDropdown(aiButton: ToolbarItem) {
    const selection = currentSelectionSnapshot(superToolbar);
    const selectionTarget = selection?.selectionTarget ?? selectionTargetFromTextTarget(selection?.target);
    const selectedText = selection?.empty ? '' : selectionText(selection);
    const config = aiModuleConfig(superToolbar);
    const close = () => closeDropdown(aiButton);
    const restoreSelection = () => {
      const capture = superToolbar.pendingSelectionCapture;
      if (capture && typeof superToolbar.ui?.selection?.restore === 'function') {
        superToolbar.ui.selection.restore(capture);
      }
    };

    return h('div', {}, [
      h(AIWriter as Component, {
        handleClose: close,
        selectedText,
        target: selectionTarget,
        doc: superToolbar.superdoc?.activeEditor?.doc ?? null,
        apiKey: readMember(config, 'apiKey') || readMember(superToolbar.config, 'aiApiKey') || '',
        endpoint: readMember(config, 'endpoint') || readMember(superToolbar.config, 'aiEndpoint') || '',
        restoreSelection,
      }),
    ]);
  }

  const fontSizeOptions = TOOLBAR_FONT_SIZES;
  const fontSize = useToolbarItem({
    type: 'dropdown',
    name: 'fontSize',
    defaultLabel: '12',
    label: '',
    selectedValue: '',
    style: { width: `${FONT_SIZE_WIDTH}px` },
    markName: 'textStyle',
    labelAttr: 'fontSize',
    tooltip: toolbarTexts.fontSize,
    hasCaret: true,
    hasInlineTextInput: true,
    inlineTextInputVisible: true,
    suppressActiveHighlight: true,
    isWide: true,
    command: 'setFontSize',
    attributes: {
      ariaLabel: t('toolbar.fontSize'),
    },
    options: fontSizeOptions,
    onActivate: ({ fontSize: size }, isMultiple = false) => {
      if (isMultiple) {
        fontSize.label.value = '';
        fontSize.selectedValue.value = '';
        return;
      }

      const defaultSize = fontSizeOptions.find((i) => i.label === String(fontSize.defaultLabel.value));
      if (!size) {
        fontSize.label.value = fontSize.defaultLabel.value;
        if (defaultSize) fontSize.selectedValue.value = defaultSize.key;
        else fontSize.selectedValue.value = '';
        return;
      }

      let sanitizedValue: number = sanitizeNumber(size, 12);
      if (sanitizedValue < 8) sanitizedValue = 8;
      if (sanitizedValue > 96) sanitizedValue = 96;
      let sanitizedValueStr = String(sanitizedValue);

      const foundSize = fontSizeOptions.find((i) => {
        return i.label === sanitizedValueStr || i.key === sanitizedValueStr;
      });
      if (foundSize) {
        fontSize.selectedValue.value = foundSize.key;
      } else {
        fontSize.selectedValue.value = '';
      }

      fontSize.label.value = sanitizedValueStr;
    },
    onDeactivate: () => {
      fontSize.label.value = '';
      fontSize.selectedValue.value = '';
    },
  });

  const createSeparator = () =>
    useToolbarItem({
      type: 'separator',
      name: 'separator',
      isNarrow: true,
    });

  const italic = useToolbarItem({
    type: 'button',
    name: 'italic',
    pressable: true,
    command: 'toggleItalic',
    icon: toolbarIcons.italic,
    tooltip: toolbarTexts.italic,
    attributes: {
      ariaLabel: t('toolbar.italic'),
    },
  });

  const underline = useToolbarItem({
    type: 'button',
    name: 'underline',
    pressable: true,
    command: 'toggleUnderline',
    icon: toolbarIcons.underline,
    tooltip: toolbarTexts.underline,
    attributes: {
      ariaLabel: t('toolbar.underline'),
    },
  });

  const strikethrough = useToolbarItem({
    type: 'button',
    name: 'strike',
    pressable: true,
    command: 'toggleStrike',
    icon: toolbarIcons.strikethrough,
    tooltip: toolbarTexts.strikethrough,
    attributes: {
      ariaLabel: t('toolbar.strikethrough'),
    },
  });

  const highlight = useToolbarItem({
    type: 'dropdown',
    name: 'highlight',
    icon: toolbarIcons.highlight,
    hideLabel: true,
    markName: 'highlight',
    labelAttr: 'color',
    tooltip: toolbarTexts.highlight,
    command: 'setHighlight',
    noArgumentCommand: 'unsetHighlight',
    suppressActiveHighlight: true,
    attributes: {
      ariaLabel: t('toolbar.highlightAriaLabel'),
    },
    options: [
      {
        key: 'color',
        type: 'render',
        rendersMenu: true,
        render: () => renderColorOptions(superToolbar, highlight, t, true),
      },
    ],
    onActivate: ({ color }) => {
      highlight.iconColor.value = typeof color === 'string' ? color : '';
    },
    onDeactivate: () => (highlight.iconColor.value = ''),
  });

  const colorButton = useToolbarItem({
    type: 'dropdown',
    name: 'color',
    icon: toolbarIcons.color,
    hideLabel: true,
    markName: 'textStyle',
    labelAttr: 'color',
    tooltip: toolbarTexts.color,
    command: 'setColor',
    suppressActiveHighlight: true,
    attributes: {
      ariaLabel: t('toolbar.colorAriaLabel'),
    },
    options: [
      {
        key: 'color',
        type: 'render',
        rendersMenu: true,
        render: () => renderColorOptions(superToolbar, colorButton, t),
      },
    ],
    onActivate: ({ color }) => {
      colorButton.iconColor.value = typeof color === 'string' ? color : undefined;
    },
    onDeactivate: () => (colorButton.iconColor.value = '#000'),
  });

  const search = useToolbarItem({
    type: 'button',
    name: 'search',
    allowWithoutEditor: true,
    icon: toolbarIcons.search,
    tooltip: toolbarTexts.search,
    group: 'right',
    attributes: {
      ariaLabel: t('toolbar.search'),
    },
  });

  const link = useToolbarItem({
    type: 'dropdown',
    name: 'link',
    markName: 'link',
    icon: toolbarIcons.link,
    tooltip: toolbarTexts.link,
    attributes: {
      ariaLabel: t('toolbar.linkAriaLabel'),
    },
    options: [
      {
        type: 'render',
        key: 'linkDropdown',
        render: () => renderLinkDropdown(link),
      },
    ],
    onActivate: ({ href }) => {
      link.attributes.value = withLinkHref(link.attributes.value, href);
    },
    onDeactivate: () => {
      link.attributes.value = withLinkHref(link.attributes.value, null);
      link.expand.value = false;
    },
  });

  function renderLinkDropdown(link: ToolbarItem) {
    const capture = superToolbar.pendingSelectionCapture;
    const liveSelection = currentSelectionSnapshot(superToolbar);
    const selection =
      liveSelection &&
      quotedTextOf(liveSelection) &&
      JSON.stringify(liveSelection.selectionTarget ?? liveSelection.target) !==
        JSON.stringify(capture?.selectionTarget ?? capture?.target)
        ? liveSelection
        : (capture ?? liveSelection);
    const selectionTarget =
      selection?.selectionTarget ?? selectionTargetFromTextTarget(selection?.target) ?? selection?.target;
    const restoreSelection = () => {
      if (capture && selection === capture && typeof superToolbar.ui?.selection?.restore === 'function') {
        superToolbar.ui.selection.restore(capture);
      }
    };

    return h('div', {}, [
      h(ToolbarLinkPopover as Component, {
        ui: superToolbar.ui,
        linkItem: link,
        textTarget: selectionTarget,
        selectedText: quotedTextOf(selection) ?? null,
        restoreSelection,
        closePopover: () => {
          closeDropdown(link);
          refocusEditorSurface(superToolbar);
        },
        goToAnchor: () => {
          closeDropdown(link);
          const href = link.attributes.value?.href;
          if (typeof href !== 'string' || !href) return;
          const anchorName = href.slice(1);
          const container = superToolbar.ui?.viewport?.getHost?.() ?? null;
          const anchor = container?.querySelector?.<HTMLElement>(`a[name='${anchorName}']`);
          if (anchor) scrollToElement(anchor);
        },
      }),
    ]);
  }

  const linkInput = useToolbarItem({
    type: 'options',
    name: 'linkInput',
    command: 'toggleLink',
  });
  link.childItem = linkInput;
  linkInput.parentItem = link;

  const image = useToolbarItem({
    type: 'button',
    name: 'image',
    command: 'startImageUpload',
    icon: toolbarIcons.image,
    tooltip: toolbarTexts.image,
    disabled: false,
    attributes: {
      ariaLabel: t('toolbar.image'),
    },
  });

  const tableOfContents = useToolbarItem({
    type: 'button',
    name: 'tableOfContents',
    command: 'insertTableOfContents',
    icon: toolbarIcons.tableOfContents,
    tooltip: toolbarTexts.tableOfContents,
    disabled: false,
    attributes: {
      ariaLabel: t('toolbar.tableOfContents'),
    },
  });

  const watermark = useToolbarItem({
    type: 'button',
    name: 'watermark',
    icon: toolbarIcons.watermark,
    tooltip: toolbarTexts.watermark,
    allowWithoutEditor: true,
    disabled: true,
    attributes: { ariaLabel: toolbarTexts.watermark },
  });

  const pageNumber = useToolbarItem({
    type: 'dropdown',
    name: 'pageNumber',
    icon: toolbarIcons.pageNumber,
    hideLabel: true,
    tooltip: toolbarTexts.pageNumber,
    disabled: true,
    suppressActiveHighlight: true,
    attributes: { ariaLabel: toolbarTexts.pageNumber },
    options: [
      {
        key: 'pageNumber',
        type: 'render',
        label: t('toolbar.pageNumberOptions'),
        render: () => renderPageNumberMenu(pageNumber),
      },
    ],
  });

  let lastPageNumberChoice: RememberedPageNumberChoice | null = null;

  function renderPageNumberMenu(item: ToolbarItem) {
    const ui = superToolbar.ui;
    const commandState = (id: string) => ui?.commands?.get?.(id)?.getState?.() ?? null;
    const runCommand = (id: string, payload?: unknown): Promise<CommandExecutionResult> => {
      if (!ui) throw new TypeError(`Cannot run ${id} without a SuperDoc UI controller`);
      return executeFirstPartyCommandAsync(ui, id, payload);
    };
    const finish = () => {
      closeDropdown(item);
      if (overflow.expand.value) closeDropdown(overflow);
      refocusEditorSurface(superToolbar);
    };

    const selection = currentSelectionSnapshot(superToolbar);
    const start = selection?.selectionTarget?.start;
    const story =
      selection?.selectionTarget?.story ??
      (start && 'story' in start ? start.story : undefined) ??
      selection?.target?.story ??
      null;

    return h(PageNumberMenu as Component, {
      pageNumbersState: commandState('page-numbers-apply'),
      atCursorState: commandState('page-number-insert'),
      inHeaderFooter: story?.storyType === 'headerFooterPart' || story?.storyType === 'headerFooterSlot',
      suggesting: ui?.document?.getSnapshot?.()?.mode === 'suggesting',
      initialChoice: lastPageNumberChoice,
      loadCurrent: () => (ui ? readFirstPartyPageNumbers(ui) : Promise.resolve(null)),
      applyPageNumbers: (choice: unknown) => runCommand('page-numbers-apply', choice),
      removePageNumbers: () => runCommand('page-numbers-remove'),
      insertAtCursor: () => runCommand('page-number-insert'),
      close: (outcome: PageNumberMenuOutcome | null | undefined) => {
        finish();
        const host = ui?.viewport?.getHost?.();
        if (outcome?.action === 'apply') {
          lastPageNumberChoice = outcome.choice;
          void flashPageNumberRegions(host, outcome.choice.position === 'top' ? 'header' : 'footer');
        } else if (outcome?.action === 'remove') {
          for (const kind of new Set(outcome.kinds)) void flashPageNumberRegions(host, kind);
        }
      },
    });
  }

  const tableItem = useToolbarItem({
    type: 'dropdown',
    name: 'table',
    icon: toolbarIcons.table,
    hideLabel: true,
    labelAttr: 'table',
    tooltip: toolbarTexts.table,
    command: 'insertTable',
    suppressActiveHighlight: true,
    attributes: {
      ariaLabel: t('toolbar.tableAriaLabel'),
    },
    options: [
      {
        key: 'table',
        type: 'render',
        render: () => renderTableGrid(tableItem),
      },
    ],
  });

  function renderTableGrid(tableItem: ToolbarItem) {
    const handleSelect = (e: unknown) => {
      superToolbar.emitCommand({ item: tableItem, argument: e });
      closeDropdown(tableItem);
      refocusEditorSurface(superToolbar);
    };

    return h('div', {}, [
      h(ToolbarInsertTableGrid as Component, {
        onSelect: handleSelect,
        onClose: () => closeDropdown(tableItem),
      }),
    ]);
  }

  const tableActionsItem = useToolbarItem({
    type: 'dropdown',
    name: 'tableActions',
    command: 'executeTableCommand',
    tooltip: toolbarTexts.tableActions,
    icon: toolbarIcons.tableActions,
    hideLabel: true,
    disabled: true,
    attributes: {
      ariaLabel: t('toolbar.tableActionsAriaLabel'),
    },
    options: [
      {
        type: 'render',
        rendersMenu: true,
        render: () => renderTableActions(tableActionsItem),
      },
    ],
  });

  const tableActionsOptions = [
    {
      label: toolbarTexts.addRowBefore,
      command: 'addRowBefore',
      icon: toolbarIcons.addRowBefore,
      props: {
        'data-item': 'btn-tableActions-option',
        ariaLabel: t('toolbar.addRowBeforeAriaLabel'),
      },
    },
    {
      label: toolbarTexts.addRowAfter,
      command: 'addRowAfter',
      icon: toolbarIcons.addRowAfter,
      props: {
        'data-item': 'btn-tableActions-option',
        ariaLabel: t('toolbar.addRowAfterAriaLabel'),
      },
    },
    {
      label: toolbarTexts.addColumnBefore,
      command: 'addColumnBefore',
      icon: toolbarIcons.addColumnBefore,
      props: {
        'data-item': 'btn-tableActions-option',
        ariaLabel: t('toolbar.addColumnBeforeAriaLabel'),
      },
    },
    {
      label: toolbarTexts.addColumnAfter,
      command: 'addColumnAfter',
      icon: toolbarIcons.addColumnAfter,
      bottomBorder: true,
      props: {
        'data-item': 'btn-tableActions-option',
        ariaLabel: t('toolbar.addColumnAfterAriaLabel'),
      },
    },
    {
      label: toolbarTexts.deleteRow,
      command: 'deleteRow',
      icon: toolbarIcons.deleteRow,
      props: {
        'data-item': 'btn-tableActions-option',
        ariaLabel: t('toolbar.deleteRow'),
      },
    },
    {
      label: toolbarTexts.deleteColumn,
      command: 'deleteColumn',
      icon: toolbarIcons.deleteColumn,
      props: {
        'data-item': 'btn-tableActions-option',
        ariaLabel: t('toolbar.deleteColumn'),
      },
    },
    {
      label: toolbarTexts.deleteTable,
      command: 'deleteTable',
      icon: toolbarIcons.deleteTable,
      props: {
        'data-item': 'btn-tableActions-option',
        ariaLabel: t('toolbar.deleteTable'),
      },
    },
    {
      label: toolbarTexts.removeBorders,
      command: 'deleteCellAndTableBorders',
      icon: toolbarIcons.deleteBorders,
      bottomBorder: true,
      props: {
        'data-item': 'btn-tableActions-option',
        ariaLabel: t('toolbar.removeBordersAriaLabel'),
      },
    },
    {
      label: toolbarTexts.mergeCells,
      command: 'mergeCells',
      icon: toolbarIcons.mergeCells,
      props: {
        'data-item': 'btn-tableActions-option',
        ariaLabel: t('toolbar.mergeCells'),
      },
    },
    {
      label: toolbarTexts.splitCell,
      command: 'splitCell',
      icon: toolbarIcons.splitCell,
      props: {
        'data-item': 'btn-tableActions-option',
        ariaLabel: t('toolbar.splitCellAriaLabel'),
      },
    },
    {
      label: toolbarTexts.fixTables,
      command: 'fixTables',
      icon: toolbarIcons.fixTables,
      props: {
        'data-item': 'btn-tableActions-option',
        ariaLabel: t('toolbar.fixTables'),
      },
    },
  ];

  function renderTableActions(tableActionsItem: ToolbarItem) {
    return h(TableActions as Component, {
      label: t('toolbar.tableActionsAriaLabel'),
      options: tableActionsOptions.map((option) => ({
        ...option,
        disabled: !superToolbar.isCommandEnabled(tableActionCommandId(option.command)),
      })),
      onSelect: (event: { command: string }) => {
        closeDropdown(tableActionsItem);
        const { command } = event;
        superToolbar.emitCommand({ item: tableActionsItem, argument: { command } });
        refocusEditorSurface(superToolbar);
      },
    });
  }

  const alignment = useToolbarItem({
    type: 'dropdown',
    name: 'textAlign',
    tooltip: toolbarTexts.textAlign,
    icon: toolbarIcons.alignLeft,
    command: 'setTextAlign',
    hasCaret: true,
    markName: 'textAlign',
    labelAttr: 'textAlign',
    suppressActiveHighlight: true,
    attributes: {
      ariaLabel: t('toolbar.textAlignAriaLabel'),
    },
    options: [
      {
        type: 'render',
        rendersMenu: true,
        render: () => {
          const handleSelect = (e: string) => {
            closeDropdown(alignment);
            const buttonWithCommand = { ...alignment, command: 'setTextAlign' };
            buttonWithCommand.command = 'setTextAlign';
            superToolbar.emitCommand({ item: buttonWithCommand, argument: e });
            setAlignmentIcon(alignment, e);
            refocusEditorSurface(superToolbar);
          };

          return h('div', {}, [
            h(AlignmentButtons as Component, {
              label: t('toolbar.textAlignAriaLabel'),
              onSelect: handleSelect,
            }),
          ]);
        },
        key: 'alignment',
      },
    ],
    onActivate: ({ textAlign }) => {
      setAlignmentIcon(alignment, textAlign);
    },
    onDeactivate: () => {
      setAlignmentIcon(alignment, 'left');
    },
  });

  const setAlignmentIcon = (alignment: ToolbarItem, e: unknown) => {
    let alignValue = e === 'both' ? 'justify' : e;
    let icons: Readonly<Partial<Record<string, string>>> = {
      left: toolbarIcons.alignLeft,
      right: toolbarIcons.alignRight,
      center: toolbarIcons.alignCenter,
      justify: toolbarIcons.alignJustify,
    };

    let icon = (typeof alignValue === 'string' ? icons[alignValue] : undefined) ?? icons.left;
    alignment.icon.value = icon;
  };

  const bulletedList = useToolbarItem({
    type: 'dropdown',
    name: 'list',
    command: 'toggleBulletListStyle',
    splitButton: true,
    splitButtonCommand: 'toggleBulletList',
    icon: toolbarIcons.bulletList,
    hasCaret: true,
    tooltip: toolbarTexts.bulletList,
    restoreEditorFocus: true,
    attributes: {
      ariaLabel: t('toolbar.bulletList'),
    },
    options: [
      {
        type: 'render',
        key: 'bullet-style-buttons',
        rendersMenu: true,
        render: () => {
          const handleSelect = (style: string) => {
            closeDropdown(bulletedList);
            const item = { ...bulletedList, command: 'toggleBulletListStyle' };
            superToolbar.emitCommand({ item, argument: style });
          };
          return h(StyleButtonsList as Component, {
            label: t('toolbar.bulletList'),
            buttons: localizedBulletStyleButtons(t),
            iconSize: 25,
            selectedStyle: bulletedList.selectedValue.value,
            onSelect: handleSelect,
          });
        },
      },
    ],
  });

  const numberedList = useToolbarItem({
    type: 'dropdown',
    name: 'numberedlist',
    command: 'toggleOrderedListStyle',
    splitButton: true,
    splitButtonCommand: 'toggleOrderedList',
    icon: toolbarIcons.numberedList,
    hasCaret: true,
    tooltip: toolbarTexts.numberedList,
    restoreEditorFocus: true,
    attributes: {
      ariaLabel: t('toolbar.numberedList'),
    },
    options: [
      {
        type: 'render',
        key: 'numbered-style-buttons',
        rendersMenu: true,
        render: () => {
          const handleSelect = (style: string) => {
            closeDropdown(numberedList);
            const item = { ...numberedList, command: 'toggleOrderedListStyle' };
            superToolbar.emitCommand({ item, argument: style });
          };
          return h(StyleButtonsList as Component, {
            label: t('toolbar.numberedList'),
            buttons: numberedStyleButtons,
            iconSize: 30,
            selectedStyle: numberedList.selectedValue.value,
            onSelect: handleSelect,
          });
        },
      },
    ],
  });

  const indentLeft = useToolbarItem({
    type: 'button',
    name: 'indentleft',
    command: 'decreaseTextIndent',
    icon: toolbarIcons.indentLeft,
    tooltip: toolbarTexts.indentLeft,
    disabled: false,
    attributes: {
      ariaLabel: t('toolbar.indentLeft'),
    },
  });

  const indentRight = useToolbarItem({
    type: 'button',
    name: 'indentright',
    command: 'increaseTextIndent',
    icon: toolbarIcons.indentRight,
    tooltip: toolbarTexts.indentRight,
    disabled: false,
    attributes: {
      ariaLabel: t('toolbar.indentRight'),
    },
  });

  const overflow = useToolbarItem({
    type: 'overflow',
    name: 'overflow',
    command: null,
    icon: toolbarIcons.overflow,
    disabled: false,
    attributes: {
      ariaLabel: t('toolbar.overflowAriaLabel'),
      className: 'sd-toolbar-overflow-trigger',
    },
  });

  const zoom = useToolbarItem({
    type: 'dropdown',
    name: 'zoom',
    allowWithoutEditor: true,
    tooltip: toolbarTexts.zoom,
    defaultLabel: '100%',
    label: '100%',
    hasCaret: true,
    command: 'setZoom',
    isWide: true,
    style: { width: '71px', minWidth: '71px' },
    inlineTextInputVisible: false,
    hasInlineTextInput: true,
    attributes: {
      ariaLabel: t('toolbar.zoom'),
    },
    options: [
      { label: '50%', key: 0.5, props: { 'data-item': 'btn-zoom-option' } },
      { label: '75%', key: 0.75, props: { 'data-item': 'btn-zoom-option' } },
      { label: '90%', key: 0.9, props: { 'data-item': 'btn-zoom-option' } },
      { label: '100%', key: 1, props: { 'data-item': 'btn-zoom-option' } },
      { label: '125%', key: 1.25, props: { 'data-item': 'btn-zoom-option' } },
      { label: '150%', key: 1.5, props: { 'data-item': 'btn-zoom-option' } },
      { label: '200%', key: 2, props: { 'data-item': 'btn-zoom-option' } },
    ],
    onActivate: ({ zoom: value }) => {
      if (!value) return;

      zoom.label.value = String(value);
    },
  });

  const measurementUnit = useToolbarItem({
    type: 'dropdown',
    name: 'measurementUnit',
    allowWithoutEditor: true,
    tooltip: toolbarTexts.measurementUnit,
    defaultLabel: 'in',
    label: 'in',
    hasCaret: true,
    command: 'setMeasurementUnit',
    group: 'right',
    style: { width: '52px', minWidth: '52px' },
    inlineTextInputVisible: false,
    hasInlineTextInput: false,
    attributes: {
      ariaLabel: t('toolbar.measurementUnit'),
    },
    options: [
      { label: t('toolbar.measurementUnitInches'), key: 'in', props: { 'data-item': 'btn-measurement-unit-option' } },
      {
        label: t('toolbar.measurementUnitCentimeters'),
        key: 'cm',
        props: { 'data-item': 'btn-measurement-unit-option' },
      },
    ],
    onActivate: ({ measurementUnit: value }) => {
      if (!value) return;
      measurementUnit.label.value = String(value);
    },
  });

  const commentsLayout = useToolbarItem({
    type: 'dropdown',
    name: 'commentsLayout',
    allowWithoutEditor: true,
    group: 'right',
    defaultLabel: toolbarTexts.commentsLayoutSidebar,
    label: toolbarTexts.commentsLayoutSidebar,
    hasCaret: true,
    layoutWidth: 142,
    restoreEditorFocus: true,
    style: { width: '140px', minWidth: '140px' },
    dropdownValueKey: 'key',
    tooltip: toolbarTexts.commentsLayout,
    attributes: {
      ariaLabel: toolbarTexts.commentsLayout,
      dropdownPosition: 'right',
      className: 'sd-comments-layout-control',
    },
    options: [
      { label: toolbarTexts.commentsLayoutSidebar, key: 'sidebar', props: { 'data-sd-comments-layout-option': '' } },
      { label: toolbarTexts.commentsLayoutInline, key: 'inline', props: { 'data-sd-comments-layout-option': '' } },
      { label: toolbarTexts.commentsLayoutAuto, key: 'auto', props: { 'data-sd-comments-layout-option': '' } },
    ],
    command: ({ argument }: { argument?: unknown }) => {
      if (isCommentsLayout(argument)) superToolbar.ui?.comments.setLayout(argument);
    },
  });

  const undo = useToolbarItem({
    type: 'button',
    name: 'undo',
    disabled: true,
    tooltip: toolbarTexts.undo,
    command: 'undo',
    icon: toolbarIcons.undo,
    group: 'left',
    attributes: {
      ariaLabel: t('toolbar.undo'),
    },
  });

  const redo = useToolbarItem({
    type: 'button',
    disabled: true,
    name: 'redo',
    tooltip: toolbarTexts.redo,
    command: 'redo',
    icon: toolbarIcons.redo,
    group: 'left',
    attributes: {
      ariaLabel: t('toolbar.redo'),
    },
  });

  const acceptTrackedChangeBySelection = useToolbarItem({
    type: 'button',
    disabled: false,
    name: 'acceptTrackedChangeBySelection',
    tooltip: toolbarTexts.trackChangesAccept,
    command: 'acceptTrackedChangeFromToolbar',
    icon: toolbarIcons.trackChangesAccept,
    group: 'left',
    attributes: {
      ariaLabel: t('toolbar.trackChangesAcceptAriaLabel'),
    },
  });

  const rejectTrackedChangeOnSelection = useToolbarItem({
    type: 'button',
    disabled: false,
    name: 'rejectTrackedChangeOnSelection',
    tooltip: toolbarTexts.trackChangesReject,
    command: 'rejectTrackedChangeFromToolbar',
    icon: toolbarIcons.trackChangesReject,
    group: 'left',
    attributes: {
      ariaLabel: t('toolbar.trackChangesRejectAriaLabel'),
    },
  });

  const clearFormatting = useToolbarItem({
    type: 'button',
    name: 'clearFormatting',
    command: 'clearFormat',
    tooltip: toolbarTexts.clearFormatting,
    icon: toolbarIcons.clearFormatting,
    attributes: {
      ariaLabel: t('toolbar.clearFormatting'),
    },
  });

  const copyFormat = useToolbarItem({
    type: 'button',
    name: 'copyFormat',
    pressable: true,
    tooltip: toolbarTexts.copyFormat,
    icon: toolbarIcons.copyFormat,
    command: 'copyFormat',
    attributes: {
      ariaLabel: t('toolbar.copyFormatAriaLabel'),
    },
  });

  const getDocumentOptionsAfterRole = (role: string, documentOptions: DocumentModeOption[]) => {
    if (role === 'editor') return documentOptions;
    else if (role === 'suggester') return documentOptions.filter((option) => option.value === 'suggesting');
    else return documentOptions.filter((option) => option.value === 'viewing');
  };

  const getDefaultLabel = (role: string) => {
    if (role === 'editor') return t('toolbar.documentEditingMode');
    else if (role === 'suggester') return t('toolbar.documentSuggestingMode');
    else return t('toolbar.documentViewingMode');
  };

  const documentMode = useToolbarItem({
    type: 'dropdown',
    name: 'documentMode',
    command: 'setDocumentMode',
    allowWithoutEditor: true,
    icon: toolbarIcons.documentMode,
    defaultLabel: getDefaultLabel(role),
    label: getDefaultLabel(role),
    hasCaret: role === 'editor',
    isWide: true,
    style: { display: 'flex', justifyContent: 'flex-end' },
    inlineTextInputVisible: false,
    hasInlineTextInput: false,
    group: 'right',
    disabled: role !== 'editor',
    attributes: {
      dropdownPosition: 'right',
      className: 'sd-toolbar-item--doc-mode',
      ariaLabel: t('toolbar.documentModeAriaLabel'),
    },
    options: [
      {
        type: 'render',
        rendersMenu: true,
        render: () => renderDocumentMode(documentMode),
      },
    ],
  });

  const documentOptions: DocumentModeOption[] = [
    {
      label: toolbarTexts.documentEditingMode,
      value: 'editing',
      icon: toolbarIcons.documentEditingMode,
      description: toolbarTexts.documentEditingModeDescription,
    },
    {
      label: toolbarTexts.documentSuggestingMode,
      value: 'suggesting',
      icon: toolbarIcons.documentSuggestingMode,
      description: toolbarTexts.documentSuggestingModeDescription,
    },
    {
      label: toolbarTexts.documentViewingMode,
      value: 'viewing',
      icon: toolbarIcons.documentViewingMode,
      description: toolbarTexts.documentViewingModeDescription,
    },
  ];

  function renderDocumentMode(renderDocumentButton: ToolbarItem) {
    const optionsAfterRole = getDocumentOptionsAfterRole(role, documentOptions);
    return h(DocumentMode as Component, {
      label: t('toolbar.documentModeAriaLabel'),
      options: optionsAfterRole,
      onSelect: (item: DocumentModeOption) => {
        const selectedEditor = superToolbar.superdoc?.activeEditor ?? superToolbar.activeEditor;
        closeDropdown(renderDocumentButton);
        const { label, icon, value } = item;
        documentMode.label.value = label;
        documentMode.icon.value = icon;
        superToolbar.emitCommand({ item: documentMode, argument: value });
        refocusEditorSurface(superToolbar, selectedEditor);
      },
    });
  }

  const stickyItemNames = ['search', 'ruler', 'undo', 'overflow', 'documentMode'];

  const ruler = useToolbarItem({
    type: 'button',
    name: 'ruler',
    pressable: true,
    command: 'toggleRuler',
    allowWithoutEditor: true,
    icon: toolbarIcons.ruler,
    tooltip: toolbarTexts.ruler,
    attributes: {
      ariaLabel: t('toolbar.rulerAriaLabel'),
    },
  });

  const formattingMarks = useToolbarItem({
    type: 'button',
    name: 'formattingMarks',
    pressable: true,
    command: 'toggleFormattingMarks',
    allowWithoutEditor: true,
    icon: toolbarIcons.formattingMarks,
    tooltip: toolbarTexts.formattingMarks,
    attributes: {
      ariaLabel: t('toolbar.formattingMarksAriaLabel'),
    },
  });

  const linkedStylesWidth =
    LINKED_STYLES_WIDTH + labelGrowthPx(toolbarTexts.formatText ?? '', builtInToolbarTexts.formatText ?? '');
  const linkedStyles = useToolbarItem({
    type: 'dropdown',
    name: 'linkedStyles',
    command: 'setLinkedStyle',
    tooltip: toolbarTexts.linkedStyles,
    icon: toolbarIcons.paintbrush,
    defaultLabel: toolbarTexts.formatText,
    label: toolbarTexts.formatText,
    hasCaret: true,
    isWide: true,
    layoutWidth: linkedStylesWidth + 2,
    style: { width: `${linkedStylesWidth}px` },
    suppressActiveHighlight: true,
    disabled: false,
    attributes: {
      className: 'sd-toolbar-item--linked-styles',
      ariaLabel: t('toolbar.linkedStyles'),
    },
    options: [
      {
        type: 'render',
        key: 'linkedStyle',
        rendersMenu: true,
        render: () => {
          const handleSelect = (style: string | { id?: string } | null | undefined) => {
            closeDropdown(linkedStyles);
            const styleId = typeof style === 'string' ? style : (style?.id ?? null);
            if (!styleId) return;
            const itemWithCommand = { ...linkedStyles, command: 'setLinkedStyle' };
            superToolbar.emitCommand({ item: itemWithCommand, argument: styleId });
          };

          const handleUpdate = (style: string | { id?: string } | null | undefined) => {
            closeDropdown(linkedStyles);
            const styleId = typeof style === 'string' ? style : (style?.id ?? null);
            if (!styleId) return;
            void superToolbar.updateLinkedStyleToMatchSelection?.(styleId);
          };

          const activeStyleId = superToolbar.getActiveLinkedStyleId?.() ?? null;
          return h('div', {}, [
            h(LinkedStyle as Component, {
              label: t('toolbar.linkedStyles'),
              styles: superToolbar.getLinkedStyleOptions?.() ?? [],
              loading: superToolbar.isLinkedStyleOptionsLoading?.() ?? false,
              loadingLabel: toolbarTexts.linkedStylesLoading,
              emptyLabel: toolbarTexts.linkedStylesEmpty,
              onSelect: handleSelect,
              onUpdate: handleUpdate,
              updateLabel: toolbarTexts.updateLinkedStyle,
              selectedOption: activeStyleId,
            }),
          ]);
        },
      },
    ],
    onActivate: ({ styleId, styleName }) => {
      const id = typeof styleId === 'string' ? styleId : null;
      const name = typeof styleName === 'string' && styleName ? styleName : null;
      linkedStyles.label.value = id && id !== 'Normal' ? styleDisplayName({ id, name }, t) : toolbarTexts.formatText;
      linkedStyles.disabled.value = false;
    },
    onDeactivate: () => {
      linkedStyles.disabled.value = true;
      linkedStyles.label.value = toolbarTexts.formatText;
    },
  });

  const renderIcon = (value: number, selectedValue: ToolbarItem['selectedValue']) => {
    if (selectedValue.value != value) return;
    return h('div', { innerHTML: checkIconSvg, class: 'dropdown-select-icon' });
  };

  const lineHeight = useToolbarItem({
    type: 'dropdown',
    name: 'lineHeight',
    tooltip: toolbarTexts.lineHeight,
    icon: toolbarIcons.lineHeight,
    hasCaret: false,
    hasInlineTextInput: false,
    hideLabel: true,
    inlineTextInputVisible: false,
    suppressActiveHighlight: true,
    restoreEditorFocus: true,
    isWide: false,
    command: 'setLineHeight',
    dropdownValueKey: 'key',
    selectedValue: '1',
    attributes: {
      ariaLabel: t('toolbar.lineHeight'),
    },
    options: [1, 1.15, 1.5, 2, 2.5, 3].map((lineHeightValue) => {
      return {
        label: formatNumber(lineHeightValue, LINE_HEIGHT_LABEL_FORMAT),
        key: lineHeightValue,
        icon: () => renderIcon(lineHeightValue, lineHeight.selectedValue),
        props: { 'data-item': 'btn-lineHeight-option' },
      };
    }),
  });

  const XL_OVERFLOW_SAFETY_BUFFER = 20;
  const toolbarPadding = 32;
  const itemsToHideXL = ['linkedStyles', 'clearFormatting', 'copyFormat', 'formattingMarks'];
  const itemsToHideSM = ['zoom', 'fontFamily', 'fontSize', 'redo'];
  const shouldUseLgCompactStyles = availableWidth <= RESPONSIVE_BREAKPOINTS.lg;
  const shouldIncludeFormattingMarks = superToolbar.config?.showFormattingMarksButton === true;
  const shouldIncludeTableOfContents = superToolbar.config?.showTableOfContentsButton === true;

  if (shouldUseLgCompactStyles) {
    documentMode.attributes.value = {
      ...documentMode.attributes.value,
      className: `${documentMode.attributes.value.className} sd-toolbar-item--doc-mode-compact`,
    };
  }

  if (shouldUseLgCompactStyles) {
    linkedStyles.attributes.value = {
      ...linkedStyles.attributes.value,
      className: `${linkedStyles.attributes.value.className} sd-toolbar-item--linked-styles-compact`,
    };
  }

  let toolbarItems: ToolbarItem[] = [
    undo,
    redo,
    acceptTrackedChangeBySelection,
    rejectTrackedChangeOnSelection,

    search,
    zoom,
    fontButton,
    createSeparator(),
    fontSize,
    createSeparator(),
    bold,
    italic,
    underline,
    strikethrough,
    colorButton,
    highlight,
    createSeparator(),
    link,
    image,
    ...(shouldIncludeTableOfContents ? [tableOfContents] : []),
    ...(superToolbar.config?.showWatermarkButton || configuredItemNames?.has('watermark') ? [watermark] : []),
    ...(superToolbar.config?.showPageNumberButton || configuredItemNames?.has('pageNumber') ? [pageNumber] : []),
    tableItem,
    tableActionsItem,
    createSeparator(),
    alignment,
    bulletedList,
    numberedList,
    indentLeft,
    indentRight,
    lineHeight,
    createSeparator(),
    linkedStyles,
    createSeparator(),
    ruler,
    measurementUnit,
    ...(superToolbar.config?.showCommentsLayoutButton || configuredItemNames?.has('commentsLayout')
      ? [commentsLayout]
      : []),
    ...(shouldIncludeFormattingMarks ? [formattingMarks] : []),
    copyFormat,
    clearFormatting,
    ...(hasAiModule(superToolbar) ? [aiButton] : []),
    overflow,
    documentMode,
    ...additionalItems,
  ];

  if (availableWidth <= RESPONSIVE_BREAKPOINTS.md && hideButtons) {
    toolbarItems = toolbarItems.filter((item) => item.type !== 'separator');
  }

  if (superToolbar.config.mode !== 'docx') {
    const getLinkedStylesIndex = toolbarItems.findIndex((item) => item.name.value === 'linkedStyles');
    toolbarItems.splice(getLinkedStylesIndex - 1, 2);

    const filterItems = ['ruler', 'zoom', 'undo', 'redo'];
    toolbarItems = toolbarItems.filter((item) => !filterItems.includes(item.name.value));
  }

  const devItems: ToolbarItem[] = [];
  if (!isDev) {
    if (role === 'viewer') {
      devItems.push(acceptTrackedChangeBySelection, rejectTrackedChangeOnSelection);
    }
    toolbarItems = toolbarItems.filter((item) => !devItems.includes(item));
  }

  if (configuredItemNames) {
    toolbarItems = toolbarItems.filter(
      (item) => item.name.value === 'overflow' || item.isCustomToolbarItem || configuredItemNames.has(item.name.value),
    );
  }
  if (excludedItemNames?.size) {
    toolbarItems = toolbarItems.filter((item) => !excludedItemNames.has(item.name.value));
  }
  toolbarItems = normalizeSeparatorsIgnoringOverflow(toolbarItems);

  const isStickyItem = (item: ToolbarItem) => stickyItemNames.includes(item.name.value);
  const overflowTrigger = toolbarItems.find((item) => item.name.value === 'overflow');
  const layoutItems = toolbarItems.filter((item) => item !== overflowTrigger);
  if (configuredItemOrder) {
    const orderIndex = new Map(configuredItemOrder.map((name, index) => [name, index]));
    const rank = (item: ToolbarItem) => orderIndex.get(item.name.value) ?? Number.MAX_SAFE_INTEGER;
    layoutItems.sort((a, b) => rank(a) - rank(b));
  }
  const hasPriorities = layoutItems.some((item) => item.overflowPriority !== 0);
  const allocationItems = hasPriorities
    ? [...layoutItems].sort(
        (a, b) => b.overflowPriority - a.overflowPriority || Number(isStickyItem(b)) - Number(isStickyItem(a)),
      )
    : layoutItems;
  const partitionItems = (reserveOverflowTrigger: boolean) => {
    const overflowItems: ToolbarItem[] = [];
    const visibleItems: ToolbarItem[] = [];
    const stickyItemsWidth = hasPriorities
      ? 0
      : layoutItems.filter(isStickyItem).reduce((total, item) => total + getToolbarItemWidth(item), 0);
    let totalWidth =
      toolbarPadding +
      stickyItemsWidth +
      (reserveOverflowTrigger && overflowTrigger ? getToolbarItemWidth(overflowTrigger) : 0);

    allocationItems.forEach((item) => {
      const index = layoutItems.indexOf(item);
      const itemWidth = getToolbarItemWidth(item);

      if (
        item.type === 'separator' &&
        layoutItems[index - 1]?.name.value === 'linkedStyles' &&
        overflowItems.includes(layoutItems[index - 1])
      ) {
        overflowItems.push(item);
        return;
      }

      if (
        availableWidth < RESPONSIVE_BREAKPOINTS.xl + XL_OVERFLOW_SAFETY_BUFFER &&
        itemsToHideXL.includes(item.name.value) &&
        hideButtons
      ) {
        overflowItems.push(item);
        return;
      }

      if (availableWidth < RESPONSIVE_BREAKPOINTS.sm && itemsToHideSM.includes(item.name.value) && hideButtons) {
        overflowItems.push(item);
        return;
      }

      if (isStickyItem(item) && !hasPriorities) {
        visibleItems.push(item);
        return;
      }

      if (totalWidth + itemWidth <= availableWidth || !hideButtons) {
        visibleItems.push(item);
        totalWidth += itemWidth;
      } else {
        overflowItems.push(item);
      }
    });

    const visible = new Set(visibleItems);
    return {
      visibleItems: layoutItems.filter((item) => visible.has(item)),
      overflowItems: layoutItems.filter((item) => !visible.has(item)),
    };
  };

  let { visibleItems, overflowItems } = partitionItems(false);
  if (hideButtons && overflowTrigger && overflowItems.some((item) => item.type !== 'separator')) {
    ({ visibleItems, overflowItems } = partitionItems(true));
    const triggerIndex = toolbarItems.indexOf(overflowTrigger);
    const insertAt = visibleItems.findIndex((item) => toolbarItems.indexOf(item) > triggerIndex);
    if (insertAt === -1) visibleItems.push(overflowTrigger);
    else visibleItems.splice(insertAt, 0, overflowTrigger);
  }

  visibleItems = normalizeSeparators(visibleItems);

  return {
    defaultItems: visibleItems,
    overflowItems: overflowItems.filter((item) => item.type !== 'separator'),
  };
};
