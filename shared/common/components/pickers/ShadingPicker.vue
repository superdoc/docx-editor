<script setup lang="ts">
import { computed } from 'vue';
import ColorPicker from './ColorPicker.vue';
import { defaultColorPalette } from '../../helpers/color-palette';
import { createUiTranslator } from '../../helpers/ui-text';
import type { V2UiI18n } from '../../helpers/ui-i18n';
import { cellBackground } from '../../ui-strings/cellBackground';
import { colors } from '../../ui-strings/colors';

const props = defineProps<{ i18n?: V2UiI18n }>();
const t = computed(() => createUiTranslator('cellBackground', cellBackground, props.i18n));
const palette = computed(() => {
  const colorName = createUiTranslator('colors', colors, props.i18n);
  return defaultColorPalette((key) => colorName.string(key));
});
const LEGACY_CLASSES = {
  section: 'v2-cell-bg__grid',
  none: 'v2-cell-bg__none',
  noneSwatch: 'v2-cell-bg__none-swatch',
  swatch: 'v2-cell-bg__swatch',
};
const emit = defineEmits<{
  (e: 'submit', value: { color: string | null }): void;
  (e: 'cancel'): void;
}>();

const choose = (value: string | null): void => emit('submit', { color: value?.replace(/^#/, '') ?? null });

function onKeydown(event: KeyboardEvent): void {
  if (event.key !== 'Escape') event.stopPropagation();
}
</script>

<template>
  <div class="v2-cell-bg sd-shading-picker" data-sd-context-menu-panel="cell-background" @keydown="onKeydown">
    <ColorPicker
      :palette="palette"
      :label="t.string('label')"
      :none-label="t.string('none')"
      autofocus
      :classes="LEGACY_CLASSES"
      :swatch-attrs="(value) => ({ 'data-sd-cell-bg': value ? value.replace(/^#/, '') : 'none' })"
      @select="choose"
      @cancel="emit('cancel')"
    />
  </div>
</template>
