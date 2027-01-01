import type { proofing as english } from '@superdoc/common/ui-strings/proofing';

export const proofing = {
  loadingSuggestions: 'Cargando sugerencias…',
  suggestionsUnavailable: 'Sugerencias no disponibles',
  noSuggestions: 'No hay sugerencias',
  ignore: 'Omitir',
} satisfies Partial<Record<keyof typeof english, string>>;
