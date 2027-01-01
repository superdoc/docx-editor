<script setup lang="ts">
import { ref } from 'vue';

const input = ref<HTMLInputElement | null>(null);

defineExpose({ input, open: () => input.value?.click() });
</script>

<template>
  <input ref="input" type="file" class="sd-form-file-input" />
</template>
