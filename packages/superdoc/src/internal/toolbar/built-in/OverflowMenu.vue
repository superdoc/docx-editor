<script setup lang="ts">
import { computed, nextTick, ref, unref, watch } from 'vue';
import type { PropType } from 'vue';
import ToolbarButton from './ToolbarButton.vue';
import ButtonGroup from './ButtonGroup.vue';
import type { ToolbarGroupCommand, ToolbarGroupItem } from './ButtonGroup.vue';
import ToolbarDropdown from './ToolbarDropdown.vue';
import { preventEditorFocusTransfer } from './toolbar-focus-helpers.js';
import { focusToolbarTabStop, getToolbarNavigationRoot } from './toolbar-roving-focus.js';
import { DEFAULT_UI_FONT_FAMILY } from '../../../core/theme/default-ui-font-family.js';

const emit = defineEmits<{
  buttonClick: [item: ToolbarGroupItem];
  close: [];
  command: [payload: ToolbarGroupCommand];
}>();

const props = defineProps({
  toolbarItem: {
    type: Object as PropType<ToolbarGroupItem>,
    required: true,
  },
  overflowItems: {
    type: Array as PropType<ToolbarGroupItem[]>,
    required: true,
  },
  uiFontFamily: {
    type: String,
    default: DEFAULT_UI_FONT_FAMILY,
  },
});

const dropdown = ref<InstanceType<typeof ToolbarDropdown> | null>(null);
const overflowGroup = ref<InstanceType<typeof ButtonGroup> | null>(null);
const isOverflowMenuOpened = computed(() => props.toolbarItem.expand.value);
const containsFields = computed(() => props.overflowItems.some((item) => item.inlineTextInputVisible.value));
const panelId = computed(() => `sd-overflow-${props.toolbarItem.id.value}`);
const hasOpenDropdown = computed(() =>
  props.overflowItems.some((item) => item.type === 'dropdown' && unref(item.expand)),
);

const overflowToolbarItem = computed(() => ({
  ...props.toolbarItem,
  active: isOverflowMenuOpened.value,
}));

const setOverflowMenuOpen = (open: boolean) => {
  if (open === isOverflowMenuOpened.value) return;
  if (open) {
    emit('buttonClick', props.toolbarItem);
    return;
  }
  emit('close');
};

const focusFirstItemWhenOpenedFromTrigger = async (open: boolean) => {
  if (!open) return;
  const opener = document.activeElement;
  await nextTick();
  const group = overflowGroup.value?.$el;
  const menu = group instanceof Element ? getToolbarNavigationRoot(group) : null;
  if (!menu || !(opener instanceof Element) || !opener.closest('.overflow-menu')) return;
  focusToolbarTabStop(menu);
};
watch(isOverflowMenuOpened, focusFirstItemWhenOpenedFromTrigger);

const leaveMenu = () => {
  dropdown.value?.focusTrigger();
  emit('close');
};

const handleCommand = ({ item, argument, option }: ToolbarGroupCommand) => {
  if (item.name.value === 'watermark') {
    emit('close');
    dropdown.value?.focusTrigger();
  }
  emit('command', { item, argument, option });
};
</script>

<template>
  <ToolbarDropdown
    ref="dropdown"
    class="overflow-menu sd-overflow-menu"
    :close-on-escape="!hasOpenDropdown"
    :has-open-child="hasOpenDropdown"
    :content-style="{ width: '200px', padding: '4px 8px', fontFamily: props.uiFontFamily }"
    :options="[]"
    placement="bottom-end"
    :show="isOverflowMenuOpened"
    @update:show="setOverflowMenuOpen"
    :menu-props="
      () => ({
        role: containsFields ? 'toolbar' : 'menu',
        id: panelId,
        'aria-label': props.toolbarItem.attributes.value.ariaLabel,
        class: ['overflow-menu_items', 'sd-toolbar-overflow-menu'],
      })
    "
  >
    <template #trigger="{ toggle }">
      <ToolbarButton
        :toolbar-item="overflowToolbarItem"
        :popup-role="containsFields ? undefined : 'menu'"
        :aria-expanded="isOverflowMenuOpened"
        :aria-controls="isOverflowMenuOpened ? panelId : undefined"
        :allow-enter-propagation="true"
        @click="toggle"
      />
    </template>
    <template #menu>
      <ButtonGroup
        ref="overflowGroup"
        class="superdoc-toolbar-overflow"
        :toolbar-items="overflowItems"
        :ui-font-family="props.uiFontFamily"
        from-overflow
        :overflow-toolbar="containsFields"
        @mousedown="preventEditorFocusTransfer"
        @command="handleCommand"
        @leave-menu="leaveMenu"
      />
    </template>
  </ToolbarDropdown>
</template>

<style lang="postcss" scoped>
.superdoc-toolbar-overflow {
  min-width: auto !important;
  max-width: 200px;
  flex-wrap: wrap;
}
</style>
