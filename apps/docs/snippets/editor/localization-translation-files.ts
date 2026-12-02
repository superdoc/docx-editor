import type { SuperDocTranslations } from 'superdoc';

type Language = 'en' | 'pt-BR';
type Translate = (language: Language, key: string) => string;

export function superdocTranslations(translate: Translate): SuperDocTranslations {
  const labels = (language: Language) =>
    ({
      'comments.inputPlaceholder': translate(language, 'editor.addComment'),
      'toolbar.search': translate(language, 'editor.find'),
    }) satisfies SuperDocTranslations[Language];
  return { en: labels('en'), 'pt-BR': labels('pt-BR') };
}
