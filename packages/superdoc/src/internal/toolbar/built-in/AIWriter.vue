<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from 'vue';
import type { PropType } from 'vue';
import type { SelectionTarget } from '@superdoc/document-api';
import FormButton from '@superdoc/common/components/ui/FormButton.vue';
import FormTextarea from '@superdoc/common/components/ui/FormTextarea.vue';
import { isPlainObject } from '../../../helpers/object-guards.js';
import { useSuperDocI18n } from '../../../composables/use-superdoc-i18n.js';

interface AiWriterDocument {
  replace?: (input: { target: SelectionTarget; text: string }) => unknown;
  insert?: (input: { target?: SelectionTarget; value: string; type: 'text' }) => unknown;
}

const DEFAULT_AI_ENDPOINT = 'https://sd-dev-express-gateway-i6xtm.ondigitalocean.app/insights';
const SYSTEM_PROMPT =
  'You are an expert copywriter and you are immersed in a document editor. Only write what is asked for.';

const props = defineProps({
  selectedText: {
    type: String,
    default: '',
  },
  target: {
    type: Object as PropType<SelectionTarget | null>,
    default: null,
  },
  doc: {
    type: Object as PropType<AiWriterDocument | null>,
    default: null,
  },
  apiKey: {
    type: String,
    default: '',
  },
  endpoint: {
    type: String,
    default: '',
  },
  restoreSelection: {
    type: Function as PropType<() => void>,
    default: null,
  },
  handleClose: {
    type: Function as PropType<() => void>,
    required: true,
  },
});

class AiWriterFailure extends Error {}

const { t } = useSuperDocI18n();
const promptText = ref('');
const isLoading = ref(false);
const errorMessage = ref('');
const textareaRef = ref<InstanceType<typeof FormTextarea> | null>(null);

const placeholderText = computed(() =>
  props.selectedText ? t('toolbar.aiPromptUpdate') : t('toolbar.aiPromptGenerate'),
);
const canSubmit = computed(() => promptText.value.trim().length > 0 && !isLoading.value);

onMounted(() => {
  nextTick(() => {
    textareaRef.value?.focus();
  });
});

function extractGeneratedText(payload: unknown): string {
  if (typeof payload === 'string') return payload;
  if (!isPlainObject(payload)) return '';

  const customPrompt = payload.custom_prompt;
  if (Array.isArray(customPrompt)) {
    const first: unknown = customPrompt[0];
    if (isPlainObject(first) && typeof first.value === 'string') return first.value;
  }
  if (isPlainObject(customPrompt) && typeof customPrompt.value === 'string') {
    return customPrompt.value;
  }
  if (typeof payload.value === 'string') return payload.value;
  if (typeof payload.text === 'string') return payload.text;
  return '';
}

async function requestAiText(prompt: string) {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (props.apiKey) headers['x-api-key'] = props.apiKey;

  const selectedText = props.selectedText.trim();
  const message = selectedText
    ? `Rewrite the following text: "${selectedText}" using these instructions: ${prompt}`
    : `Generate text based on the following prompt: ${prompt}`;

  const response = await fetch(props.endpoint || DEFAULT_AI_ENDPOINT, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      stream: false,
      context: SYSTEM_PROMPT,
      insights: [
        {
          type: 'custom_prompt',
          name: selectedText ? 'text_rewrite' : 'text_generation',
          message,
          format: [{ value: '' }],
        },
      ],
    }),
  });

  if (!response.ok) {
    console.warn(`[SuperDoc] AI Writer request failed with status ${response.status}.`);
    throw new AiWriterFailure(t('toolbar.aiRequestFailed', { status: response.status }));
  }

  const contentType = response.headers.get('content-type') || '';
  const payload = contentType.includes('application/json') ? await response.json() : await response.text();
  const generated = extractGeneratedText(payload).trim();
  if (!generated) throw new AiWriterFailure(t('toolbar.aiNoText'));
  return generated;
}

function receiptSucceeded(receipt: unknown) {
  if (!receipt || typeof receipt !== 'object') return true;
  if (('success' in receipt && receipt.success === false) || ('ok' in receipt && receipt.ok === false)) return false;
  return true;
}

function insertGeneratedText(text: string) {
  const doc = props.doc;
  if (!doc) throw new AiWriterFailure(t('toolbar.aiDocumentUnavailable'));

  props.restoreSelection?.();

  let receipt = null;
  let handled = false;
  if (props.selectedText && props.target && typeof doc.replace === 'function') {
    receipt = doc.replace({ target: props.target, text });
    handled = true;
  } else if (props.target && typeof doc.insert === 'function') {
    receipt = doc.insert({ target: props.target, value: text, type: 'text' });
    handled = true;
  } else if (typeof doc.insert === 'function') {
    receipt = doc.insert({ value: text, type: 'text' });
    handled = true;
  }

  if (!handled) throw new AiWriterFailure(t('toolbar.aiInsertUnavailable'));
  if (!receiptSucceeded(receipt)) throw new AiWriterFailure(t('toolbar.aiInsertFailed'));
}

function insertOrReport(text: string) {
  try {
    insertGeneratedText(text);
  } catch (error) {
    if (error instanceof AiWriterFailure) throw error;
    console.warn('[SuperDoc] AI Writer could not insert the generated text.', error);
    throw new AiWriterFailure(t('toolbar.aiInsertFailed'));
  }
}

async function handleSubmit() {
  if (!canSubmit.value) return;
  errorMessage.value = '';
  isLoading.value = true;
  try {
    const generatedText = await requestAiText(promptText.value.trim());
    insertOrReport(generatedText);
    props.handleClose();
  } catch (error) {
    if (error instanceof AiWriterFailure) {
      errorMessage.value = error.message;
    } else {
      console.warn('[SuperDoc] AI Writer failed.', error);
      errorMessage.value = t('toolbar.aiFailed');
    }
  } finally {
    isLoading.value = false;
  }
}

function handleKeydown(event: KeyboardEvent) {
  if (event.key !== 'Enter' || event.shiftKey) return;
  event.preventDefault();
  handleSubmit();
}
</script>

<template>
  <form class="sd-ai-writer" data-item="ai-writer" @submit.prevent="handleSubmit">
    <FormTextarea
      ref="textareaRef"
      v-model="promptText"
      class="sd-ai-writer__input"
      :placeholder="placeholderText"
      :aria-label="placeholderText"
      rows="4"
      @keydown="handleKeydown"
    />
    <div class="sd-ai-writer__footer">
      <p v-if="errorMessage" class="sd-ai-writer__error" role="alert">{{ errorMessage }}</p>
      <FormButton variant="pill" class="sd-ai-writer__submit" type="submit" :disabled="!canSubmit">
        {{ isLoading ? t('toolbar.aiGenerating') : t('toolbar.aiGenerate') }}
      </FormButton>
    </div>
  </form>
</template>

<style scoped>
.sd-ai-writer {
  width: 300px;
  padding: 12px;
  border: 1px solid var(--sd-ui-ai-writer-border, #7715b3);
  border-radius: var(--sd-ui-radius, 6px);
  background: var(--sd-ui-dropdown-bg, #fff);
  box-shadow: var(--sd-ui-ai-writer-shadow, 0 0 2px 2px #7715b366);
  box-sizing: border-box;
}

.sd-ai-writer__input {
  background: var(--sd-ui-dropdown-bg, #fff);
  width: 100%;
  min-height: 76px;
  resize: vertical;
  border: 1px solid var(--sd-ui-border, #dbdbdb);
  border-radius: var(--sd-ui-toolbar-control-radius, 4px);
  box-sizing: border-box;
  color: var(--sd-ui-text, #47484a);
  font-family: var(--sd-ui-font-family, Arial, Helvetica, sans-serif);
  font-size: var(--sd-ui-font-size-300, 13px);
  line-height: 1.4;
  outline: none;
  padding: 8px;
}

.sd-ai-writer__input:focus-visible {
  border-color: var(--sd-ui-action, #7715b3);
  box-shadow: 0 0 0 1px var(--sd-ui-action, #7715b3);
}

.sd-ai-writer__footer {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 10px;
}

.sd-ai-writer__error {
  flex: 1;
  margin: 0;
  color: var(--sd-ui-ai-writer-error-text, #b42318);
  font-size: var(--sd-ui-font-size-200, 12px);
  line-height: 1.3;
}

.sd-ai-writer__submit {
  border: 1px solid var(--sd-ui-action, #7715b3);
  border-radius: var(--sd-ui-toolbar-control-radius, 4px);
  background: var(--sd-ui-action, #7715b3);
  color: var(--sd-ui-ai-writer-submit-text, #fff);
  cursor: pointer;
  font-family: var(--sd-ui-font-family, Arial, Helvetica, sans-serif);
  font-size: var(--sd-ui-font-size-300, 13px);
  line-height: 1;
  padding: 7px 10px;
}

.sd-ai-writer__submit:disabled {
  cursor: default;
  opacity: 0.55;
}
</style>
