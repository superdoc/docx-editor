<script setup lang="ts">
const model = defineModel<string>({ required: true });
</script>

<template>
  <input v-model="model" type="color" class="sd-form-color-input" />
</template>
