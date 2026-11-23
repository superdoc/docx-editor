import type { trackChanges as english } from '../en/trackChanges.js';

export const trackChanges = {} satisfies Partial<Record<keyof typeof english, string>>;
