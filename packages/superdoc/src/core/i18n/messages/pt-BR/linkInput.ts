import type { linkInput as english } from '@superdoc/common/ui-strings/linkInput';

export const linkInput = {
  addLinkTitle: 'Adicionar Link',
  editLinkTitle: 'Editar Link',
  textPlaceholder: 'Texto',
  urlPlaceholder: 'Digite ou cole um link',
  openLink: 'Abrir Link',
  remove: 'Remover',
  apply: 'Aplicar',
  multiBlockUnsupported: 'Não é possível criar um link em uma seleção com vários blocos',
  pageAnchorTitle: 'Âncora da página',
  linkDetailsTitle: 'Detalhes do link',
  applyFailed: 'Não foi possível aplicar o link. Verifique a seleção e tente novamente.',
  goToAnchor: 'Ir para {anchor}',
  anchorUnavailable: 'O destino da referência não está disponível',
} satisfies Partial<Record<keyof typeof english, string>>;
