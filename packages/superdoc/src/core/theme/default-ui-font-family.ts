export const DEFAULT_UI_FONT_FAMILY = 'Arial, Helvetica, sans-serif';

export const THEMED_UI_FONT_FAMILY = `var(--sd-ui-font-family, ${DEFAULT_UI_FONT_FAMILY})`;

export function configuredUiFontFamily(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}
