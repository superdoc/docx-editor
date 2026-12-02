import type { collaborators as english } from '@superdoc/common/ui-strings/collaborators';

export const collaborators = {
  anonymous: 'Anônimo',
} satisfies Partial<Record<keyof typeof english, string>>;
