import type { comments as english } from '../en/comments.js';

export const comments = {
  inputPlaceholder: 'Adicionar um comentário',
} satisfies Partial<Record<keyof typeof english, string>>;
