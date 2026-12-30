<script setup lang="ts">
import { ref, computed, onMounted, onBeforeUnmount, nextTick, watch } from 'vue';
import type { PropType } from 'vue';
import SurfaceExternalMount from './SurfaceExternalMount.vue';
import { FOCUSABLE_SELECTOR } from './focusable-selector.js';
import type { ActiveSurface } from '../../core/surface-manager.js';

const props = defineProps({
  surface: { type: Object as PropType<ActiveSurface>, required: true },
  scrollLockTarget: { type: Object as PropType<HTMLElement | null>, default: null },
});

const emit = defineEmits(['close']);

const dialogRef = ref<HTMLElement | null>(null);
const titleId = computed(() => (props.surface.request.title ? `sd-surface-title-${props.surface.id}` : undefined));
const labelledBy = computed(() => titleId.value ?? props.surface.request.ariaLabelledBy ?? undefined);
const ariaLabel = computed(() => (labelledBy.value ? undefined : props.surface.request.ariaLabel));

let previouslyFocusedElement: (Element & Partial<Pick<HTMLElement, 'focus'>>) | null = null;

function trapFocus(event: KeyboardEvent) {
  if (!dialogRef.value) return;
  const focusable = dialogRef.value.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR);
  if (focusable.length === 0) return;

  const first = focusable[0];
  const last = focusable[focusable.length - 1];

  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
}

function setInitialFocus() {
  if (!dialogRef.value) return;
  const firstFocusable =
    dialogRef.value.querySelector<HTMLElement>('[data-sd-autofocus]') ??
    dialogRef.value.querySelector<HTMLElement>(FOCUSABLE_SELECTOR);
  if (firstFocusable) {
    firstFocusable.focus();
  } else {
    dialogRef.value.focus();
  }
}

let scrollLockTarget: HTMLElement | null = null;
let originalOverflow = '';

function lockScroll() {
  if (props.scrollLockTarget) {
    scrollLockTarget = props.scrollLockTarget;
  } else {
    const superdocRoot = dialogRef.value?.closest<HTMLElement>('.superdoc');
    scrollLockTarget = superdocRoot?.querySelector<HTMLElement>('.superdoc__layers') ?? superdocRoot ?? null;
  }
  if (!scrollLockTarget) return;
  originalOverflow = scrollLockTarget.style.overflow;
  scrollLockTarget.style.overflow = 'hidden';
}

function unlockScroll() {
  if (!scrollLockTarget) return;
  scrollLockTarget.style.overflow = originalOverflow;
  scrollLockTarget = null;
  originalOverflow = '';
}

function handleKeydown(event: KeyboardEvent) {
  if (event.key === 'Tab') {
    trapFocus(event);
    return;
  }
  if (event.key === 'Escape' && props.surface.request.closeOnEscape !== false) {
    event.stopPropagation();
    emit('close');
  }
}

function handleBackdropClick(event: MouseEvent) {
  if (event.target !== event.currentTarget) return;
  event.preventDefault();
  if (props.surface.request.closeOnBackdrop !== false) emit('close');
}

const shellProps = computed(() => ({
  surfaceId: props.surface.id,
  mode: 'dialog',
  request: props.surface.request,
  resolve: props.surface.resolve,
  close: props.surface.close,
}));

const mergedComponentProps = computed(() => {
  const extra = props.surface.props ?? {};
  return { ...extra, ...shellProps.value };
});

const maxWidth = computed(() => {
  const reqMax = props.surface.request.dialog?.maxWidth;
  if (reqMax != null) return typeof reqMax === 'number' ? `${reqMax}px` : reqMax;
  return undefined;
});

const cardStyle = computed(() => {
  const style: Record<string, string> = {};
  if (maxWidth.value) style['max-width'] = maxWidth.value;
  return style;
});

onMounted(async () => {
  previouslyFocusedElement = document.activeElement;
  lockScroll();
  await nextTick();
  setInitialFocus();
});

watch(
  () => props.scrollLockTarget,
  (target, previousTarget) => {
    if (target === previousTarget) return;
    unlockScroll();
    lockScroll();
  },
);

onBeforeUnmount(() => {
  unlockScroll();
  if (
    previouslyFocusedElement &&
    previouslyFocusedElement !== document.body &&
    previouslyFocusedElement.isConnected &&
    typeof previouslyFocusedElement.focus === 'function'
  ) {
    previouslyFocusedElement.focus();
  }
  previouslyFocusedElement = null;
});
</script>

<template>
  <div class="sd-surface-dialog-backdrop" @mousedown.self="handleBackdropClick" @keydown="handleKeydown">
    <div
      ref="dialogRef"
      class="sd-surface-dialog"
      :style="cardStyle"
      role="dialog"
      aria-modal="true"
      :aria-labelledby="labelledBy"
      :aria-label="ariaLabel"
      tabindex="-1"
    >
      <div v-if="surface.request.title" :id="titleId" class="sd-surface-dialog__title">
        {{ surface.request.title }}
      </div>

      <div class="sd-surface-dialog__content">
        <SurfaceExternalMount
          v-if="surface.render"
          :surface-id="surface.id"
          mode="dialog"
          :request="surface.request"
          :render="surface.render"
          :resolve="surface.resolve"
          :close="surface.close"
        />

        <component v-else-if="surface.component" :is="surface.component" v-bind="mergedComponentProps" />
      </div>
    </div>
  </div>
</template>

<style scoped>
.sd-surface-dialog-backdrop {
  position: fixed;
  inset: 0;
  z-index: var(--sd-ui-dialog-z-index, 2147483001);
  box-sizing: border-box;
  padding: 16px;
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--sd-ui-dialog-backdrop, rgba(18, 24, 38, 0.32));
}

.sd-surface-dialog {
  box-sizing: border-box;
  min-width: 0;
  background: var(--sd-ui-surface-bg);
  border: 1px solid var(--sd-ui-surface-border);
  border-radius: var(--sd-ui-surface-radius);
  box-shadow: var(--sd-ui-surface-shadow);
  max-width: var(--sd-ui-dialog-max-width, 480px);
  width: 100%;
  max-height: 100%;
  overflow-y: auto;
  outline: none;
  font-family: var(--sd-ui-font-family);
  color: var(--sd-ui-text);
}

.sd-surface-dialog__title {
  padding: var(--sd-ui-surface-title-padding);
  font-size: var(--sd-ui-font-size-500, 15px);
  font-weight: 600;
  line-height: 1.4;
}

.sd-surface-dialog__content {
  padding: var(--sd-ui-surface-content-padding);
}

.sd-surface-dialog:has(.sd-dialog-content) {
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
.sd-surface-dialog__content:has(> .sd-dialog-content) {
  display: flex;
  flex-direction: column;
  min-height: 0;
  padding: 0;
}
.sd-surface-dialog :deep(.sd-dialog-content) {
  display: flex;
  flex-direction: column;
  min-height: 0;
  max-height: calc(100dvh - 34px);
}
.sd-surface-dialog :deep(.sd-dialog-header) {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: var(--sd-ui-dialog-header-padding, 14px 16px);
  border-bottom: 1px solid var(--sd-ui-dialog-header-border, var(--sd-ui-surface-border, #e4e7ec));
}
.sd-surface-dialog :deep(.sd-dialog-heading) {
  min-width: 0;
}
.sd-surface-dialog :deep(.sd-dialog-header h2) {
  margin: 0;
  font-size: var(--sd-ui-dialog-title-font-size, 18px);
  font-weight: var(--sd-ui-dialog-title-font-weight, 650);
  letter-spacing: -0.01em;
}
.sd-surface-dialog :deep(.sd-dialog-subtitle) {
  margin: 4px 0 0;
  color: var(--sd-ui-dialog-subtitle-text, var(--sd-ui-dialog-text-muted, #667085));
  font-size: var(--sd-ui-dialog-subtitle-font-size, 12px);
}
.sd-surface-dialog :deep(.sd-dialog-header-actions) {
  display: flex;
  flex: none;
  align-items: center;
  gap: 12px;
}
.sd-surface-dialog :deep(.sd-dialog-close) {
  display: grid;
  flex: none;
  place-items: center;
  width: var(--sd-ui-dialog-close-size, 36px);
  height: var(--sd-ui-dialog-close-size, 36px);
  padding: 0;
  border: 0;
  border-radius: var(--sd-ui-dialog-close-radius, 6px);
  background: transparent;
  color: var(--sd-ui-text-muted, #525866);
  font-size: var(--sd-ui-dialog-close-font-size, 24px);
  line-height: 1;
  cursor: pointer;
}
.sd-surface-dialog :deep(.sd-dialog-close:hover:not(:disabled)) {
  background: var(--sd-ui-hover-bg, #f2f4f7);
}
.sd-surface-dialog :deep(.sd-dialog-close:focus-visible) {
  outline: 2px solid var(--sd-ui-focus-ring, var(--sd-ui-action, #1355ff));
  outline-offset: 2px;
}
.sd-surface-dialog :deep(.sd-dialog-close:disabled) {
  cursor: not-allowed;
  opacity: 0.55;
}
.sd-surface-dialog :deep(.sd-dialog-body) {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  gap: var(--sd-ui-dialog-body-gap, 12px);
  min-height: 0;
  padding: var(--sd-ui-dialog-body-padding, 16px);
  overflow-y: auto;
  overscroll-behavior: contain;
}
.sd-surface-dialog :deep(.sd-dialog-body--flush) {
  gap: 0;
  padding: 0;
}
.sd-surface-dialog :deep(.sd-dialog-footer) {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: flex-end;
  gap: var(--sd-ui-dialog-footer-gap, 8px);
  padding: var(--sd-ui-dialog-footer-padding, 10px 16px);
  border-top: 1px solid var(--sd-ui-dialog-footer-border, var(--sd-ui-surface-border, #eaecf0));
  background: var(--sd-ui-dialog-footer-bg, var(--sd-ui-surface-bg, #fff));
}
.sd-surface-dialog :deep(.sd-dialog-footer button:not(.sd-form-button)) {
  min-width: var(--sd-ui-button-min-width, 72px);
  min-height: var(--sd-ui-button-min-height, 32px);
  padding: var(--sd-ui-button-padding, 7px 12px);
  border-radius: var(--sd-ui-button-radius, 6px);
  font: inherit;
  font-size: var(--sd-ui-button-font-size, 12px);
  font-weight: var(--sd-ui-button-font-weight, 600);
  cursor: pointer;
}
.sd-surface-dialog :deep(.sd-dialog-secondary:not(.sd-form-button)) {
  border: 1px solid var(--sd-ui-button-secondary-border, var(--sd-ui-surface-border, #cfd4dc));
  background: var(--sd-ui-button-secondary-bg, var(--sd-ui-surface-bg, #fff));
  color: var(--sd-ui-button-secondary-text, var(--sd-ui-text, #344054));
}
.sd-surface-dialog :deep(.sd-dialog-primary:not(.sd-form-button)) {
  border: 1px solid var(--sd-ui-button-primary-bg, var(--sd-ui-action, #3367d6));
  background: var(--sd-ui-button-primary-bg, var(--sd-ui-action, #3367d6));
  color: var(--sd-ui-button-primary-text, var(--sd-ui-action-text, #fff));
}
.sd-surface-dialog :deep(.sd-dialog-footer button:not(.sd-form-button):disabled) {
  cursor: not-allowed;
  opacity: 0.55;
}
</style>
