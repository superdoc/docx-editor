<script setup lang="ts">
import { inject, ref, onMounted } from 'vue';
import FormButton from '@superdoc/common/components/ui/FormButton.vue';
import { useHighContrastMode } from '../../../composables/use-high-contrast-mode';
import { TOOLBAR_DROPDOWN_FOCUS_TRIGGER } from './toolbar-focus-helpers.js';
const emit = defineEmits(['select', 'clickoutside', 'close']);

const ROW_SIZE = 5;
const selectedRows = ref(0);
const selectedCols = ref(0);
const tabStop = ref({ cols: 1, rows: 1 });
const { isHighContrastMode } = useHighContrastMode();

const grid = ref<HTMLElement | null>(null);
const gridCells = () => Array.from(grid.value?.querySelectorAll<HTMLElement>('[data-item]') ?? []);
const onTableGridMouseOver = (event: MouseEvent) => {
  let target = event.target;
  if (!(target instanceof HTMLElement)) return;
  let isGrid = !!target.dataset.grid;

  if (isGrid) {
    return;
  }

  let grid = target.parentElement;
  if (!grid) return;
  let allItems = Array.from(grid.querySelectorAll<HTMLElement>('[data-item]'));
  let cols = parseInt(target.dataset.cols ?? '', 10);
  let rows = parseInt(target.dataset.rows ?? '', 10);

  selectGridItems(allItems, cols, rows);
};

const selectGridItems = (allItems: HTMLElement[], cols: number, rows: number) => {
  selectedCols.value = cols;
  selectedRows.value = rows;

  for (let i = 0; i < allItems.length; i++) {
    let item = allItems[i];
    let itemsCols = parseInt(item.dataset.cols ?? '', 10);
    let itemsRows = parseInt(item.dataset.rows ?? '', 10);

    if (itemsCols <= cols && itemsRows <= rows) {
      item.classList.add('sd-selected');
    } else {
      item.classList.remove('sd-selected');
    }
  }
};

const handleClick = ({ cols, rows }: { cols: number; rows: number }) => {
  emit('select', { cols, rows });
};

const focusCell = (cols: number, rows: number) => {
  const cells = gridCells();
  selectGridItems(cells, cols, rows);
  tabStop.value = { cols, rows };
  cells[(rows - 1) * ROW_SIZE + cols - 1]?.focus();
};

const focusDropdownTrigger = inject(TOOLBAR_DROPDOWN_FOCUS_TRIGGER, null);
const focusedWhenOpened = document.activeElement;

const closeToOpener = () => {
  const opener = focusedWhenOpened;
  if (focusDropdownTrigger) {
    focusDropdownTrigger();
  } else if (opener instanceof HTMLElement && opener !== document.body && opener.isConnected) {
    opener.focus();
  }
  emit('close');
};

const handleKeyDown = (event: KeyboardEvent, cols: number, rows: number) => {
  if (event.key === 'Tab') {
    event.preventDefault();
    closeToOpener();
    return;
  }
  const next: Record<string, [number, number]> = {
    ArrowRight: [Math.min(ROW_SIZE, cols + 1), rows],
    ArrowLeft: [Math.max(1, cols - 1), rows],
    ArrowDown: [cols, Math.min(ROW_SIZE, rows + 1)],
    ArrowUp: [cols, Math.max(1, rows - 1)],
  };
  const target = next[event.key];
  if (!target) return;
  event.preventDefault();
  focusCell(...target);
};

onMounted(() => focusCell(1, 1));
</script>

<template>
  <div class="toolbar-table-grid-wrapper sd-toolbar-insert-table-grid" :class="{ 'high-contrast': isHighContrastMode }">
    <div ref="grid" class="toolbar-table-grid" @mouseover="onTableGridMouseOver" data-grid="true">
      <template v-for="i in 5" :key="i">
        <FormButton
          variant="text"
          class="toolbar-table-grid__item"
          v-for="n in 5"
          :key="`${i}_${n}`"
          :data-cols="n"
          :data-rows="i"
          data-item="true"
          :aria-label="`${i} x ${n}`"
          :tabindex="i === tabStop.rows && n === tabStop.cols ? 0 : -1"
          @keydown="(event) => handleKeyDown(event, n, i)"
          @click.stop.prevent="handleClick({ cols: n, rows: i })"
        />
      </template>
    </div>

    <div class="toolbar-table-grid-value" :aria-valuetext="`${selectedRows} x ${selectedCols}`">
      {{ selectedRows }} x {{ selectedCols }}
    </div>
  </div>
</template>

<style scoped>
.toolbar-table-grid-wrapper {
  .toolbar-table-grid {
    display: grid;
    grid-template-columns: repeat(5, 1fr);
    gap: 2px;
    padding: 8px;
    box-sizing: border-box;
  }

  .toolbar-table-grid__item {
    box-sizing: border-box;
    width: 24px;
    height: 24px;
    padding: 0;
    border: 1px solid var(--sd-ui-border, #dbdbdb);
    background: transparent;
    cursor: pointer;
    transition: all 0.15s;
  }

  .toolbar-table-grid__item:focus-visible {
    outline: 2px solid var(--sd-ui-focus-ring, var(--sd-ui-action, #1355ff));
    outline-offset: 1px;
  }

  .toolbar-table-grid__item.sd-selected {
    background-color: var(--sd-ui-dropdown-hover-bg, #d8dee5);
  }

  &.high-contrast {
    .toolbar-table-grid__item {
      border-color: var(--sd-ui-toolbar-high-contrast-border, #000);
    }

    .toolbar-table-grid__item.sd-selected {
      background: var(--sd-ui-toolbar-high-contrast-active-bg, #000);
    }
  }

  .toolbar-table-grid-value {
    font-size: var(--sd-ui-font-size-300, 13px);
    line-height: 1.1;
    padding: 0px 8px 2px;
  }
}
</style>
