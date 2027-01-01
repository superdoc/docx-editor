import type { StylesDocumentProperties } from './styles-types.ts';

export const TABLE_STYLE_ID_TABLE_GRID = 'TableGrid';
export const TABLE_STYLE_ID_TABLE_NORMAL = 'TableNormal';

export const TABLE_FALLBACK_BORDER = { val: 'single', size: 4, color: '#000000' } as const;

export const TABLE_FALLBACK_BORDERS = {
  top: { ...TABLE_FALLBACK_BORDER },
  left: { ...TABLE_FALLBACK_BORDER },
  bottom: { ...TABLE_FALLBACK_BORDER },
  right: { ...TABLE_FALLBACK_BORDER },
  insideH: { ...TABLE_FALLBACK_BORDER },
  insideV: { ...TABLE_FALLBACK_BORDER },
} as const;

export const TABLE_FALLBACK_CELL_PADDING = { top: 0, bottom: 0, left: 108, right: 108 } as const;

export type ResolvedStyleSource = 'explicit' | 'settings-default' | 'type-default' | 'builtin-fallback' | 'none';

export interface ResolvedStyle {
  styleId: string | null;
  source: ResolvedStyleSource;
}

export interface TableSemanticStyleHints {
  readonly normalTableStyleId?: string | null;
  readonly tableGridStyleId?: string | null;
}

export function isKnownTableStyleId(
  styleId: string | null | undefined,
  translatedLinkedStyles: StylesDocumentProperties | null | undefined,
): boolean {
  if (!styleId || !translatedLinkedStyles?.styles) return false;
  const def = translatedLinkedStyles.styles[styleId];
  return def != null && def.type === 'table';
}

export function findTypeDefaultTableStyleId(
  translatedLinkedStyles: StylesDocumentProperties | null | undefined,
): string | null {
  if (!translatedLinkedStyles?.styles) return null;
  for (const [styleId, def] of Object.entries(translatedLinkedStyles.styles)) {
    if (def.type === 'table' && def.default === true) {
      return styleId;
    }
  }
  return null;
}

export function resolveExistingTableEffectiveStyleId(
  explicitTableStyleId: string | null | undefined,
  translatedLinkedStyles: StylesDocumentProperties | null | undefined,
): ResolvedStyle {
  if (explicitTableStyleId && isKnownTableStyleId(explicitTableStyleId, translatedLinkedStyles)) {
    return { styleId: explicitTableStyleId, source: 'explicit' };
  }

  const typeDefault = findTypeDefaultTableStyleId(translatedLinkedStyles);
  if (typeDefault) {
    return { styleId: typeDefault, source: 'type-default' };
  }

  return { styleId: null, source: 'none' };
}

export function resolvePreferredNewTableStyleId(
  settingsDefaultTableStyleId: string | null | undefined,
  translatedLinkedStyles: StylesDocumentProperties | null | undefined,
  semanticHints: TableSemanticStyleHints = {},
): ResolvedStyle {
  if (settingsDefaultTableStyleId && isKnownTableStyleId(settingsDefaultTableStyleId, translatedLinkedStyles)) {
    return { styleId: settingsDefaultTableStyleId, source: 'settings-default' };
  }

  const typeDefault = findTypeDefaultTableStyleId(translatedLinkedStyles);
  const normalTableStyleId = semanticHints.normalTableStyleId ?? TABLE_STYLE_ID_TABLE_NORMAL;
  if (typeDefault && typeDefault !== normalTableStyleId) {
    return { styleId: typeDefault, source: 'type-default' };
  }

  const tableGridStyleId = semanticHints.tableGridStyleId ?? TABLE_STYLE_ID_TABLE_GRID;
  if (isKnownTableStyleId(tableGridStyleId, translatedLinkedStyles)) {
    return { styleId: tableGridStyleId, source: 'builtin-fallback' };
  }

  return { styleId: null, source: 'none' };
}
