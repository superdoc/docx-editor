<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import type { linkInput } from '../../ui-strings/linkInput.js';
import FormButton from './FormButton.vue';
import FormTextInput from './FormTextInput.vue';
import PopoverLayout from './PopoverLayout.vue';

type LinkPopoverStringKey = keyof typeof linkInput;

const text = defineModel<string>('text', { default: '' });
const url = defineModel<string>('url', { default: '' });

const props = withDefaults(
  defineProps<{
    mode: 'add' | 'edit' | 'view' | 'anchor';
    translate: (key: LinkPopoverStringKey, params?: Record<string, string | number>) => string;
    canApply: boolean;
    openDisabled: boolean;
    applyTitle?: string;
    busy?: boolean;
    urlInvalid?: boolean;
    error?: string;
    status?: string;
    autofocus?: 'text' | 'url' | 'none';
    density?: 'default' | 'compact';
    trapKeys?: boolean;
    classes?: {
      title?: string;
      row?: string;
      textRow?: string;
      urlRow?: string;
      icon?: string;
      textIcon?: string;
      input?: string;
      inputInvalid?: string;
      open?: string;
      openDisabled?: string;
      actions?: string;
      remove?: string;
      apply?: string;
      applyDisabled?: string;
      message?: string;
      anchor?: string;
    };
  }>(),
  {
    busy: false,
    urlInvalid: false,
    error: '',
    status: '',
    autofocus: 'text',
    density: 'default',
    trapKeys: false,
    classes: () => ({}),
  },
);

const emit = defineEmits<{
  apply: [];
  remove: [];
  open: [];
  cancel: [];
  'go-to-anchor': [];
}>();

const TITLE_KEYS = {
  add: 'addLinkTitle',
  edit: 'editLinkTitle',
  view: 'linkDetailsTitle',
  anchor: 'pageAnchorTitle',
} as const satisfies Record<string, LinkPopoverStringKey>;

const title = computed(() => props.translate(TITLE_KEYS[props.mode]));
const titleClass = computed(() => ['link-title', props.classes.title].filter(Boolean).join(' '));
const readonly = computed(() => props.mode === 'view');
const fieldSize = computed(() => (props.density === 'compact' ? 'compact' : 'default'));
const anchorName = computed(() => (url.value.startsWith('#_') ? url.value.substring(2) : url.value));

const textInput = ref<InstanceType<typeof FormTextInput> | null>(null);
const urlInput = ref<InstanceType<typeof FormTextInput> | null>(null);

onMounted(() => {
  if (props.mode === 'anchor' || props.mode === 'view') return;
  if (props.autofocus === 'text') textInput.value?.focus();
  else if (props.autofocus === 'url') urlInput.value?.focus();
});
</script>

<template>
  <PopoverLayout
    class="sd-link-popover link-input-ctn"
    :title="title"
    :title-class="titleClass"
    :actions-class="classes.actions"
    :density="density"
    :trap-keys="trapKeys"
    @cancel="emit('cancel')"
  >
    <div v-if="mode === 'anchor'" class="go-to-anchor" :class="classes.anchor">
      <a href="#" @click.stop.prevent="emit('go-to-anchor')">{{ translate('goToAnchor', { anchor: anchorName }) }}</a>
    </div>

    <template v-else>
      <FormTextInput
        ref="textInput"
        v-model="text"
        name="text"
        :class="[classes.row, classes.textRow]"
        :input-class="classes.input"
        :size="fieldSize"
        :readonly="readonly"
        :placeholder="translate('textPlaceholder')"
        data-sd-link-text
        @keydown.enter.stop.prevent="emit('apply')"
      >
        <template #leading
          ><span class="sd-link-popover__text-icon" :class="[classes.icon, classes.textIcon]">T</span></template
        >
      </FormTextInput>

      <div class="sd-link-popover__url-row" :class="[classes.row, classes.urlRow]">
        <FormTextInput
          ref="urlInput"
          v-model="url"
          name="link"
          :input-class="[classes.input, urlInvalid && classes.inputInvalid].filter(Boolean).join(' ')"
          :size="fieldSize"
          :readonly="readonly"
          :invalid="urlInvalid"
          :placeholder="translate('urlPlaceholder')"
          spellcheck="false"
          data-sd-link-url
          @keydown.enter.stop.prevent="emit('apply')"
        >
          <template #leading>
            <svg
              class="sd-link-popover__link-icon"
              :class="classes.icon"
              viewBox="0 0 640 512"
              width="13"
              height="13"
              fill="currentColor"
            >
              <path
                d="M579.8 267.7c56.5-56.5 56.5-148 0-204.5c-50-50-128.8-56.5-186.3-15.4l-1.6 1.1c-14.4 10.3-17.7 30.3-7.4 44.6s30.3 17.7 44.6 7.4l1.6-1.1c32.1-22.9 76-19.3 103.8 8.6c31.5 31.5 31.5 82.5 0 114L422.3 334.8c-31.5 31.5-82.5 31.5-114 0c-27.9-27.9-31.5-71.8-8.6-103.8l1.1-1.6c10.3-14.4 6.9-34.4-7.4-44.6s-34.4-6.9-44.6 7.4l-1.1 1.6C206.5 251.2 213 330 263 380c56.5 56.5 148 56.5 204.5 0L579.8 267.7zM60.2 244.3c-56.5 56.5-56.5 148 0 204.5c50 50 128.8 56.5 186.3 15.4l1.6-1.1c14.4-10.3 17.7-30.3 7.4-44.6s-30.3-17.7-44.6-7.4l-1.6 1.1c-32.1 22.9-76 19.3-103.8-8.6C81.6 376 81.6 325 113.1 293.5L225.7 180.9c31.5-31.5 82.5-31.5 114 0c27.9 27.9 31.5 71.8 8.6 103.9l-1.1 1.6c-10.3 14.4-6.9 34.4 7.4 44.6s34.4 6.9 44.6-7.4l1.1-1.6C433.5 260.8 427 182 377 132c-56.5-56.5-148-56.5-204.5 0L60.2 244.3z"
              />
            </svg>
          </template>
        </FormTextInput>
        <button
          type="button"
          class="sd-link-popover__open"
          :class="[classes.open, openDisabled && classes.openDisabled]"
          :disabled="openDisabled"
          :title="translate('openLink')"
          :aria-label="translate('openLink')"
          data-item="btn-link-open"
          @click.stop.prevent="emit('open')"
        >
          <svg viewBox="0 0 512 512" width="12" height="12" fill="currentColor" aria-hidden="true">
            <path
              d="M320 0c-17.7 0-32 14.3-32 32s14.3 32 32 32l82.7 0L201.4 265.4c-12.5 12.5-12.5 32.8 0 45.3s32.8 12.5 45.3 0L448 109.3l0 82.7c0 17.7 14.3 32 32 32s32-14.3 32-32l0-160c0-17.7-14.3-32-32-32L320 0zM80 32C35.8 32 0 67.8 0 112L0 432c0 44.2 35.8 80 80 80l320 0c44.2 0 80-35.8 80-80l0-112c0-17.7-14.3-32-32-32s-32 14.3-32 32l0 112c0 8.8-7.2 16-16 16L80 448c-8.8 0-16-7.2-16-16l0-320c0-8.8 7.2-16 16-16l112 0c17.7 0 32-14.3 32-32s-14.3-32-32-32L80 32z"
            />
          </svg>
        </button>
      </div>
    </template>

    <p
      v-if="error"
      role="alert"
      class="sd-link-popover__message sd-link-popover__message--error"
      :class="classes.message"
    >
      {{ error }}
    </p>
    <p
      v-if="status"
      role="status"
      class="sd-link-popover__message sd-link-popover__message--error"
      :class="classes.message"
    >
      {{ status }}
    </p>

    <template v-if="mode === 'add' || mode === 'edit'" #actions>
      <FormButton
        v-if="mode === 'edit'"
        variant="secondary"
        :class="classes.remove"
        :size="fieldSize"
        :disabled="busy"
        data-item="btn-link-remove"
        data-sd-link-remove
        @click.stop.prevent="emit('remove')"
      >
        {{ translate('remove') }}
      </FormButton>
      <FormButton
        variant="primary"
        :class="[classes.apply, (!canApply || busy) && classes.applyDisabled]"
        :size="fieldSize"
        :disabled="!canApply || busy"
        :title="applyTitle"
        data-item="btn-link-apply"
        data-sd-link-apply
        @click.stop.prevent="emit('apply')"
      >
        {{ translate('apply') }}
      </FormButton>
    </template>
  </PopoverLayout>
</template>

<style scoped>
.sd-link-popover__text-icon {
  font-weight: var(--sd-ui-popover-title-font-weight, 600);
  font-size: var(--sd-ui-font-size-300, 13px);
  line-height: 1;
}

.sd-link-popover__link-icon {
  width: 13px;
  height: 13px;
}

.sd-link-popover__open svg {
  width: 12px;
  height: 12px;
}

.sd-link-popover__url-row {
  display: flex;
  align-items: center;
  gap: 6px;
}

.sd-link-popover__open {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  padding: 0;
  border: 1px solid transparent;
  border-radius: 50%;
  background: transparent;
  color: var(--sd-ui-menu-text-secondary, #5a5a63);
  cursor: pointer;
}

.sd-link-popover__open:hover:not(:disabled) {
  border-color: var(--sd-ui-menu-input-border, #d3d6dd);
  color: var(--sd-ui-action, #1355ff);
}

.sd-link-popover__open:focus-visible {
  outline: 2px solid var(--sd-ui-focus-ring, var(--sd-ui-action, #1355ff));
  outline-offset: 2px;
}

.sd-link-popover__open:disabled {
  cursor: not-allowed;
  opacity: 0.45;
}

.go-to-anchor a {
  color: inherit;
  font-size: var(--sd-ui-font-size-400, 14px);
  text-decoration: underline;
  cursor: pointer;
}

.sd-link-popover__message {
  margin: 0;
  font-size: 12px;
}

.sd-link-popover__message--error {
  color: var(--sd-ui-danger, #b42318);
}

.sd-link-popover.high-contrast {
  --sd-ui-input-border: var(--sd-ui-text, #47484a);
  --sd-ui-input-text: var(--sd-ui-text, #47484a);
  --sd-ui-input-icon-color: var(--sd-ui-text, #47484a);
}
</style>
