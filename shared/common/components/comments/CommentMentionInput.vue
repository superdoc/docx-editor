<script lang="ts">
let commentMentionInputSequence = 0;
</script>

<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import { v2UiLang, type V2UiLang } from '../../helpers/ui-i18n';
import FormButton from '../ui/FormButton.vue';
import FormTextarea from '../ui/FormTextarea.vue';

type CommentMentionUser = {
  id?: string | null;
  name?: string | null;
  email?: string | null;
  role?: string | null;
  access?: { role?: string | null } | string | null;
};

const props = withDefaults(
  defineProps<{
    modelValue: string;
    mentions?: readonly CommentMentionUser[];
    users?: readonly CommentMentionUser[];
    placeholder?: string;
    rows?: number;
    inputClass?: string;
    uiLang?: V2UiLang;
  }>(),
  {
    uiLang: () => v2UiLang(undefined),
    mentions: () => [],
    users: () => [],
    placeholder: 'Add a comment',
    rows: 1,
  },
);

const emit = defineEmits<{
  (event: 'update:modelValue', value: string): void;
  (event: 'update:mentions', value: CommentMentionUser[]): void;
  (event: 'input', value: string): void;
  (event: 'focus'): void;
  (event: 'blur'): void;
}>();

const input = ref<InstanceType<typeof FormTextarea> | null>(null);
const draft = ref(props.modelValue);
const selectedMentions = ref<CommentMentionUser[]>([...props.mentions]);
const mentionStart = ref<number | null>(null);
const query = ref('');
const highlightedIndex = ref(0);
const listId = `sd-comment-mention-list-${++commentMentionInputSequence}`;

const displayName = (user: CommentMentionUser): string => user.name?.trim() || user.email?.trim() || '';
const userKey = (user: CommentMentionUser): string => String(user.id ?? user.email ?? user.name ?? '');
const mentionIdentity = (user: CommentMentionUser): CommentMentionUser => ({
  ...(user.id != null ? { id: user.id } : {}),
  ...(user.name != null ? { name: user.name } : {}),
  ...(user.email != null ? { email: user.email } : {}),
});
const isViewer = (user: CommentMentionUser): boolean =>
  user.role === 'viewer' ||
  user.access === 'viewer' ||
  (typeof user.access === 'object' && user.access?.role === 'viewer');

const suggestions = computed(() => {
  if (mentionStart.value == null) return [];
  const needle = query.value.toLocaleLowerCase();
  return props.users
    .filter((user) => !isViewer(user) && displayName(user))
    .filter((user) => {
      const name = displayName(user).toLocaleLowerCase();
      const email = user.email?.toLocaleLowerCase() ?? '';
      return !needle || name.startsWith(needle) || email.startsWith(needle);
    })
    .slice(0, 8);
});

const listOpen = computed(() => suggestions.value.length > 0);
const activeOptionId = computed(() => {
  const user = suggestions.value[highlightedIndex.value];
  return user ? `${listId}-${userKey(user)}` : undefined;
});

function updateQuery(caret: number): void {
  const beforeCaret = draft.value.slice(0, caret);
  const match = /(?:^|\s)@([^\s@]{0,40})$/.exec(beforeCaret);
  mentionStart.value = match ? caret - match[1]!.length - 1 : null;
  query.value = match?.[1] ?? '';
  highlightedIndex.value = 0;
}

function onInput(event: Event): void {
  const target = event.target as HTMLTextAreaElement;
  draft.value = target.value;
  selectedMentions.value = selectedMentions.value.filter((user) => draft.value.includes(`@${displayName(user)}`));
  emit('update:modelValue', draft.value);
  emit('update:mentions', [...selectedMentions.value]);
  emit('input', draft.value);
  updateQuery(target.selectionStart ?? draft.value.length);
}

function selectSuggestion(user: CommentMentionUser): void {
  if (mentionStart.value == null) return;
  const start = mentionStart.value;
  const caret = input.value?.textarea?.selectionStart ?? draft.value.length;
  const token = `@${displayName(user)}`;
  const identity = mentionIdentity(user);
  draft.value = `${draft.value.slice(0, start)}${token}${draft.value.slice(caret)}`;
  if (!selectedMentions.value.some((selected) => userKey(selected) === userKey(identity))) {
    selectedMentions.value = [...selectedMentions.value, identity];
  }
  mentionStart.value = null;
  query.value = '';
  emit('update:modelValue', draft.value);
  emit('update:mentions', [...selectedMentions.value]);
  emit('input', draft.value);
  void nextTick(() => {
    const nextCaret = start + token.length;
    input.value?.focus();
    input.value?.textarea?.setSelectionRange(nextCaret, nextCaret);
  });
}

function onKeydown(event: KeyboardEvent): void {
  if (!listOpen.value) return;
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault();
    event.stopPropagation();
    const direction = event.key === 'ArrowDown' ? 1 : -1;
    highlightedIndex.value = (highlightedIndex.value + direction + suggestions.value.length) % suggestions.value.length;
    return;
  }
  if (event.key === 'Enter') {
    event.preventDefault();
    event.stopPropagation();
    const user = suggestions.value[highlightedIndex.value];
    if (user) selectSuggestion(user);
    return;
  }
  if (event.key === 'Escape') {
    event.preventDefault();
    event.stopPropagation();
    mentionStart.value = null;
  }
}

watch(
  () => props.modelValue,
  (value) => {
    draft.value = value;
  },
);
watch(
  () => props.mentions,
  (value) => {
    selectedMentions.value = [...value];
  },
);

defineExpose({ focus: () => input.value?.focus() });
</script>

<template>
  <div class="sd-comment-mention-composer">
    <FormTextarea
      ref="input"
      class="sd-comment-mention-input"
      :class="inputClass"
      :model-value="draft"
      :rows="rows"
      :placeholder="placeholder"
      :aria-label="placeholder"
      role="combobox"
      aria-autocomplete="list"
      :aria-expanded="listOpen"
      :aria-controls="listOpen ? listId : undefined"
      :aria-activedescendant="activeOptionId"
      data-sd-comment-mention-input
      data-sd-comment-text
      @input="onInput"
      @keydown="onKeydown"
      @focus="emit('focus')"
      @blur="emit('blur')"
    />
    <div v-if="listOpen" :id="listId" class="sd-comment-mention-list" role="listbox" data-sd-comment-mention-list>
      <FormButton
        v-for="(user, index) in suggestions"
        :id="`${listId}-${userKey(user)}`"
        :key="userKey(user)"
        variant="text"
        class="sd-comment-mention-option"
        :class="{ 'sd-comment-mention-option--active': index === highlightedIndex }"
        role="option"
        :aria-selected="index === highlightedIndex"
        :data-sd-comment-mention-option="userKey(user)"
        :lang="uiLang.documentText"
        @mousedown.prevent="selectSuggestion(user)"
      >
        <span class="sd-comment-mention-option__name">{{ displayName(user) }}</span>
        <span v-if="user.email" class="sd-comment-mention-option__email">{{ user.email }}</span>
      </FormButton>
    </div>
  </div>
</template>

<style scoped>
.sd-comment-mention-composer {
  position: relative;
  min-width: 0;
}

.sd-comment-mention-input {
  box-sizing: border-box;
  width: 100%;
  font: inherit;
}

.sd-comment-mention-list {
  position: absolute;
  z-index: 100;
  top: calc(100% + 4px);
  right: 0;
  left: 0;
  overflow-y: auto;
  max-height: 192px;
  padding: 4px;
  border: 1px solid var(--sd-ui-comments-mention-border, #d7d7d7);
  border-radius: var(--sd-ui-comments-mention-radius, 8px);
  background: var(--sd-ui-comments-mention-bg, #fff);
  box-shadow: var(--sd-ui-comments-mention-shadow, 0 8px 24px rgba(0, 0, 0, 0.14));
}

.sd-comment-mention-option {
  display: flex;
  flex-direction: column;
  width: 100%;
  padding: 7px 8px;
  border: 0;
  border-radius: var(--sd-ui-comments-mention-option-radius, 5px);
  color: var(--sd-ui-comments-mention-text, #1f1f1f);
  background: transparent;
  text-align: left;
  cursor: pointer;
}

.sd-comment-mention-option--active,
.sd-comment-mention-option:hover {
  background: var(--sd-ui-comments-mention-hover-bg, #eef3ff);
}

.sd-comment-mention-option__name {
  font-size: var(--sd-ui-comments-mention-name-size, 13px);
  font-weight: 600;
}

.sd-comment-mention-option__email {
  color: var(--sd-ui-comments-mention-text-muted, #666);
  font-size: var(--sd-ui-comments-mention-email-size, 11px);
}
</style>
