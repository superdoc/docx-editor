<script setup lang="ts">
import { inject, computed, ref, watch, onMounted, onBeforeUnmount } from 'vue';
import SurfaceDialog from './SurfaceDialog.vue';
import SurfaceFloating from './SurfaceFloating.vue';
import type { PropType } from 'vue';
import type { SurfaceManager } from '../../core/surface-manager.js';
import { usePortalTarget } from '../../core/theme/theme-scope.js';

const props = defineProps({
  geometryTarget: { type: Object as PropType<HTMLElement | null>, default: null },
});

const surfaceManager = inject<SurfaceManager | null>('surfaceManager', null);
const portalTarget = usePortalTarget();

const dialog = computed(() => surfaceManager?.activeDialog.value ?? null);
const floating = computed(() => surfaceManager?.activeFloating.value ?? null);
const hasAnySurface = computed(() => dialog.value != null || floating.value != null);

const hostRef = ref<HTMLElement | null>(null);
const floatingRef = ref<InstanceType<typeof SurfaceFloating> | null>(null);
const hostStyle = ref<Record<string, string>>({});

const CLIPPING_OVERFLOW = new Set(['hidden', 'scroll', 'auto', 'clip']);

function collectClippingAncestors(el: HTMLElement) {
  const ancestors: HTMLElement[] = [];
  let ancestor = el.parentElement;
  while (ancestor) {
    const style = getComputedStyle(ancestor);
    if (CLIPPING_OVERFLOW.has(style.overflowX) || CLIPPING_OVERFLOW.has(style.overflowY)) {
      ancestors.push(ancestor);
    }
    ancestor = ancestor.parentElement;
  }
  return ancestors;
}

function computeVisibleRect(el: HTMLElement, clippingAncestors: HTMLElement[]) {
  let top = 0;
  let left = 0;
  let right = window.innerWidth;
  let bottom = window.innerHeight;

  for (const ancestor of clippingAncestors) {
    const ar = ancestor.getBoundingClientRect();
    const style = getComputedStyle(ancestor);
    if (CLIPPING_OVERFLOW.has(style.overflowX)) {
      left = Math.max(left, ar.left);
      right = Math.min(right, ar.right);
    }
    if (CLIPPING_OVERFLOW.has(style.overflowY)) {
      top = Math.max(top, ar.top);
      bottom = Math.min(bottom, ar.bottom);
    }
  }

  const r = el.getBoundingClientRect();
  top = Math.max(top, r.top);
  left = Math.max(left, r.left);
  right = Math.min(right, r.right);
  bottom = Math.min(bottom, r.bottom);

  return {
    top,
    left,
    width: Math.max(right - left, 0),
    height: Math.max(bottom - top, 0),
  };
}

let geometryTarget: HTMLElement | null = null;
let clippingAncestors: HTMLElement[] = [];
let rafId = 0;
let resizeObserver: ResizeObserver | null = null;

function updateHostRect() {
  if (!geometryTarget) return;
  const { top, left, width, height } = computeVisibleRect(geometryTarget, clippingAncestors);
  hostStyle.value = {
    position: 'fixed',
    top: `${top}px`,
    left: `${left}px`,
    width: `${width}px`,
    height: `${height}px`,
  };
}

function scheduleUpdate() {
  if (rafId) return;
  rafId = requestAnimationFrame(() => {
    rafId = 0;
    updateHostRect();
  });
}

function setupGeometry() {
  geometryTarget = props.geometryTarget ?? null;
  if (!geometryTarget) return;

  clippingAncestors = collectClippingAncestors(geometryTarget);

  updateHostRect();
  window.addEventListener('scroll', scheduleUpdate, true);
  window.addEventListener('resize', scheduleUpdate);

  resizeObserver = new ResizeObserver(scheduleUpdate);
  resizeObserver.observe(geometryTarget);
  for (const ancestor of clippingAncestors) {
    resizeObserver.observe(ancestor);
  }
}

function teardownGeometry() {
  if (rafId) {
    cancelAnimationFrame(rafId);
    rafId = 0;
  }
  window.removeEventListener('scroll', scheduleUpdate, true);
  window.removeEventListener('resize', scheduleUpdate);
  if (resizeObserver) {
    resizeObserver.disconnect();
    resizeObserver = null;
  }
  geometryTarget = null;
  clippingAncestors = [];
}

watch(hasAnySurface, (active) => {
  if (active) {
    setupGeometry();
  } else {
    teardownGeometry();
  }
});

watch(
  () => props.geometryTarget,
  (target) => {
    if (target && hasAnySurface.value && !geometryTarget) {
      setupGeometry();
    }
  },
);

onMounted(() => {
  if (hasAnySurface.value) setupGeometry();
});

function handleFloatingEscape(event: KeyboardEvent) {
  const f = floating.value;
  if (!f || f.settled) return;

  if (dialog.value) return;

  if (event.key === 'Escape' && f.request.closeOnEscape !== false) {
    event.stopPropagation();
    surfaceManager?.close(f.id);
  }
}

let escapeListenerAttached = false;

function attachEscapeListener() {
  if (escapeListenerAttached) return;
  document.addEventListener('keydown', handleFloatingEscape, true);
  escapeListenerAttached = true;
}

function detachEscapeListener() {
  if (!escapeListenerAttached) return;
  document.removeEventListener('keydown', handleFloatingEscape, true);
  escapeListenerAttached = false;
}

function handleOutsidePointerDown(event: PointerEvent) {
  const f = floating.value;
  if (!f || f.settled) return;
  if (dialog.value) return;

  const rootEl = floatingRef.value?.rootEl;
  const target = event.target instanceof Node ? event.target : null;
  if (rootEl && !rootEl.contains(target)) {
    surfaceManager?.close(f.id);
  }
}

let pointerListenerAttached = false;

function attachPointerListener() {
  if (pointerListenerAttached) return;
  document.addEventListener('pointerdown', handleOutsidePointerDown, true);
  pointerListenerAttached = true;
}

function detachPointerListener() {
  if (!pointerListenerAttached) return;
  document.removeEventListener('pointerdown', handleOutsidePointerDown, true);
  pointerListenerAttached = false;
}

watch(
  floating,
  (f) => {
    if (f && !f.settled) {
      attachEscapeListener();
      if (f.request.floating?.closeOnOutsidePointerDown) {
        attachPointerListener();
      } else {
        detachPointerListener();
      }
    } else {
      detachEscapeListener();
      detachPointerListener();
    }
  },
  { immediate: true },
);

onBeforeUnmount(() => {
  teardownGeometry();
  detachEscapeListener();
  detachPointerListener();
});

function handleDialogClose() {
  const d = dialog.value;
  if (d && !d.settled) {
    surfaceManager?.close(d.id);
  }
}
</script>

<template>
  <Teleport :to="portalTarget">
    <div v-if="hasAnySurface" ref="hostRef" class="sd-surface-host" :style="hostStyle">
      <SurfaceFloating v-if="floating" :key="floating.id" :surface="floating" ref="floatingRef" />
    </div>

    <SurfaceDialog
      v-if="dialog"
      :key="dialog.id"
      :surface="dialog"
      :scroll-lock-target="geometryTarget"
      @close="handleDialogClose"
    />
  </Teleport>
</template>

<style scoped>
.sd-surface-host {
  /* position/top/left/width/height set dynamically via :style binding */
  pointer-events: none;
  z-index: var(--sd-ui-surface-z-index, 100);
  overflow: hidden;
}

/* Re-enable pointer events on actual surface children */
.sd-surface-host > :deep(*) {
  pointer-events: auto;
}
</style>
