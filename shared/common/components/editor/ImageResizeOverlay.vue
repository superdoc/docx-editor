<script setup lang="ts">
import { computed } from 'vue';
import { createUiTranslator } from '../../helpers/ui-text';
import { v2UiLang, type V2UiI18n } from '../../helpers/ui-i18n';
import { editor } from '../../ui-strings/editor';
import type { ImageResizeHandleRect, ImageResizeTarget, ImageResizeTooltip } from './image-resize-types';

const props = defineProps<{
  images: readonly ImageResizeTarget[];
  interactive: boolean;
  tooltip: ImageResizeTooltip | null;
  i18n?: V2UiI18n;
}>();

const emit = defineEmits<{
  'handle-pointerdown': [event: PointerEvent, imageKey: string, handle: ImageResizeHandleRect];
}>();

const uiLang = computed(() => v2UiLang(props.i18n));
const t = computed(() => createUiTranslator('editor', editor, props.i18n));
</script>

<template>
  <div class="sd-image-resize-overlay v2-image-resize-overlay" data-sd-image-resize-overlay aria-hidden="true">
    <template v-for="image in images" :key="image.key">
      <div
        v-if="image.box"
        class="sd-image-resize-border v2-image-resize-border"
        data-sd-image-resize-border
        :data-sd-image-id="image.imageId"
        :style="{
          left: `${image.box.x}px`,
          top: `${image.box.y}px`,
          width: `${image.box.width}px`,
          height: `${image.box.height}px`,
        }"
      ></div>
      <div
        v-for="h in image.handles"
        :key="`${image.key}-${h.handle}`"
        class="sd-image-resize-handle v2-image-resize-handle"
        :class="[
          `sd-image-resize-handle--${h.handle}`,
          `v2-image-resize-handle--${h.handle}`,
          { 'sd-image-resize-handle--interactive': interactive, 'v2-image-resize-handle--interactive': interactive },
        ]"
        :data-sd-image-resize-handle="h.handle"
        :data-sd-image-id="image.imageId"
        :style="{ left: `${h.x}px`, top: `${h.y}px`, width: `${h.size}px`, height: `${h.size}px` }"
        @pointerdown="(e: PointerEvent) => emit('handle-pointerdown', e, image.key, h)"
      ></div>
    </template>
    <div
      v-if="tooltip"
      class="sd-image-resize-tooltip v2-image-resize-tooltip"
      data-sd-image-resize-tooltip
      :lang="uiLang.surface"
      :style="{ left: `${tooltip.left}px`, top: `${tooltip.top}px` }"
    >
      <span>{{ t.string('imageWidth', { value: tooltip.widthLabel }) }}</span>
      <span>{{ t.string('imageHeight', { value: tooltip.heightLabel }) }}</span>
    </div>
  </div>
</template>

<style scoped>
.sd-image-resize-overlay {
  position: absolute;
  inset: 0;
  pointer-events: none;
  z-index: 60;
}
.sd-image-resize-border {
  position: absolute;
  box-sizing: border-box;
  border: 1px solid var(--sd-ui-image-selection-border, var(--sd-ui-selection-color, var(--sd-ui-action, #1355ff)));
  pointer-events: none;
  z-index: 60;
}
.sd-image-resize-handle {
  position: absolute;
  box-sizing: border-box;
  pointer-events: none;
  z-index: 62;
}
.sd-image-resize-handle::before {
  content: '';
  position: absolute;
  top: 50%;
  left: 50%;
  box-sizing: border-box;
  width: var(--sd-ui-selection-handle-size, 8px);
  height: var(--sd-ui-selection-handle-size, 8px);
  transform: translate(-50%, -50%);
  background: var(--sd-ui-image-handle-bg, var(--sd-ui-selection-handle-bg, #ffffff));
  border: 1px solid
    var(
      --sd-ui-image-handle-border,
      var(--sd-ui-selection-handle-border, var(--sd-ui-selection-color, var(--sd-ui-action, #1355ff)))
    );
  border-radius: var(--sd-ui-selection-handle-radius, 50%);
  box-shadow: var(--sd-ui-image-handle-shadow, 0 1px 2px rgba(0, 0, 0, 0.28));
}
.sd-image-resize-handle--interactive {
  pointer-events: auto;
}
.sd-image-resize-handle--nw,
.sd-image-resize-handle--se {
  cursor: nwse-resize;
}
.sd-image-resize-handle--ne,
.sd-image-resize-handle--sw {
  cursor: nesw-resize;
}
.sd-image-resize-handle--n,
.sd-image-resize-handle--s {
  cursor: ns-resize;
}
.sd-image-resize-handle--e,
.sd-image-resize-handle--w {
  cursor: ew-resize;
}
.sd-image-resize-tooltip {
  position: absolute;
  display: flex;
  flex-direction: column;
  gap: 1px;
  padding: 4px 8px;
  background: var(--sd-ui-image-tooltip-bg, #ffffff);
  border: 1px solid var(--sd-ui-image-tooltip-border, #c7ccd4);
  border-radius: var(--sd-ui-image-tooltip-radius, 4px);
  box-shadow: var(--sd-ui-image-tooltip-shadow, 0 2px 8px rgba(0, 0, 0, 0.18));
  font-size: var(--sd-ui-image-tooltip-font-size, 11px);
  line-height: 1.35;
  color: var(--sd-ui-image-tooltip-text, #1f2329);
  white-space: nowrap;
  pointer-events: none;
  z-index: 63;
}
</style>
