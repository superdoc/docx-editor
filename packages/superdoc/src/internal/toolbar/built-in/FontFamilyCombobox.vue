<script setup lang="ts">
import type { PropType } from 'vue';
import ToolbarComboBox from './ToolbarComboBox.vue';
import type { ComboBoxCommand, ComboBoxItem, ComboBoxTabOut } from './ToolbarComboBox.vue';
import { normalizeCustomFontFamily } from './font-typeahead.js';
import { DEFAULT_UI_FONT_FAMILY } from '../../../core/theme/default-ui-font-family.js';

const props = defineProps({
  item: {
    type: Object as PropType<ComboBoxItem>,
    required: true,
  },
  uiFontFamily: {
    type: String,
    default: DEFAULT_UI_FONT_FAMILY,
  },
});

const emit = defineEmits<{
  command: [payload: ComboBoxCommand];
  'item-clicked': [];
  'tab-out': [event: ComboBoxTabOut];
  'editor-handoff': [];
}>();
</script>

<template>
  <ToolbarComboBox
    class="sd-font-family-combobox"
    :item="props.item"
    :ui-font-family="props.uiFontFamily"
    :show-preview="true"
    :normalize-value="normalizeCustomFontFamily"
    @command="emit('command', $event)"
    @item-clicked="emit('item-clicked')"
    @tab-out="emit('tab-out', $event)"
    @editor-handoff="emit('editor-handoff')"
  />
</template>
