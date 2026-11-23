import type { headerFooter as english } from '../en/headerFooter.js';

export const headerFooter = {} satisfies Partial<Record<keyof typeof english, string>>;
