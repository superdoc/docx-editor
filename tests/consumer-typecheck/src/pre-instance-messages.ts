import { getSuperDocMessage } from 'superdoc';
declare const preferredLanguages: readonly string[];

const startupMessage: Promise<string> = getSuperDocMessage('common.editorLoadFailed', {
  locale: preferredLanguages,
  translations: { 'pt-BR': { 'common.editorLoadFailed': 'Editor indisponível.' } },
});
const defaultMessage: Promise<string> = getSuperDocMessage('common.editorLoadFailed');
const countedMessage: Promise<string> = getSuperDocMessage('comments.moreReplies', { locale: 'en' }, { count: 2 });
// @ts-expect-error public message lookup rejects unknown keys
getSuperDocMessage('common.notAKey');
// @ts-expect-error message overrides must be strings
getSuperDocMessage('common.editorLoadFailed', { translations: { en: { 'common.editorLoadFailed': 2 } } });
// @ts-expect-error message parameters must be strings or numbers
getSuperDocMessage('comments.moreReplies', {}, { count: false });
export const preInstanceMessages = [startupMessage, defaultMessage, countedMessage];
