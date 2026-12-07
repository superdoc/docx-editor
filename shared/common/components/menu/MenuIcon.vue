<script setup lang="ts">
import Icon from '../ui/Icon.vue';
import { menuIconId } from '../../icons/registry';

defineProps<{ name?: string; size?: number }>();
</script>

<template>
  <Icon v-if="name" class="sd-menu-icon" :id="menuIconId(name)" :size="size" />
</template>
