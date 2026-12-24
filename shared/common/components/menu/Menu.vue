<script lang="ts">
import type { MenuClasses, MenuItem, MenuSection } from './menu-types';

let menuCount = 0;

export function nextEnabledMenuIndex(items: readonly MenuItem[], current: number, direction: 1 | -1): number {
  const count = items.length;
  if (count === 0) return -1;
  const from = current < 0 ? (direction > 0 ? -1 : count) : current;
  for (let step = 1; step <= count; step += 1) {
    const index = (((from + direction * step) % count) + count) % count;
    if (!items[index].disabled) return index;
  }
  return -1;
}
</script>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import Icon from '../ui/Icon.vue';

const props = withDefaults(
  defineProps<{
    sections: readonly MenuSection[];
    label?: string;
    surface?: boolean;
    autofocus?: boolean;
    highlightFirst?: boolean;
    classes?: MenuClasses;
    highlighted?: number;
  }>(),
  { surface: true, autofocus: false, highlightFirst: false, classes: () => ({}), highlighted: undefined },
);

const emit = defineEmits<{
  (e: 'select', item: MenuItem, event: Event): void;
  (e: 'cancel'): void;
  (e: 'update:highlighted', index: number): void;
}>();

const localHighlighted = ref(-1);
const highlighted = computed({
  get: () => props.highlighted ?? localHighlighted.value,
  set: (index: number) => {
    localHighlighted.value = index;
    emit('update:highlighted', index);
  },
});

const root = ref<HTMLElement | null>(null);
menuCount += 1;
const idPrefix = `sd-menu-${menuCount}`;

const flatItems = computed(() => props.sections.flatMap((section) => section.items));
const flatIndex = computed(() => new Map(flatItems.value.map((item, index) => [item, index])));
const indexOf = (item: MenuItem): number => flatIndex.value.get(item) ?? -1;
const itemId = (item: MenuItem): string => `${idPrefix}-${indexOf(item)}`;
const isHighlighted = (item: MenuItem): boolean => !item.disabled && indexOf(item) === highlighted.value;
const activeDescendant = computed(() => {
  const item = flatItems.value[highlighted.value];
  return props.autofocus && item && !item.disabled ? itemId(item) : undefined;
});

function choose(item: MenuItem, event: Event): void {
  if (item.disabled) return;
  emit('select', item, event);
}

function onPointerMove(item: MenuItem): void {
  highlighted.value = item.disabled ? -1 : indexOf(item);
}

function highlightAndReveal(index: number): void {
  highlighted.value = index;
  const item = flatItems.value[index];
  if (!item) return;
  const element = root.value?.querySelector<HTMLElement>(`[id="${itemId(item)}"]`);
  element?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
}

function handleKeydown(event: KeyboardEvent): boolean {
  const items = flatItems.value;
  switch (event.key) {
    case 'ArrowDown':
      highlightAndReveal(nextEnabledMenuIndex(items, highlighted.value, 1));
      break;
    case 'ArrowUp':
      highlightAndReveal(nextEnabledMenuIndex(items, highlighted.value, -1));
      break;
    case 'Home':
      highlightAndReveal(nextEnabledMenuIndex(items, -1, 1));
      break;
    case 'End':
      highlightAndReveal(nextEnabledMenuIndex(items, -1, -1));
      break;
    case 'ArrowRight':
    case 'Enter':
    case ' ': {
      const item = items[highlighted.value];
      if (event.key === 'ArrowRight' && !item?.submenu) return false;
      if (item) choose(item, event);
      break;
    }
    case 'Escape':
      emit('cancel');
      break;
    default:
      return false;
  }
  event.preventDefault();
  event.stopPropagation();
  return true;
}

function focus(): void {
  root.value?.focus({ preventScroll: true });
}

defineExpose({ handleKeydown, focus });

onMounted(() => {
  if (props.highlightFirst) highlighted.value = nextEnabledMenuIndex(flatItems.value, -1, 1);
  if (props.autofocus) focus();
});
</script>

<template>
  <div
    ref="root"
    class="sd-menu"
    :class="{ 'sd-menu-surface': surface }"
    :role="flatItems.length ? 'menu' : 'group'"
    :aria-label="label"
    :tabindex="autofocus ? 0 : undefined"
    :aria-activedescendant="activeDescendant"
    @keydown="handleKeydown"
    @pointerleave="highlighted = -1"
  >
    <template v-for="(section, sectionIndex) in sections" :key="section.id">
      <div v-if="sectionIndex > 0" class="sd-menu__separator" :class="classes.separator" role="separator"></div>
      <div class="sd-menu__section" :class="classes.section" v-bind="section.attrs">
        <button
          v-for="item in section.items"
          :id="itemId(item)"
          :key="item.id"
          type="button"
          tabindex="-1"
          class="sd-menu__item"
          :class="[
            classes.item,
            item.class,
            { 'sd-menu__item--disabled': item.disabled, 'sd-menu__item--highlighted': isHighlighted(item) },
            item.disabled && classes.itemDisabled,
            isHighlighted(item) && classes.itemHighlighted,
          ]"
          role="menuitem"
          :lang="item.lang"
          :aria-disabled="item.disabled ? 'true' : undefined"
          :aria-haspopup="item.submenu ? 'menu' : undefined"
          v-bind="item.attrs"
          @mousedown.prevent
          @pointermove="onPointerMove(item)"
          @click="choose(item, $event)"
        >
          <span class="sd-menu__icon" :class="[classes.icon, item.icon && classes.filledIcon]" aria-hidden="true"
            ><slot v-if="item.icon" name="icon" :item="item"></slot
          ></span>
          <span class="sd-menu__label" :class="classes.label">{{ item.label }}</span>
          <span v-if="item.shortcut" class="sd-menu__shortcut" :class="classes.shortcut">{{ item.shortcut }}</span>
          <Icon v-if="item.submenu" id="submenu" class="sd-menu__chevron" :size="null" />
        </button>
      </div>
    </template>
  </div>
</template>

<style>
.sd-menu {
  display: flex;
  flex-direction: column;
  gap: var(--sd-ui-menu-item-spacing, 0px);
  box-sizing: border-box;
  outline: none;
  user-select: none;
}

.sd-menu-surface {
  min-width: var(--sd-ui-menu-min-width, 176px);
  max-width: var(--sd-ui-menu-max-width, 300px);
  padding: var(--sd-ui-menu-padding, 3px);
  background: var(--sd-ui-menu-bg, #ffffff);
  border: 1px solid var(--sd-ui-menu-border, #ececef);
  border-radius: var(--sd-ui-menu-panel-radius, 8px);
  box-shadow: var(--sd-ui-menu-shadow, 0 6px 6px rgba(0, 0, 0, 0.16));
  box-sizing: border-box;
  font-family: var(--sd-ui-menu-font-family, system-ui, -apple-system, sans-serif);
  font-size: var(--sd-ui-menu-item-font-size, 12.5px);
  line-height: 1.3;
  color: var(--sd-ui-menu-text, #1a1a1f);
  user-select: none;
  outline: none;
}

.sd-menu:focus-visible:not([aria-activedescendant]) {
  outline: 2px solid var(--sd-ui-focus-ring, var(--sd-ui-action, #1355ff));
  outline-offset: 0;
}

.sd-menu__section {
  display: flex;
  flex-direction: column;
  gap: var(--sd-ui-menu-item-spacing, 0px);
}

.sd-menu__separator {
  flex: none;
  height: 0;
  margin: var(--sd-ui-menu-separator-margin, 3px 0);
  border-top: 1px solid var(--sd-ui-menu-separator, #f0f0f2);
}

.sd-menu .sd-menu__item {
  display: flex;
  align-items: center;
  box-sizing: border-box;
  width: 100%;
  min-height: var(--sd-ui-menu-item-height, auto);
  padding: var(--sd-ui-menu-item-padding, 4px 9px);
  border: 0;
  border-radius: var(--sd-ui-menu-item-radius, 5px);
  background: transparent;
  color: var(--sd-ui-menu-text, #1a1a1f);
  font: inherit;
  font-size: var(--sd-ui-menu-item-font-size, 12.5px);
  text-align: start;
  cursor: pointer;
}

.sd-menu .sd-menu__item--highlighted {
  background: var(--sd-ui-menu-item-hover-bg, #e1ebff);
  color: var(--sd-ui-menu-item-hover-text, #0b1f44);
  outline: 2px solid var(--sd-ui-focus-ring, var(--sd-ui-action, #1355ff));
  outline-offset: 0;
}

@media (forced-colors: active) {
  .sd-menu .sd-menu__item--highlighted {
    forced-color-adjust: none;
    background: Highlight;
    color: HighlightText;
  }

  .sd-menu .sd-menu__item--highlighted .sd-menu__shortcut {
    color: HighlightText;
  }
}

.sd-menu .sd-menu__item--disabled {
  color: var(--sd-ui-menu-text-disabled, #b4b4ba);
  opacity: var(--sd-ui-menu-disabled-opacity, 1);
  cursor: default;
}

.sd-menu__icon {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  box-sizing: border-box;
  width: var(--sd-ui-menu-icon-column-width, auto);
}

.sd-menu__icon:not(:empty) {
  padding-inline-end: var(--sd-ui-menu-icon-gap, 8px);
}

.sd-menu__icon svg {
  display: block;
  width: var(--sd-ui-menu-icon-size, 13px);
  height: var(--sd-ui-menu-icon-size, 13px);
  fill: currentColor;
}

.sd-menu__label {
  flex: 1 1 auto;
}

.sd-menu__shortcut {
  flex: none;
  margin-inline-start: var(--sd-ui-menu-shortcut-gap, 26px);
  color: var(--sd-ui-menu-shortcut-text, var(--sd-ui-menu-text-muted, #68686d));
  font-size: var(--sd-ui-menu-shortcut-font-size, 12px);
}

.sd-menu__item > .sd-menu__chevron {
  flex: none;
  width: var(--sd-ui-menu-chevron-size, 8px);
  height: var(--sd-ui-menu-chevron-size, 8px);
  margin-inline-start: var(--sd-ui-menu-shortcut-gap, 26px);
}
</style>
