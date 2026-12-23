<script lang="ts">
let gridCount = 0;
</script>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { contextMenu } from '../../ui-strings/contextMenu';
import FormButton from '../ui/FormButton.vue';
import { createUiTranslator } from '../../helpers/ui-text';
import type { V2UiI18n } from '../../helpers/ui-i18n';

const SIZE = 5;

const props = defineProps<{ i18n?: V2UiI18n }>();
const label = computed(() => createUiTranslator('contextMenu', contextMenu, props.i18n).string('insertTableSize'));

const emit = defineEmits<{
  (e: 'submit', size: { rows: number; columns: number }): void;
  (e: 'cancel'): void;
}>();

const gridId = `sd-table-grid-${++gridCount}`;
const cellId = (row: number, column: number) => `${gridId}-${row}-${column}`;
const rows = ref(1);
const cols = ref(1);
const root = ref<HTMLElement | null>(null);

const preview = (r: number, c: number): void => {
  rows.value = r;
  cols.value = c;
};

const submit = (r: number, c: number): void => emit('submit', { rows: r, columns: c });

function onKeydown(event: KeyboardEvent): void {
  switch (event.key) {
    case 'ArrowRight':
      cols.value = Math.min(SIZE, cols.value + 1);
      break;
    case 'ArrowLeft':
      cols.value = Math.max(1, cols.value - 1);
      break;
    case 'ArrowDown':
      rows.value = Math.min(SIZE, rows.value + 1);
      break;
    case 'ArrowUp':
      rows.value = Math.max(1, rows.value - 1);
      break;
    case ' ':
    case 'Enter':
      if (event.target !== event.currentTarget) {
        event.stopPropagation();
        return;
      }
      submit(rows.value, cols.value);
      break;
    case 'Escape':
      emit('cancel');
      return;
    default:
      return;
  }
  event.preventDefault();
  event.stopPropagation();
}

onMounted(() => root.value?.focus());
</script>

<template>
  <div
    ref="root"
    class="sd-insert-table-grid v2-table-grid"
    tabindex="0"
    role="grid"
    :aria-label="label"
    :aria-activedescendant="cellId(rows, cols)"
    data-sd-context-menu-panel="table-grid"
    @keydown="onKeydown"
  >
    <div class="sd-insert-table-grid__cells v2-table-grid__cells">
      <div v-for="r in SIZE" :key="r" role="row">
        <div
          v-for="c in SIZE"
          :id="cellId(r, c)"
          :key="c"
          role="gridcell"
          :aria-label="`${r} × ${c}`"
          :aria-selected="r === rows && c === cols"
        >
          <FormButton
            variant="text"
            tabindex="-1"
            class="sd-insert-table-grid__cell v2-table-grid__cell"
            :class="{
              'sd-insert-table-grid__cell--on': r <= rows && c <= cols,
              'v2-table-grid__cell--on': r <= rows && c <= cols,
            }"
            :data-sd-table-cell="`${r}x${c}`"
            :aria-label="`${r} × ${c}`"
            @mousedown.prevent
            @mouseenter="preview(r, c)"
            @click.stop.prevent="submit(r, c)"
          />
        </div>
      </div>
    </div>
    <div class="sd-insert-table-grid__label v2-table-grid__label" data-sd-table-size aria-hidden="true">
      {{ rows }} × {{ cols }}
    </div>
  </div>
</template>

<style scoped>
.sd-insert-table-grid {
  padding: 6px 4px 2px;
  outline: none;
}
.sd-insert-table-grid:focus-visible {
  outline: 2px solid var(--sd-ui-focus-ring, var(--sd-ui-action, #1355ff));
  outline-offset: 2px;
}
.sd-insert-table-grid__cells {
  display: grid;
  gap: 3px;
}
.sd-insert-table-grid__cells > [role='row'] {
  display: grid;
  grid-template-columns: repeat(5, 1fr);
  gap: 3px;
}
.sd-insert-table-grid__cell {
  display: block;
  box-sizing: border-box;
  width: 24px;
  height: 24px;
  padding: 0;
  border: 1px solid var(--sd-ui-menu-input-border, #d3d6dd);
  border-radius: var(--sd-ui-insert-table-grid-cell-radius, 2px);
  background: var(--sd-ui-menu-bg, #ffffff);
  cursor: pointer;
  transition:
    background-color 0.1s,
    border-color 0.1s;
}
.sd-insert-table-grid__cell--on {
  background: var(--sd-ui-menu-item-hover-bg, #e1ebff);
  border-color: var(--sd-ui-menu-item-hover-border, #5a95e5);
}
.sd-insert-table-grid:focus-visible [aria-selected='true'] .sd-insert-table-grid__cell {
  outline: 2px solid var(--sd-ui-focus-ring, var(--sd-ui-action, #1355ff));
  outline-offset: -2px;
}
.sd-insert-table-grid__label {
  margin-top: 7px;
  text-align: center;
  font-size: var(--sd-ui-font-size-200, 12px);
  color: var(--sd-ui-menu-text-secondary, #5a5a63);
}
</style>
