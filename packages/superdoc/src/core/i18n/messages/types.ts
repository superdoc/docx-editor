import type { UiStrings } from '@superdoc/common/ui-strings';
import type { publicUiEnglish } from './public-ui-english.js';

type PublicUiMessages = typeof publicUiEnglish;

type KeysOf<Messages> = {
  [Area in keyof Messages]: `${Extract<Area, string>}.${Extract<keyof Messages[Area], string>}`;
}[keyof Messages];

export type LocaleMessages = {
  readonly [Area in keyof UiStrings]: Readonly<Partial<Record<keyof UiStrings[Area], string>>>;
};

export type MessagePack = { readonly [Area in keyof UiStrings]?: Readonly<Partial<Record<string, string>>> };

export type SuperDocStringKey = KeysOf<UiStrings>;

export type PublicUiStringKey = KeysOf<PublicUiMessages>;
