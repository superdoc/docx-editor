import type { CrossReferenceCandidate, CrossReferenceTarget, TablePropertiesPatch } from '../panel-types';

export type ContextMenuTrigger = 'click' | 'slash' | 'programmatic';

export type ContextMenuPanelKind =
  | 'bookmark-input'
  | 'cross-reference'
  | 'link-input'
  | 'comment-input'
  | 'table-grid'
  | 'table-actions'
  | 'cell-background'
  | 'table-properties';

export interface ContextMenuItem {
  id: string;
  label: string;
  icon?: string;
  shortcut?: string;
  disabled: boolean;
  documentText?: boolean;
  panel?: ContextMenuPanelKind;
}

export interface ContextMenuSection {
  id: string;
  items: readonly ContextMenuItem[];
}

export interface ContextMenuTableAction {
  id: string;
  label: string;
  icon: string;
  disabled: boolean;
  dividerAfter?: boolean;
  splitsCell?: boolean;
}

export interface ContextMenuCommentMention {
  id?: string | null;
  name?: string | null;
  email?: string | null;
}

export interface ContextMenuCommentUser extends ContextMenuCommentMention {
  role?: string | null;
  access?: { role?: string | null } | string | null;
}

export type ContextMenuIntent =
  | { kind: 'insert.table'; rows: number; columns: number }
  | { kind: 'insert.link'; href: string; text?: string }
  | { kind: 'link.remove' }
  | { kind: 'insert.bookmark'; name: string }
  | { kind: 'insert.crossReference'; target: CrossReferenceTarget }
  | { kind: 'review.comment'; text: string; mentions?: readonly ContextMenuCommentMention[] }
  | { kind: 'table.splitCell'; rows: number; columns: number }
  | { kind: 'table.setCellBackground'; color: string | null }
  | ({ kind: 'table.applyProperties' } & TablePropertiesPatch);

export interface ContextMenuBookmarkState {
  loading: boolean;
  busy: boolean;
  error: string;
  blocked: boolean;
}

export interface ContextMenuCrossReferenceState {
  candidates: CrossReferenceCandidate[];
  loading: boolean;
  busy: boolean;
  error: string;
}

export interface ContextMenuBusyState {
  busy: boolean;
  error: string;
}
