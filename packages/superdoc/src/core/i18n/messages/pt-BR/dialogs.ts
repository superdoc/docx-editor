import type { dialogs as english } from '../en/dialogs.js';

export const dialogs = {} satisfies Partial<Record<keyof typeof english, string>>;
