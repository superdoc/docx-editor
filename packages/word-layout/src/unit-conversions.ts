export const TWIPS_PER_INCH = 1440;
export const PIXELS_PER_INCH = 96;

export const TWIPS_PER_POINT = 20;
export const POINTS_PER_TWIP = 1 / TWIPS_PER_POINT;

export const TWIPS_PER_PIXEL = Math.round(TWIPS_PER_INCH / PIXELS_PER_INCH);
export const PIXELS_PER_TWIP = 1 / TWIPS_PER_PIXEL;

/**
 * Validates and converts a value to a finite number.
 *
 * This helper ensures that conversion functions handle invalid inputs
 * consistently by filtering out null, undefined, NaN, and Infinity values.
 *
 * @param value - The value to validate and convert
 * @returns The validated number if finite, otherwise null
 * @internal
 */
const toFiniteNumber = (value?: number | null): number | null => {
  if (value == null) return null;
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : null;
};

export const pixelsToTwips = (px?: number | null): number => {
  const numeric = toFiniteNumber(px);
  if (numeric == null) return 0;
  return Math.round(numeric * TWIPS_PER_PIXEL);
};

export const twipsToPixels = (twips?: number | null): number => {
  const numeric = toFiniteNumber(twips);
  if (numeric == null) return 0;
  return numeric * PIXELS_PER_TWIP;
};

export const pointsToTwips = (points?: number | null): number => {
  const numeric = toFiniteNumber(points);
  if (numeric == null) return 0;
  return numeric * TWIPS_PER_POINT;
};

export const twipsToPoints = (twips?: number | null): number => {
  const numeric = toFiniteNumber(twips);
  if (numeric == null) return 0;
  return numeric * POINTS_PER_TWIP;
};

export const halfPointsToPoints = (halfPoints?: number | null): number => {
  const numeric = toFiniteNumber(halfPoints);
  if (numeric == null) return 0;
  return numeric / 2;
};

export const pointsToHalfPoints = (points?: number | null): number => {
  const numeric = toFiniteNumber(points);
  if (numeric == null) return 0;
  return numeric * 2;
};
