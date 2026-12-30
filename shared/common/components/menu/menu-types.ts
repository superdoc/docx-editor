export interface MenuItem {
  id: string;
  label: string;
  icon?: unknown;
  shortcut?: string;
  disabled?: boolean;
  submenu?: boolean;
  lang?: string;
  class?: unknown;
  attrs?: Record<string, string | undefined>;
}

export interface MenuSection {
  id: string;
  items: readonly MenuItem[];
  attrs?: Record<string, string | undefined>;
}

export interface MenuClasses {
  section?: string;
  separator?: string;
  item?: string;
  itemDisabled?: string;
  itemHighlighted?: string;
  icon?: string;
  filledIcon?: string;
  label?: string;
  shortcut?: string;
}
