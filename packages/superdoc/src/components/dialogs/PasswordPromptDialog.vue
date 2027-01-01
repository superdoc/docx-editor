<script setup lang="ts">
import { ref, computed } from 'vue';
import type { PropType } from 'vue';
import type {
  PasswordPromptHandle,
  SurfaceComponentProps,
  SurfaceMode,
  SurfaceRequest,
} from '../../core/types/index.js';
import { useUiLang } from '../../composables/use-ui-lang.js';
import DialogLayout from '@superdoc/common/components/ui/DialogLayout.vue';
import FormTextInput from '@superdoc/common/components/ui/FormTextInput.vue';

const props = defineProps({
  surfaceId: { type: String, default: '' },
  mode: { type: String as PropType<SurfaceMode>, default: 'dialog' },
  request: { type: Object as PropType<SurfaceRequest>, default: () => ({}) },
  resolve: { type: Function as PropType<SurfaceComponentProps['resolve']>, default: () => {} },
  close: { type: Function as PropType<SurfaceComponentProps['close']>, default: () => {} },
  passwordPrompt: { type: Object as PropType<PasswordPromptHandle>, required: true },
});

const uiLang = useUiLang();
const field = ref<InstanceType<typeof FormTextInput> | null>(null);
const password = ref('');
const isBusy = ref(false);
const isInvalid = ref(props.passwordPrompt.errorCode === 'DOCX_PASSWORD_INVALID');
const errorMessage = ref(isInvalid.value ? props.passwordPrompt.texts.invalidMessage : '');

const heading = computed(() =>
  isInvalid.value ? props.passwordPrompt.texts.invalidTitle : props.passwordPrompt.texts.title,
);

const canSubmit = computed(() => password.value.length > 0 && !isBusy.value);

async function handleSubmit() {
  if (!canSubmit.value) return;

  field.value?.focus();
  isBusy.value = true;
  errorMessage.value = '';

  const result = await props.passwordPrompt.attemptPassword(password.value);

  if (result.success) {
    props.resolve({ password: password.value });
    return;
  }

  isBusy.value = false;
  password.value = '';

  isInvalid.value = result.errorCode === 'DOCX_PASSWORD_INVALID';
  if (isInvalid.value) {
    errorMessage.value = props.passwordPrompt.texts.invalidMessage;
  } else if (result.errorCode === 'timeout') {
    errorMessage.value = props.passwordPrompt.texts.timeoutMessage;
  } else {
    errorMessage.value = props.passwordPrompt.texts.genericErrorMessage;
  }
}

function handleCancel() {
  props.close('user-cancelled');
}
</script>

<template>
  <DialogLayout
    class="sd-password-prompt"
    :lang="uiLang.surface"
    :title="heading"
    :title-id="`sd-password-prompt-heading-${surfaceId}`"
    :classes="{ title: 'sd-password-prompt__heading', footer: 'sd-password-prompt__actions' }"
    :secondary-label="passwordPrompt.texts.cancelLabel"
    :secondary-disabled="isBusy"
    :secondary-attrs="{ class: 'sd-password-prompt__btn sd-password-prompt__btn--cancel' }"
    :primary-label="isBusy ? passwordPrompt.texts.busyLabel : passwordPrompt.texts.submitLabel"
    :primary-disabled="!canSubmit"
    :primary-attrs="{ class: 'sd-password-prompt__btn sd-password-prompt__btn--submit' }"
    @primary="handleSubmit"
    @secondary="handleCancel"
  >
    <p class="sd-password-prompt__description">{{ passwordPrompt.texts.description }}</p>

    <FormTextInput
      ref="field"
      v-model="password"
      type="password"
      class="sd-password-prompt__field"
      input-class="sd-password-prompt__input"
      :placeholder="passwordPrompt.texts.placeholder"
      :readonly="isBusy"
      :aria-busy="isBusy"
      :aria-invalid="isInvalid && errorMessage ? 'true' : undefined"
      :aria-describedby="errorMessage ? `sd-password-error-${surfaceId}` : undefined"
      autocomplete="current-password"
      :aria-label="passwordPrompt.texts.inputAriaLabel"
      @keydown.enter.prevent="handleSubmit"
    />

    <div
      :id="`sd-password-error-${surfaceId}`"
      class="sd-password-prompt__error"
      aria-live="assertive"
      aria-atomic="true"
    >
      {{ errorMessage }}
    </div>
  </DialogLayout>
</template>

<style scoped>
.sd-password-prompt {
  --sd-ui-dialog-body-gap: var(--sd-ui-password-prompt-gap, 12px);
  --sd-ui-dialog-footer-gap: var(--sd-ui-password-prompt-actions-gap, 8px);
  --sd-ui-dialog-title-font-size: var(--sd-ui-password-prompt-heading-size, 15px);
  --sd-ui-dialog-title-font-weight: var(--sd-ui-password-prompt-heading-weight, 600);
  --sd-ui-input-font-size: var(--sd-ui-password-prompt-input-size, 14px);
  --sd-ui-input-text: var(--sd-ui-password-prompt-input-color, var(--sd-ui-text));
  --sd-ui-input-bg: var(--sd-ui-password-prompt-input-bg, #fff);
  --sd-ui-input-border: var(--sd-ui-password-prompt-input-border, var(--sd-ui-field-border));
  --sd-ui-input-radius: var(--sd-ui-password-prompt-input-radius, 4px);
  --sd-ui-input-focus-border: var(--sd-ui-password-prompt-input-focus-border, var(--sd-ui-action));
  --sd-ui-button-padding: var(--sd-ui-password-prompt-btn-padding, 6px 16px);
  --sd-ui-button-font-size: var(--sd-ui-password-prompt-btn-size, 14px);
  --sd-ui-button-radius: var(--sd-ui-password-prompt-btn-radius, 4px);
  --sd-ui-button-disabled-opacity: var(--sd-ui-password-prompt-btn-disabled-opacity, 0.5);
  --sd-ui-button-secondary-bg: var(--sd-ui-password-prompt-cancel-bg, transparent);
  --sd-ui-button-secondary-border: var(--sd-ui-password-prompt-cancel-border, var(--sd-ui-border));
  --sd-ui-button-secondary-text: var(--sd-ui-password-prompt-cancel-color, var(--sd-ui-text));
  --sd-ui-button-secondary-hover-bg: var(--sd-ui-password-prompt-cancel-hover-bg, var(--sd-color-gray-100, #f5f5f5));
  --sd-ui-button-primary-bg: var(--sd-ui-password-prompt-submit-bg, var(--sd-ui-action));
  --sd-ui-button-primary-text: var(--sd-ui-password-prompt-submit-color, var(--sd-ui-action-text, #fff));
  --sd-ui-button-primary-hover-bg: var(--sd-ui-password-prompt-submit-hover-bg, var(--sd-ui-action-hover));
}

.sd-password-prompt :deep(.sd-dialog-title) {
  color: var(--sd-ui-password-prompt-heading-color, var(--sd-ui-text));
}

.sd-password-prompt :deep(.sd-password-prompt__btn--submit) {
  border-color: var(--sd-ui-password-prompt-submit-border, var(--sd-ui-action));
}

.sd-password-prompt__description {
  margin: 0;
  font-size: var(--sd-ui-password-prompt-description-size, 14px);
  line-height: 1.5;
  color: var(--sd-ui-password-prompt-description-color, var(--sd-ui-text));
}

.sd-password-prompt .sd-password-prompt__field {
  height: auto;
  padding: var(--sd-ui-password-prompt-input-padding, 8px 10px);
}

.sd-password-prompt .sd-password-prompt__field:has([readonly]):not(:focus-within) {
  opacity: var(--sd-ui-password-prompt-input-disabled-opacity, 0.6);
}

.sd-password-prompt__error {
  margin: 0;
  font-size: var(--sd-ui-password-prompt-error-size, 13px);
  color: var(--sd-ui-password-prompt-error-color, #e52215);
}

.sd-password-prompt__error:empty {
  position: absolute;
  width: 1px;
  height: 1px;
}
@media (max-height: 300px) {
  .sd-password-prompt {
    --sd-ui-dialog-header-padding: 6px 12px;
    --sd-ui-dialog-body-padding: 8px 12px;
    --sd-ui-dialog-body-gap: min(var(--sd-ui-password-prompt-gap, 12px), 6px);
    --sd-ui-dialog-footer-padding: 6px 12px;
  }
}
</style>
