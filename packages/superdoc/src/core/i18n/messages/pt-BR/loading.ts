import type { loading as english } from '../en/loading.js';

export const loading = {} satisfies Partial<Record<keyof typeof english, string>>;
