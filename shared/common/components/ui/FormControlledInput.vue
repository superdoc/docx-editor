<script lang="ts">
import { onUpdated, type ComponentInternalInstance } from 'vue';

const ownerSyncs = new WeakMap<ComponentInternalInstance, Set<() => void>>();

function syncsFor(owner: ComponentInternalInstance) {
  const existing = ownerSyncs.get(owner);
  if (existing) return existing;
  const syncs = new Set<() => void>();
  ownerSyncs.set(owner, syncs);
  onUpdated(() => syncs.forEach((sync) => sync()), owner);
  return syncs;
}
</script>

<script setup lang="ts">
import { getCurrentInstance, onBeforeUnmount, ref } from 'vue';

const props = defineProps<{ value?: string | number | null }>();

const input = ref<HTMLInputElement | null>(null);

const sync = () => {
  const text = props.value == null ? '' : String(props.value);
  if (input.value && input.value.value !== text) input.value.value = text;
};

const owner = getCurrentInstance()?.parent;
if (owner) {
  const syncs = syncsFor(owner);
  syncs.add(sync);
  onBeforeUnmount(() => syncs.delete(sync));
}

defineExpose({
  input,
  focus: (options?: FocusOptions) => input.value?.focus(options),
  select: () => input.value?.select(),
});
</script>

<template>
  <input ref="input" class="sd-form-controlled-input" :value="value" />
</template>
