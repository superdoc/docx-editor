import type { watermark as english } from '../en/watermark.js';

export const watermark = {} satisfies Partial<Record<keyof typeof english, string>>;
