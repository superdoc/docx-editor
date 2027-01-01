<script setup lang="ts">
import { ref, onMounted, nextTick, watch } from 'vue';
import type { PropType } from 'vue';
import FormButton from '@superdoc/common/components/ui/FormButton.vue';
import { toolbarIcons } from './toolbarIcons.js';
import { focusMenuControl, moveMenuFocusFromKey } from './toolbar-roving-focus.js';
import { useUiLang } from '../../../composables/use-ui-lang.js';
import type { StyleCatalogItem } from '../../../public/ui/types.js';
import { useSuperDocI18n } from '../../../composables/use-superdoc-i18n.js';
import { isBuiltInStyle, styleDisplayName } from '../../../core/i18n/style-display-name.js';

type LinkedStyleOption = Partial<Pick<StyleCatalogItem, 'id' | 'name' | 'preview'>>;

const STYLE_OPTION_SELECTOR = '[data-item="btn-linkedStyles-option"]';

const { t } = useSuperDocI18n();

const emit = defineEmits<{
  select: [style: LinkedStyleOption];
  update: [style: LinkedStyleOption];
}>();
const menu = ref<HTMLElement | null>(null);
const uiLang = useUiLang();

const props = defineProps({
  styles: {
    type: Array as PropType<LinkedStyleOption[]>,
    default: () => [],
  },
  selectedOption: {
    type: String as PropType<string | null>,
    default: null,
  },
  label: {
    type: String,
    default: undefined,
  },
  updateLabel: {
    type: String,
    default: 'Update to match selection',
  },
  loading: {
    type: Boolean,
    default: false,
  },
  loadingLabel: {
    type: String,
    default: 'Loading styles…',
  },
  emptyLabel: {
    type: String,
    default: 'No styles available',
  },
});

const update = (style: LinkedStyleOption) => {
  emit('update', style);
};

const isSelected = (style: LinkedStyleOption) => Boolean(style.id) && props.selectedOption === style.id;

const selectStyleRowOf = (target: EventTarget | null) => {
  const row = target instanceof Element ? target.closest('[data-linked-style-id]') : null;
  const id = row?.getAttribute('data-linked-style-id');
  const style = id ? props.styles.find((candidate) => candidate.id === id) : undefined;
  if (style) emit('select', style);
};

let movedByKeyboard = false;

const handleKeyDown = (event: KeyboardEvent) => {
  movedByKeyboard = true;
  if (moveMenuFocusFromKey(event)) return;
  if (event.key !== 'Enter' && event.key !== ' ') return;
  if (!(event.target instanceof Element) || !event.target.matches(STYLE_OPTION_SELECTOR)) return;
  event.preventDefault();
  selectStyleRowOf(event.target);
};

const styleLabel = (style: LinkedStyleOption) => styleDisplayName(style, t);

const previewStyle = (style: LinkedStyleOption) => {
  const css = style?.preview?.css;
  return css && typeof css === 'object' ? css : undefined;
};

const focusSelectedOrFirstStyle = () => {
  const options = Array.from(menu.value?.querySelectorAll<HTMLElement>(STYLE_OPTION_SELECTOR) ?? []);
  focusMenuControl(options.find((option) => option.getAttribute('aria-checked') === 'true') ?? options[0]);
};

onMounted(focusSelectedOrFirstStyle);

watch(
  () => [props.selectedOption, ...props.styles.map((style) => style.id)].join('\n'),
  async () => {
    if (movedByKeyboard) return;
    await nextTick();
    focusSelectedOrFirstStyle();
  },
);
</script>

<template>
  <div
    ref="menu"
    class="linked-style-buttons sd-linked-style"
    role="menu"
    :aria-label="props.label"
    data-editor-ui-surface
    :aria-busy="props.loading || undefined"
    @click="(event) => selectStyleRowOf(event.target)"
    @keydown="handleKeyDown"
  >
    <div
      v-if="props.styles.length === 0"
      class="style-status"
      role="menuitem"
      aria-disabled="true"
      :data-item="props.loading ? 'btn-linkedStyles-loading' : 'btn-linkedStyles-empty'"
    >
      {{ props.loading ? props.loadingLabel : props.emptyLabel }}
    </div>
    <div
      v-for="(style, index) in props.styles"
      :key="style.id ?? index"
      class="style-item"
      :class="{ selected: isSelected(style) }"
      :lang="isBuiltInStyle(style) ? undefined : uiLang.documentText"
      :data-linked-style-id="style.id"
    >
      <div
        class="style-name"
        data-item="btn-linkedStyles-option"
        role="menuitemradio"
        :aria-checked="isSelected(style) ? 'true' : 'false'"
        tabindex="-1"
        data-sd-focus-stop
        :style="previewStyle(style)"
      >
        {{ styleLabel(style) }}
      </div>
      <FormButton
        variant="icon"
        class="style-update"
        data-item="btn-linkedStyles-update"
        role="menuitem"
        tabindex="-1"
        data-sd-focus-stop
        :title="props.updateLabel"
        :aria-label="`${props.updateLabel}: ${styleLabel(style)}`"
        :lang="isBuiltInStyle(style) ? undefined : uiLang.surface"
        @click.stop="update(style)"
      >
        <span class="style-update-icon" v-html="toolbarIcons.paintbrush" />
      </FormButton>
    </div>
  </div>
</template>

<style scoped>
.style-item {
  position: relative;
}

.style-status {
  padding: 16px 10px;
  color: var(--sd-ui-dropdown-text, #47484a);
  cursor: default;
}

.style-name {
  /* Room on the right for the row's update action. */
  padding: 16px 36px 16px 10px;
  color: var(--sd-ui-dropdown-text, #47484a);
}

.style-update {
  position: absolute;
  top: 50%;
  right: 6px;
  transform: translateY(-50%);
  display: flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  padding: 0;
  border: 0;
  border-radius: var(--sd-ui-toolbar-control-radius, 4px);
  background: transparent;
  color: var(--sd-ui-dropdown-text, #47484a);
  cursor: pointer;
  opacity: 0;
}

.style-item:hover .style-update,
.style-item:focus-within .style-update,
.style-item.selected .style-update {
  opacity: 1;
}

.style-update-icon {
  display: flex;
  width: 12px;
  height: 12px;
}

.style-update-icon :deep(svg) {
  width: 100%;
  height: 100%;
  fill: currentColor;
}

.style-update:hover,
.style-update:focus-visible {
  background-color: var(--sd-ui-dropdown-bg, #fff);
}

.style-name:hover {
  background-color: var(--sd-ui-dropdown-hover-bg, #d8dee5);
  color: var(--sd-ui-dropdown-hover-text, #47484a);
}

.style-name:focus-visible {
  outline: 2px solid var(--sd-ui-focus-ring, var(--sd-ui-action, #1355ff));
  outline-offset: -2px;
}

.style-item.selected .style-name {
  border-inline-start: 3px solid currentColor;
  padding-inline-start: 7px;
}

.linked-style-buttons {
  display: flex;
  flex-direction: column;
  width: 100%;
  box-sizing: border-box;
  max-height: 400px;
  width: 200px;
  padding: 0;
  margin: 0;
  overflow: auto;
}
</style>
