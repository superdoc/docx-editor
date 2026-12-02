import { COLOR_PALETTE, type ColorNameKey } from '../ui-strings/colors';

export interface ColorPickerSwatch {
  readonly value: string;
  readonly label: string;
}

export interface ColorPickerSection {
  readonly label?: string;
  readonly rows: readonly (readonly ColorPickerSwatch[])[];
}

export type ColorPickerPalette = readonly ColorPickerSection[];

export function defaultColorPalette(nameOf: (key: ColorNameKey) => string): ColorPickerPalette {
  return [
    { rows: COLOR_PALETTE.map((row) => row.map(({ hex, nameKey }) => ({ value: `#${hex}`, label: nameOf(nameKey) }))) },
  ];
}

export function normalizeColor(value: string | null | undefined): string | null {
  if (!value) return null;
  return value.trim().replace(/^#/, '').toUpperCase() || null;
}

export function sameColor(a: string | null | undefined, b: string | null | undefined): boolean {
  const left = normalizeColor(a);
  return left !== null && left === normalizeColor(b);
}

function relativeLuminance(hex: string): number {
  const [red, green, blue] = [0, 2, 4].map((start) => {
    const channel = parseInt(hex.slice(start, start + 2), 16) / 255;
    return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

export function checkColorFor(value: string): '#000' | '#FFF' {
  const hex = normalizeColor(value);
  if (!hex || !/^[0-9A-F]{6}$/.test(hex)) return '#000';
  const luminance = relativeLuminance(hex);
  return (luminance + 0.05) / 0.05 >= 1.05 / (luminance + 0.05) ? '#000' : '#FFF';
}
