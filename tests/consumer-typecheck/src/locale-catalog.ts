import type { SuperDocTranslations } from 'superdoc';

type English = typeof import('superdoc/locales/en.json');
type TranslationKey = keyof NonNullable<SuperDocTranslations['en']>;
type DeprecatedKey = 'comments.moreReply' | 'trackChanges.changedListFormattingOneItem';
type Same<Left, Right> = [Left] extends [Right] ? ([Right] extends [Left] ? true : false) : false;

export const catalogHoldsEveryCurrentKey: Same<keyof English, Exclude<TranslationKey, DeprecatedKey>> = true;
export const catalogValuesAreText: Same<English[keyof English], string> = true;
