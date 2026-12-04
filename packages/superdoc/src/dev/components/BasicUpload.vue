<script setup lang="ts">
const emit = defineEmits<{
  'file-change': [file: File];
}>();

withDefaults(
  defineProps<{
    accept?: string;
  }>(),
  {
    accept: '.docx, .pdf, .html, .md',
  },
);

const onFileChange = (event: Event) => {
  const file = event.target instanceof HTMLInputElement ? event.target.files?.[0] : undefined;
  if (file) emit('file-change', file);
};
</script>

<template>
  <div>
    <input id="fileInput" type="file" aria-label="Open a document" :accept="accept" @change="onFileChange" />
  </div>
</template>
