<script setup lang="ts">
import { computed } from 'vue';
import type { PropType } from 'vue';
import WhiteboardPage from './WhiteboardPage.vue';
import type {
  WhiteboardDropTarget,
  WhiteboardPageOffset,
  WhiteboardPageSize,
  WhiteboardPageView,
} from './whiteboard-types';

const props = defineProps({
  whiteboard: {
    type: Object as PropType<WhiteboardDropTarget>,
    required: true,
  },
  pages: {
    type: Array as PropType<WhiteboardPageView[]>,
    default: () => [],
  },
  pageSizes: {
    type: Object as PropType<Record<number, WhiteboardPageSize>>,
    default: () => ({}),
  },
  pageOffsets: {
    type: Object as PropType<Record<number, WhiteboardPageOffset>>,
    default: () => ({}),
  },
  enabled: {
    type: Boolean,
    default: true,
  },
  interactive: {
    type: Boolean as PropType<boolean | null>,
    default: null,
  },
  opacity: {
    type: Number,
    default: 1,
  },
});

const pointerActive = computed(() => (props.interactive == null ? props.enabled : props.interactive));
</script>

<template>
  <div
    class="whiteboard-layer sd-whiteboard-layer"
    aria-hidden="true"
    :style="{ opacity: opacity, pointerEvents: pointerActive ? 'auto' : 'none' }"
  >
    <WhiteboardPage
      v-for="page in pages"
      :key="page.pageIndex"
      :page="page"
      :page-size="pageSizes?.[page.pageIndex]"
      :page-offset="pageOffsets?.[page.pageIndex]"
      :whiteboard="whiteboard"
      :enabled="enabled"
    />
  </div>
</template>

<style scoped>
.whiteboard-layer {
  position: absolute;
  inset: 0;
  /* Base state is pointer-inert; the inline `pointerEvents` binding (driven by
     `pointerActive`) is the single source of truth for pointer ownership. */
  pointer-events: none;
}
</style>
