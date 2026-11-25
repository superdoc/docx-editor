import type { Config, SuperDocTranslations } from 'superdoc';

declare const preferredLanguages: readonly string[];

const single: Config = {
  selector: '#editor',
  locale: 'pt-BR',
  translations: {
    en: { 'toolbar.search': 'Find in contract' },
    'pt-BR': { 'toolbar.search': 'Buscar no contrato', 'toolbar.bold': undefined },
  },
};

const preferred: Config = { selector: '#editor', locale: preferredLanguages, translations: {} };

const spanish: Config = {
  selector: '#editor',
  locale: 'es',
  translations: { es: { 'toolbar.search': 'Buscar en el contrato' } },
};
const spanishSearch: string | undefined = spanish.translations?.es?.['toolbar.search'];

const shared: SuperDocTranslations = { 'pt-BR': { 'toolbar.search': 'Buscar no contrato' } };
const deprecated: SuperDocTranslations = {
  en: { 'comments.moreReply': 'One more reply', 'trackChanges.changedListFormattingOneItem': 'One list item' },
  'pt-BR': {
    'comments.moreReply': 'Mais uma resposta',
    'trackChanges.changedListFormattingOneItem': 'Um item da lista',
  },
};
const fromConfig: Config['translations'] = shared;
const toConfig: SuperDocTranslations | undefined = single.translations;
const portuguese: string | undefined = toConfig?.['pt-BR']?.['toolbar.search'];
const appLanguageAlias: SuperDocTranslations = { fr: { 'toolbar.bold': 'Gras' } };
const appLanguage: Config = {
  selector: '#editor',
  locale: ['fr-CA', 'pt-BR'],
  translations: { fr: { 'toolbar.bold': 'Gras' }, 'pt-PT': { 'toolbar.bold': 'Negrito' } },
};
const appLanguageBold: string | undefined = appLanguage.translations?.['fr']?.['toolbar.bold'];

const unknownKeyInAppLanguage: Config = {
  selector: '#editor',
  // @ts-expect-error an app-supplied language still rejects a key SuperDoc does not define
  translations: { fr: { 'toolbar.bolt': 'Gras' } },
};

const nonStringAppLanguage: Config = {
  selector: '#editor',
  // @ts-expect-error an app-supplied language maps keys to strings
  translations: { fr: 'Gras' },
};

const unknownKey: Config = {
  selector: '#editor',
  // @ts-expect-error translations reject a key SuperDoc does not define
  translations: { en: { 'toolbar.bolt': 'Bold' } },
};

const nonStringValue: Config = {
  selector: '#editor',
  // @ts-expect-error translation values are strings
  translations: { en: { 'toolbar.bold': 42 } },
};

const removedUiStrings: Config = {
  selector: '#editor',
  // @ts-expect-error ui.strings was replaced by translations
  ui: { strings: { 'toolbar.bold': 'Bold' } },
};

export const configLocaleTranslations = [
  single,
  preferred,
  deprecated,
  spanish,
  spanishSearch,
  fromConfig,
  portuguese,
  appLanguageAlias,
  appLanguage,
  appLanguageBold,
  unknownKeyInAppLanguage,
  nonStringAppLanguage,
  unknownKey,
  nonStringValue,
  removedUiStrings,
];
