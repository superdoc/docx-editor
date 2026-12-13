import type { bookmark as english } from '@superdoc/common/ui-strings/bookmark';

export const bookmark = {
  title: 'Criar Indicador',
  description: 'Dê nome a um local deste documento para criar um link para ele depois.',
  close: 'Fechar indicador',
  name: 'Nome do indicador',
  nameHint:
    'Comece com uma letra ou sublinhado. Use letras, marcas combinatórias, dígitos, sublinhados ou hifens apenas no interior.',
  checking: 'Verificando a posição selecionada…',
  create: 'Criar',
  selectPosition: 'Selecione uma posição para o indicador dentro de um único parágrafo.',
  bodyOnly: 'Indicadores podem ser criados no corpo do documento. Volte ao corpo e tente novamente.',
  documentChanged: 'O documento foi alterado. Abra o menu novamente e selecione de novo a posição do indicador.',
  permissionDenied: 'Você não tem permissão para criar um indicador nesta posição.',
  nameExists: 'Já existe um indicador com esse nome. Escolha outro nome.',
  invalidName:
    'Comece o nome com uma letra ou sublinhado, use apenas letras, marcas combinatórias, dígitos, sublinhados ou hifens apenas no interior e no máximo 40 caracteres. Algumas letras contam como duas.',
  invalidPosition:
    'Esta posição não pode conter um indicador. Abra o menu novamente e selecione uma posição dentro de um único parágrafo.',
  createFailed: 'Não foi possível criar o indicador. Abra o menu novamente e selecione de novo a posição do indicador.',
} satisfies Partial<Record<keyof typeof english, string>>;
