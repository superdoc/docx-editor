<script setup lang="ts">
import { computed, getCurrentInstance, ref, watch, onBeforeUnmount, onMounted } from 'vue';
import type { ComponentPublicInstance, MaybeRef, PropType, Ref } from 'vue';
import ToolbarButton from './ToolbarButton.vue';
import ToolbarSeparator from './ToolbarSeparator.vue';
import OverflowMenu from './OverflowMenu.vue';
import ToolbarDropdown from './ToolbarDropdown.vue';
import FontFamilyCombobox from './FontFamilyCombobox.vue';
import FontSizeCombobox from './FontSizeCombobox.vue';
import ToolbarTooltip from './ToolbarTooltip.vue';
import { refocusEditorSurface } from './toolbar-focus-helpers.js';
import {
  ensureToolbarTabStop,
  getToolbarControl,
  getToolbarNavigationRoot,
  moveToolbarFocus,
  setToolbarTabStop,
} from './toolbar-roving-focus.js';
import { DEFAULT_UI_FONT_FAMILY } from '../../../core/theme/default-ui-font-family.js';
import { useHighContrastMode } from '../../../composables/use-high-contrast-mode';
import { useSuperDocI18n } from '../../../composables/use-superdoc-i18n.js';
import type { BuiltInToolbar, ToolbarItem, ToolbarItemOption as DropdownOption } from '../built-in-toolbar.js';
import type { ComboBoxCommand, ComboBoxItem, ComboBoxTabOut } from './ToolbarComboBox.vue';
import type { ToolbarFocusMove } from './toolbar-roving-focus.js';

export type ToolbarGroupItem = Pick<
  ToolbarItem,
  | 'type'
  | 'id'
  | 'name'
  | 'active'
  | 'icon'
  | 'label'
  | 'hideLabel'
  | 'iconColor'
  | 'hasCaret'
  | 'splitButton'
  | 'disabled'
  | 'expand'
  | 'inlineTextInputVisible'
  | 'hasInlineTextInput'
  | 'style'
  | 'attributes'
  | 'nestedOptions'
  | 'isNarrow'
  | 'isWide'
  | 'tooltip'
  | 'argument'
  | 'command'
  | 'splitButtonCommand'
  | 'restoreEditorFocus'
  | 'dropdownStyles'
  | 'dropdownValueKey'
  | 'selectedValue'
>;

export interface ToolbarGroupCommand {
  item: ToolbarGroupItem | ComboBoxItem;
  argument?: unknown;
  option?: DropdownOption | ComboBoxCommand['option'];
}

type ToolbarHost = Pick<
  BuiltInToolbar,
  'ui' | 'superdoc' | 'toolbarItems' | 'overflowItems' | 'pendingSelectionCapture'
>;

type ButtonGroupProxy = ComponentPublicInstance & { $toolbar?: ToolbarHost };

const emit = defineEmits<{
  command: [payload: ToolbarGroupCommand];
  'item-clicked': [];
  'dropdown-update-show': [open: boolean];
  'leave-menu': [];
}>();
const proxy: ButtonGroupProxy | null | undefined = getCurrentInstance()?.proxy;

const buttonGroupRef = ref<HTMLDivElement | null>(null);
const props = defineProps({
  toolbarItems: {
    type: Array as PropType<ToolbarGroupItem[]>,
    required: true,
  },
  overflowItems: {
    type: Array as PropType<ToolbarGroupItem[]>,
    default: () => [],
  },
  uiFontFamily: {
    type: String,
    default: DEFAULT_UI_FONT_FAMILY,
  },
  position: {
    type: String,
    default: 'left',
  },
  fromOverflow: {
    type: Boolean,
    default: false,
  },
  overflowToolbar: {
    type: Boolean,
    default: false,
  },
  compactSideGroups: {
    type: Boolean,
    default: false,
  },
});

const currentItem = ref<ToolbarGroupItem | null>(null);
const { isHighContrastMode } = useHighContrastMode();
const { t } = useSuperDocI18n();
const isMobile = window.matchMedia('(max-width: 768px)').matches;

const getPositionStyle = computed(() => {
  if (props.position === 'left') {
    return {
      minWidth: props.compactSideGroups ? 'auto' : '120px',
      justifyContent: 'flex-start',
    };
  }

  if (props.position === 'right') {
    return {
      minWidth: props.compactSideGroups ? 'auto' : '120px',
      justifyContent: 'flex-end',
    };
  }

  return {
    flexGrow: isMobile ? 0 : 1,
    justifyContent: 'center',
  };
});

type TypedItem = Pick<ToolbarGroupItem, 'type'>;
type FontComboBoxItem = ToolbarGroupItem & ComboBoxItem;

const isButton = (item: TypedItem) => item.type === 'button';
const isDropdown = (item: TypedItem) => item.type === 'dropdown';
const isFontFamily = (item: ToolbarGroupItem): item is FontComboBoxItem =>
  item.type === 'dropdown' && item.name?.value === 'fontFamily';
const isFontSize = (item: ToolbarGroupItem): item is FontComboBoxItem =>
  item.type === 'dropdown' && item.name?.value === 'fontSize';
const isSeparator = (item: TypedItem) => item.type === 'separator';
const isOverflow = (item: TypedItem) => item.type === 'overflow';
const hasNestedOptions = (item: ToolbarGroupItem) => Boolean(item.nestedOptions?.value?.length);

const getExpanded = (item: { expand: MaybeRef<boolean> } | null) => {
  if (!item) return false;
  const expand = item.expand;
  if (typeof expand === 'object' && expand !== null && 'value' in expand) {
    return Boolean(expand.value);
  }
  return Boolean(expand);
};

const setExpanded = (item: { expand: Ref<boolean> }, open: boolean) => {
  item.expand.value = open;
};

const handleToolbarButtonClick = (item: ToolbarGroupItem) => {
  if (item.disabled.value) return;

  if (isOverflow(item)) {
    const willOpen = !getExpanded(item);
    if (willOpen) {
      closeDropdowns();
    }
    setExpanded(item, willOpen);
    currentItem.value = willOpen ? item : null;
    emit('item-clicked');
    return;
  }

  if (isDropdown(item)) {
    return;
  }

  if (currentItem.value && isDropdown(currentItem.value) && getExpanded(currentItem.value)) {
    closeDropdowns();
  }

  emit('item-clicked');
  const argument = item.argument.value;
  emit('command', argument === undefined ? { item } : { item, argument });
};

const handleToolbarButtonTextSubmit = (item: ToolbarGroupItem, argument: string) => {
  if (item.disabled.value) return;
  currentItem.value = null;
  emit('command', { item, argument });
};

const handleSplitButtonMainClick = (item: ToolbarGroupItem) => {
  if (item.disabled.value) return;

  closeDropdowns();

  const splitCommand = item.splitButtonCommand;
  const dropdownCommand = item.command;
  const targetCommand = splitCommand || dropdownCommand;
  if (!targetCommand) return;

  const commandItem = { ...item, command: targetCommand };
  emit('item-clicked');
  emit('command', { item: commandItem });
};

const closeDropdowns = () => {
  const toolbarItems = proxy?.$toolbar?.toolbarItems || [];
  const overflowItems = proxy?.$toolbar?.overflowItems || [];
  const allItems = [...toolbarItems, ...overflowItems];

  const itemsToClose = allItems.length ? allItems : props.toolbarItems;
  itemsToClose.forEach((toolbarItem) => {
    const shouldCloseOverflow = isOverflow(toolbarItem) && !props.fromOverflow;
    if (isDropdown(toolbarItem) || shouldCloseOverflow) {
      setExpanded(toolbarItem, false);
    }
  });
  currentItem.value = null;
};

const handleSelect = (item: ToolbarGroupItem, option: DropdownOption) => {
  closeDropdowns();
  const value = item.dropdownValueKey.value ? option[item.dropdownValueKey.value] : option.label;
  emit('command', { item, argument: value, option });
  item.selectedValue.value = option.key;
  if (item.restoreEditorFocus) refocusEditorSurface(proxy?.$toolbar);
};

const handleComboboxCommand = (payload: ComboBoxCommand) => {
  emit('command', payload);
};

const handleComboboxItemClicked = () => {
  closeDropdowns();
  emit('item-clicked');
};

const focusEditorElement = () => {
  const editor = document.querySelector('[data-editor-host="v2"][role="textbox"], .ProseMirror');
  if (!(editor instanceof HTMLElement)) return false;
  editor.focus({ preventScroll: true });
  return true;
};

const focusEditorSurface = () => {
  const capture = proxy?.$toolbar?.pendingSelectionCapture;
  const restoreSelection = () => {
    if (capture && typeof proxy?.$toolbar?.ui?.selection?.restore === 'function') {
      proxy.$toolbar.ui.selection.restore(capture);
    }
  };
  if (typeof proxy?.$toolbar?.superdoc?.focus === 'function') {
    proxy.$toolbar.superdoc.focus({ preventScroll: true });
    restoreSelection();
    return;
  }
  if (focusEditorElement()) restoreSelection();
};

const focusAdjacentToolbarControl = (event: ComboBoxTabOut, direction: 1 | -1) => {
  const target = event?.target;
  if (!(target instanceof Element)) return false;
  return moveToolbarFocus(target, direction > 0 ? 'next' : 'previous');
};

const handOffFontChainToEditor = () => {
  if (props.fromOverflow) emit('leave-menu');
  focusEditorSurface();
};

const handleComboboxTabOut = (event: ComboBoxTabOut) => {
  closeDropdowns();
  const direction = event?.shiftKey ? -1 : 1;
  if (!focusAdjacentToolbarControl(event, direction)) {
    handOffFontChainToEditor();
  }
};

const handleFontSizeTabOut = (event: ComboBoxTabOut) => {
  closeDropdowns();
  if (event?.shiftKey) {
    if (!focusAdjacentToolbarControl(event, -1)) handOffFontChainToEditor();
    return;
  }
  handOffFontChainToEditor();
};

const handleEditorHandoff = () => {
  focusEditorSurface();
};

const isSelectedOption = (option: DropdownOption, item: ToolbarGroupItem) =>
  option?.type !== 'render' && item.selectedValue.value === option.key;

const dropdownOptions = (item: ToolbarGroupItem) => {
  if (!item.nestedOptions?.value?.length) return [];
  return item.nestedOptions.value.map((option) => {
    const isSelected = isSelectedOption(option, item);
    return {
      ...option,
      props: {
        ...option.props,
        class: isSelected ? 'sd-selected' : '',
      },
    };
  });
};

const rendersOwnMenu = (option: DropdownOption) => option?.type === 'render' && option.rendersMenu === true;

const popupRole = (item: ToolbarGroupItem) => (item.name.value === 'table' ? 'dialog' : 'menu');
const dropdownAttributes = (item: ToolbarGroupItem) =>
  item.nestedOptions.value.every(rendersOwnMenu)
    ? {}
    : { role: popupRole(item), 'aria-label': item.attributes.value.ariaLabel };

const getDropdownAttributes = (option: DropdownOption, item: ToolbarGroupItem) => {
  if (rendersOwnMenu(option) || popupRole(item) === 'dialog') return {};
  const ariaLabel = option.label
    ? `${item.attributes.value.ariaLabel} - ${option.label}`
    : item.attributes.value.ariaLabel;
  if (option?.type === 'render') return { role: 'menuitem', 'aria-label': ariaLabel };
  return {
    role: 'menuitemradio',
    'aria-checked': isSelectedOption(option, item) ? 'true' : 'false',
    'aria-label': ariaLabel,
  };
};

const activateToolbarItem = (item: ToolbarGroupItem) => {
  if (item.disabled.value) return;

  if (isDropdown(item)) {
    handleDropdownUpdateShowForItem(!getExpanded(item), item);
    return;
  }

  handleToolbarButtonClick(item);
};

const FOCUS_MOVES: Record<string, ToolbarFocusMove> = {
  ArrowRight: 'next',
  ArrowLeft: 'previous',
  Home: 'first',
  End: 'last',
};
const OVERFLOW_FOCUS_MOVES: Record<string, ToolbarFocusMove> = {
  ...FOCUS_MOVES,
  ArrowDown: 'next',
  ArrowUp: 'previous',
};

const SPLIT_CARET_SELECTOR = '.sd-toolbar-button__caret';

const isCaretAtTextEdge = (field: HTMLInputElement | HTMLTextAreaElement, move: ToolbarFocusMove) => {
  if (field.getAttribute('aria-expanded') === 'true') return false;
  const { selectionStart, selectionEnd, value } = field;
  if (selectionStart !== selectionEnd) return false;
  if (move === 'next') return selectionEnd === value.length;
  if (move === 'previous') return selectionStart === 0;
  return false;
};

const isTypingToolbarItem = (item: ToolbarGroupItem) =>
  item.name.value === 'fontSize' || item.name.value === 'fontFamily';
const hasModifier = (e: KeyboardEvent) => e.altKey || e.ctrlKey || e.metaKey || e.shiftKey;

const moveOverflowFocusPastClosedFontField = (e: KeyboardEvent, item: ToolbarGroupItem) => {
  if (!props.fromOverflow || !isTypingToolbarItem(item) || hasModifier(e)) return;
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
  const target = e.target;
  if (!(target instanceof HTMLInputElement) || target.getAttribute('aria-expanded') === 'true') return;
  e.preventDefault();
  e.stopPropagation();
  closeDropdowns();
  moveToolbarFocus(target, e.key === 'ArrowDown' ? 'next' : 'previous');
};

const handleKeyDown = (e: KeyboardEvent, item: ToolbarGroupItem) => {
  const target = e.target;
  if (!(target instanceof Element)) return;
  const focusMove = (props.fromOverflow ? OVERFLOW_FOCUS_MOVES : FOCUS_MOVES)[e.key];
  const isTypingField = target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement;
  if (isTypingField && isTypingToolbarItem(item)) {
    if (hasModifier(e) || !focusMove || !isCaretAtTextEdge(target, focusMove)) return;
  }

  if (e.key === 'Tab') {
    if (!props.fromOverflow) return;
    const root = getToolbarNavigationRoot(target);
    if (root) setToolbarTabStop(root, null);
    emit('leave-menu');
    return;
  }

  if (focusMove) {
    e.preventDefault();
    closeDropdowns();
    moveToolbarFocus(target, focusMove);
    return;
  }

  switch (e.key) {
    case 'Enter':
    case ' ':
    case 'Spacebar':
      e.preventDefault();
      activateToolbarItem(item);
      break;
    case 'ArrowDown':
      if (!isDropdown(item) || !target.matches(SPLIT_CARET_SELECTOR)) break;
      e.preventDefault();
      if (!getExpanded(item)) activateToolbarItem(item);
      break;
    case 'Escape':
      e.preventDefault();
      closeDropdowns();
      break;
    default:
      break;
  }
};

const handleFocusIn = (event: FocusEvent) => {
  const target = event.target;
  if (!(target instanceof Element)) return;
  const control = getToolbarControl(target);
  const root = control && getToolbarNavigationRoot(control);
  if (root) setToolbarTabStop(root, control);
};

const keepOneTabStop = () => {
  const group = buttonGroupRef.value;
  const root = group && getToolbarNavigationRoot(group);
  if (root) ensureToolbarTabStop(root);
};

onMounted(keepOneTabStop);
watch(() => props.toolbarItems.map((item) => [item.id.value, item.disabled.value]), keepOneTabStop, {
  flush: 'post',
});

const handleDropdownUpdateShowForItem = (open: boolean, item: ToolbarGroupItem) => {
  emit('item-clicked');

  if (!open) {
    closeDropdowns();
    emit('dropdown-update-show', false);
    return;
  }

  closeDropdowns();
  currentItem.value = item;
  setExpanded(item, true);

  emit('dropdown-update-show', true);
};

const handleDocumentPointerDown = (event: PointerEvent) => {
  if (!currentItem.value) return;

  const target = event.target;
  if (!(target instanceof Element)) return;

  if (target.closest('[data-sd-part="dropdown-menu"]')) return;
  if (buttonGroupRef.value?.contains(target)) return;

  closeDropdowns();
};

const isCurrentItemExpanded = () => {
  return getExpanded(currentItem.value);
};

watch(
  isCurrentItemExpanded,
  (isOpen) => {
    if (isOpen) {
      document.addEventListener('pointerdown', handleDocumentPointerDown, true);
    } else {
      document.removeEventListener('pointerdown', handleDocumentPointerDown, true);
    }
  },
  { immediate: true },
);

onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', handleDocumentPointerDown, true);
});
</script>

<template>
  <div :style="getPositionStyle" class="button-group sd-button-group" @focusin="handleFocusIn" ref="buttonGroupRef">
    <div
      v-for="item in toolbarItems"
      :key="item.id.value"
      :class="{
        narrow: item.isNarrow.value,
        wide: item.isWide.value,
        'sd-disabled': item.disabled.value,
      }"
      @keydown.capture="(e) => moveOverflowFocusPastClosedFontField(e, item)"
      @keydown="(e) => handleKeyDown(e, item)"
      class="sd-toolbar-item-ctn"
      :data-item-id="item.id.value"
    >
      <ToolbarSeparator v-if="isSeparator(item)" style="width: 20px" />

      <ToolbarTooltip
        v-if="isFontFamily(item) && hasNestedOptions(item)"
        trigger="hover"
        :disabled="!item.tooltip?.value || getExpanded(item)"
        :content-style="{ fontFamily: props.uiFontFamily }"
      >
        <template #trigger>
          <FontFamilyCombobox
            :item="item"
            :ui-font-family="props.uiFontFamily"
            class="sd-toolbar-button sd-editor-toolbar-dropdown"
            @command="handleComboboxCommand"
            @item-clicked="handleComboboxItemClicked"
            @tab-out="handleComboboxTabOut($event)"
            @editor-handoff="handleEditorHandoff"
          />
        </template>
        <div>
          {{ item.tooltip }}
          <span v-if="item.disabled.value">{{ t('toolbar.disabledSuffix') }}</span>
        </div>
      </ToolbarTooltip>

      <ToolbarTooltip
        v-else-if="isFontSize(item) && hasNestedOptions(item)"
        trigger="hover"
        :disabled="!item.tooltip?.value || getExpanded(item)"
        :content-style="{ fontFamily: props.uiFontFamily }"
      >
        <template #trigger>
          <FontSizeCombobox
            :item="item"
            :ui-font-family="props.uiFontFamily"
            class="sd-toolbar-button sd-editor-toolbar-dropdown"
            @command="handleComboboxCommand"
            @item-clicked="handleComboboxItemClicked"
            @tab-out="handleFontSizeTabOut($event)"
            @editor-handoff="handleEditorHandoff"
          />
        </template>
        <div>
          {{ item.tooltip }}
          <span v-if="item.disabled.value">{{ t('toolbar.disabledSuffix') }}</span>
        </div>
      </ToolbarTooltip>

      <ToolbarDropdown
        v-else-if="isDropdown(item) && item.nestedOptions?.value?.length"
        :options="dropdownOptions(item)"
        :disabled="item.disabled.value"
        :show="getExpanded(item)"
        :content-style="{ fontFamily: props.uiFontFamily }"
        placement="bottom-start"
        class="sd-toolbar-button sd-editor-toolbar-dropdown"
        @select="(key, option) => handleSelect(item, option)"
        @update:show="(open) => handleDropdownUpdateShowForItem(open, item)"
        :style="item.dropdownStyles.value"
        :menu-props="
          () => ({
            ...dropdownAttributes(item),
            'data-trigger-item-id': item.id.value,
            style: { fontFamily: props.uiFontFamily },
            class: ['sd-toolbar-dropdown-menu', { 'high-contrast': isHighContrastMode }],
          })
        "
        :node-props="(option) => getDropdownAttributes(option, item)"
      >
        <template #trigger="{ toggle }">
          <ToolbarTooltip
            trigger="hover"
            :disabled="!item.tooltip?.value"
            :content-style="{ fontFamily: props.uiFontFamily }"
          >
            <template #trigger>
              <ToolbarButton
                :toolbar-item="item"
                :disabled="item.disabled.value"
                :is-overflow-item="fromOverflow && !overflowToolbar"
                :popup-role="popupRole(item)"
                :allow-enter-propagation="true"
                @click="toggle"
                @textSubmit="handleToolbarButtonTextSubmit(item, $event)"
                @mainClick="handleSplitButtonMainClick(item)"
              />
            </template>
            <div>
              {{ item.tooltip }}
              <span v-if="item.disabled.value">{{ t('toolbar.disabledSuffix') }}</span>
            </div>
          </ToolbarTooltip>
        </template>
      </ToolbarDropdown>

      <ToolbarTooltip
        trigger="hover"
        v-else-if="isButton(item)"
        class="sd-editor-toolbar-tooltip"
        :content-style="{ fontFamily: props.uiFontFamily }"
      >
        <template #trigger>
          <ToolbarButton
            :toolbar-item="item"
            :is-overflow-item="fromOverflow && !overflowToolbar"
            @textSubmit="handleToolbarButtonTextSubmit(item, $event)"
            @buttonClick="handleToolbarButtonClick(item)"
          />
        </template>
        <div v-if="item.tooltip">
          {{ item.tooltip }}
          <span v-if="item.disabled.value">{{ t('toolbar.disabledSuffix') }}</span>
        </div>
      </ToolbarTooltip>

      <OverflowMenu
        v-if="isOverflow(item) && overflowItems.length"
        :toolbar-item="item"
        :ui-font-family="props.uiFontFamily"
        @buttonClick="handleToolbarButtonClick(item)"
        :overflow-items="overflowItems"
        @close="closeDropdowns"
        @command="emit('command', $event)"
      />
    </div>
  </div>
</template>

<style lang="postcss" scoped>
.button-group {
  display: flex;
}
</style>
