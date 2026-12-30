<script setup lang="ts">
import { computed } from 'vue';
import { builtInIcon, useIconOverrides } from '../../icons/registry';

const props = withDefaults(defineProps<{ id: string; size?: number | null }>(), { size: 13 });

const overrides = useIconOverrides();
const override = computed(() => overrides[props.id] ?? null);
const glyph = computed(() => (override.value === null ? builtInIcon(props.id) : null));
const hostStyle = computed(() => ({
  display: 'inline-flex',
  flex: 'none',
  ...(props.size === null ? {} : { width: `${props.size}px`, height: `${props.size}px` }),
}));
</script>

<template>
  <span v-if="override !== null" class="sd-icon" :style="hostStyle" aria-hidden="true" v-html="override"></span>
  <svg
    v-else-if="glyph"
    :viewBox="glyph.viewBox"
    :width="size ?? undefined"
    :height="size ?? undefined"
    :fill="glyph.strokeWidth ? 'none' : 'currentColor'"
    aria-hidden="true"
  >
    <template v-if="glyph.strokeWidth">
      <path
        v-for="d in glyph.paths"
        :key="d"
        :d="d"
        fill="none"
        stroke="currentColor"
        :stroke-width="glyph.strokeWidth"
        :stroke-linecap="glyph.strokeLinecap ?? 'round'"
        :stroke-linejoin="glyph.strokeLinejoin ?? 'round'"
      />
    </template>
    <template v-else>
      <path v-for="d in glyph.paths" :key="d" :d="d" />
    </template>
  </svg>
</template>
