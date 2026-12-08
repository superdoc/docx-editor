import type { proofing as english } from '@superdoc/common/ui-strings/proofing';

export const proofing = {
  loadingSuggestions: 'Carregando sugestões…',
  suggestionsUnavailable: 'Sugestões indisponíveis',
  noSuggestions: 'Sem sugestões',
  ignore: 'Ignorar',
} satisfies Partial<Record<keyof typeof english, string>>;
