<script lang="ts">
let pickerCount = 0;
</script>

<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from 'vue';
import { checkColorFor, sameColor, type ColorPickerPalette, type ColorPickerSwatch } from '../helpers/color-palette';

const props = withDefaults(
  defineProps<{
    palette: ColorPickerPalette;
    selected?: string | null;
    label?: string;
    noneLabel?: string;
    noneAriaLabel?: string;
    itemRole?: 'button' | 'menuitemradio';
    autofocus?: boolean;
    swatchAttrs?: (value: string | null) => Record<string, string>;
    classes?: {
      none?: string;
      noneIcon?: string;
      noneSwatch?: string;
      section?: string;
      sectionLabel?: string;
      row?: string;
      swatch?: string;
      chip?: string;
      check?: string;
    };
  }>(),
  { selected: undefined, label: undefined, noneLabel: undefined, noneAriaLabel: undefined, itemRole: 'button' },
);

const emit = defineEmits<{
  (e: 'select', value: string | null): void;
  (e: 'cancel'): void;
}>();

const idPrefix = `sd-color-picker-${++pickerCount}`;
const hasNone = computed(() => Boolean(props.noneLabel));

const layout = computed(() => {
  let index = hasNone.value ? 1 : 0;
  const sections = props.palette.map((section) => ({
    label: section.label,
    rows: section.rows.map((swatches) => swatches.map((swatch) => ({ swatch, index: index++ }))),
  }));
  const grid = sections.flatMap((section) => section.rows.map((row) => row.map((cell) => cell.index)));
  return { sections, grid, count: index };
});

const firstSwatchIndex = computed(() => layout.value.grid[0]?.[0] ?? 0);

const selectedIndex = computed(() => {
  for (const section of layout.value.sections) {
    for (const row of section.rows) {
      const cell = row.find(({ swatch }) => sameColor(props.selected, swatch.value));
      if (cell) return cell.index;
    }
  }
  return -1;
});

const activeIndex = ref(selectedIndex.value === -1 ? firstSwatchIndex.value : selectedIndex.value);
const items: HTMLElement[] = [];

const setItem = (element: unknown, index: number): void => {
  if (element instanceof HTMLElement) items[index] = element;
};

const isSelected = (swatch: ColorPickerSwatch): boolean => sameColor(props.selected, swatch.value);

const selectionAttrs = (swatch: ColorPickerSwatch): Record<string, string | undefined> => {
  const extra = props.swatchAttrs?.(swatch.value);
  if (props.itemRole === 'menuitemradio')
    return { ...extra, role: 'menuitemradio', 'aria-checked': String(isSelected(swatch)) };
  return { ...extra, 'aria-pressed': props.selected === undefined ? undefined : String(isSelected(swatch)) };
};

const revealItem = (index: number): void => {
  items[index]?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
};

const focusItem = (index: number | undefined): void => {
  const element = index === undefined ? undefined : items[index];
  if (index === undefined || !element) return;
  activeIndex.value = index;
  element.focus({ preventScroll: true });
  revealItem(index);
};

const targetFor = (key: string, index: number): number | undefined => {
  const { grid, count } = layout.value;
  if (hasNone.value && index === 0) {
    return key === 'ArrowDown' || key === 'ArrowRight' ? grid[0]?.[0] : undefined;
  }
  const row = grid.findIndex((cells) => cells.includes(index));
  const cells = grid[row] ?? [];
  const column = cells.indexOf(index);
  const sameColumn = (target: readonly number[] | undefined) => target?.[Math.min(column, target.length - 1)];
  switch (key) {
    case 'ArrowRight':
      return index + 1 < count ? index + 1 : undefined;
    case 'ArrowLeft':
      return index > 0 ? index - 1 : undefined;
    case 'ArrowDown':
      return sameColumn(grid[row + 1]);
    case 'ArrowUp':
      return row > 0 ? sameColumn(grid[row - 1]) : hasNone.value ? 0 : undefined;
    case 'Home':
      return cells[0];
    case 'End':
      return cells[cells.length - 1];
    default:
      return undefined;
  }
};

const onKeydown = (event: KeyboardEvent, index: number): void => {
  if (event.key === 'Escape') {
    emit('cancel');
    return;
  }
  if (!['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
  event.preventDefault();
  focusItem(targetFor(event.key, index));
};

onMounted(async () => {
  if (!props.autofocus) return;
  await nextTick();
  focusItem(activeIndex.value);
  requestAnimationFrame(() => revealItem(activeIndex.value));
});
</script>

<template>
  <div class="sd-color-picker" role="group" :aria-label="label">
    <button
      v-if="hasNone"
      :ref="(element) => setItem(element, 0)"
      type="button"
      class="sd-color-picker__none"
      :class="classes?.none"
      :role="itemRole === 'menuitemradio' ? 'menuitem' : undefined"
      :aria-label="noneAriaLabel"
      :tabindex="activeIndex === 0 ? 0 : -1"
      v-bind="swatchAttrs?.(null)"
      @focus="activeIndex = 0"
      @keydown="onKeydown($event, 0)"
      @click.stop.prevent="emit('select', null)"
    >
      <span class="sd-color-picker__none-icon" :class="classes?.noneIcon" aria-hidden="true">
        <slot name="none-icon"><span class="sd-color-picker__none-swatch" :class="classes?.noneSwatch"></span></slot>
      </span>
      <span>{{ noneLabel }}</span>
    </button>
    <div
      v-for="(section, sectionIndex) in layout.sections"
      :key="sectionIndex"
      class="sd-color-picker__section"
      :class="classes?.section"
      :role="section.label ? 'group' : undefined"
      :aria-labelledby="section.label ? `${idPrefix}-section-${sectionIndex}` : undefined"
    >
      <span
        v-if="section.label"
        :id="`${idPrefix}-section-${sectionIndex}`"
        class="sd-color-picker__section-label"
        :class="classes?.sectionLabel"
      >
        {{ section.label }}
      </span>
      <div v-for="(row, rowIndex) in section.rows" :key="rowIndex" class="sd-color-picker__row" :class="classes?.row">
        <button
          v-for="{ swatch, index } in row"
          :key="index"
          :ref="(element) => setItem(element, index)"
          type="button"
          class="sd-color-picker__swatch"
          :class="[{ 'sd-color-picker__swatch--selected': isSelected(swatch) }, classes?.swatch]"
          :aria-label="swatch.label"
          :title="swatch.label"
          :tabindex="activeIndex === index ? 0 : -1"
          v-bind="selectionAttrs(swatch)"
          @focus="activeIndex = index"
          @keydown="onKeydown($event, index)"
          @click.stop.prevent="emit('select', swatch.value)"
        >
          <span class="sd-color-picker__chip" :class="classes?.chip" :style="{ backgroundColor: swatch.value }"></span>
          <svg
            v-if="isSelected(swatch)"
            class="sd-color-picker__check"
            :class="classes?.check"
            :style="{ color: checkColorFor(swatch.value) }"
            viewBox="0 0 448 512"
            aria-hidden="true"
          >
            <path
              d="M438.6 105.4c12.5 12.5 12.5 32.8 0 45.3l-256 256c-12.5 12.5-32.8 12.5-45.3 0l-128-128c-12.5-12.5-12.5-32.8 0-45.3s32.8-12.5 45.3 0L160 338.7 393.4 105.4c12.5-12.5 32.8-12.5 45.3 0z"
            />
          </svg>
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.sd-color-picker {
  padding: var(--sd-ui-color-picker-padding, 5px);
}

.sd-color-picker__none {
  display: flex;
  align-items: center;
  gap: 4px;
  width: 100%;
  padding: 4px;
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: start;
  cursor: pointer;
}

.sd-color-picker__none:hover {
  opacity: 0.65;
}

.sd-color-picker__none-icon {
  display: inline-flex;
  width: 16px;
  flex-shrink: 0;
}

.sd-color-picker__none-icon > :deep(*) {
  display: block;
  width: 100%;
}

.sd-color-picker__none-icon :deep(svg) {
  display: block;
  width: 100%;
  height: auto;
  fill: currentColor;
}

.sd-color-picker__none-swatch {
  width: 16px;
  height: 16px;
  box-sizing: border-box;
  border: 1px solid var(--sd-ui-menu-input-border, #d3d6dd);
  border-radius: var(--sd-ui-color-picker-swatch-radius, 50%);
  background:
    linear-gradient(
      to top left,
      transparent calc(50% - 1px),
      var(--sd-ui-color-picker-none-slash, #dd3333) calc(50% - 1px),
      var(--sd-ui-color-picker-none-slash, #dd3333) calc(50% + 1px),
      transparent calc(50% + 1px)
    ),
    var(--sd-ui-menu-bg, #ffffff);
}

.sd-color-picker__section-label {
  display: block;
  padding: 3px;
  font-size: var(--sd-ui-font-size-200, 12px);
  font-weight: 600;
}

.sd-color-picker__row {
  display: flex;
}

.sd-color-picker__swatch {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  box-sizing: border-box;
  padding: var(--sd-ui-color-picker-cell-padding, 3px);
  border: 0;
  border-radius: var(--sd-ui-color-picker-swatch-radius, 50%);
  background: transparent;
  cursor: pointer;
}

.sd-color-picker__swatch:hover {
  background: var(--sd-ui-color-picker-hover-bg, #d8dee5);
}

.sd-color-picker__swatch:focus-visible {
  outline: 2px solid var(--sd-ui-color-picker-focus-ring, var(--sd-ui-focus-ring, var(--sd-ui-action, #1355ff)));
  outline-offset: -1px;
}

.sd-color-picker__chip {
  display: block;
  width: var(--sd-ui-color-picker-swatch-size, 20px);
  height: var(--sd-ui-color-picker-swatch-size, 20px);
  box-sizing: border-box;
  border: var(--sd-ui-color-picker-swatch-border, none);
  border-radius: var(--sd-ui-color-picker-swatch-radius, 50%);
  box-shadow: var(--sd-ui-color-picker-swatch-shadow, 0 0 5px 1px rgba(0, 0, 0, 0.1));
}

.sd-color-picker__swatch--selected .sd-color-picker__chip {
  outline: var(--sd-ui-color-picker-selected-ring, none);
  outline-offset: 1px;
}

.sd-color-picker__check {
  position: absolute;
  width: 14px;
  height: 14px;
  fill: currentColor;
}
</style>
