import type { crossReference as english } from '@superdoc/common/ui-strings/crossReference';

export const crossReference = {
  title: 'Inserir Referência Cruzada',
  description: 'Crie um link para um título ou indicador deste documento.',
  close: 'Fechar referência cruzada',
  searchLabel: 'Encontrar um destino',
  searchPlaceholder: 'Pesquisar títulos e indicadores',
  loading: 'Carregando destinos…',
  destinations: 'Destinos da referência',
  untitledHeading: 'Título sem nome',
  heading: 'Título',
  bookmark: 'Indicador',
  empty: 'Nenhum destino encontrado.',
  hint: 'O texto da referência permanece como foi inserido.',
  insert: 'Inserir',
  documentChanged: 'O documento foi alterado. Abra o menu novamente e selecione de novo o ponto de inserção.',
  loadFailed: 'Não foi possível carregar os destinos da referência.',
  unavailable: 'A criação de referências não está disponível. Abra o documento novamente e tente outra vez.',
  insertFailed: 'Não foi possível inserir a referência.',
  targetUnavailable:
    'O destino da referência não está disponível. Abra o menu novamente para escolher um destino atual.',
  selectText: 'Selecione um texto dentro de um único parágrafo para inserir uma referência.',
  bodyOnly: 'Referências cruzadas podem ser inseridas no corpo do documento. Volte ao corpo e tente novamente.',
  changedWhileChoosing:
    'O documento foi alterado enquanto você escolhia uma referência. Abra o menu novamente, selecione o ponto de inserção e tente outra vez.',
  permissionDenied: 'Você não tem permissão para inserir uma referência nesta posição.',
  overlapsLink: 'Referências não podem se sobrepor a um link existente. Escolha outra posição.',
  paragraphHasFields: 'Este parágrafo contém campos. Escolha outro parágrafo para a referência.',
  paragraphHasReview:
    'Este parágrafo contém alterações controladas ou comentários. Escolha outro parágrafo para a referência.',
  unsupportedRange: 'Escolha uma posição de texto compatível dentro de um único parágrafo.',
  unsupportedPosition: 'Esta posição não pode conter uma referência. Escolha outro parágrafo.',
  noAuthor: 'Sua identidade de edição não está disponível. Abra o documento novamente e tente outra vez.',
  headingDestinationFailed: 'Não foi possível criar um destino de título.',
  headingCreatedReopen:
    'O destino de título foi criado. Abra o menu novamente e selecione o ponto de inserção para inserir a referência.',
  headingCreatedInsertFailed:
    'O destino de título foi criado, mas não foi possível inserir a referência. Abra o menu novamente, selecione o ponto de inserção e tente outra vez.',
  insertCheck: 'Não foi possível inserir a referência. Verifique o destino e a seleção.',
} satisfies Partial<Record<keyof typeof english, string>>;
