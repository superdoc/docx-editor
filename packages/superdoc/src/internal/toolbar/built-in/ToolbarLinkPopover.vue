<script setup lang="ts">
import { ref, computed, watch } from 'vue';
import type { PropType, Ref } from 'vue';
import LinkPopover from '@superdoc/common/components/popovers/LinkPopover.vue';
import type { linkInput } from '@superdoc/common/ui-strings/linkInput';
import { sanitizeHref } from './url-safety.js';
import { useHighContrastMode } from '../../../composables/use-high-contrast-mode';
import { useSuperDocI18n } from '../../../composables/use-superdoc-i18n.js';
import { useUiLang } from '../../../composables/use-ui-lang.js';
import { executeFirstPartyCommandAsync } from '../../../public/ui/create-super-doc-ui.js';
import type { CommandExecutionResult, SuperDocUI } from '../../../public/ui/types.js';

defineOptions({ inheritAttrs: false });

type ToolbarLinkPopoverUI = Partial<Pick<SuperDocUI, 'selection' | 'toolbar' | 'document'>> &
  Pick<SuperDocUI, 'commands'>;

interface LinkItem {
  attributes?: Ref<{ href?: unknown } | undefined>;
}

type LinkCommandResult = CommandExecutionResult | null | undefined;

interface LinkCommandPayload {
  href: string | null;
  hyperlinkTarget: object | null;
  currentText?: string;
  textTarget?: object | null;
  text?: string;
}

const props = defineProps({
  goToAnchor: {
    type: Function as PropType<(anchorUrl: string) => unknown>,
    default: () => {},
  },
  ui: {
    type: Object as PropType<ToolbarLinkPopoverUI | null>,
    default: null,
  },
  linkItem: {
    type: Object as PropType<LinkItem | null>,
    default: null,
  },
  closePopover: {
    type: Function as PropType<() => void>,
    default: () => {},
  },
  href: {
    type: String as PropType<string | null>,
    default: null,
  },
  clickedElement: {
    type: Object as PropType<HTMLElement | null>,
    default: null,
  },
  hyperlinkTarget: {
    type: Object as PropType<object | null>,
    default: null,
  },
  hyperlinkText: {
    type: String as PropType<string | null>,
    default: null,
  },
  textTarget: {
    type: Object as PropType<object | null>,
    default: null,
  },
  selectedText: {
    type: String as PropType<string | null>,
    default: null,
  },
  restoreSelection: {
    type: Function as PropType<() => void>,
    default: () => {},
  },
  documentMode: {
    type: String as PropType<string | null>,
    default: null,
  },
});
const LEGACY_LINK_INPUT_CLASSES = {
  body: 'link-input-wrapper',
  row: 'input-row',
  textRow: 'text-input-row',
  urlRow: 'url-input-row',
  icon: 'input-icon',
  textIcon: 'text-input-icon',
  inputInvalid: 'sd-error',
  open: 'open-link-icon',
  openDisabled: 'sd-disabled',
  actions: 'input-row link-buttons',
  remove: 'remove-btn',
  removeIcon: 'remove-btn__icon',
  apply: 'sd-submit-btn',
  applyDisabled: 'disable-btn',
  message: 'sd-error',
  anchor: 'input-row clickable',
};
const { isHighContrastMode } = useHighContrastMode();
const { t } = useSuperDocI18n();
const uiLang = useUiLang();

const urlError = ref(false);
const commandError = ref('');
const isSubmitting = ref(false);

const readSelectedText = () => {
  if (typeof props.hyperlinkText === 'string' && props.hyperlinkText) return props.hyperlinkText;
  if (typeof props.selectedText === 'string' && props.selectedText) return props.selectedText;
  const snapshot = props.ui?.selection?.getSnapshot?.();
  if (typeof snapshot?.quotedText === 'string' && snapshot.quotedText) return snapshot.quotedText;
  const clickedText = props.clickedElement?.innerText ?? props.clickedElement?.textContent;
  return typeof clickedText === 'string' ? clickedText : '';
};

const readLinkHref = () => {
  if (typeof props.href === 'string' && props.href) return props.href;
  const value = props.ui?.toolbar?.getSnapshot?.()?.commands?.link?.value;
  if (typeof value === 'string' && value) return value;
  const attrHref = props.linkItem?.attributes?.value?.href;
  return typeof attrHref === 'string' ? attrHref : '';
};

const readDocumentMode = () => props.documentMode ?? props.ui?.document?.getSnapshot?.()?.mode ?? null;

const text = ref(readSelectedText());
const rawUrl = ref(readLinkHref());
const hadExistingLink = Boolean(rawUrl.value);
const isAnchor = rawUrl.value.startsWith('#');

const HAS_PROTOCOL = /^[a-z][a-z0-9+.-]*:/i;

const url = computed(() => {
  const raw = rawUrl.value.trim();
  if (!raw) return '';
  if (raw.startsWith('#') || HAS_PROTOCOL.test(raw)) return raw;
  return 'https://' + raw;
});

const sanitizedUrl = computed(() => {
  if (!url.value) return null;
  return sanitizeHref(url.value);
});

const validUrl = computed(() => sanitizedUrl.value !== null);

const isEditing = !isAnchor && hadExistingLink;
const isViewingMode = computed(() => readDocumentMode() === 'viewing');
const mode = computed(() => {
  if (isAnchor) return 'anchor';
  if (isViewingMode.value) return 'view';
  return isEditing ? 'edit' : 'add';
});

watch(rawUrl, () => {
  commandError.value = '';
  urlError.value = false;
});

function translate(key: keyof typeof linkInput, params?: Record<string, string | number>): string {
  return t(`linkInput.${key}`, params);
}

const openLink = () => {
  const href = sanitizedUrl.value?.href;
  if (!href) return;
  window.open(href, '_blank', 'noopener');
};

const runLinkCommand = async (payload: LinkCommandPayload): Promise<LinkCommandResult> => {
  const ui = props.ui;
  if (!ui?.commands?.executeAsync) return false;
  props.restoreSelection?.();
  return executeFirstPartyCommandAsync(ui, 'link', payload);
};

const applyLinkCommand = async (payload: LinkCommandPayload) => {
  if (isSubmitting.value) return;
  isSubmitting.value = true;
  commandError.value = '';
  try {
    const result = await runLinkCommand(payload);
    if (result === false || result == null || (typeof result === 'object' && result.success === false)) {
      commandError.value = t('linkInput.applyFailed');
      return;
    }
    props.closePopover();
  } catch {
    commandError.value = t('linkInput.applyFailed');
  } finally {
    isSubmitting.value = false;
  }
};

const handleSubmit = async () => {
  if (isViewingMode.value || isSubmitting.value) return;

  if (!rawUrl.value) {
    await applyLinkCommand({ href: null, hyperlinkTarget: props.hyperlinkTarget });
    return;
  }

  const href = sanitizedUrl.value?.href;
  if (!href) {
    urlError.value = true;
    return;
  }

  const payload: LinkCommandPayload = {
    href,
    currentText: readSelectedText(),
    hyperlinkTarget: props.hyperlinkTarget,
    textTarget: props.textTarget,
  };
  if (text.value) {
    payload.text = text.value;
  } else if (!isEditing && !props.textTarget) {
    payload.text = href;
  }
  await applyLinkCommand(payload);
};

const handleRemove = async () => {
  if (isViewingMode.value || isSubmitting.value) return;
  await applyLinkCommand({ href: null, hyperlinkTarget: props.hyperlinkTarget });
};

const navigationError = ref('');
const navigateToAnchor = async () => {
  navigationError.value = '';
  try {
    if ((await props.goToAnchor?.(rawUrl.value)) === false) navigationError.value = t('linkInput.anchorUnavailable');
  } catch {
    navigationError.value = t('linkInput.anchorUnavailable');
  }
};
</script>

<template>
  <LinkPopover
    v-model:text="text"
    v-model:url="rawUrl"
    class="sd-toolbar-link-popover"
    :class="{ 'high-contrast': isHighContrastMode }"
    :classes="LEGACY_LINK_INPUT_CLASSES"
    :lang="uiLang.surface"
    :mode="mode"
    :translate="translate"
    :can-apply="validUrl || (isEditing && !rawUrl)"
    :open-disabled="!validUrl"
    :busy="isSubmitting"
    :url-invalid="urlError"
    :error="commandError"
    :status="navigationError"
    wrap-body
    show-remove-icon
    @apply="handleSubmit"
    @remove="handleRemove"
    @open="openLink"
    @go-to-anchor="navigateToAnchor"
  />
</template>

<style scoped>
.sd-link-popover.high-contrast {
  --sd-ui-input-border: var(--sd-ui-text, #47484a);
  --sd-ui-input-text: var(--sd-ui-text, #47484a);
  --sd-ui-input-icon-color: var(--sd-ui-text, #47484a);
}
</style>
