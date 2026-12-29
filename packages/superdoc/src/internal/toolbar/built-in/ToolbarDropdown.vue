<script setup lang="ts">
import {
  computed,
  defineComponent,
  h,
  inject,
  nextTick,
  onBeforeUnmount,
  onMounted,
  provide,
  readonly,
  ref,
  useSlots,
  watch,
} from 'vue';
import {
  toolbarControlMarker,
  TOOLBAR_DROPDOWN_FOCUS_TRIGGER,
  TOOLBAR_DROPDOWN_OPENED_BY_KEYBOARD,
} from './toolbar-focus-helpers.js';
import { focusToolbarTabStop, getToolbarNavigationRoot } from './toolbar-roving-focus.js';
import type { CSSProperties, PropType } from 'vue';
import { uuidv4 } from '../../../helpers/uuid.js';
import type { ToolbarItemOption as DropdownOption } from '../built-in-toolbar.js';
import { useUiLang } from '../../../composables/use-ui-lang.js';
import { usePortalTarget } from '../../../core/theme/theme-scope.js';

interface DropdownMenuProps {
  class?: unknown;
  style?: CSSProperties;
  [attribute: string]: unknown;
}

type MaybeOption = DropdownOption | null | undefined;
type MenuPropsFactory = () => DropdownMenuProps | null | undefined;
type NodePropsFactory = (option: DropdownOption) => Record<string, unknown> | null | undefined;

const uiLang = useUiLang();

const props = defineProps({
  options: {
    type: Array as PropType<DropdownOption[]>,
    default: () => [],
  },
  show: {
    type: Boolean,
    required: true,
  },
  placement: {
    type: String,
    default: 'bottom-start',
  },
  disabled: {
    type: Boolean,
    default: false,
  },
  contentStyle: {
    type: Object as PropType<CSSProperties>,
    default: () => ({}),
  },
  menuProps: {
    type: Function as PropType<MenuPropsFactory>,
    default: null,
  },
  nodeProps: {
    type: Function as PropType<NodePropsFactory>,
    default: null,
  },
  closeOnEscape: {
    type: Boolean,
    default: true,
  },
  hasOpenChild: {
    type: Boolean,
    default: false,
  },
});

const emit = defineEmits<{
  'update:show': [value: boolean];
  select: [key: DropdownOption['key'], option: DropdownOption];
}>();
const slots = useSlots();
const toolbarOwnerId = inject<string | null>('sdToolbarOwnerId', null);
const descriptionIdPrefix = `sd-toolbar-option-description-${uuidv4()}`;

const triggerRef = ref<HTMLDivElement | null>(null);
const menuRef = ref<HTMLDivElement | null>(null);
const menuPosition = ref({ top: '0px', left: '0px', maxHeight: 'none' });
const optionRefs = ref<HTMLElement[]>([]);
const keyboardIndex = ref(-1);

const isOpen = computed(() => Boolean(props.show));
const fullscreenRoot = ref(document.fullscreenElement);
const portalTarget = usePortalTarget();
const teleportTarget = computed(() => {
  const fullscreen = isOpen.value ? fullscreenRoot.value : null;
  const portal = portalTarget.value;
  return fullscreen && !(portal instanceof HTMLElement && fullscreen.contains(portal)) ? fullscreen : portal;
});
const hasRenderOptions = computed(() => props.options.some((option) => option?.type === 'render'));
const hasCustomMenu = computed(() => Boolean(slots.menu));

const computedMenuProps = computed((): DropdownMenuProps => {
  if (typeof props.menuProps !== 'function') return {};
  return props.menuProps() || {};
});

const computedMenuAttrs = computed(() => {
  const { class: _class, style: _style, ...rest } = computedMenuProps.value;
  if (rest.role === 'menu' && !hasCustomMenu.value && !props.options.length) {
    delete rest['aria-activedescendant'];
    return { ...rest, role: 'group' };
  }
  return rest;
});

const mergedMenuClass = computed(() => {
  const fromProps = computedMenuProps.value.class;
  const onlyRenderOptions =
    hasCustomMenu.value ||
    (props.options.length > 0 && props.options.every((option) => option && option.type === 'render'));
  return [
    'toolbar-dropdown-menu',
    fromProps,
    {
      'toolbar-dropdown-menu--render-only': onlyRenderOptions,
      'toolbar-dropdown-menu--described': props.options.some(
        (option) => option?.description && option.type !== 'render',
      ),
    },
  ];
});

const mergedMenuStyle = computed(() => {
  const fromProps = computedMenuProps.value.style || {};
  return { ...props.contentStyle, ...fromProps };
});

const menuStyle = computed((): CSSProperties => {
  return {
    ...mergedMenuStyle.value,
    position: 'fixed',
    top: menuPosition.value.top,
    left: menuPosition.value.left,
    maxHeight: menuPosition.value.maxHeight,
    zIndex: 2000,
  };
});

const setOpen = (value: boolean) => {
  emit('update:show', value);
};

const close = () => {
  if (!isOpen.value) return;
  setOpen(false);
};

const updateMenuPosition = () => {
  if (!triggerRef.value) return;
  const rect = triggerRef.value.getBoundingClientRect();
  const menuEl = menuRef.value;
  const menuWidth = menuEl?.offsetWidth ?? 0;
  const menuHeight = menuEl?.scrollHeight ?? menuEl?.offsetHeight ?? 0;
  const viewportWidth = window.innerWidth || document.documentElement.clientWidth || 0;
  const viewportHeight = window.innerHeight || document.documentElement.clientHeight || 0;
  const gutter = 8;
  const gap = 4;
  const belowTop = rect.bottom + gap;
  const aboveBottom = rect.top - gap;
  const availableBelow = Math.max(0, viewportHeight - belowTop - gutter);
  const availableAbove = Math.max(0, aboveBottom - gutter);
  const openAbove = availableBelow < menuHeight && availableAbove > availableBelow;
  const maxHeight = openAbove ? availableAbove : availableBelow;
  const menuRenderHeight = menuHeight ? Math.min(menuHeight, maxHeight) : maxHeight;
  const top = openAbove ? Math.max(gutter, aboveBottom - menuRenderHeight) : belowTop;
  let left = rect.left;

  if (props.placement === 'bottom-end') {
    left = rect.right - menuWidth;
  }

  const maxLeft = Math.max(gutter, viewportWidth - menuWidth - gutter);
  left = Math.min(Math.max(gutter, left), maxLeft);

  menuPosition.value = {
    top: `${top}px`,
    left: `${left}px`,
    maxHeight: `${maxHeight}px`,
  };
};

const handleFullscreenChange = async () => {
  fullscreenRoot.value = document.fullscreenElement;
  if (!isOpen.value) return;
  await nextTick();
  updateMenuPosition();
};

const onTriggerClick = () => {
  if (props.disabled) return;
  setOpen(!isOpen.value);
};

const getNodeProps = (option: DropdownOption) => {
  if (typeof props.nodeProps !== 'function') return {};
  return props.nodeProps(option) || {};
};

const isRenderOption = (option: MaybeOption) => option?.type === 'render';
const isOptionDisabled = (option: MaybeOption) => props.disabled || option?.disabled;
const isOptionNavigable = (option: MaybeOption) => !isOptionDisabled(option) && !isRenderOption(option);

const onOptionClick = (option: DropdownOption) => {
  if (!isOpen.value || !isOptionNavigable(option)) return;
  emit('select', option?.key, option);
  close();
};

const hasIcon = (option: MaybeOption) => typeof option?.icon === 'function' || Boolean(option?.icon);
const renderIcon = (option: MaybeOption): unknown => {
  if (typeof option?.icon === 'function') return option.icon(option);
  return option?.icon || null;
};

const classHasSelected = (value: unknown): boolean => {
  if (!value) return false;
  if (typeof value === 'string') {
    return value.split(/\s+/).includes('sd-selected');
  }
  if (Array.isArray(value)) {
    return value.some(classHasSelected);
  }
  if (typeof value === 'object') {
    return 'sd-selected' in value && Boolean(value['sd-selected']);
  }
  return false;
};

const isOptionSelected = (option: MaybeOption) => {
  return classHasSelected(option?.props?.class) || classHasSelected(option?.class);
};

const getNavigableIndexes = () => {
  return props.options.map((option, index) => (isOptionNavigable(option) ? index : -1)).filter((index) => index >= 0);
};

const getInitialKeyboardIndex = () => {
  const selectedIndex = props.options.findIndex((option) => isOptionNavigable(option) && isOptionSelected(option));
  if (selectedIndex >= 0) return selectedIndex;
  return getNavigableIndexes()[0] ?? -1;
};

const setOptionRef = (el: HTMLElement | null, index: number) => {
  if (!el) {
    delete optionRefs.value[index];
    return;
  }
  optionRefs.value[index] = el;
};

const focusKeyboardIndex = () => {
  optionRefs.value.forEach((el, index) => {
    if (!el) return;
    el.setAttribute('tabindex', index === keyboardIndex.value ? '0' : '-1');
  });

  const target = optionRefs.value[keyboardIndex.value];
  if (target && typeof target.focus === 'function') {
    target.focus();
    target.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }
};

const moveKeyboardIndex = (direction: number) => {
  const navigableIndexes = getNavigableIndexes();
  if (!navigableIndexes.length) {
    keyboardIndex.value = -1;
    return;
  }

  const currentPosition = navigableIndexes.indexOf(keyboardIndex.value);
  if (currentPosition < 0) {
    keyboardIndex.value = direction > 0 ? navigableIndexes[0] : navigableIndexes[navigableIndexes.length - 1];
    return;
  }

  const nextPosition = (currentPosition + direction + navigableIndexes.length) % navigableIndexes.length;
  keyboardIndex.value = navigableIndexes[nextPosition];
};

const RenderOption = defineComponent({
  name: 'ToolbarDropdownRenderOption',
  props: {
    option: {
      type: Object as PropType<DropdownOption>,
      required: true,
    },
  },
  setup(componentProps) {
    return () => {
      if (typeof componentProps.option.render !== 'function') return null;
      return componentProps.option.render();
    };
  },
});

const OptionIcon = defineComponent({
  name: 'ToolbarDropdownOptionIcon',
  props: {
    option: {
      type: Object as PropType<DropdownOption>,
      required: true,
    },
  },
  setup(componentProps) {
    return () => {
      const icon = renderIcon(componentProps.option);
      return typeof icon === 'string' ? h('span', { innerHTML: icon }) : icon;
    };
  },
});

const handlePointerDown = (event: PointerEvent) => {
  if (!isOpen.value) return;

  const target = event.target;
  if (!(target instanceof Element)) return;

  const insideTrigger = triggerRef.value?.contains(target);
  const insideMenu = menuRef.value?.contains(target);
  if (insideTrigger || insideMenu) return;

  if (props.hasOpenChild && target.closest('[data-sd-part="dropdown-menu"]')) return;

  close();
};

const TRIGGER_FOCUS_SELECTOR =
  'button, [href], input, select, textarea, [role="button"], [tabindex]:not([tabindex="-1"])';
const triggerFocusTargetRef = ref<Element | null | undefined>(null);
const openedByKeyboard = ref(false);
const findPopupButtonOrFirstFocusableInTrigger = (trigger: HTMLElement | null | undefined) => {
  if (!trigger) return null;
  if (trigger.matches(TRIGGER_FOCUS_SELECTOR)) return trigger;
  return trigger.querySelector('[aria-haspopup]') ?? trigger.querySelector(TRIGGER_FOCUS_SELECTOR);
};
const rememberTriggerFocusTarget = () => {
  const trigger = triggerRef.value;
  const active = trigger && activeElementFor(trigger);

  openedByKeyboard.value = Boolean(trigger && active instanceof HTMLElement && trigger.contains(active));
  if (openedByKeyboard.value) {
    triggerFocusTargetRef.value = active;
    return;
  }

  triggerFocusTargetRef.value = findPopupButtonOrFirstFocusableInTrigger(trigger);
};

const focusEnclosingTrigger = inject(TOOLBAR_DROPDOWN_FOCUS_TRIGGER, null);
const focusTrigger = (marker?: string | null) => {
  const trigger = triggerRef.value;
  if (!trigger?.isConnected) {
    focusEnclosingTrigger?.(marker);
    return;
  }
  if (props.disabled) {
    const root = getToolbarNavigationRoot(trigger);
    if (root) focusToolbarTabStop(root);
    return;
  }
  const remembered = triggerFocusTargetRef.value;
  if (remembered instanceof HTMLElement && trigger.contains(remembered)) {
    remembered.focus();
    return;
  }

  const fallback = findPopupButtonOrFirstFocusableInTrigger(trigger);

  if (fallback instanceof HTMLElement) {
    fallback.focus();
    return;
  }

  trigger.setAttribute('tabindex', '-1');
  trigger.focus();
};

defineExpose({ focusTrigger });
provide(TOOLBAR_DROPDOWN_FOCUS_TRIGGER, focusTrigger);
provide(TOOLBAR_DROPDOWN_OPENED_BY_KEYBOARD, readonly(openedByKeyboard));

const activeElementFor = (target: HTMLElement) => {
  const root = target.getRootNode();
  return (root instanceof ShadowRoot ? root.activeElement : null) ?? target.ownerDocument.activeElement;
};

const returnFocusIfClosed = (target: HTMLElement) => {
  const marker = toolbarControlMarker(triggerFocusTargetRef.value);
  requestAnimationFrame(() => {
    const active = activeElementFor(target);
    if (active !== target && active !== target.ownerDocument.body) return;
    if (!triggerRef.value?.isConnected || !isOpen.value) focusTrigger(marker);
  });
};

const blockDisabledActivation = (event: MouseEvent | KeyboardEvent) => {
  const target = event.composedPath()[0];
  if (!(target instanceof Element) || !target.closest('[aria-disabled="true"]')) return false;
  event.preventDefault();
  event.stopPropagation();
  return true;
};

// SD-11212: Native buttons activate on Space release, which may be several frames after keydown.
const handleMenuClick = (event: MouseEvent) => {
  if (blockDisabledActivation(event)) return;
  const target = event.target;
  if (event.detail !== 0 || !(target instanceof HTMLElement)) return;
  if (target.matches('button[role^="menuitem"], a[href]') && activeElementFor(target) === target) {
    returnFocusIfClosed(target);
  }
};

const handleKeyDown = (event: KeyboardEvent) => {
  if (!isOpen.value || event.isComposing) return;

  const { key } = event;
  const target = event.composedPath()[0];
  const inMenu = target instanceof HTMLElement && menuRef.value?.contains(target);
  const inTrigger = target instanceof HTMLElement && triggerRef.value?.contains(target);
  if (key === 'Escape') {
    if (!props.closeOnEscape) return;
    close();
    const inEditor =
      toolbarOwnerId &&
      target instanceof HTMLElement &&
      target.matches('[data-v2-ime-host], [data-editor-host="v2"]') &&
      target.closest('[data-superdoc-ui-owner]')?.getAttribute('data-superdoc-ui-owner') === toolbarOwnerId;
    if (!inMenu && !inTrigger && !inEditor && target !== document.body && target !== document) return;
    event.preventDefault();
    returnFocusIfClosed(target instanceof HTMLElement ? target : document.body);
    return;
  }

  if (inMenu && (key === 'Enter' || key === ' ')) {
    if (blockDisabledActivation(event)) return;
    if (
      !(target instanceof HTMLButtonElement) &&
      target.matches('[role^="menuitem"], .toolbar-dropdown-option') &&
      activeElementFor(target) === target
    ) {
      returnFocusIfClosed(target);
    }
  }

  if ((!inMenu && !inTrigger) || hasRenderOptions.value || hasCustomMenu.value) return;

  if (key !== 'ArrowDown' && key !== 'ArrowUp') return;
  event.preventDefault();
  moveKeyboardIndex(key === 'ArrowDown' ? 1 : -1);
  focusKeyboardIndex();
};

const MENU_FOCUS_SELECTOR = '[role^="menuitem"], [role="option"], [role="menu"], .toolbar-dropdown-option';
const closeAndReturnToTriggerOnTab = (event: KeyboardEvent) => {
  if (!isOpen.value || event.key !== 'Tab' || event.defaultPrevented) return;
  const target = event.composedPath()[0];
  if (!(target instanceof Element) || !target.matches(MENU_FOCUS_SELECTOR)) return;
  const insideOwnSurface = triggerRef.value?.contains(target) || menuRef.value?.contains(target);
  if (!insideOwnSurface && !target.closest('[data-sd-part="dropdown-menu"]')) return;
  const isNestedInAnotherMenu = Boolean(triggerRef.value?.closest('[data-sd-part="dropdown-menu"]'));
  close();
  if (!isNestedInAnotherMenu) focusTrigger();
};

watch(
  isOpen,
  async (open) => {
    if (!open) {
      keyboardIndex.value = -1;
      optionRefs.value = [];
      return;
    }

    rememberTriggerFocusTarget();
    await nextTick();
    updateMenuPosition();

    if (hasRenderOptions.value || hasCustomMenu.value) return;

    keyboardIndex.value = getInitialKeyboardIndex();
    await nextTick();
    focusKeyboardIndex();
  },
  { immediate: true },
);

watch(
  isOpen,
  (open) => {
    if (open) {
      document.addEventListener('pointerdown', handlePointerDown, true);
      document.addEventListener('keydown', handleKeyDown, true);
      document.addEventListener('keydown', closeAndReturnToTriggerOnTab);
      window.addEventListener('resize', updateMenuPosition);
      window.addEventListener('scroll', updateMenuPosition, true);
    } else {
      document.removeEventListener('pointerdown', handlePointerDown, true);
      document.removeEventListener('keydown', handleKeyDown, true);
      document.removeEventListener('keydown', closeAndReturnToTriggerOnTab);
      window.removeEventListener('resize', updateMenuPosition);
      window.removeEventListener('scroll', updateMenuPosition, true);
    }
  },
  { immediate: true },
);

onMounted(() => {
  document.addEventListener('fullscreenchange', handleFullscreenChange);
});

onBeforeUnmount(() => {
  document.removeEventListener('fullscreenchange', handleFullscreenChange);
  document.removeEventListener('pointerdown', handlePointerDown, true);
  document.removeEventListener('keydown', handleKeyDown, true);
  document.removeEventListener('keydown', closeAndReturnToTriggerOnTab);
  window.removeEventListener('resize', updateMenuPosition);
  window.removeEventListener('scroll', updateMenuPosition, true);
});
</script>

<template>
  <div class="toolbar-dropdown sd-toolbar-dropdown">
    <div ref="triggerRef" class="toolbar-dropdown-trigger" data-sd-part="dropdown-trigger">
      <slot name="trigger" :toggle="onTriggerClick" />
    </div>

    <Teleport :to="teleportTarget">
      <Transition name="fade-in-scale-up-transition">
        <div
          v-if="isOpen"
          ref="menuRef"
          @click.capture="handleMenuClick"
          :lang="uiLang.surface"
          data-sd-part="dropdown-menu"
          :class="mergedMenuClass"
          :style="menuStyle"
          v-bind="computedMenuAttrs"
          :data-superdoc-ui-owner="toolbarOwnerId"
        >
          <slot v-if="hasCustomMenu" name="menu" />
          <div
            v-for="(option, index) in hasCustomMenu ? [] : options"
            :key="option.key"
            :ref="(el) => setOptionRef(el as HTMLElement | null, index)"
            class="toolbar-dropdown-option"
            :class="[
              option.class,
              option.props?.class,
              {
                'sd-disabled': isOptionDisabled(option),
                'sd-render': isRenderOption(option),
                'toolbar-dropdown-option--described': option.description && !isRenderOption(option),
              },
            ]"
            tabindex="-1"
            @click="onOptionClick(option)"
            @keydown.enter.space.self.prevent="onOptionClick(option)"
            v-bind="{ ...option.props, ...getNodeProps(option) }"
            :aria-disabled="isOptionDisabled(option) || undefined"
            :aria-describedby="
              option.description && !isRenderOption(option) ? `${descriptionIdPrefix}-${index}` : undefined
            "
          >
            <RenderOption v-if="isRenderOption(option)" :option="option" />
            <template v-else>
              <span v-if="hasIcon(option)" class="toolbar-dropdown-option__icon">
                <OptionIcon :option="option" />
              </span>
              <span v-if="option.description" class="toolbar-dropdown-option__text">
                <span class="toolbar-dropdown-option__label">{{ option.label }}</span>
                <span :id="`${descriptionIdPrefix}-${index}`" class="toolbar-dropdown-option__description">{{
                  option.description
                }}</span>
              </span>
              <span v-else class="toolbar-dropdown-option__label">{{ option.label }}</span>
            </template>
          </div>
        </div>
      </Transition>
    </Teleport>
  </div>
</template>

<style scoped>
.toolbar-dropdown {
  display: inline-flex;
}

.toolbar-dropdown-trigger {
  display: inline-flex;
}

.toolbar-dropdown-menu {
  min-width: 80px;
  max-width: calc(100vw - 16px);
  padding: 4px;
  border-radius: var(--sd-ui-radius, 6px);
  background: var(--sd-ui-dropdown-bg, #fff);
  border: 1px solid var(--sd-ui-dropdown-border, #e4e6eb);
  box-shadow: var(--sd-ui-dropdown-shadow, 0 8px 24px rgba(0, 0, 0, 0.16));
  box-sizing: border-box;
  overflow-y: auto;
  overscroll-behavior: contain;
}

.toolbar-dropdown-menu.toolbar-dropdown-menu--render-only {
  padding: 0;
}

.toolbar-dropdown-option {
  min-height: 34px;
  display: flex;
  align-items: center;
  padding: 0 10px;
  border-radius: var(--sd-ui-dropdown-option-radius, 3px);
  cursor: pointer;
  font-size: var(--sd-ui-font-size-400, 14px);
  color: var(--sd-ui-dropdown-text, #47484a);
  transition: background-color 0.2s ease-out;
  box-sizing: border-box;
}

.toolbar-dropdown-menu--described {
  max-width: min(360px, calc(100vw - 16px));
}

.toolbar-dropdown-option--described {
  padding-top: 8px;
  padding-bottom: 8px;
}

.toolbar-dropdown-option__text {
  min-width: 0;
  white-space: normal;
  overflow-wrap: anywhere;
}

.toolbar-dropdown-option__description {
  display: block;
  font-size: var(--sd-ui-font-size-200, 12px);
  line-height: 1.4;
  color: var(--sd-ui-text-muted, #666666);
}

.toolbar-dropdown-menu .toolbar-dropdown-option:hover .toolbar-dropdown-option__description,
.toolbar-dropdown-menu .toolbar-dropdown-option.sd-selected .toolbar-dropdown-option__description {
  color: inherit;
}

.toolbar-dropdown-option__icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 14px;
  min-width: 14px;
  height: 14px;
  margin-right: 6px;
}

.toolbar-dropdown-option__icon :deep(.dropdown-select-icon) {
  display: flex;
  width: 12px;
  height: 12px;
}

.toolbar-dropdown-option:not(.sd-disabled):hover {
  background: var(--sd-ui-dropdown-hover-bg, #d8dee5);
  color: var(--sd-ui-dropdown-hover-text, #47484a);
}

.toolbar-dropdown-option:focus-visible {
  outline: 2px solid var(--sd-ui-focus-ring, var(--sd-ui-action, #1355ff));
  outline-offset: 0;
}

.toolbar-dropdown-option.sd-selected {
  background: var(--sd-ui-dropdown-active-bg, #d8dee5);
  color: var(--sd-ui-dropdown-selected-text, #47484a);
}

.toolbar-dropdown-menu.high-contrast .toolbar-dropdown-option:not(.sd-render, .sd-disabled):hover {
  background: var(--sd-ui-toolbar-high-contrast-active-bg, #000);
  color: var(--sd-ui-toolbar-high-contrast-active-text, #fff);
}

.toolbar-dropdown-menu.high-contrast .toolbar-dropdown-option:not(.sd-render).sd-selected {
  background: var(--sd-ui-toolbar-high-contrast-active-bg, #000);
  color: var(--sd-ui-toolbar-high-contrast-active-text, #fff);
}

.toolbar-dropdown-option.sd-disabled {
  color: var(--sd-ui-text-muted, #666666);
  cursor: not-allowed;
}

.toolbar-dropdown-option.sd-render {
  padding: 0;
  cursor: default;
  background: transparent;
  color: inherit;
}

.toolbar-dropdown-option.sd-render > :deep(*) {
  min-width: 0;
}

.toolbar-dropdown-option.sd-render:hover,
.toolbar-dropdown-option.sd-render.sd-selected {
  background: transparent;
  color: inherit;
}

.fade-in-scale-up-transition-enter-active,
.fade-in-scale-up-transition-leave-active {
  transform-origin: top left;
}

.fade-in-scale-up-transition-enter-active {
  transition:
    opacity 0.2s cubic-bezier(0, 0, 0.2, 1),
    transform 0.2s cubic-bezier(0, 0, 0.2, 1);
}

.fade-in-scale-up-transition-leave-active {
  transition:
    opacity 0.2s cubic-bezier(0.4, 0, 1, 1),
    transform 0.2s cubic-bezier(0.4, 0, 1, 1);
}

.fade-in-scale-up-transition-enter-from,
.fade-in-scale-up-transition-leave-to {
  opacity: 0;
  transform: scale(0.9);
}

.fade-in-scale-up-transition-leave-from,
.fade-in-scale-up-transition-enter-to {
  opacity: 1;
  transform: scale(1);
}
</style>
