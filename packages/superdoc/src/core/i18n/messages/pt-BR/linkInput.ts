import type { linkInput as english } from '@superdoc/common/ui-strings/linkInput';

export const linkInput = {
  addLinkTitle: 'Adicionar link',
  editLinkTitle: 'Editar link',
  textPlaceholder: 'Texto',
  urlPlaceholder: 'Digite ou cole um link',
  openLink: 'Abrir link',
  remove: 'Remover',
  apply: 'Aplicar',
  multiBlockUnsupported: 'Não é possível criar um link em uma seleção com vários blocos',
} satisfies Partial<Record<keyof typeof english, string>>;
