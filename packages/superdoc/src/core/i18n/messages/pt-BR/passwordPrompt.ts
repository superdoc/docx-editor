import type { passwordPrompt as english } from '../en/passwordPrompt.js';

export const passwordPrompt = {} satisfies Partial<Record<keyof typeof english, string>>;
