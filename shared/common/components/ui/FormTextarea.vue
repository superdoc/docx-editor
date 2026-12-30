<script setup lang="ts">
import { nextTick, onMounted, ref, watch } from 'vue';

const model = defineModel<string>({ default: '' });

const props = defineProps<{ minHeight?: number; maxHeight?: number }>();

const textarea = ref<HTMLTextAreaElement | null>(null);

function fit(): void {
  const element = textarea.value;
  if (!element || props.maxHeight === undefined) return;
  const min = props.minHeight ?? 0;
  element.style.height = `${min}px`;
  const scrollHeight = element.scrollHeight || min;
  element.style.height = `${Math.min(Math.max(scrollHeight, min), props.maxHeight)}px`;
  element.style.overflowY = scrollHeight > props.maxHeight ? 'auto' : 'hidden';
}

onMounted(() => nextTick(fit));
watch(model, () => nextTick(fit));

defineExpose({
  textarea,
  fit,
  focus: (options?: FocusOptions) => textarea.value?.focus(options),
});
</script>

<template>
  <textarea ref="textarea" v-model="model" class="sd-form-textarea" @input="fit" />
</template>

<style scoped>
:where(.sd-form-textarea) {
  box-sizing: border-box;
}
</style>
