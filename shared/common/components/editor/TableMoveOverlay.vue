<script setup lang="ts">
import { computed, ref } from 'vue';
import FormButton from '../ui/FormButton.vue';
import Icon from '../ui/Icon.vue';
import { createUiTranslator } from '../../helpers/ui-text';
import { v2UiLang, type V2UiI18n } from '../../helpers/ui-i18n';
import { editor } from '../../ui-strings/editor';
import type { TableMoveBox, TableMoveDropCue, TableMoveFragment } from './table-move-types';

const props = defineProps<{
  fragments: readonly TableMoveFragment[];
  ghost: TableMoveBox | null;
  dropCue: TableMoveDropCue | null;
  i18n?: V2UiI18n;
}>();

const emit = defineEmits<{
  'handle-pointerdown': [event: PointerEvent, fragmentKey: string];
  'lost-pointer-capture': [event: PointerEvent];
}>();

const root = ref<HTMLElement | null>(null);
defineExpose({ root });

const moveTableLabel = computed(() => createUiTranslator('editor', editor, props.i18n).string('moveTable'));
const uiLang = computed(() => v2UiLang(props.i18n));
</script>

<template>
  <div
    ref="root"
    class="sd-table-move-overlay v2-table-move-overlay"
    data-sd-table-move-overlay
    :lang="uiLang.surface"
    @lostpointercapture="(e: PointerEvent) => emit('lost-pointer-capture', e)"
  >
    <template v-for="fragment in fragments" :key="fragment.key">
      <div
        v-if="fragment.selected"
        class="sd-table-move-selection v2-table-move-selection"
        data-sd-table-move-selection
        :style="{
          left: `${fragment.box.left}px`,
          top: `${fragment.box.top}px`,
          width: `${fragment.box.width}px`,
          height: `${fragment.box.height}px`,
        }"
      ></div>
      <FormButton
        v-if="fragment.handle"
        variant="icon"
        class="sd-table-move-handle v2-table-move-handle"
        data-sd-table-move-handle
        :data-sd-table-node-id="fragment.nodeId"
        :aria-label="moveTableLabel"
        :style="{ left: `${fragment.handle.left}px`, top: `${fragment.handle.top}px` }"
        @pointerdown="(e: PointerEvent) => emit('handle-pointerdown', e, fragment.key)"
      >
        <Icon id="move-table" :size="16" />
      </FormButton>
    </template>
    <div
      v-if="ghost"
      class="sd-table-move-ghost v2-table-move-ghost"
      data-sd-table-move-ghost
      :style="{
        left: `${ghost.left}px`,
        top: `${ghost.top}px`,
        width: `${ghost.width}px`,
        height: `${ghost.height}px`,
      }"
    ></div>
    <div
      v-if="dropCue"
      class="sd-table-move-drop-cue v2-table-move-drop-cue"
      data-sd-table-move-drop-cue
      :style="{ left: `${dropCue.left}px`, top: `${dropCue.top}px`, width: `${dropCue.width}px` }"
    ></div>
  </div>
</template>

<style scoped>
.sd-table-move-overlay {
  position: absolute;
  inset: 0;
  pointer-events: none;
  z-index: 70;
}
.sd-table-move-handle {
  position: absolute;
  display: grid;
  place-items: center;
  box-sizing: border-box;
  width: 20px;
  height: 20px;
  padding: 0;
  border: 1px solid var(--sd-ui-table-handle-border, #6a7380);
  border-radius: var(--sd-ui-table-handle-radius, 2px);
  background: var(--sd-ui-table-handle-bg, #fff);
  color: var(--sd-ui-table-handle-icon, #384b60);
  cursor: move;
  pointer-events: auto;
  touch-action: none;
}
.sd-table-move-handle svg {
  width: 16px;
  height: 16px;
  fill: none;
}
.sd-table-move-selection {
  position: absolute;
  border: 2px solid var(--sd-ui-table-selection-border, var(--sd-ui-selection-color, var(--sd-ui-action, #1355ff)));
  box-sizing: border-box;
}
.sd-table-move-ghost {
  position: absolute;
  border: 2px dashed var(--sd-ui-table-ghost-border, var(--sd-ui-selection-color, var(--sd-ui-action, #1355ff)));
  box-sizing: border-box;
  background: var(--sd-ui-table-ghost-bg, rgba(255, 255, 255, 0.14));
}
.sd-table-move-drop-cue {
  position: absolute;
  height: 3px;
  background: var(--sd-ui-table-drop-indicator, var(--sd-ui-selection-color, var(--sd-ui-action, #1355ff)));
  box-shadow: 0 0 0 1px var(--sd-ui-table-drop-indicator-outline, #fff);
}
</style>
