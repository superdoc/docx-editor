<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import type { linkInput } from '../../ui-strings/linkInput.js';
import FormButton from '../ui/FormButton.vue';
import FormTextInput from '../ui/FormTextInput.vue';
import Icon from '../ui/Icon.vue';
import PopoverLayout from '../ui/PopoverLayout.vue';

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
    wrapBody?: boolean;
    showRemoveIcon?: boolean;
    classes?: {
      title?: string;
      body?: string;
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
      removeIcon?: string;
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
    :wrap-body="wrapBody && mode !== 'anchor'"
    :body-class="classes.body"
    :actions-class="classes.actions"
    :density="density"
    :trap-keys="trapKeys"
    @cancel="emit('cancel')"
  >
    <div v-if="mode === 'anchor'" class="sd-link-popover__anchor go-to-anchor" :class="classes.anchor">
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
        :aria-label="translate('textPlaceholder')"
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
          :aria-label="translate('urlPlaceholder')"
          spellcheck="false"
          data-sd-link-url
          @keydown.enter.stop.prevent="emit('apply')"
        >
          <template #leading>
            <Icon id="link-address" class="sd-link-popover__link-icon" :class="classes.icon" />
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
          <Icon id="open-link" :size="12" />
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
        <span v-if="showRemoveIcon" class="sd-link-popover__remove-icon" :class="classes.removeIcon">
          <Icon id="close" />
        </span>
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

.sd-link-popover__remove-icon {
  display: inline-flex;
  flex: none;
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

.sd-link-popover__anchor a {
  color: inherit;
  font-size: var(--sd-ui-font-size-400, 14px);
  text-decoration: underline;
  cursor: pointer;
}

.sd-link-popover__message {
  margin: 0;
  font-size: var(--sd-ui-font-size-200, 12px);
}

.sd-link-popover__message--error {
  color: var(--sd-ui-danger, #b42318);
}
</style>
