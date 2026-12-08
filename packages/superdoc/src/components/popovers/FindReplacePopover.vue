<script setup lang="ts">
import { ref, onMounted, onBeforeUnmount, computed, watch } from 'vue';
import type { PropType } from 'vue';
import type { FindReplaceHandle, SurfaceComponentProps, SurfaceMode, SurfaceRequest } from '../../core/types/index.js';
import { useUiLang } from '../../composables/use-ui-lang.js';
import FormButton from '@superdoc/common/components/ui/FormButton.vue';
import FormTextInput from '@superdoc/common/components/ui/FormTextInput.vue';
import Icon from '@superdoc/common/components/ui/Icon.vue';

const props = defineProps({
  surfaceId: { type: String, default: '' },
  mode: { type: String as PropType<SurfaceMode>, default: 'floating' },
  request: { type: Object as PropType<SurfaceRequest>, default: () => ({}) },
  resolve: { type: Function as PropType<SurfaceComponentProps['resolve']>, default: () => {} },
  close: { type: Function as PropType<SurfaceComponentProps['close']>, default: () => {} },
  findReplace: { type: Object as PropType<FindReplaceHandle>, required: true },
  isSearchSettled: { type: Function as PropType<() => boolean>, default: () => true },
});

const uiLang = useUiLang();
const findInputRef = ref<InstanceType<typeof FormTextInput> | null>(null);

const replaceDisabled = computed(() => {
  const fr = props.findReplace;
  if (!fr.hasMatches?.value) return true;
  if (fr.replacePending?.value === true) return true;
  if (fr.canReplace && fr.canReplace.value === false) return true;
  return false;
});
const replaceAllDisabled = computed(() => {
  if (replaceDisabled.value) return true;
  const fr = props.findReplace;
  if (fr.canReplaceAll && fr.canReplaceAll.value === false) return true;
  return false;
});

const showIgnoreDiacritics = computed(() => props.findReplace.ignoreDiacriticsSupported?.value !== false);
const showReplaceControls = computed(
  () => props.findReplace.replaceEnabled && props.findReplace.replaceCanMutate?.value !== false,
);
const showRegexToggle = computed(() => props.findReplace.regexSupported?.value === true);
const searchErrorText = computed(() => props.findReplace.searchError?.value ?? null);

const MATCH_STATUS_QUIET_PERIOD_MS = 500;
const visibleMatchLabel = computed(() =>
  props.findReplace.findQuery.value && !searchErrorText.value ? props.findReplace.matchLabel.value : '',
);
const searchSettled = computed(() => props.isSearchSettled());
const matchStatus = ref('');
let matchStatusTimer: ReturnType<typeof setTimeout> | undefined;
function announceSettledMatchLabel() {
  clearTimeout(matchStatusTimer);
  matchStatusTimer = setTimeout(() => {
    if (searchSettled.value) matchStatus.value = visibleMatchLabel.value;
  }, MATCH_STATUS_QUIET_PERIOD_MS);
}
function clearStatusAndAnnounceNewSearch() {
  matchStatus.value = '';
  announceSettledMatchLabel();
}
watch(
  () => [
    props.findReplace.findQuery.value,
    props.findReplace.caseSensitive.value,
    props.findReplace.ignoreDiacritics.value,
    props.findReplace.regex.value,
  ],
  clearStatusAndAnnounceNewSearch,
  { immediate: true },
);
watch([visibleMatchLabel, searchSettled], announceSettledMatchLabel);
onBeforeUnmount(() => clearTimeout(matchStatusTimer));

function handleFindKeydown(e: KeyboardEvent) {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    handleGoNext();
  } else if (e.key === 'Enter' && e.shiftKey) {
    e.preventDefault();
    handleGoPrev();
  }
}

function handleGoNext() {
  props.findReplace.goNext();
  focusFindInput();
}

function handleGoPrev() {
  props.findReplace.goPrev();
  focusFindInput();
}

function handleClose() {
  props.findReplace.close('user-closed');
}

function handleFindInput(event: Event) {
  if (event.target instanceof HTMLInputElement) props.findReplace.findQuery.value = event.target.value;
}

function handleReplaceInput(event: Event) {
  if (event.target instanceof HTMLInputElement) props.findReplace.replaceText.value = event.target.value;
}

function collectScrollableAncestors(element: HTMLElement) {
  const result: Element[] = [];
  let cur = element.parentElement;
  while (cur) {
    const style = cur.ownerDocument?.defaultView?.getComputedStyle?.(cur);
    if (style) {
      const overflow = `${style.overflowY} ${style.overflowX}`;
      if (overflow.includes('auto') || overflow.includes('scroll')) {
        result.push(cur);
      }
    }
    cur = cur.parentElement;
  }
  const root = element.ownerDocument.scrollingElement;
  if (root && !result.includes(root)) result.push(root);
  return result;
}

function focusFindInput() {
  const input = findInputRef.value?.input;
  if (!input) return;
  // SD-3045: Focusing an off-screen element makes the browser scroll it back into view.
  const scrollables = collectScrollableAncestors(input);
  const saved = scrollables.map((el) => ({ el, top: el.scrollTop, left: el.scrollLeft }));
  input.focus({ preventScroll: true });
  for (const { el, top, left } of saved) {
    if (el.scrollTop !== top) el.scrollTop = top;
    if (el.scrollLeft !== left) el.scrollLeft = left;
  }
}

onMounted(() => {
  props.findReplace.registerFocusFn(focusFindInput);
});
</script>

<template>
  <div class="sd-find-replace" :lang="uiLang.surface" @keydown.esc.stop="handleClose">
    <div class="sd-find-replace__row">
      <FormButton
        v-if="showReplaceControls"
        variant="icon"
        class="sd-find-replace__btn sd-find-replace__btn--expander"
        :class="{ 'sd-find-replace__btn--expander-open': findReplace.showReplace.value }"
        :title="findReplace.texts.toggleReplaceLabel"
        :aria-label="findReplace.texts.toggleReplaceAriaLabel"
        :aria-expanded="findReplace.showReplace.value ? 'true' : 'false'"
        @click="findReplace.showReplace.value = !findReplace.showReplace.value"
      >
        <Icon id="find-toggle-replace" :size="14" class="sd-find-replace__expander-icon" />
      </FormButton>

      <div class="sd-find-replace__field" :class="{ 'sd-find-replace__field--error': searchErrorText }">
        <Icon id="find-search" :size="15" class="sd-find-replace__search-icon" />
        <FormTextInput
          ref="findInputRef"
          variant="bare"
          :model-value="findReplace.findQuery.value"
          @input="handleFindInput"
          class="sd-find-replace__input sd-find-replace__input--search"
          spellcheck="false"
          data-sd-autofocus
          :placeholder="findReplace.texts.findPlaceholder"
          :aria-label="findReplace.texts.findAriaLabel"
          @keydown="handleFindKeydown"
        />
        <span v-if="visibleMatchLabel" class="sd-find-replace__count" aria-hidden="true">{{ visibleMatchLabel }}</span>
        <FormButton
          variant="text"
          class="sd-find-replace__btn sd-find-replace__btn--toggle"
          :class="{ 'sd-find-replace__btn--active': findReplace.caseSensitive.value }"
          :title="findReplace.texts.matchCaseAriaLabel"
          :aria-label="findReplace.texts.matchCaseAriaLabel"
          :aria-pressed="findReplace.caseSensitive.value ? 'true' : 'false'"
          @mousedown.prevent
          @click="findReplace.caseSensitive.value = !findReplace.caseSensitive.value"
        >
          {{ findReplace.texts.matchCaseLabel }}
        </FormButton>
        <FormButton
          v-if="showIgnoreDiacritics"
          variant="text"
          class="sd-find-replace__btn sd-find-replace__btn--toggle"
          :class="{ 'sd-find-replace__btn--active': findReplace.ignoreDiacritics.value }"
          :title="findReplace.texts.ignoreDiacriticsAriaLabel"
          :aria-label="findReplace.texts.ignoreDiacriticsAriaLabel"
          :aria-pressed="findReplace.ignoreDiacritics.value ? 'true' : 'false'"
          @mousedown.prevent
          @click="findReplace.ignoreDiacritics.value = !findReplace.ignoreDiacritics.value"
        >
          {{ findReplace.texts.ignoreDiacriticsLabel }}
        </FormButton>
        <FormButton
          v-if="showRegexToggle"
          variant="text"
          class="sd-find-replace__btn sd-find-replace__btn--toggle"
          :class="{ 'sd-find-replace__btn--active': findReplace.regex.value }"
          :title="findReplace.texts.regexAriaLabel"
          :aria-label="findReplace.texts.regexAriaLabel"
          :aria-pressed="findReplace.regex.value ? 'true' : 'false'"
          @mousedown.prevent
          @click="findReplace.regex.value = !findReplace.regex.value"
        >
          {{ findReplace.texts.regexLabel }}
        </FormButton>
      </div>

      <div class="sd-find-replace__nav">
        <FormButton
          variant="icon"
          class="sd-find-replace__btn sd-find-replace__btn--icon"
          :disabled="!findReplace.hasMatches.value"
          :title="findReplace.texts.previousMatchLabel"
          :aria-label="findReplace.texts.previousMatchAriaLabel"
          @click="handleGoPrev()"
        >
          <Icon id="find-previous" :size="16" />
        </FormButton>
        <FormButton
          variant="icon"
          class="sd-find-replace__btn sd-find-replace__btn--icon"
          :disabled="!findReplace.hasMatches.value"
          :title="findReplace.texts.nextMatchLabel"
          :aria-label="findReplace.texts.nextMatchAriaLabel"
          @click="handleGoNext()"
        >
          <Icon id="find-next" :size="16" />
        </FormButton>
        <span class="sd-find-replace__divider" aria-hidden="true"></span>
        <FormButton
          variant="icon"
          class="sd-find-replace__btn sd-find-replace__btn--icon"
          :title="findReplace.texts.closeLabel"
          :aria-label="findReplace.texts.closeAriaLabel"
          @click="handleClose"
        >
          <Icon id="find-close" :size="16" />
        </FormButton>
      </div>
    </div>

    <div v-if="findReplace.showReplace.value && showReplaceControls" class="sd-find-replace__row">
      <span class="sd-find-replace__row-indent" aria-hidden="true"></span>
      <div class="sd-find-replace__field sd-find-replace__field--replace">
        <FormTextInput
          variant="bare"
          :model-value="findReplace.replaceText.value"
          @input="handleReplaceInput"
          class="sd-find-replace__input"
          spellcheck="false"
          :placeholder="findReplace.texts.replacePlaceholder"
          :aria-label="findReplace.texts.replaceAriaLabel"
          @keydown.enter.prevent="findReplace.replaceCurrent()"
        />
      </div>

      <div class="sd-find-replace__nav sd-find-replace__nav--actions">
        <FormButton
          variant="pill"
          class="sd-find-replace__btn sd-find-replace__btn--action"
          :disabled="replaceDisabled"
          :title="findReplace.texts.replaceLabel"
          @click="findReplace.replaceCurrent()"
        >
          {{ findReplace.texts.replaceLabel }}
        </FormButton>
        <FormButton
          variant="pill"
          class="sd-find-replace__btn sd-find-replace__btn--action"
          :disabled="replaceAllDisabled"
          :title="findReplace.texts.replaceAllLabel"
          @click="findReplace.replaceAll()"
        >
          {{ findReplace.texts.replaceAllLabel }}
        </FormButton>
      </div>
    </div>

    <span class="sd-find-replace__status" role="status" aria-live="polite" aria-atomic="true">{{ matchStatus }}</span>

    <div v-if="searchErrorText" class="sd-find-replace__error" role="alert">
      <span v-if="showReplaceControls" class="sd-find-replace__row-indent" aria-hidden="true"></span>
      <span class="sd-find-replace__error-text">{{ searchErrorText }}</span>
    </div>
  </div>
</template>

<style scoped>
.sd-find-replace {
  display: flex;
  flex-direction: column;
  gap: var(--sd-ui-find-replace-gap, 6px);
  /* One-row layout: the field shares its row with the query toggles and nav,
     so it needs room to breathe before the query starts truncating. */
  min-width: min(var(--sd-ui-find-replace-min-width, 380px), 100%);
}

/* In a narrow surface the buttons wrap to a second line, so the query stays
   visible next to the count and the toggles. */
.sd-find-replace__row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--sd-ui-find-replace-gap, 6px);
}

/* Mirrors the expander's footprint so the replace field and the error line
   align with the find field. */
.sd-find-replace__row-indent {
  flex: 0 0 var(--sd-ui-find-replace-expander-size, 24px);
}

/* The field carries the border; the input inside is naked so the count and
   the query toggles sit visually inside the control. The field's basis is its
   content, so the buttons wrap before the query loses its preferred width to
   the count label and toggles. */
.sd-find-replace__field {
  flex: 1 1 auto;
  min-width: 0;
  max-width: 100%;
  display: flex;
  align-items: center;
  height: var(--sd-ui-find-replace-input-height, 32px);
  padding: 0 4px 0 10px;
  background: var(--sd-ui-find-replace-input-bg, #fff);
  border: 1px solid var(--sd-ui-find-replace-input-border, var(--sd-ui-border));
  border-radius: var(--sd-ui-find-replace-input-radius, 6px);
  box-sizing: border-box;
  transition:
    border-color 0.12s ease-out,
    box-shadow 0.12s ease-out;
}

/* Beside the expander, the field must fit next to it on the same line. */
.sd-find-replace__btn--expander + .sd-find-replace__field {
  max-width: calc(100% - var(--sd-ui-find-replace-expander-size, 24px) - var(--sd-ui-find-replace-gap, 6px));
}

.sd-find-replace__field--replace {
  flex-basis: min(112px, 100% - 30px);
}

.sd-find-replace__field:focus-within {
  border-color: var(--sd-ui-find-replace-input-focus-border, var(--sd-ui-action));
  box-shadow: 0 0 0 3px
    var(--sd-ui-find-replace-input-focus-ring, color-mix(in srgb, var(--sd-ui-action) 15%, transparent));
}

.sd-find-replace__field--error,
.sd-find-replace__field--error:focus-within {
  border-color: var(--sd-ui-find-replace-error-color, #b3261e);
}

.sd-find-replace__field--error:focus-within {
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--sd-ui-find-replace-error-color, #b3261e) 12%, transparent);
}

.sd-find-replace__search-icon {
  color: var(--sd-ui-find-replace-search-icon-color, #9ca3af);
  flex-shrink: 0;
  margin-right: 6px;
}

.sd-find-replace__input {
  flex: 1 1 auto;
  width: 80px;
  min-width: 0;
  height: 100%;
  padding: 0;
  font-size: var(--sd-ui-find-replace-input-font-size, 14px);
  font-family: inherit;
  color: var(--sd-ui-text);
  background: transparent;
  border: none;
  outline: none;
}

.sd-find-replace__status {
  position: absolute;
  width: 1px;
  height: 1px;
  margin: -1px;
  padding: 0;
  border: 0;
  overflow: hidden;
  clip: rect(0 0 0 0);
  clip-path: inset(50%);
  white-space: nowrap;
}

.sd-find-replace__count {
  font-size: var(--sd-ui-find-replace-count-font-size, 12px);
  color: var(--sd-ui-find-replace-count-color, #6b7280);
  pointer-events: none;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
  letter-spacing: 0.01em;
  padding: 0 5px 0 4px;
  flex-shrink: 0;
}

.sd-find-replace__divider {
  width: 1px;
  height: 16px;
  margin: 0 4px;
  background: var(--sd-ui-find-replace-input-border, var(--sd-ui-border));
  flex-shrink: 0;
}

.sd-find-replace__nav {
  display: flex;
  align-items: center;
  gap: var(--sd-ui-find-replace-nav-gap, 2px);
  flex-shrink: 0;
  margin-left: auto;
}

.sd-find-replace__nav--actions {
  gap: var(--sd-ui-find-replace-gap, 6px);
}

.sd-find-replace__btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-family: inherit;
  cursor: pointer;
  border: none;
  background: transparent;
  color: var(--sd-ui-find-replace-btn-color, var(--sd-ui-text));
  transition:
    background-color 0.12s ease-out,
    color 0.12s ease-out,
    border-color 0.12s ease-out,
    transform 90ms ease-out;
}

.sd-find-replace__btn:active:not(:disabled) {
  transform: scale(0.96);
}

.sd-find-replace__btn:focus-visible {
  outline: 2px solid var(--sd-ui-action);
  outline-offset: 1px;
}

.sd-find-replace__btn:disabled {
  opacity: var(--sd-ui-find-replace-btn-disabled-opacity, 0.4);
  cursor: not-allowed;
}

.sd-find-replace__btn--icon {
  width: var(--sd-ui-find-replace-btn-size, 28px);
  height: var(--sd-ui-find-replace-btn-size, 28px);
  border-radius: var(--sd-ui-find-replace-btn-radius, 6px);
  color: var(--sd-ui-find-replace-btn-color, #4b5563);
}

.sd-find-replace__btn--icon:hover:not(:disabled) {
  background: var(--sd-ui-find-replace-btn-hover-bg, color-mix(in srgb, currentColor 8%, transparent));
}

.sd-find-replace__btn--expander {
  width: var(--sd-ui-find-replace-expander-size, 24px);
  height: var(--sd-ui-find-replace-expander-size, 24px);
  border-radius: var(--sd-ui-find-replace-btn-radius, 6px);
  color: var(--sd-ui-find-replace-count-color, #6b7280);
  flex-shrink: 0;
}

.sd-find-replace__btn--expander:hover:not(:disabled) {
  background: var(--sd-ui-find-replace-btn-hover-bg, color-mix(in srgb, currentColor 8%, transparent));
  color: var(--sd-ui-find-replace-btn-color, var(--sd-ui-text));
}

.sd-find-replace__expander-icon {
  transition: transform 0.16s ease-out;
}

.sd-find-replace__btn--expander-open .sd-find-replace__expander-icon {
  transform: rotate(90deg);
}

/* Query-scoped toggles inside the field (match case / diacritics / regex).
   Kept compact so they never crowd the query text. */
.sd-find-replace__btn--toggle {
  height: 20px;
  min-width: 20px;
  padding: var(--sd-ui-find-replace-btn-toggle-padding, 0 3px);
  font-size: var(--sd-ui-find-replace-btn-toggle-font-size, 11px);
  letter-spacing: 0.01em;
  border-radius: calc(var(--sd-ui-find-replace-input-radius, 6px) - 2px);
  border: 1px solid transparent;
  color: var(--sd-ui-find-replace-count-color, #6b7280);
  flex-shrink: 0;
}

.sd-find-replace__btn--toggle + .sd-find-replace__btn--toggle {
  margin-left: 1px;
}

.sd-find-replace__btn--toggle:hover:not(:disabled) {
  background: var(--sd-ui-find-replace-btn-hover-bg, color-mix(in srgb, currentColor 8%, transparent));
  color: var(--sd-ui-find-replace-btn-color, var(--sd-ui-text));
}

.sd-find-replace__btn--active,
.sd-find-replace__btn--active:hover:not(:disabled) {
  background: var(--sd-ui-find-replace-toggle-active-bg, color-mix(in srgb, var(--sd-ui-action) 12%, transparent));
  border-color: var(
    --sd-ui-find-replace-toggle-active-border,
    color-mix(in srgb, var(--sd-ui-action) 30%, transparent)
  );
  color: var(--sd-ui-find-replace-toggle-active-color, var(--sd-ui-action));
}

.sd-find-replace__btn--action {
  height: var(--sd-ui-find-replace-btn-size, 28px);
  padding: var(--sd-ui-find-replace-action-btn-padding, 0 12px);
  font-size: var(--sd-ui-find-replace-count-font-size, 13px);
  letter-spacing: 0.01em;
  border-radius: var(--sd-ui-find-replace-btn-radius, 6px);
  background: var(--sd-ui-find-replace-action-btn-bg, var(--sd-ui-action));
  color: var(--sd-ui-find-replace-action-btn-color, #fff);
}

.sd-find-replace__btn--action:hover:not(:disabled) {
  background: var(
    --sd-ui-find-replace-action-btn-hover-bg,
    color-mix(in srgb, var(--sd-ui-find-replace-action-btn-bg, var(--sd-ui-action)) 88%, #000)
  );
}

.sd-find-replace__error {
  display: flex;
  align-items: center;
  gap: var(--sd-ui-find-replace-gap, 6px);
  color: var(--sd-ui-find-replace-error-color, #b3261e);
  font-size: var(--sd-ui-find-replace-error-font-size, 12px);
  letter-spacing: 0.01em;
  padding: var(--sd-ui-find-replace-error-padding, 0 2px);
  animation: sd-find-replace-error-in 0.16s ease-out;
}

.sd-find-replace__error-text {
  padding-left: 4px;
}

@keyframes sd-find-replace-error-in {
  from {
    opacity: 0;
    transform: translateY(-2px);
  }
  to {
    opacity: 1;
    transform: none;
  }
}

@media (prefers-reduced-motion: reduce) {
  .sd-find-replace__field,
  .sd-find-replace__btn,
  .sd-find-replace__expander-icon {
    transition: none;
  }

  .sd-find-replace__btn:active:not(:disabled) {
    transform: none;
  }

  .sd-find-replace__error {
    animation: none;
  }
}
</style>
