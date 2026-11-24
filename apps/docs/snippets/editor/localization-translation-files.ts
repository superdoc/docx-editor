import type { SuperDocTranslations } from 'superdoc';

type BundledLanguage = keyof SuperDocTranslations;
type Translate = (language: BundledLanguage, key: string) => string;

export function superdocTranslations(translate: Translate): SuperDocTranslations {
  const labels = (language: BundledLanguage) =>
    ({
      'comments.replyPrompt': translate(language, 'editor.replyPrompt'),
      'toolbar.search': translate(language, 'editor.find'),
    }) satisfies SuperDocTranslations[BundledLanguage];
  return { en: labels('en'), 'pt-BR': labels('pt-BR') };
}
