<script setup lang="ts" generic="T extends string | number | boolean">
const model = defineModel<T | null>();

defineProps<{ value: T }>();
</script>

<template>
  <input v-model="model" type="radio" class="sd-form-radio" :value="value" />
</template>
