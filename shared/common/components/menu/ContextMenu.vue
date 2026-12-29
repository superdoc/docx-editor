<script setup lang="ts">
import { computed, inject, nextTick, onBeforeUnmount, reactive, ref, watch } from 'vue';
import { createUiTranslator } from '../../helpers/ui-text';
import { v2UiLang, type V2UiI18n } from '../../helpers/ui-i18n';
import { bookmark } from '../../ui-strings/bookmark';
import { contextMenu } from '../../ui-strings/contextMenu';
import { crossReference } from '../../ui-strings/crossReference';
import { tableProperties } from '../../ui-strings/tableProperties';
import type { CrossReferenceTarget, TablePropertiesPatch, TablePropertiesState } from '../panel-types';
import InsertTableGrid from '../pickers/InsertTableGrid.vue';
import ContextMenuLinkPopover from '../popovers/ContextMenuLinkPopover.vue';
import CrossReferenceDialog from '../dialogs/CrossReferenceDialog.vue';
import BookmarkDialog from '../dialogs/BookmarkDialog.vue';
import CommentPopover from '../popovers/CommentPopover.vue';
import SplitCellPopover from '../popovers/SplitCellPopover.vue';
import ShadingPicker from '../pickers/ShadingPicker.vue';
import TablePropertiesDialog from '../dialogs/TablePropertiesDialog.vue';
import MenuIcon from './MenuIcon.vue';
import Menu, { nextEnabledMenuIndex } from './Menu.vue';
import type { MenuItem, MenuSection } from './menu-types';
import { contextMenuSections, tableActionSections } from './context-menu-sections';
import type {
  ContextMenuBookmarkState,
  ContextMenuBusyState,
  ContextMenuCommentMention,
  ContextMenuCommentUser,
  ContextMenuCrossReferenceState,
  ContextMenuIntent,
  ContextMenuItem,
  ContextMenuPanelKind,
  ContextMenuSection,
  ContextMenuTableAction,
  ContextMenuTrigger,
} from './context-menu-types';

const props = defineProps<{
  open: boolean;
  x: number;
  y: number;
  trigger: ContextMenuTrigger;
  sections: readonly ContextMenuSection[];
  selectionText?: string;
  bookmarks?: ContextMenuBookmarkState;
  crossReferences?: ContextMenuCrossReferenceState;
  linkEdit?: { href: string; text: string } | null;
  linkMultiBlock?: boolean;
  tableActions?: readonly ContextMenuTableAction[];
  splitCell?: ContextMenuBusyState;
  tableAction?: ContextMenuBusyState;
  requestCellSplit?: () => Promise<boolean>;
  tablePropertiesState?: TablePropertiesState | null;
  tablePropertiesLoading?: boolean;
  users?: readonly ContextMenuCommentUser[];
  i18n?: V2UiI18n;
}>();
const uiLang = computed(() => v2UiLang(props.i18n));

const emit = defineEmits<{
  (e: 'select', item: ContextMenuItem): void;
  (e: 'table-action', action: ContextMenuTableAction): void;
  (e: 'bookmark-name-edit'): void;
  (e: 'panel-open', kind: ContextMenuPanelKind): void;
  (e: 'submit', intent: ContextMenuIntent): void;
  (e: 'close', restoreFocus?: boolean): void;
}>();

interface ActivePanel {
  itemId: string;
  kind: ContextMenuPanelKind | 'table-split';
  parent?: ActivePanel;
}
const activePanel = ref<ActivePanel | null>(null);
const tableActionHighlighted = ref(-1);
function closePanel(): void {
  const panel = activePanel.value;
  if (panel?.parent) {
    tableActionHighlighted.value = (props.tableActions ?? []).findIndex(
      (action) => action.id === panel.itemId && !action.disabled,
    );
    activePanel.value = panel.parent;
    return;
  }
  activePanel.value = null;
  tableActionHighlighted.value = -1;
  highlighted.value = flatItems.value.findIndex((item) => item.id === panel?.itemId && !item.disabled);
}
function cancelBookmarkPanel(): void {
  if (!props.bookmarks?.busy) dialogSurface?.close();
}
function onTableSubmit(size: { rows: number; columns: number }): void {
  emit('submit', { kind: 'insert.table', rows: size.rows, columns: size.columns });
}
function onLinkSubmit(value: { href: string; text?: string }): void {
  emit('submit', { kind: 'insert.link', href: value.href, text: value.text });
}
function onLinkRemove(): void {
  emit('submit', { kind: 'link.remove' });
}
function onCommentSubmit(value: { text: string; mentions: ContextMenuCommentMention[] }): void {
  emit('submit', { kind: 'review.comment', text: value.text, mentions: value.mentions });
}
async function onTableAction(action: ContextMenuTableAction): Promise<void> {
  if (action.splitsCell) {
    if (props.requestCellSplit && !(await props.requestCellSplit())) return;
    if (!props.open) return;
    activePanel.value = { itemId: action.id, kind: 'table-split', parent: activePanel.value ?? undefined };
    return;
  }
  emit('table-action', action);
}
function onSplitCellSubmit(size: { rows: number; columns: number }): void {
  emit('submit', { kind: 'table.splitCell', ...size });
}
function onCellBackgroundSubmit(value: { color: string | null }): void {
  emit('submit', { kind: 'table.setCellBackground', color: value.color });
}
function onTablePropertiesSubmit(value: TablePropertiesPatch): void {
  emit('submit', { kind: 'table.applyProperties', ...value });
}

interface ContextMenuSurfaceHandle {
  close(): void;
  result: Promise<{ status: string }>;
}

interface ContextMenuSurfaceManager {
  open(request: {
    mode: 'dialog';
    component: unknown;
    props: Record<string, unknown>;
    ariaLabel: string;
    closeOnBackdrop: boolean;
    closeOnEscape?: boolean;
    dialog: { maxWidth: number | string };
  }): ContextMenuSurfaceHandle;
}

const surfaceManager = inject<ContextMenuSurfaceManager | null>('surfaceManager', null);
let dialogSurface: ContextMenuSurfaceHandle | null = null;
const dialogSurfaceProps = reactive({
  state: props.tablePropertiesState ?? null,
  stateLoading: props.tablePropertiesLoading ?? false,
  i18n: props.i18n,
  onSubmit: onTablePropertiesSubmit,
  onCancel: () => dialogSurface?.close(),
});

const crossReferenceSurfaceProps = reactive({
  state: props.crossReferences,
  i18n: props.i18n,
  onSubmit: (target: CrossReferenceTarget) => emit('submit', { kind: 'insert.crossReference', target }),
  onCancel: () => dialogSurface?.close(),
});
watch(
  () => props.crossReferences,
  (state) => {
    crossReferenceSurfaceProps.state = state;
  },
);
const bookmarkSurfaceProps = reactive({
  state: props.bookmarks,
  i18n: props.i18n,
  onSubmit: (name: string) => emit('submit', { kind: 'insert.bookmark', name }),
  onEdit: () => emit('bookmark-name-edit'),
  onCancel: () => {
    if (!props.bookmarks?.busy) dialogSurface?.close();
  },
});
watch(
  () => props.bookmarks,
  (state) => {
    bookmarkSurfaceProps.state = state;
  },
);
const isDialogPanel = computed(() =>
  ['table-properties', 'cross-reference', 'bookmark-input'].includes(activePanel.value?.kind ?? ''),
);

function closeDialogSurface(): void {
  const handle = dialogSurface;
  dialogSurface = null;
  handle?.close();
}

watch([() => props.tablePropertiesState, () => props.tablePropertiesLoading], ([state, loading]) => {
  dialogSurfaceProps.state = state ?? null;
  dialogSurfaceProps.stateLoading = loading ?? false;
});

watch([() => props.open, () => activePanel.value?.kind], ([open, kind]) => {
  if (!open || (kind !== 'table-properties' && kind !== 'cross-reference' && kind !== 'bookmark-input')) {
    closeDialogSurface();
    return;
  }
  if (dialogSurface) return;
  if (!surfaceManager) {
    emit('close');
    return;
  }
  const handle = surfaceManager.open({
    mode: 'dialog',
    component:
      kind === 'table-properties'
        ? TablePropertiesDialog
        : kind === 'cross-reference'
          ? CrossReferenceDialog
          : BookmarkDialog,
    props:
      kind === 'table-properties'
        ? dialogSurfaceProps
        : kind === 'cross-reference'
          ? crossReferenceSurfaceProps
          : bookmarkSurfaceProps,
    ariaLabel:
      kind === 'table-properties'
        ? createUiTranslator('tableProperties', tableProperties, props.i18n).string('title')
        : kind === 'cross-reference'
          ? createUiTranslator('crossReference', crossReference, props.i18n).string('title')
          : createUiTranslator('bookmark', bookmark, props.i18n).string('title'),
    closeOnBackdrop: false,
    closeOnEscape: kind === 'bookmark-input' ? false : undefined,
    dialog: {
      maxWidth:
        kind === 'table-properties'
          ? 700
          : kind === 'cross-reference'
            ? 'var(--sd-ui-cross-reference-max-width, 480px)'
            : 'var(--sd-ui-bookmark-max-width, 400px)',
    },
  });
  dialogSurface = handle;
  void handle.result.then((result) => {
    if (dialogSurface !== handle) return;
    dialogSurface = null;
    emit('close', result.status === 'closed');
  });
});

const highlighted = ref(-1);

const flatItems = computed<readonly ContextMenuItem[]>(() => props.sections.flatMap((section) => section.items));

watch(flatItems, (items, previous) => {
  if (!props.open || props.trigger !== 'slash' || activePanel.value) return;
  const selectedId = previous[highlighted.value]?.id;
  const index = items.findIndex((item) => item.id === selectedId && !item.disabled);
  highlighted.value = index < 0 ? nextEnabledMenuIndex(items, -1, 1) : index;
  void nextTick(reposition);
});

const menuEl = ref<HTMLElement | null>(null);
const pos = ref<{ left: number; top: number }>({ left: 0, top: 0 });

const VIEWPORT_MARGIN = 4;
function reposition(): void {
  let vx = props.x;
  let vy = props.y;
  const el = menuEl.value;
  if (el && typeof window !== 'undefined') {
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    if (w > 0 && props.x + w > vw - VIEWPORT_MARGIN) vx = props.x - w;
    if (h > 0 && props.y + h > vh - VIEWPORT_MARGIN) vy = props.y - h;
    vx = Math.max(VIEWPORT_MARGIN, Math.min(vx, vw - w - VIEWPORT_MARGIN));
    vy = Math.max(VIEWPORT_MARGIN, Math.min(vy, vh - h - VIEWPORT_MARGIN));
  }
  pos.value = { left: vx, top: vy };
  el?.querySelector('.sd-menu__item--highlighted')?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
}

const menuRef = ref<InstanceType<typeof Menu> | null>(null);
const contextMenuText = computed(() => createUiTranslator('contextMenu', contextMenu, props.i18n));
const menuLabel = computed(() => contextMenuText.value.string('menuLabel'));
const editTableLabel = computed(() => contextMenuText.value.string('editTable'));
const ownsFocus = computed(() => props.trigger !== 'slash');

const menuSections = computed(() => contextMenuSections(props.sections, { documentLang: uiLang.value.documentText }));
const tableActionMenuSections = computed(() => tableActionSections(props.tableActions ?? []));
const MENU_CLASSES = {
  section: 'v2-context-menu__section',
  item: 'v2-context-menu__item',
  itemDisabled: 'v2-context-menu__item--disabled',
  itemHighlighted: 'v2-context-menu__item--highlighted',
  filledIcon: 'v2-context-menu__icon',
  label: 'v2-context-menu__label',
  shortcut: 'v2-context-menu__shortcut',
};
const TABLE_ACTION_CLASSES = {
  separator: 'v2-table-actions__divider',
  item: 'v2-table-actions__item',
  itemDisabled: 'v2-table-actions__item--disabled',
  itemHighlighted: 'v2-table-actions__item--highlighted',
  icon: 'v2-table-actions__icon',
  label: 'v2-table-actions__label',
};

const menuIndex = (sections: readonly MenuSection[], item: MenuItem): number =>
  sections.flatMap((section) => section.items).indexOf(item);

function onMenuSelect(item: MenuItem): void {
  const chosen = flatItems.value[menuIndex(menuSections.value, item)];
  if (chosen) choose(chosen);
}

function onTableActionSelect(item: MenuItem, event: Event): void {
  event.stopPropagation();
  const action = props.tableActions?.[menuIndex(tableActionMenuSections.value, item)];
  if (action) void onTableAction(action);
}

function choose(item: ContextMenuItem): void {
  if (item.disabled) return;
  if (item.panel) {
    tableActionHighlighted.value = -1;
    activePanel.value = { itemId: item.id, kind: item.panel };
    emit('panel-open', item.panel);
    return;
  }
  emit('select', item);
}

function highlightAtPoint(clientX: number, clientY: number): void {
  const id =
    document
      .elementFromPoint(clientX, clientY)
      ?.closest?.('[data-sd-context-menu-item]')
      ?.getAttribute('data-sd-context-menu-item') ?? null;
  const index = id ? flatItems.value.findIndex((item) => item.id === id) : -1;
  highlighted.value = index !== -1 && !flatItems.value[index]?.disabled ? index : -1;
}

function onPointerMove(event: PointerEvent): void {
  if (!props.open || activePanel.value) return;
  highlightAtPoint(event.clientX, event.clientY);
}

function onKeydown(event: KeyboardEvent): void {
  if (!props.open) return;
  if (event.key === 'Tab' && ownsFocus.value && (!activePanel.value || activePanel.value.kind === 'table-actions')) {
    event.preventDefault();
    event.stopPropagation();
    emit('close');
    return;
  }
  if (activePanel.value) {
    if (activePanel.value.kind === 'bookmark-input') {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        cancelBookmarkPanel();
      }
      return;
    }
    if (isDialogPanel.value) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      closePanel();
    }
    return;
  }
  if (!['ArrowDown', 'ArrowUp', 'Enter', 'Escape'].includes(event.key)) return;
  if (props.trigger === 'slash' && event.key !== 'Escape' && !flatItems.value.some((item) => !item.disabled)) {
    emit('close', false);
    return;
  }
  menuRef.value?.handleKeydown(event);
}

function bindMenuListeners(): void {
  window.addEventListener('resize', reposition);
  document.addEventListener('keydown', onKeydown, true);
  document.addEventListener('pointermove', onPointerMove, true);
}
function unbindMenuListeners(): void {
  window.removeEventListener('resize', reposition);
  document.removeEventListener('keydown', onKeydown, true);
  document.removeEventListener('pointermove', onPointerMove, true);
}

watch(
  () => props.open,
  (open) => {
    if (open) {
      activePanel.value = null;
      pos.value = { left: props.x, top: props.y };
      highlighted.value = props.trigger === 'click' ? -1 : nextEnabledMenuIndex(flatItems.value, -1, 1);
      bindMenuListeners();
      void nextTick(() => {
        if (!props.open) return;
        menuEl.value?.showPopover?.();
        reposition();
        if (props.trigger === 'click') highlightAtPoint(props.x, props.y);
        if (ownsFocus.value) menuRef.value?.focus();
      });
    } else {
      unbindMenuListeners();
    }
  },
);

watch(ownsFocus, (owns) => {
  if (owns && props.open && !activePanel.value) void nextTick(() => menuRef.value?.focus());
});

watch(activePanel, () => {
  if (props.open) void nextTick(reposition);
});

onBeforeUnmount(() => {
  unbindMenuListeners();
  closeDialogSurface();
});
</script>

<template>
  <div
    v-if="open && !isDialogPanel"
    ref="menuEl"
    class="sd-context-menu v2-context-menu sd-menu-surface"
    :class="{ 'sd-context-menu--panel': !!activePanel, 'v2-context-menu--panel': !!activePanel }"
    data-sd-context-menu
    :lang="uiLang.surface"
    :data-sd-context-menu-trigger="trigger"
    :data-sd-context-menu-panel-open="activePanel ? activePanel.kind : undefined"
    popover="manual"
    :style="{ left: `${pos.left}px`, top: `${pos.top}px` }"
    @contextmenu.prevent
  >
    <p v-if="!activePanel && crossReferences?.error" role="alert">{{ crossReferences.error }}</p>
    <InsertTableGrid
      v-if="activePanel && activePanel.kind === 'table-grid'"
      :i18n="i18n"
      @submit="onTableSubmit"
      @cancel="closePanel"
    />
    <ContextMenuLinkPopover
      v-else-if="activePanel && activePanel.kind === 'link-input'"
      :selection-text="selectionText"
      :edit-link="linkEdit"
      :multi-block-disabled="linkMultiBlock"
      :i18n="i18n"
      @submit="onLinkSubmit"
      @remove="onLinkRemove"
      @cancel="closePanel"
    />
    <CommentPopover
      v-else-if="activePanel && activePanel.kind === 'comment-input'"
      :users="users"
      :i18n="i18n"
      @submit="onCommentSubmit"
      @cancel="closePanel"
    />
    <template v-else-if="activePanel && activePanel.kind === 'table-actions'">
      <Menu
        class="sd-context-menu__table-actions v2-table-actions"
        :sections="tableActionMenuSections"
        :classes="TABLE_ACTION_CLASSES"
        :surface="false"
        :label="editTableLabel"
        v-model:highlighted="tableActionHighlighted"
        autofocus
        :highlight-first="tableActionHighlighted < 0"
        data-sd-context-menu-panel="table-actions"
        @select="onTableActionSelect"
        @cancel="closePanel"
      >
        <template #icon="{ item }"><MenuIcon :name="item.icon as string" /></template>
      </Menu>
      <p v-if="tableAction?.error" role="alert">{{ tableAction.error }}</p>
    </template>
    <SplitCellPopover
      v-else-if="activePanel && activePanel.kind === 'table-split'"
      :state="splitCell"
      :i18n="i18n"
      @submit="onSplitCellSubmit"
      @cancel="closePanel"
    />
    <ShadingPicker
      v-else-if="activePanel && activePanel.kind === 'cell-background'"
      :i18n="i18n"
      @submit="onCellBackgroundSubmit"
      @cancel="closePanel"
    />
    <Menu
      v-else-if="!activePanel"
      ref="menuRef"
      v-model:highlighted="highlighted"
      :sections="menuSections"
      :surface="false"
      :classes="MENU_CLASSES"
      :label="menuLabel"
      :autofocus="ownsFocus"
      @select="onMenuSelect"
      @cancel="emit('close')"
    >
      <template #icon="{ item }"><MenuIcon :name="item.icon as string" /></template>
    </Menu>
  </div>
</template>

<style scoped>
.sd-context-menu {
  inset: auto;
  position: fixed;
  z-index: 2147483000;
  max-height: calc(100dvh - 8px);
  overflow: auto;
  margin: 0;
}
.sd-context-menu--panel {
  min-width: 0;
  max-width: none;
}
.sd-context-menu__table-actions {
  min-width: 180px;
}
</style>
