<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { v2UiLang, type V2UiI18n } from '../../helpers/ui-i18n';
import type { LoadingOverlayState } from '../panel-types';
import { retainLoadingOverlayWidth } from './loading-overlay-root';

const props = defineProps<{
  state: LoadingOverlayState;
  i18n?: V2UiI18n;
}>();
const uiLang = computed(() => v2UiLang(props.i18n));

const overlay = ref<HTMLElement | null>(null);
watch(
  overlay,
  (element, _previous, onCleanup) => {
    if (element) onCleanup(retainLoadingOverlayWidth(element));
  },
  { flush: 'post' },
);
</script>

<template>
  <div
    v-if="state.visible && state.terminal === 'failed'"
    ref="overlay"
    class="sd-document-loading-overlay sd-document-loading-overlay--failed v2-document-loading-overlay v2-document-loading-overlay--failed"
    role="alert"
    aria-live="assertive"
    data-v2-loader="true"
    data-role="v2-loading-overlay"
    data-loader-terminal="failed"
    :lang="uiLang.surface"
    :aria-label="state.accessibleLabel"
  >
    <div class="sd-document-loading-overlay__panel v2-document-loading-overlay__panel">
      <h2 class="sd-document-loading-overlay__title v2-document-loading-overlay__title">{{ state.title }}</h2>
      <p class="sd-document-loading-overlay__message v2-document-loading-overlay__message">{{ state.message }}</p>
    </div>
  </div>
  <div
    v-else-if="state.visible"
    ref="overlay"
    class="sd-document-loading-overlay v2-document-loading-overlay"
    :class="[`sd-document-loading-overlay--${state.phase}`, `v2-document-loading-overlay--${state.phase}`]"
    role="status"
    aria-live="polite"
    data-v2-loader="true"
    data-role="v2-loading-overlay"
    :data-loader-phase="state.phase"
    :lang="uiLang.surface"
    :aria-label="state.accessibleLabel"
  >
    <div class="sd-document-loading-overlay__panel v2-document-loading-overlay__panel">
      <h2 class="sd-document-loading-overlay__title v2-document-loading-overlay__title">{{ state.title }}</h2>
      <p class="sd-document-loading-overlay__message v2-document-loading-overlay__message">{{ state.message }}</p>
      <div class="sd-document-loading-overlay__meta v2-document-loading-overlay__meta">
        <span class="sd-document-loading-overlay__progress-label v2-document-loading-overlay__progress-label">{{
          state.progressLabel
        }}</span>
        <span class="sd-document-loading-overlay__progress-value v2-document-loading-overlay__progress-value">{{
          state.progressValueText
        }}</span>
      </div>
      <div
        class="sd-document-loading-overlay__progress v2-document-loading-overlay__progress"
        role="progressbar"
        :aria-label="state.progressAriaLabel"
        aria-valuemin="0"
        aria-valuemax="100"
        :aria-valuenow="state.progressPercent"
      >
        <div class="sd-document-loading-overlay__progress-track v2-document-loading-overlay__progress-track">
          <div
            class="sd-document-loading-overlay__progress-bar v2-document-loading-overlay__progress-bar"
            :style="{ width: state.progressPercent + '%' }"
          ></div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
:global(.superdoc[data-v2-blocking-load='true']) {
  width: 100%;
}

:global(.superdoc[data-v2-blocking-load='true'] > .superdoc__layers) {
  width: 100%;
}

:global(.sd-document-editor[data-v2-blocking-load='true']) {
  min-height: 220px;
}

.sd-document-loading-overlay {
  position: absolute;
  top: min(var(--sd-ui-loader-offset-top, 132px), max(12px, 10%));
  inset-inline: 0;
  width: var(--sd-ui-loader-width, 420px);
  max-width: calc(100% - 48px);
  margin-inline: auto;
  z-index: var(--sd-ui-loader-z-index, 20);
  pointer-events: none;
}

.sd-document-loading-overlay__panel {
  display: grid;
  gap: var(--sd-ui-loader-gap, 12px);
  width: 100%;
  padding: var(--sd-ui-loader-padding, 20px 24px);
  border-radius: var(--sd-ui-loader-radius, 14px);
  background: var(--sd-ui-loader-bg, color-mix(in srgb, var(--sd-ui-bg, #ffffff) 96%, transparent));
  box-shadow: var(--sd-ui-loader-shadow, var(--sd-ui-shadow, 0 4px 12px rgba(0, 0, 0, 0.12)));
  border: 1px solid var(--sd-ui-loader-border, var(--sd-ui-border, #dbdbdb));
  font-family: var(--sd-ui-font-family, system-ui, sans-serif);
}

.sd-document-loading-overlay__title {
  margin: 0;
  font-size: var(--sd-ui-loader-title-size, 18px);
  font-weight: var(--sd-ui-loader-title-weight, 600);
  color: var(--sd-ui-loader-title-color, var(--sd-ui-text, #47484a));
}

.sd-document-loading-overlay--failed .sd-document-loading-overlay__title {
  color: var(--sd-ui-loader-failed-title-color, var(--sd-ui-danger, #b42318));
}

.sd-document-loading-overlay--failed .sd-document-loading-overlay__panel {
  border-color: var(
    --sd-ui-loader-failed-border,
    color-mix(in srgb, var(--sd-ui-danger, #b42318) 35%, var(--sd-ui-border, #dbdbdb))
  );
}

.sd-document-loading-overlay__message {
  margin: 0;
  font-size: var(--sd-ui-loader-message-size, 14px);
  line-height: var(--sd-ui-loader-message-line-height, 1.5);
  color: var(--sd-ui-loader-message-color, var(--sd-ui-text-muted, #666666));
}

.sd-document-loading-overlay__meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--sd-ui-loader-meta-gap, 12px);
}

.sd-document-loading-overlay__progress-label {
  font-size: var(--sd-ui-loader-meta-size, 12px);
  font-weight: var(--sd-ui-loader-meta-weight, 600);
  letter-spacing: 0.02em;
  text-transform: uppercase;
  color: var(--sd-ui-loader-meta-color, var(--sd-ui-text-muted, #666666));
}

.sd-document-loading-overlay__progress-value {
  font-size: var(--sd-ui-loader-value-size, 13px);
  font-weight: var(--sd-ui-loader-value-weight, 600);
  color: var(--sd-ui-loader-value-color, var(--sd-ui-text, #47484a));
}

.sd-document-loading-overlay__progress {
  width: 100%;
  display: block;
}

.sd-document-loading-overlay__progress-track {
  position: relative;
  width: 100%;
  height: var(--sd-ui-loader-progress-height, 8px);
  overflow: hidden;
  border-radius: var(--sd-ui-loader-progress-radius, 999px);
  background: var(--sd-ui-loader-progress-track-bg, color-mix(in srgb, var(--sd-ui-border, #dbdbdb) 45%, transparent));
}

.sd-document-loading-overlay__progress-bar {
  height: 100%;
  width: 0%;
  border-radius: inherit;
  background: var(
    --sd-ui-loader-progress-bar-bg,
    linear-gradient(90deg, var(--sd-ui-action, #4f46e5), color-mix(in srgb, var(--sd-ui-action, #4f46e5) 72%, white))
  );
  transition: width 180ms ease;
}
</style>
