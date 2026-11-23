import type { pageNumber as english } from '../en/pageNumber.js';

export const pageNumber = {} satisfies Partial<Record<keyof typeof english, string>>;
