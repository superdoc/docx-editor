<script setup lang="ts">
import { computed, defineComponent, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import type { ComponentPublicInstance, CSSProperties, PropType, VNodeChild } from 'vue';
import Menu from '@superdoc/common/components/menu/Menu.vue';
import type { MenuSection } from '@superdoc/common/components/menu/menu-types.ts';
import { useUiLang } from '../../composables/use-ui-lang.js';
import { usePortalTarget } from '../../core/theme/theme-scope.js';

type CommentsDropdownOption = {
  key: string;
  label: string;
  disabled?: boolean;
  iconString?: string;
  icon?: VNodeChild | ((option: CommentsDropdownOption) => VNodeChild);
  attrs?: Record<string, string | undefined>;
};

const props = defineProps({
  options: {
    type: Array as PropType<readonly CommentsDropdownOption[]>,
    default: () => [],
  },
  disabled: {
    type: Boolean,
    default: false,
  },
  contentStyle: {
    type: Object as PropType<CSSProperties>,
    default: () => ({}),
  },
});

const emit = defineEmits(['select']);
const uiLang = useUiLang();
const portalTarget = usePortalTarget();

const isOpen = ref(false);
const openedWithKeyboard = ref(false);
const triggerRef = ref<HTMLElement | null>(null);
const menuEl = ref<HTMLElement | null>(null);
const setMenuEl = (instance: Element | ComponentPublicInstance | null) => {
  const el = instance && '$el' in instance ? instance.$el : null;
  menuEl.value = el instanceof HTMLElement ? el : null;
};
const OPTION_CLASSES = {
  item: 'comments-dropdown__option',
  icon: 'comments-dropdown__option-icon',
  label: 'comments-dropdown__option-label',
};
const menuPosition = ref({ top: '0px', left: '0px' });

const menuStyle = computed<CSSProperties>(() => ({
  ...props.contentStyle,
  position: 'fixed',
  top: menuPosition.value.top,
  left: menuPosition.value.left,
  zIndex: 1200,
}));

const setOpen = (value: boolean) => {
  if (props.disabled && value) return;
  isOpen.value = value;
};

const toggle = () => {
  if (props.disabled) return;
  setOpen(!isOpen.value);
};

const close = () => {
  if (!isOpen.value) return;
  setOpen(false);
};

const focusTrigger = () => {
  const trigger = triggerRef.value?.querySelector<HTMLElement>('button');
  if (trigger?.isConnected) trigger.focus({ preventScroll: true });
};

const deepActiveElement = (element: HTMLElement): Element | null => {
  const root = element.getRootNode();
  const win = element.ownerDocument.defaultView;
  let active: Element | null =
    win && root instanceof win.ShadowRoot ? root.activeElement : element.ownerDocument.activeElement;
  while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
  return active;
};

const dismiss = () => {
  close();
  focusTrigger();
};

const updateMenuPosition = () => {
  if (!triggerRef.value) return;
  const rect = triggerRef.value.getBoundingClientRect();
  const menuWidth = menuEl.value?.offsetWidth ?? 0;
  const viewportWidth = window.innerWidth || document.documentElement.clientWidth || 0;
  const gutter = 8;

  let left = rect.left;
  const maxLeft = Math.max(gutter, viewportWidth - menuWidth - gutter);
  left = Math.min(Math.max(gutter, left), maxLeft);

  menuPosition.value = {
    top: `${rect.bottom + 4}px`,
    left: `${left}px`,
  };
};

const handleTriggerClick = (event: MouseEvent) => {
  event.stopPropagation();
  openedWithKeyboard.value = event.detail === 0;
  toggle();
};

const trigger = computed(() => ({
  class: 'comments-dropdown__trigger',
  'aria-haspopup': 'menu' as const,
  'aria-expanded': isOpen.value ? ('true' as const) : ('false' as const),
  onClick: handleTriggerClick,
}));

const sections = computed<MenuSection[]>(() => [
  {
    id: 'options',
    items: props.options.map((option) => ({
      id: option.key,
      label: option.label,
      icon: hasIcon(option) ? option : undefined,
      disabled: option.disabled,
      class: { 'sd-disabled': option.disabled },
      attrs: option.attrs,
    })),
  },
]);

const onOptionSelect = ({ id }: { id: string }) => {
  const option = props.options.find((candidate) => candidate.key === id);
  if (!option || option.disabled) return;
  const focusWasInMenu = Boolean(menuEl.value && menuEl.value.contains(deepActiveElement(menuEl.value)));
  close();
  if (focusWasInMenu) focusTrigger();
  emit('select', option.key, option);
};

const hasIcon = (option: CommentsDropdownOption) => Boolean(option?.iconString) || Boolean(option?.icon);

const renderIcon = (option: CommentsDropdownOption): VNodeChild => {
  if (option?.iconString) return option.iconString;
  if (typeof option?.icon === 'function') return option.icon(option);
  return option?.icon || null;
};

const OptionIcon = defineComponent({
  name: 'CommentsDropdownOptionIcon',
  props: {
    option: {
      type: Object as PropType<CommentsDropdownOption>,
      required: true,
    },
  },
  setup(componentProps) {
    return () => renderIcon(componentProps.option);
  },
});

const handlePointerDown = (event: PointerEvent) => {
  if (!isOpen.value) return;
  const target = event.target;
  if (!(target instanceof Element)) return;
  const insideTrigger = triggerRef.value?.contains(target);
  const insideMenu = menuEl.value?.contains(target);
  if (insideTrigger || insideMenu) return;
  close();
};

const handleDismissKey = (event: KeyboardEvent) => {
  const focusInMenu = event.target instanceof Node && Boolean(menuEl.value?.contains(event.target));
  if (focusInMenu && (event.key === 'Escape' || event.key === 'Tab')) dismiss();
  else if (event.key === 'Escape') close();
};

watch(isOpen, async (open) => {
  if (!open) return;
  await nextTick();
  updateMenuPosition();
});

watch(isOpen, (open) => {
  if (open) {
    document.addEventListener('pointerdown', handlePointerDown, true);
    document.addEventListener('keydown', handleDismissKey, true);
    window.addEventListener('resize', updateMenuPosition);
    window.addEventListener('scroll', updateMenuPosition, true);
  } else {
    document.removeEventListener('pointerdown', handlePointerDown, true);
    document.removeEventListener('keydown', handleDismissKey, true);
    window.removeEventListener('resize', updateMenuPosition);
    window.removeEventListener('scroll', updateMenuPosition, true);
  }
});

onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', handlePointerDown, true);
  document.removeEventListener('keydown', handleDismissKey, true);
  window.removeEventListener('resize', updateMenuPosition);
  window.removeEventListener('scroll', updateMenuPosition, true);
});
</script>

<template>
  <div ref="triggerRef" class="comments-dropdown sd-comments-dropdown">
    <slot :trigger="trigger" />

    <Teleport :to="portalTarget">
      <Menu
        v-if="isOpen"
        :ref="setMenuEl"
        class="comments-dropdown__menu"
        :style="menuStyle"
        :lang="uiLang.surface"
        :sections="sections"
        :classes="OPTION_CLASSES"
        :autofocus="openedWithKeyboard"
        :highlight-first="openedWithKeyboard"
        @select="onOptionSelect"
        @cancel="dismiss"
      >
        <template #icon="{ item }">
          <span
            v-if="(item.icon as CommentsDropdownOption).iconString"
            v-html="(item.icon as CommentsDropdownOption).iconString"
          ></span>
          <OptionIcon v-else :option="item.icon as CommentsDropdownOption" />
        </template>
      </Menu>
    </Teleport>
  </div>
</template>

<style scoped>
.comments-dropdown {
  display: inline-flex;
}

.comments-dropdown__menu {
  --sd-ui-menu-min-width: 120px;
  --sd-ui-menu-max-width: none;
  --sd-ui-menu-padding: 4px;
  --sd-ui-menu-bg: var(--sd-ui-comments-dropdown-bg, #fff);
  --sd-ui-menu-border: var(--sd-ui-comments-dropdown-border, #dbdbdb);
  --sd-ui-menu-shadow: var(--sd-ui-comments-dropdown-shadow, 0 8px 24px rgba(0, 0, 0, 0.12));
  --sd-ui-menu-item-height: 34px;
  --sd-ui-menu-item-padding: 4px 8px;
  --sd-ui-menu-item-radius: 6px;
  --sd-ui-menu-item-font-size: var(--sd-ui-comments-option-size, 14px);
  --sd-ui-menu-text: var(--sd-ui-comments-option-text, #212121);
  --sd-ui-menu-text-disabled: var(--sd-ui-comments-option-text, #212121);
  --sd-ui-menu-item-hover-bg: var(--sd-ui-comments-option-hover-bg, #f3f3f5);
  --sd-ui-menu-item-hover-text: var(--sd-ui-comments-option-hover-text, #212121);
  --sd-ui-menu-disabled-opacity: 0.5;
  --sd-ui-menu-icon-size: 16px;
  font-family: inherit;
  line-height: inherit;
}
</style>
