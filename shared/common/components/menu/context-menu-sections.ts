import type { MenuItem, MenuSection } from './menu-types';
import type { ContextMenuSection, ContextMenuTableAction } from './context-menu-types';

const itemAttrs = (item: { id: string; disabled: boolean }): Record<string, string | undefined> => ({
  'data-sd-context-menu-item': item.id,
  'data-sd-context-menu-disabled': item.disabled ? '' : undefined,
});

export function contextMenuSections(
  sections: readonly ContextMenuSection[],
  options: { documentLang: string | undefined },
): MenuSection[] {
  return sections.map((section) => ({
    id: section.id,
    attrs: { 'data-sd-context-menu-section': section.id },
    items: section.items.map((item) => ({
      id: item.id,
      label: item.label,
      icon: item.icon,
      shortcut: item.shortcut,
      disabled: item.disabled,
      lang: item.documentText ? options.documentLang : undefined,
      attrs: itemAttrs(item),
    })),
  }));
}

export function tableActionSections(actions: readonly ContextMenuTableAction[]): MenuSection[] {
  const sections: MenuSection[] = [];
  let items: MenuItem[] = [];
  for (const action of actions) {
    items.push({
      id: action.id,
      label: action.label,
      icon: action.icon,
      disabled: action.disabled,
      attrs: itemAttrs(action),
    });
    if (action.dividerAfter) {
      sections.push({ id: `table-actions-${sections.length}`, items });
      items = [];
    }
  }
  if (items.length) sections.push({ id: `table-actions-${sections.length}`, items });
  return sections;
}
