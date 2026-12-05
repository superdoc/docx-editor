<script setup lang="ts">
const model = defineModel<number>({ required: true });
</script>

<template>
  <input v-model.number="model" type="range" class="sd-form-range" />
</template>
