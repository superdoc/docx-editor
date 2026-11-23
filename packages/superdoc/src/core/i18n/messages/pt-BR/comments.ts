import type { comments as english } from '../en/comments.js';

export const comments = {} satisfies Partial<Record<keyof typeof english, string>>;
