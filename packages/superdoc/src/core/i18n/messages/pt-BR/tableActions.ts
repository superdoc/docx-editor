import type { tableActions as english } from '../en/tableActions.js';

export const tableActions = {} satisfies Partial<Record<keyof typeof english, string>>;
