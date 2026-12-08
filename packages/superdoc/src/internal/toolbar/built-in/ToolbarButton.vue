<script setup lang="ts">
import FormTextInput from '@superdoc/common/components/ui/FormTextInput.vue';
import ToolbarButtonIcon from './ToolbarButtonIcon.vue';
import { ref, computed, nextTick, watch, getCurrentInstance, unref } from 'vue';
import type { ComponentPublicInstance, MaybeRef, PropType, Ref, StyleValue } from 'vue';
import { toolbarIcons } from './toolbarIcons.js';
import { useHighContrastMode } from '../../../composables/use-high-contrast-mode';
import { useSuperDocI18n } from '../../../composables/use-superdoc-i18n.js';
import type { BuiltInToolbar } from '../built-in-toolbar.js';
import { TOOLBAR_FOCUS_STOP_ATTRIBUTE } from './toolbar-roving-focus.js';

interface ToolbarButtonItem {
  name: Ref<string>;
  active: MaybeRef<boolean>;
  icon: Ref<string | undefined>;
  label: Ref<string | undefined>;
  hideLabel: Ref<boolean | undefined>;
  iconColor: Ref<string | undefined>;
  hasCaret: Ref<boolean | undefined>;
  splitButton: Ref<boolean>;
  disabled: Ref<boolean | undefined>;
  expand: Ref<boolean>;
  inlineTextInputVisible: Ref<boolean | undefined>;
  hasInlineTextInput: Ref<boolean | undefined>;
  style: Ref<StyleValue | undefined>;
  attributes: Ref<{ className?: unknown; ariaLabel?: string; ariaBusy?: boolean }>;
  nestedOptions?: Ref<{ label?: string }[]>;
  pressable?: boolean;
}

type ToolbarHost = Pick<BuiltInToolbar, 'ui' | 'superdoc' | 'pendingSelectionCapture'>;

type ToolbarButtonProxy = ComponentPublicInstance & { $toolbar?: ToolbarHost };

const emit = defineEmits<{
  buttonClick: [];
  textSubmit: [value: string];
  mainClick: [];
}>();
const proxy: ToolbarButtonProxy | null | undefined = getCurrentInstance()?.proxy;
const { t } = useSuperDocI18n();

const props = defineProps({
  iconColor: {
    type: String as PropType<string | null>,
    default: null,
  },
  active: {
    type: Boolean,
    default: false,
  },
  isNarrow: {
    type: Boolean,
    default: false,
  },
  isWide: {
    type: Boolean,
    default: false,
  },
  toolbarItem: {
    type: Object as PropType<ToolbarButtonItem>,
    required: true,
  },
  defaultLabel: {
    type: String as PropType<string | null>,
    default: null,
  },
  isOverflowItem: {
    type: Boolean,
    default: false,
  },
  allowEnterPropagation: {
    type: Boolean,
    default: false,
  },
  hasPopup: {
    type: Boolean,
    default: false,
  },
});

const {
  name,
  active,
  icon,
  label,
  hideLabel,
  iconColor,
  hasCaret,
  splitButton,
  disabled,
  expand,
  inlineTextInputVisible,
  hasInlineTextInput,
  style,
  attributes,
  pressable,
} = props.toolbarItem;

const isSplit = computed(() => Boolean(splitButton?.value) && Boolean(hasCaret?.value));
const role = computed(() => {
  if (!props.isOverflowItem) return 'button';
  return pressable ? 'menuitemcheckbox' : 'menuitem';
});
const menuPopupAttributes = () => ({ 'aria-haspopup': 'menu' as const, 'aria-expanded': Boolean(expand?.value) });
const stateAttributes = () => ({
  'aria-pressed': pressable && !props.isOverflowItem ? Boolean(unref(active)) : undefined,
  'aria-checked': pressable && props.isOverflowItem ? Boolean(unref(active)) : undefined,
});
const controlAttributes = () => ({
  'aria-disabled': disabled?.value ? true : undefined,
  [TOOLBAR_FOCUS_STOP_ATTRIBUTE]: '',
  tabindex: -1,
});
const outerAttributes = computed(() => {
  if (isSplit.value) return {};
  return {
    role: role.value,
    'aria-label': attributes.value.ariaLabel,
    ...stateAttributes(),
    ...(props.hasPopup ? menuPopupAttributes() : {}),
    'aria-busy': attributes.value.ariaBusy || undefined,
    ...controlAttributes(),
  };
});
const splitMainAttributes = computed(() => ({
  role: props.isOverflowItem ? 'menuitemcheckbox' : 'button',
  'aria-label': attributes.value.ariaLabel,
  'aria-pressed': props.isOverflowItem ? undefined : Boolean(unref(active)),
  'aria-checked': props.isOverflowItem ? Boolean(unref(active)) : undefined,
  'aria-busy': attributes.value.ariaBusy || undefined,
  ...controlAttributes(),
}));
const splitCaretAttributes = computed(() => ({
  role: props.isOverflowItem ? 'menuitem' : 'button',
  'aria-label': t('toolbar.optionsAriaLabel', { label: attributes.value.ariaLabel ?? '' }),
  ...menuPopupAttributes(),
  ...controlAttributes(),
}));
const itemName = computed(() => name?.value ?? '');

const inlineTextInput = ref('');
const inlineInput = ref<InstanceType<typeof FormTextInput> | null>(null);
const { isHighContrastMode } = useHighContrastMode();

watch(
  () => label?.value,
  (next) => {
    if (document.activeElement === inlineInput.value?.input) return;
    inlineTextInput.value = next == null ? '' : String(next);
  },
  { immediate: true },
);

const handleClick = () => {
  if (hasInlineTextInput) {
    nextTick(() => {
      inlineInput.value?.focus();
      inlineInput.value?.select();
    });
  }
  emit('buttonClick');
};

const handleSplitMainClick = (event: Event) => {
  if (disabled?.value) return;
  event?.stopPropagation();
  emit('mainClick');
};

const handleOuterClick = () => {
  if (isSplit.value) return;
  handleClick();
};

const onEnterKeydown = (event: KeyboardEvent) => {
  if (isSplit.value) return;
  event.preventDefault();
  if (!props.allowEnterPropagation) event.stopPropagation();
  handleClick();
};

const onSplitMainKeydown = (event: KeyboardEvent) => {
  if (event.key !== 'Enter' && event.key !== ' ' && event.key !== 'Spacebar') return;
  event.preventDefault();
  handleSplitMainClick(event);
};

const resolveFontFamilyInput = (rawValue: string) => {
  const options = props.toolbarItem?.nestedOptions?.value ?? [];
  const normalized = rawValue.trim();
  if (!normalized) return '';
  const exact = options.find(
    (option) => typeof option?.label === 'string' && option.label.toLowerCase() === normalized.toLowerCase(),
  );
  if (exact?.label) return exact.label;
  const prefix = options.find(
    (option) => typeof option?.label === 'string' && option.label.toLowerCase().startsWith(normalized.toLowerCase()),
  );
  return prefix?.label ?? normalized;
};

const handleInputSubmit = () => {
  const value = String(inlineTextInput.value ?? '').trim();
  let cleanValue = value;
  if (itemName.value === 'fontSize') {
    const parsed = Number.parseFloat(value);
    cleanValue = value.match(/^\d+(\.5)?$/) ? value : Number.isFinite(parsed) ? Math.floor(parsed).toString() : '';
  } else if (itemName.value === 'fontFamily') {
    cleanValue = resolveFontFamilyInput(value);
  }
  if (!cleanValue) return false;
  emit('textSubmit', cleanValue);
  inlineTextInput.value = cleanValue;
  return true;
};

const selectInlineInputContents = (event: Event) => {
  const input = event?.currentTarget;
  if (!(input instanceof HTMLInputElement)) return;
  input.focus({ preventScroll: true });
  input.select();
};

const focusInlineInput = (name: string) => {
  requestAnimationFrame(() => {
    const input = document.getElementById(`inlineTextInput-${name}`);
    if (!(input instanceof HTMLInputElement)) return;
    input.focus({ preventScroll: true });
    input.select();
  });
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
  if (focusEditorElement()) {
    restoreSelection();
    return;
  }
  if (typeof proxy?.$toolbar?.superdoc?.focus === 'function') {
    proxy.$toolbar.superdoc.focus();
    restoreSelection();
  }
};

const handleInlineInputEnter = () => {
  const applied = handleInputSubmit();
  if (!applied) return;
  focusEditorSurface();
};

const handleInlineInputTab = (event: KeyboardEvent) => {
  handleInputSubmit();

  if (event.shiftKey) {
    if (itemName.value === 'fontSize') {
      event.preventDefault();
      nextTick(() => focusInlineInput('fontFamily'));
    }
    return;
  }

  event.preventDefault();

  if (itemName.value === 'fontFamily') {
    nextTick(() => focusInlineInput('fontSize'));
    return;
  }

  if (itemName.value === 'fontSize') {
    nextTick(focusEditorSurface);
  }
};

const caretIcon = computed(() => {
  return expand?.value ? toolbarIcons.dropdownCaretUp : toolbarIcons.dropdownCaretDown;
});
</script>

<template>
  <div
    :class="['sd-toolbar-item', attributes.className]"
    :style="style"
    data-sd-part="toolbar-item"
    v-bind="outerAttributes"
    @click="handleOuterClick"
    @keydown.enter="onEnterKeydown($event)"
  >
    <div
      class="sd-toolbar-button"
      :class="{
        'sd-active': active,
        'sd-disabled': disabled,
        narrow: isNarrow,
        wide: isWide,
        split: isSplit,
        'has-inline-text-input': hasInlineTextInput,
        'high-contrast': isHighContrastMode,
      }"
      :data-item="`btn-${name || ''}`"
    >
      <div
        v-if="isSplit"
        class="sd-toolbar-button__main"
        :data-item="`btn-${name || ''}-main`"
        v-bind="splitMainAttributes"
        @click="handleSplitMainClick($event)"
        @keydown="onSplitMainKeydown($event)"
      >
        <span
          v-if="attributes.ariaBusy && isSplit"
          role="status"
          :aria-label="t('toolbar.applyingListAriaLabel')"
          style="font-weight: 700"
          >…</span
        >
        <ToolbarButtonIcon v-if="icon" :color="iconColor" class="sd-toolbar-icon" :icon="icon" :name="name">
        </ToolbarButtonIcon>
        <div class="sd-button-label" v-if="label && !hideLabel && !inlineTextInputVisible">
          {{ label }}
        </div>
      </div>
      <div
        v-if="isSplit"
        class="sd-toolbar-button__caret"
        :data-item="`btn-${name || ''}-caret`"
        v-bind="splitCaretAttributes"
      >
        <div class="sd-dropdown-caret" v-html="caretIcon" :style="{ opacity: disabled ? 0.6 : 1 }"></div>
      </div>

      <template v-else>
        <span
          v-if="attributes.ariaBusy"
          role="status"
          :aria-label="t('toolbar.applyingListAriaLabel')"
          style="font-weight: 700"
          >…</span
        >
        <ToolbarButtonIcon v-if="icon" :color="iconColor" class="sd-toolbar-icon" :icon="icon" :name="name">
        </ToolbarButtonIcon>

        <div
          class="sd-button-label"
          :class="{ 'sd-visually-hidden': inlineTextInputVisible && itemName === 'fontFamily' }"
          v-if="label && !hideLabel && (!inlineTextInputVisible || itemName === 'fontFamily')"
        >
          {{ label }}
        </div>

        <span v-if="inlineTextInputVisible">
          <FormTextInput
            v-if="name === 'fontSize'"
            v-model="inlineTextInput"
            variant="bare"
            @keydown.enter.stop.prevent="handleInlineInputEnter"
            @keydown.tab="handleInlineInputTab($event)"
            @click.stop="selectInlineInputContents($event)"
            @focus="selectInlineInputContents($event)"
            class="button-text-input button-text-input--font-size"
            :class="{ 'high-contrast': isHighContrastMode }"
            :id="'inlineTextInput-' + name"
            :aria-label="attributes.ariaLabel"
            autocomplete="off"
            ref="inlineInput"
          />
          <FormTextInput
            v-else
            v-model="inlineTextInput"
            variant="bare"
            :placeholder="label"
            @keydown.enter.stop.prevent="handleInlineInputEnter"
            @keydown.tab="handleInlineInputTab($event)"
            @click.stop="selectInlineInputContents($event)"
            @focus="selectInlineInputContents($event)"
            class="button-text-input"
            :class="{
              'button-text-input--font-family': itemName === 'fontFamily',
              'high-contrast': isHighContrastMode,
            }"
            :id="'inlineTextInput-' + name"
            :data-item="itemName === 'fontFamily' ? `btn-${name}-input` : undefined"
            :aria-label="attributes.ariaLabel"
            autocomplete="off"
            ref="inlineInput"
          />
        </span>

        <div
          v-if="hasCaret"
          class="sd-dropdown-caret"
          :data-item="`btn-${name || ''}-toggle`"
          v-html="caretIcon"
          :style="{ opacity: disabled ? 0.6 : 1 }"
        ></div>
      </template>
    </div>
  </div>
</template>

<style scoped>
.sd-toolbar-item {
  position: relative;
  z-index: 1;
  min-width: 30px;
  margin: 0 calc(var(--sd-ui-toolbar-item-gap, 2px) / 2);
}

.sd-visually-hidden {
  position: absolute;
  height: 1px;
  width: 1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}

.sd-toolbar-button {
  padding: var(--sd-ui-toolbar-item-padding, 5px);
  height: var(--sd-ui-toolbar-height, 32px);
  max-height: var(--sd-ui-toolbar-height, 32px);
  border-radius: var(--sd-ui-radius, 6px);
  overflow-y: visible;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  color: var(--sd-ui-toolbar-button-text, #47484a);
  transition: all 0.2s ease-out;
  user-select: none;
  position: relative;
  box-sizing: border-box;
}

.sd-toolbar-button:hover {
  background-color: var(--sd-ui-toolbar-button-hover-bg, var(--sd-ui-hover-bg, #dbdbdb));

  .sd-toolbar-icon {
    &.high-contrast {
      color: var(--sd-ui-toolbar-high-contrast-active-text, #fff);
    }
  }

  &.high-contrast {
    background-color: var(--sd-ui-toolbar-high-contrast-active-bg, #000);
    color: var(--sd-ui-toolbar-high-contrast-active-text, #fff);
  }
}

.sd-toolbar-button:active {
  background-color: var(--sd-ui-toolbar-button-active-bg, var(--sd-ui-active-bg, #c8d0d8));
}

.sd-button-label {
  overflow: hidden;
  width: 100%;
  text-align: center;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-weight: 400;
  font-size: var(--sd-ui-font-size-500, 15px);
  margin: 5px;
}

.sd-toolbar-icon + .sd-dropdown-caret {
  margin-left: 4px;
}

.sd-toolbar-button.split {
  padding: 0;
  gap: 0;
}

.sd-toolbar-button.split .sd-toolbar-button__main,
.sd-toolbar-button.split .sd-toolbar-button__caret {
  display: flex;
  align-items: center;
  justify-content: center;
  height: 100%;
  box-sizing: border-box;
  position: relative;
  z-index: 1;
}

.sd-toolbar-button.split .sd-toolbar-button__main {
  min-width: 24px;
  padding: 0 3px 0 var(--sd-ui-toolbar-item-padding, 5px);
  border-top-left-radius: var(--sd-ui-radius, 6px);
  border-bottom-left-radius: var(--sd-ui-radius, 6px);
}

.sd-toolbar-button.split .sd-toolbar-button__caret {
  min-width: 24px;
  padding: 0 4px 0 2px;
  border-top-right-radius: var(--sd-ui-radius, 6px);
  border-bottom-right-radius: var(--sd-ui-radius, 6px);
}

/* Unified hover: hovering anywhere on the split button highlights the whole
   button so it reads as a single grouped item, with a slightly darker tint
   on the half the cursor is actually over. */
.sd-toolbar-button.split:hover {
  background-color: var(--sd-ui-toolbar-button-hover-bg, var(--sd-ui-hover-bg, #dbdbdb));
}

.sd-toolbar-button.split .sd-toolbar-button__main:hover,
.sd-toolbar-button.split .sd-toolbar-button__caret:hover {
  background-color: var(--sd-ui-toolbar-button-active-bg, var(--sd-ui-active-bg, #c8d0d8));
}

.sd-toolbar-button.split.high-contrast:not(.sd-active, .sd-disabled):hover {
  background-color: transparent;
  color: var(--sd-ui-toolbar-button-text, #47484a);
  box-shadow: inset 0 0 0 1px var(--sd-ui-toolbar-high-contrast-border, #000);
}

.sd-toolbar-button.split.high-contrast:not(.sd-active, .sd-disabled) > :hover {
  background-color: var(--sd-ui-toolbar-high-contrast-active-bg, #000);
  color: var(--sd-ui-toolbar-high-contrast-active-text, #fff);
}

/* Subtle divider only appears on hover, hinting at the two affordances
   without making them look like separate buttons at rest. */
.sd-toolbar-button.split .sd-toolbar-button__caret::before {
  content: '';
  position: absolute;
  left: 0;
  top: 6px;
  bottom: 6px;
  width: 1px;
  background-color: transparent;
  transition: background-color 0.15s ease-out;
}

.sd-toolbar-button.split:hover .sd-toolbar-button__caret::before {
  background-color: var(--sd-ui-border, rgba(71, 72, 74, 0.2));
}

.sd-active,
.sd-active:not(.sd-disabled):hover {
  background-color: var(--sd-ui-toolbar-button-pressed-bg, #949494);
  color: var(--sd-ui-toolbar-button-pressed-text, #000);
}

.sd-toolbar-button.sd-active.split > :hover {
  background-color: transparent;
}

.sd-toolbar-item:focus-visible {
  outline: none;
  z-index: 3;
}

.sd-toolbar-item:has(:focus-visible) {
  z-index: 3;
}

.sd-toolbar-item:focus-visible > .sd-toolbar-button,
.sd-toolbar-button__main:focus-visible,
.sd-toolbar-button__caret:focus-visible {
  outline: 2px solid var(--sd-ui-focus-ring, var(--sd-ui-action, #1355ff));
  outline-offset: 0;
}

.sd-toolbar-button.split.sd-disabled,
.sd-toolbar-button.split.sd-disabled:hover {
  background-color: initial;
}

.sd-toolbar-button.split.sd-disabled .sd-toolbar-button__main,
.sd-toolbar-button.split.sd-disabled .sd-toolbar-button__caret {
  cursor: default;
}

.sd-toolbar-button.split.sd-disabled .sd-toolbar-button__main:hover,
.sd-toolbar-button.split.sd-disabled .sd-toolbar-button__caret:hover {
  background-color: initial;
}

.sd-toolbar-button.split.sd-disabled .sd-toolbar-button__caret::before {
  background-color: transparent;
}

.has-inline-text-input:hover {
  cursor: text;
}

.sd-disabled {
  cursor: default;
}

.sd-disabled:hover {
  cursor: default;
  background-color: initial;
}

.sd-disabled .sd-toolbar-icon,
.sd-disabled .sd-button-label {
  opacity: 0.35;
}

.button-text-input {
  color: var(--sd-ui-toolbar-button-text, #47484a);
  border-radius: var(--sd-ui-toolbar-control-radius, 4px);
  text-align: center;
  width: 30px;
  font-size: var(--sd-ui-font-size-400, 14px);
  margin-right: 5px;
  font-weight: 400;
  background-color: transparent;
  padding: 2px 0;
  outline: none;
  border: 1px solid var(--sd-ui-border, #dbdbdb);
  box-sizing: border-box;

  &.high-contrast {
    background-color: var(--sd-ui-toolbar-high-contrast-bg, #fff);
  }
}

.button-text-input:focus-visible {
  outline: 2px solid var(--sd-ui-focus-ring, var(--sd-ui-action, #1355ff));
  outline-offset: -1px;
}

.button-text-input--font-size {
  width: 36px;
}

.button-text-input--font-family {
  width: 88px;
}

.button-text-input::placeholder {
  color: var(--sd-ui-toolbar-button-text, #47484a);
}

.sd-dropdown-caret {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  width: 10px;
  height: 10px;
}

.sd-toolbar-item--doc-mode-compact .sd-button-label {
  display: none;
}

.sd-toolbar-item--doc-mode-compact .sd-toolbar-icon {
  margin-right: 5px;
}

.sd-toolbar-item--linked-styles-compact {
  width: auto !important;
}

.sd-toolbar-item--linked-styles-compact .sd-button-label {
  display: none;
}
</style>
