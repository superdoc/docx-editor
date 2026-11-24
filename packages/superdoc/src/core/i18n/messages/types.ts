import type { UiStrings } from '@superdoc/common/ui-strings';
import type { en } from './en/index.js';

type PublicUiMessages = typeof en;

type EnglishMessages = PublicUiMessages & UiStrings;

type KeysOf<Messages> = {
  [Area in keyof Messages]: `${Extract<Area, string>}.${Extract<keyof Messages[Area], string>}`;
}[keyof Messages];

export type LocaleMessages = {
  readonly [Area in keyof EnglishMessages]: Readonly<Partial<Record<keyof EnglishMessages[Area], string>>>;
};

export type MessagePack = { readonly [Area in keyof EnglishMessages]?: Readonly<Partial<Record<string, string>>> };

export type SuperDocStringKey = KeysOf<EnglishMessages>;

export type PublicUiStringKey = KeysOf<PublicUiMessages>;
