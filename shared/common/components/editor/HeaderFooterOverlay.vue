<script setup lang="ts">
import { computed, nextTick, ref } from 'vue';
import { createUiTranslator } from '../../helpers/ui-text';
import { v2UiLang, type V2UiI18n } from '../../helpers/ui-i18n';
import { editor } from '../../ui-strings/editor';
import FormButton from '../ui/FormButton.vue';
import FormNativeCheckbox from '../ui/FormNativeCheckbox.vue';
import FormTextInput from '../ui/FormTextInput.vue';
import { headerFooter } from '../../ui-strings/headerFooter';
import type {
  HeaderFooterBox,
  HeaderFooterDistance,
  HeaderFooterRegion,
  HeaderFooterSectionOptions,
  HeaderFooterTypingPreview,
} from './header-footer-types';

const props = defineProps<{
  active: boolean;
  anchor: HeaderFooterRegion | null;
  continuations: readonly HeaderFooterRegion[];
  label?: string;
  variant: string;
  refId: string;
  pendingCaret: HeaderFooterBox | null;
  typingPreview: HeaderFooterTypingPreview | null;
  optionsAvailable: boolean;
  optionsOpen: boolean;
  optionsPosition: { x: number; y: number } | null;
  section: HeaderFooterSectionOptions | null;
  measurementUnit?: 'in' | 'cm';
  i18n?: V2UiI18n;
}>();

const emit = defineEmits<{
  'toggle-options': [];
  exit: [];
  'different-first-page': [enabled: boolean];
  'different-odd-even': [enabled: boolean];
  'commit-distance': [which: HeaderFooterDistance];
}>();

const headerFromTop = defineModel<string | number>('headerFromTop', { required: true });
const footerFromBottom = defineModel<string | number>('footerFromBottom', { required: true });

const optionsButton = ref<InstanceType<typeof FormButton> | null>(null);
async function restoreOptionsFocus(event: KeyboardEvent) {
  if (event.isComposing) return;
  await nextTick();
  if (!props.optionsOpen) optionsButton.value?.$el.focus({ preventScroll: true });
}

const OPTIONS_MARKER = ' ▾';
const CLOSE_GLYPH = '×';

const t = computed(() => createUiTranslator('headerFooter', headerFooter, props.i18n));
const unitText = computed(() =>
  createUiTranslator('editor', editor, props.i18n).string(
    props.measurementUnit === 'cm' ? 'unitCentimeters' : 'unitInches',
  ),
);
const uiLang = computed(() => v2UiLang(props.i18n));
</script>

<template>
  <div class="sd-header-footer-overlay v2-hf-overlay" data-sd-header-footer-overlay :lang="uiLang.surface">
    <div aria-hidden="true">
      <template v-if="active">
        <div v-for="r in continuations" :key="`hf-cont-${r.key}`" class="sd-header-footer-active v2-hf-active">
          <div
            class="sd-header-footer-line v2-hf-line"
            :class="`sd-header-footer-line--${r.kind} v2-hf-line--${r.kind}`"
            :style="{ left: `${r.line.x}px`, top: `${r.line.y}px`, width: `${r.line.width}px` }"
          ></div>
          <div
            class="sd-header-footer-label v2-hf-label sd-header-footer-label--continuation v2-hf-label--continuation"
            data-sd-hf-continuation-label
            :style="{ left: `${r.label.x}px`, top: `${r.label.y}px` }"
          >
            <span>{{ t.string(r.kind) }}</span>
          </div>
        </div>
        <div v-if="anchor" class="sd-header-footer-active v2-hf-active">
          <div
            class="sd-header-footer-line v2-hf-line"
            :class="`sd-header-footer-line--${anchor.kind} v2-hf-line--${anchor.kind}`"
            :style="{ left: `${anchor.line.x}px`, top: `${anchor.line.y}px`, width: `${anchor.line.width}px` }"
          ></div>
        </div>
      </template>
      <div
        v-if="pendingCaret && !typingPreview"
        class="sd-v2-local-selection-caret sd-header-footer-pending-caret v2-hf-pending-caret"
        data-sd-hf-pending-caret="true"
        :style="{
          left: `${pendingCaret.x}px`,
          top: `${pendingCaret.y}px`,
          width: `${pendingCaret.width}px`,
          height: `${pendingCaret.height}px`,
        }"
      ></div>
      <div
        v-if="typingPreview"
        class="sd-header-footer-typing-preview v2-hf-typing-preview"
        data-sd-hf-typing-preview="true"
        :style="{
          left: `${typingPreview.box.x}px`,
          top: `${typingPreview.box.y}px`,
          minHeight: `${typingPreview.box.height}px`,
        }"
      >
        <span>{{ typingPreview.text }}</span
        ><span
          v-if="pendingCaret"
          class="sd-v2-local-selection-caret sd-header-footer-pending-caret v2-hf-pending-caret sd-header-footer-pending-caret--inline v2-hf-pending-caret--inline"
          data-sd-hf-pending-caret="true"
        ></span>
      </div>
    </div>

    <div
      v-if="active && anchor"
      class="sd-header-footer-active v2-hf-active"
      data-sd-header-footer-active="true"
      :data-sd-hf-region="anchor.kind"
      :data-sd-hf-variant="variant"
      :data-sd-hf-ref-id="refId"
      role="group"
      :aria-label="t.string('controls')"
    >
      <div
        class="sd-header-footer-label v2-hf-label"
        data-sd-hf-label
        :style="{ left: `${anchor.label.x}px`, top: `${anchor.label.y}px` }"
      >
        <span>{{ label }}</span>
        <FormButton
          v-if="optionsAvailable"
          variant="text"
          class="sd-header-footer-options-btn v2-hf-options-btn"
          :class="{ 'sd-header-footer-options-btn--open v2-hf-options-btn--open': optionsOpen }"
          ref="optionsButton"
          data-sd-hf-options
          :aria-expanded="optionsOpen"
          :title="t.string('optionsTitle')"
          @pointerdown.stop.prevent="emit('toggle-options')"
          @click.stop="$event.detail === 0 && emit('toggle-options')"
        >
          <span>{{ t.string('options') }}</span
          >{{ OPTIONS_MARKER }}
        </FormButton>
        <FormButton
          variant="icon"
          class="sd-header-footer-exit v2-hf-exit"
          data-sd-hf-exit
          :title="t.string('close')"
          :aria-label="t.string('close')"
          @pointerdown.stop.prevent="emit('exit')"
          @click.stop="$event.detail === 0 && emit('exit')"
        >
          {{ CLOSE_GLYPH }}
        </FormButton>
      </div>
      <div
        v-if="optionsOpen && optionsPosition"
        class="sd-header-footer-options-panel v2-hf-options-panel"
        data-sd-hf-options-panel
        :style="{ left: `${optionsPosition.x}px`, top: `${optionsPosition.y}px` }"
        @pointerdown.stop
        @keydown.esc="restoreOptionsFocus"
      >
        <label class="sd-header-footer-option v2-hf-option" data-sd-hf-option="different-first-page">
          <FormNativeCheckbox
            :model-value="section?.titlePage === true"
            :disabled="!section"
            @update:model-value="emit('different-first-page', $event)"
          />
          <span>{{ t.string('differentFirstPage') }}</span>
        </label>
        <label class="sd-header-footer-option v2-hf-option" data-sd-hf-option="different-odd-even">
          <FormNativeCheckbox
            :model-value="section?.oddEven === true"
            :disabled="!section"
            @update:model-value="emit('different-odd-even', $event)"
          />
          <span>{{ t.string('differentOddEven') }}</span>
        </label>
        <div class="sd-header-footer-options-divider v2-hf-options-divider"></div>
        <label class="sd-header-footer-distance v2-hf-distance" data-sd-hf-option="header-from-top">
          <span>{{ t.string('headerFromTop') }}</span>
          <FormTextInput
            v-model="headerFromTop"
            variant="bare"
            type="number"
            min="0"
            step="0.1"
            inputmode="decimal"
            :disabled="!section"
            @change="emit('commit-distance', 'header')"
            @keydown.enter.prevent="emit('commit-distance', 'header')"
          />
          <span class="sd-header-footer-distance-unit v2-hf-distance-unit">{{ unitText }}</span>
        </label>
        <label class="sd-header-footer-distance v2-hf-distance" data-sd-hf-option="footer-from-bottom">
          <span>{{ t.string('footerFromBottom') }}</span>
          <FormTextInput
            v-model="footerFromBottom"
            variant="bare"
            type="number"
            min="0"
            step="0.1"
            inputmode="decimal"
            :disabled="!section"
            @change="emit('commit-distance', 'footer')"
            @keydown.enter.prevent="emit('commit-distance', 'footer')"
          />
          <span class="sd-header-footer-distance-unit v2-hf-distance-unit">{{ unitText }}</span>
        </label>
      </div>
    </div>
  </div>
</template>

<style scoped>
.sd-header-footer-overlay {
  position: absolute;
  inset: 0;
  pointer-events: none;
  z-index: 58;
}

.sd-header-footer-pending-caret {
  position: absolute;
  background: var(--sd-ui-header-footer-caret, #1a73e8);
  z-index: 64;
  animation: v2-hf-pending-caret-blink 1.06s steps(1, end) infinite;
}

.sd-header-footer-pending-caret--inline {
  position: static;
  display: inline-block;
  width: 1px;
  height: 17px;
  vertical-align: bottom;
}

.sd-header-footer-typing-preview {
  position: absolute;
  z-index: 63;
  color: var(--sd-ui-header-footer-preview-text, #111827);
  font-family: Arial, sans-serif;
  font-size: 11pt;
  line-height: 17px;
  white-space: pre;
  pointer-events: none;
}

@keyframes v2-hf-pending-caret-blink {
  0%,
  49.999% {
    opacity: 1;
  }
  50%,
  100% {
    opacity: 0;
  }
}

@media (prefers-reduced-motion: reduce) {
  .sd-header-footer-pending-caret {
    animation: none;
    opacity: 1;
  }
}
.sd-header-footer-active {
  position: absolute;
  inset: 0;
  pointer-events: none;
  z-index: 59;
}
.sd-header-footer-line {
  position: absolute;
  height: 0;
  border-top: 1px var(--sd-ui-header-footer-line-style, solid) var(--sd-ui-header-footer-line, #4a8df0);
  pointer-events: none;
}
.sd-header-footer-label {
  position: absolute;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 18px;
  padding: 0 4px 0 6px;
  background: var(--sd-ui-header-footer-bg, #eaf2fd);
  border: 1px solid var(--sd-ui-header-footer-border, #bcd6f7);
  border-radius: var(--sd-ui-header-footer-label-radius, 3px);
  font-size: var(--sd-ui-header-footer-label-font-size, 11px);
  line-height: 1;
  color: var(--sd-ui-header-footer-text, #2b5fa3);
  white-space: nowrap;
  pointer-events: auto;
  z-index: 60;
}
.sd-header-footer-label button:focus-visible {
  outline: 2px solid currentColor;
  outline-offset: -2px;
}
.sd-header-footer-options-panel input:focus-visible {
  outline: 2px solid var(--sd-ui-focus-ring, var(--sd-ui-action, #1355ff));
  outline-offset: 1px;
}
.sd-header-footer-label--continuation {
  pointer-events: none;
}
.sd-header-footer-exit {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  padding: 0;
  border: none;
  border-radius: var(--sd-ui-header-footer-exit-radius, 2px);
  background: transparent;
  color: var(--sd-ui-header-footer-text, #2b5fa3);
  font-size: var(--sd-ui-header-footer-exit-font-size, 13px);
  line-height: 1;
  cursor: pointer;
  pointer-events: auto;
}
.sd-header-footer-exit:hover {
  background: var(--sd-ui-header-footer-hover-bg, #d6e6fb);
}
.sd-header-footer-options-btn {
  display: inline-flex;
  align-items: center;
  height: 24px;
  padding: 0 5px;
  border: 1px solid transparent;
  border-radius: var(--sd-ui-header-footer-options-button-radius, 2px);
  background: transparent;
  color: var(--sd-ui-header-footer-text, #2b5fa3);
  font-size: var(--sd-ui-header-footer-options-button-font-size, 11px);
  line-height: 1;
  cursor: pointer;
  pointer-events: auto;
}
.sd-header-footer-options-btn:hover,
.sd-header-footer-options-btn--open {
  background: var(--sd-ui-header-footer-hover-bg, #d6e6fb);
  border-color: var(--sd-ui-header-footer-border, #bcd6f7);
}
.sd-header-footer-options-panel {
  position: absolute;
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 210px;
  padding: 8px 10px;
  background: var(--sd-ui-header-footer-panel-bg, #ffffff);
  border: 1px solid var(--sd-ui-header-footer-border, #bcd6f7);
  border-radius: var(--sd-ui-header-footer-panel-radius, 4px);
  box-shadow: var(--sd-ui-header-footer-panel-shadow, 0 4px 14px rgba(43, 95, 163, 0.18));
  font-size: var(--sd-ui-header-footer-panel-font-size, 12px);
  color: var(--sd-ui-header-footer-panel-text, #1f2d3d);
  pointer-events: auto;
  z-index: 61;
}
.sd-header-footer-option {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  cursor: pointer;
  white-space: nowrap;
}
.sd-header-footer-option input {
  width: 24px;
  height: 24px;
  margin: 0;
}
.sd-header-footer-options-divider {
  height: 1px;
  margin: 2px 0;
  background: var(--sd-ui-header-footer-panel-divider, #e2ebf6);
}
.sd-header-footer-distance {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  white-space: nowrap;
}
.sd-header-footer-distance input {
  width: 56px;
  min-height: 24px;
  margin: 0 0 0 auto;
  padding: 1px 4px;
  font-size: var(--sd-ui-header-footer-input-font-size, 12px);
  border: 1px solid var(--sd-ui-header-footer-input-border, #5295ea);
  border-radius: var(--sd-ui-header-footer-input-radius, 3px);
  background-color: Field;
  text-align: right;
}
.sd-header-footer-distance-unit {
  color: var(--sd-ui-header-footer-panel-text-muted, #67768a);
  width: 18px;
}
</style>
