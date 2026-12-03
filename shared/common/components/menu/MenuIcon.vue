<script setup lang="ts">
import Icon from '../ui/Icon.vue';
import { menuIconId } from '../../icons/registry';

defineProps<{ name?: string; size?: number }>();
</script>

<template>
  <Icon v-if="name" :id="menuIconId(name)" :size="size" />
</template>
