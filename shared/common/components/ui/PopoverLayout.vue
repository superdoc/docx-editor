<script setup lang="ts">
import { computed } from 'vue';

const props = withDefaults(
  defineProps<{
    as?: 'div' | 'form';
    title?: string;
    titleClass?: string;
    wrapBody?: boolean;
    bodyClass?: string;
    actionsClass?: string;
    ariaLabel?: string;
    density?: 'default' | 'compact';
    trapKeys?: boolean;
    busy?: boolean;
  }>(),
  { as: 'div', density: 'default', trapKeys: false, busy: false },
);

const emit = defineEmits<{ cancel: [] }>();

const accessibleName = computed(() => (props.title ? undefined : props.ariaLabel));
const namedGroupRole = computed(() => (props.as === 'div' && accessibleName.value ? 'group' : undefined));

function onKeydown(event: KeyboardEvent): void {
  if (!props.trapKeys) return;
  event.stopPropagation();
  if (event.key !== 'Escape') return;
  event.preventDefault();
  if (!props.busy) emit('cancel');
}
</script>

<template>
  <component
    :is="as"
    class="sd-popover-content"
    :class="{ 'sd-popover-content--compact': density === 'compact' }"
    :role="namedGroupRole"
    :aria-label="accessibleName"
    @keydown="onKeydown"
    @contextmenu.stop
  >
    <div v-if="title" class="sd-popover-title" :class="titleClass">{{ title }}</div>
    <div v-if="wrapBody" class="sd-popover-body" :class="bodyClass">
      <slot />
      <div v-if="$slots.actions" class="sd-popover-actions" :class="actionsClass"><slot name="actions" /></div>
    </div>
    <template v-else>
      <slot />
      <div v-if="$slots.actions" class="sd-popover-actions" :class="actionsClass"><slot name="actions" /></div>
    </template>
  </component>
</template>

<style scoped>
.sd-popover-content {
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  gap: var(--sd-ui-popover-gap, 10px);
  width: var(--sd-ui-popover-width, 320px);
  max-width: 100%;
  padding: var(--sd-ui-popover-padding, 16px);
  border-radius: var(--sd-ui-popover-radius, var(--sd-ui-radius, 6px));
  background: var(--sd-ui-popover-bg, var(--sd-ui-dropdown-bg, #fff));
  color: var(--sd-ui-popover-text, var(--sd-ui-text, #47484a));
  font-size: var(--sd-ui-popover-font-size, 13px);
}

.sd-popover-content--compact {
  --sd-ui-input-border: var(--sd-ui-menu-input-border, #d3d6dd);
  --sd-ui-input-focus-border: var(--sd-ui-menu-input-focus-border, var(--sd-ui-action, #1355ff));
  --sd-ui-input-bg: var(--sd-ui-menu-bg, #fff);
  --sd-ui-input-text: var(--sd-ui-menu-text, #1a1a1f);
  --sd-ui-input-icon-color: var(--sd-ui-menu-text-muted, #68686d);
  --sd-ui-button-secondary-border: transparent;
  --sd-ui-button-secondary-bg: var(--sd-ui-menu-button-bg, #f0f0f2);
  --sd-ui-button-secondary-text: var(--sd-ui-menu-button-text, #36363d);
  --sd-ui-button-secondary-hover-bg: var(--sd-ui-menu-button-hover-bg, #e3e3e7);
  gap: var(--sd-ui-popover-compact-gap, 8px);
  width: var(--sd-ui-popover-compact-width, 248px);
  padding: var(--sd-ui-popover-compact-padding, 6px 6px 4px);
  border-radius: 0;
  background: transparent;
  color: var(--sd-ui-menu-text, #1a1a1f);
  font-size: var(--sd-ui-popover-compact-font-size, 12.5px);
}

.sd-popover-title {
  color: var(--sd-ui-popover-title-text, var(--sd-ui-text, #47484a));
  font-size: var(--sd-ui-popover-title-font-size, 14px);
  font-weight: var(--sd-ui-popover-title-font-weight, 600);
}

.sd-popover-content--compact .sd-popover-title {
  color: var(--sd-ui-menu-text, #1a1a1f);
  font-size: var(--sd-ui-popover-compact-title-font-size, 13px);
}

.sd-popover-body {
  display: flex;
  flex-direction: column;
  gap: inherit;
}

.sd-popover-actions {
  display: flex;
  justify-content: flex-end;
  gap: var(--sd-ui-popover-actions-gap, 8px);
}
</style>
