import type { proofing as english } from '@superdoc/common/ui-strings/proofing';

export const proofing = {
  loadingSuggestions: 'Carregando sugestões…',
  suggestionsUnavailable: 'Sugestões indisponíveis',
  noSuggestions: 'Nenhuma sugestão',
  ignore: 'Ignorar',
} satisfies Partial<Record<keyof typeof english, string>>;
