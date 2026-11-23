import type { pasteOptions as english } from '../en/pasteOptions.js';

export const pasteOptions = {} satisfies Partial<Record<keyof typeof english, string>>;
