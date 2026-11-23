import type { search as english } from '../en/search.js';

export const search = {} satisfies Partial<Record<keyof typeof english, string>>;
