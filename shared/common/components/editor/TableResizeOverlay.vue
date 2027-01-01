<script setup lang="ts">
import type { TableResizeGuideline, TableResizeTable } from './table-resize-types';

defineProps<{
  tables: readonly TableResizeTable[];
  guideline: TableResizeGuideline | null;
}>();

const emit = defineEmits<{
  'handle-pointerdown': [event: PointerEvent, tableKey: string, handleIndex: number];
}>();
</script>

<template>
  <div class="sd-table-resize-overlay v2-table-resize-overlay" data-sd-table-resize-overlay aria-hidden="true">
    <template v-for="table in tables" :key="table.key">
      <div
        v-for="(h, i) in table.handles"
        :key="`${table.key}-${h.axis}-${h.boundaryIndex}-${i}`"
        class="sd-table-resize-handle v2-table-resize-handle"
        :class="[
          `sd-table-resize-handle--${h.axis}`,
          `v2-table-resize-handle--${h.axis}`,
          { 'sd-table-resize-handle--blocked': !h.resizable, 'v2-table-resize-handle--blocked': !h.resizable },
          {
            'sd-table-resize-handle--interactive': h.interactive,
            'v2-table-resize-handle--interactive': h.interactive,
          },
        ]"
        :data-sd-resize-axis="h.axis"
        :data-sd-resize-index="h.boundaryIndex"
        :data-sd-block-id="table.blockId"
        :data-sd-resize-blocked="h.resizable ? undefined : ''"
        :style="{ left: `${h.left}px`, top: `${h.top}px`, width: `${h.width}px`, height: `${h.height}px` }"
        @pointerdown="(e: PointerEvent) => emit('handle-pointerdown', e, table.key, i)"
      >
        <span
          class="sd-table-resize-handle__line v2-table-resize-handle__line"
          :style="h.guideLeft === undefined ? undefined : { position: 'absolute', left: `${h.guideLeft}px` }"
          aria-hidden="true"
        ></span>
      </div>
    </template>
    <div
      v-if="guideline"
      class="sd-table-resize-guideline v2-table-resize-guideline"
      :class="[`sd-table-resize-guideline--${guideline.axis}`, `v2-table-resize-guideline--${guideline.axis}`]"
      :style="{
        left: `${guideline.left}px`,
        top: `${guideline.top}px`,
        width: `${guideline.width}px`,
        height: `${guideline.height}px`,
      }"
    ></div>
  </div>
</template>

<style scoped>
.sd-table-resize-overlay {
  position: absolute;
  inset: 0;
  pointer-events: none;
  z-index: 60;
}
.sd-table-resize-handle {
  position: absolute;
  display: flex;
  align-items: center;
  justify-content: center;
}
.sd-table-resize-handle--interactive {
  pointer-events: auto;
}
.sd-table-resize-handle--column {
  cursor: col-resize;
  z-index: 2;
}
.sd-table-resize-handle--column .sd-table-resize-handle__line {
  width: 1px;
  height: 100%;
}
.sd-table-resize-handle--row {
  cursor: row-resize;
  z-index: 1;
}
.sd-table-resize-handle--row .sd-table-resize-handle__line {
  width: 100%;
  height: 1px;
}
.sd-table-resize-handle--blocked {
  display: none;
}
.sd-table-resize-handle__line {
  background: transparent;
  transition: background-color 120ms ease;
}
.sd-table-resize-handle--interactive:hover .sd-table-resize-handle__line {
  background: var(--sd-ui-table-resize-guide, var(--sd-ui-selection-color, var(--sd-ui-action, #1355ff)));
}
.sd-table-resize-guideline {
  position: absolute;
  background: var(--sd-ui-table-resize-guide, var(--sd-ui-selection-color, var(--sd-ui-action, #1355ff)));
  pointer-events: none;
  z-index: 61;
}
</style>
