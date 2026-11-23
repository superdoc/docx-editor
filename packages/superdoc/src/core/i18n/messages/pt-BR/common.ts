import type { common as english } from '../en/common.js';

export const common = {} satisfies Partial<Record<keyof typeof english, string>>;
