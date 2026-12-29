<script setup lang="ts">
import {
  ref,
  getCurrentInstance,
  onMounted,
  onActivated,
  onDeactivated,
  onBeforeUnmount,
  nextTick,
  provide,
} from 'vue';
import type { ComponentPublicInstance } from 'vue';
import { throttle } from './helpers.js';
import ButtonGroup from './ButtonGroup.vue';
import {
  preventEditorFocusTransfer,
  toolbarControlMarker,
  TOOLBAR_DROPDOWN_FOCUS_TRIGGER,
} from './toolbar-focus-helpers.js';
import { focusToolbarTabStop, getToolbarControl, TOOLBAR_FOCUS_STOP_SELECTOR } from './toolbar-roving-focus.js';
import { RESPONSIVE_BREAKPOINTS } from './constants.js';
import { getSuperDocUiOwnerId } from '../../../core/superdoc-ui-owner.js';
import { resolveToolbarCommandId } from '../compatibility-catalog.js';
import type { BuiltInToolbar, ToolbarCommandItem } from '../built-in-toolbar.js';
import type { SelectionCapture } from '../../../public/ui/types.js';
import { useSuperDocI18n } from '../../../composables/use-superdoc-i18n.js';
import { useUiLang } from '../../../composables/use-ui-lang.js';
import { THEMED_UI_FONT_FAMILY, configuredUiFontFamily } from '../../../core/theme/default-ui-font-family.js';

type ToolbarHost = Pick<
  BuiltInToolbar,
  | 'superdoc'
  | 'config'
  | 'ui'
  | 'snapshot'
  | 'activeEditor'
  | 'toolbarContainer'
  | 'overflowItems'
  | 'getToolbarItemByGroup'
  | 'getAvailableWidth'
  | 'onToolbarResize'
  | 'emitCommand'
  | 'on'
  | 'off'
  | 'pendingSelectionCapture'
>;

type ToolbarProxy = ComponentPublicInstance & { $toolbar?: ToolbarHost };

type ToolbarCommand = { item: ToolbarCommandItem; argument?: unknown; option?: unknown };

const proxy: ToolbarProxy | null | undefined = getCurrentInstance()?.proxy;

function resolveToolbar(): ToolbarHost {
  const host = proxy?.$toolbar;
  if (!host) throw new Error('Toolbar found no $toolbar registered on its app.');
  return host;
}
const toolbar = resolveToolbar();
const i18n = useSuperDocI18n();
const uiLang = useUiLang();
provide('sdToolbarOwnerId', getSuperDocUiOwnerId(toolbar.superdoc));

let toolbarKey = ref(1);
const toolbarRoot = ref<HTMLDivElement | null>(null);
const toolbarStateVersion = ref(0);
const compactSideGroups = ref(false);
let containerResizeObserver: ResizeObserver | null = null;
let pendingSelectionCapture: SelectionCapture | null = null;
let renderedWidth = toolbar.getAvailableWidth();

const uiFontFamily = configuredUiFontFamily(toolbar.config?.uiDisplayFallbackFont) ?? THEMED_UI_FONT_FAMILY;

const showLeftSide = toolbar.config?.toolbarGroups?.includes('left');
const showRightSide = toolbar.config?.toolbarGroups?.includes('right');
const getFilteredItems = (position: string) => {
  void toolbarStateVersion.value;
  return toolbar.getToolbarItemByGroup(position);
};

const updateCompactSideGroups = () => {
  compactSideGroups.value = toolbar.getAvailableWidth() <= RESPONSIVE_BREAKPOINTS.lg;
};

const dropdownTrigger = (container: HTMLElement, itemId: string) => {
  const item = Array.from(container.querySelectorAll('[data-item-id]')).find(
    (element) => element.getAttribute('data-item-id') === itemId,
  );
  return item?.querySelector('[aria-haspopup]');
};

const teleportedFocusTarget = (root: HTMLElement, focused: Element) => {
  const itemId = focused.closest('[data-trigger-item-id]')?.getAttribute('data-trigger-item-id');
  const directTrigger = itemId && dropdownTrigger(root, itemId);
  if (directTrigger) return directTrigger;

  const trigger = root.querySelector('[data-item="btn-overflow"]')?.closest('[aria-controls]');
  const panelId = trigger?.getAttribute('aria-controls');
  if (!panelId) return null;
  const tree = focused.getRootNode();
  const panel = (tree instanceof ShadowRoot ? tree : focused.ownerDocument).getElementById(panelId);
  if (!panel) return null;
  if (panel.contains(focused)) return focused;
  return itemId ? dropdownTrigger(panel, itemId) : null;
};

const focusRebuiltControl = (itemId?: string | null) => {
  const currentRoot = toolbarRoot.value;
  if (!currentRoot?.isConnected || !itemId) return;
  const markers = Array.from(currentRoot.querySelectorAll('[data-item]'));
  for (const id of [itemId, 'btn-overflow']) {
    const target = getToolbarControl(markers.find((marker) => marker.getAttribute('data-item') === id));
    if (target && !target.matches(':disabled, [aria-disabled="true"]')) {
      target.focus({ preventScroll: true });
      return;
    }
  }
};
provide(TOOLBAR_DROPDOWN_FOCUS_TRIGGER, focusRebuiltControl);

const captureFocusedControl = () => {
  const root = toolbarRoot.value;
  if (!root) return null;
  const ownerDocument = root.ownerDocument;
  let focused = ownerDocument.activeElement;
  while (focused?.shadowRoot?.activeElement) focused = focused.shadowRoot.activeElement;
  if (!focused) return null;
  const source = root.contains(focused) ? focused : teleportedFocusTarget(root, focused);
  if (!source) return null;
  const control = getToolbarControl(source) ?? source.querySelector(TOOLBAR_FOCUS_STOP_SELECTOR);
  if (!control || !source.contains(control)) return null;
  const itemId = toolbarControlMarker(control);
  return () => {
    if (focused.isConnected || ownerDocument.activeElement !== ownerDocument.body) return;
    focusRebuiltControl(itemId);
  };
};

const renderToolbar = async (restoreFocus?: (() => void) | null) => {
  toolbarKey.value += 1;
  await nextTick();
  restoreFocus?.();
};

const onWindowResized = async () => {
  const width = toolbar.getAvailableWidth();
  if (width === renderedWidth) return;
  renderedWidth = width;
  const restoreFocus = captureFocusedControl();
  await toolbar.onToolbarResize();
  updateCompactSideGroups();
  await renderToolbar(restoreFocus);
};
const onResizeThrottled = throttle(onWindowResized, 300);

const onToolbarItemsChanged = () => {
  const restoreFocus = captureFocusedControl();
  renderedWidth = toolbar.getAvailableWidth();
  updateCompactSideGroups();
  void renderToolbar(restoreFocus);
};

const onToolbarStateChanged = () => {
  toolbarStateVersion.value += 1;
};

function teardownListeners() {
  onResizeThrottled.cancel();
  window.removeEventListener('resize', onResizeThrottled);
  toolbar.off?.('toolbar-items-changed', onToolbarItemsChanged);
  toolbar.off?.('toolbar-state-change', onToolbarStateChanged);
  containerResizeObserver?.disconnect();
  containerResizeObserver = null;
}

function setupListeners() {
  teardownListeners();
  window.addEventListener('resize', onResizeThrottled);
  toolbar.on?.('toolbar-items-changed', onToolbarItemsChanged);
  toolbar.on?.('toolbar-state-change', onToolbarStateChanged);
  const container = toolbar.toolbarContainer;
  if (typeof ResizeObserver !== 'undefined' && toolbar.config?.responsiveToContainer && container) {
    containerResizeObserver = new ResizeObserver(() => {
      onResizeThrottled();
    });
    containerResizeObserver.observe(container);
  }
  updateCompactSideGroups();
}

onMounted(setupListeners);
onActivated(setupListeners);
onDeactivated(teardownListeners);
onBeforeUnmount(teardownListeners);

const captureSelection = () => {
  const editor = toolbar.activeEditor;
  if (!editor) {
    pendingSelectionCapture = null;
    toolbar.pendingSelectionCapture = null;
    return;
  }
  pendingSelectionCapture = toolbar.ui?.selection?.capture?.() ?? null;
  toolbar.pendingSelectionCapture = pendingSelectionCapture;
};

const handleCommand = ({ item, argument, option }: ToolbarCommand) => {
  const commandId = resolveToolbarCommandId(item?.name?.value);
  const isDirectInlineToggle =
    item?.type === 'button' &&
    !item.isCustomToolbarItem &&
    commandId !== null &&
    ['bold', 'italic', 'underline', 'strikethrough'].includes(commandId) &&
    toolbar.snapshot?.commands?.[commandId]?.source === 'builtin';
  if (!isDirectInlineToggle) restoreSelection();
  toolbar.emitCommand({ item, argument, option });
};

const restoreSelection = () => {
  const editor = toolbar.activeEditor;
  if (!editor) return;
  const capture = toolbar.pendingSelectionCapture ?? pendingSelectionCapture;
  const ui = toolbar.ui;
  if (capture && typeof ui?.selection?.restore === 'function') {
    ui.selection.restore(capture);
  }
};

const passToolbarFocusToItsTabStop = (event: FocusEvent) => {
  const root = toolbarRoot.value;
  if (root && event.target === root) focusToolbarTabStop(root);
};

const handleToolbarMousedown = (e: MouseEvent) => {
  captureSelection();
  preventEditorFocusTransfer(e);
};
</script>

<template>
  <div
    class="superdoc-toolbar"
    ref="toolbarRoot"
    :key="toolbarKey"
    role="toolbar"
    :aria-label="i18n.t('toolbar.toolbarAriaLabel')"
    :lang="uiLang.surface"
    data-sd-part="toolbar"
    data-editor-ui-surface
    :data-superdoc-ui-owner="getSuperDocUiOwnerId(toolbar.superdoc)"
    tabindex="-1"
    @mousedown="handleToolbarMousedown"
    @focus="passToolbarFocusToItsTabStop"
  >
    <ButtonGroup
      v-if="showLeftSide"
      :toolbar-items="getFilteredItems('left')"
      :overflow-items="toolbar.overflowItems"
      :compact-side-groups="compactSideGroups"
      :ui-font-family="uiFontFamily"
      position="left"
      @command="handleCommand"
      class="superdoc-toolbar-group-side"
    />
    <ButtonGroup
      :toolbar-items="getFilteredItems('center')"
      :overflow-items="toolbar.overflowItems"
      :compact-side-groups="compactSideGroups"
      :ui-font-family="uiFontFamily"
      position="center"
      @command="handleCommand"
    />
    <ButtonGroup
      v-if="showRightSide"
      :toolbar-items="getFilteredItems('right')"
      :overflow-items="toolbar.overflowItems"
      :compact-side-groups="compactSideGroups"
      :ui-font-family="uiFontFamily"
      position="right"
      @command="handleCommand"
      class="superdoc-toolbar-group-side"
    />
  </div>
</template>

<style scoped>
.superdoc-toolbar {
  display: flex;
  width: 100%;
  justify-content: space-between;
  background: var(--sd-ui-toolbar-bg, var(--sd-ui-bg, #ffffff));
  box-shadow: var(--sd-ui-toolbar-shadow, none);
  padding: var(--sd-ui-toolbar-padding-y, 4px) var(--sd-ui-toolbar-padding-x, 16px);
  box-sizing: border-box;
  font-family: var(--sd-ui-font-family, Arial, Helvetica, sans-serif);
  position: relative;
  z-index: var(--sd-ui-toolbar-z-index, 10);
}

@media (max-width: 768px) {
  .superdoc-toolbar {
    padding: 4px 10px;
    justify-content: inherit;
  }
}
</style>
