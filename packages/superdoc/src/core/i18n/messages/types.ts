import type { en } from './en/index.js';

type EnglishMessages = typeof en;

export type LocaleMessages = {
  readonly [Area in keyof EnglishMessages]: Readonly<Partial<Record<keyof EnglishMessages[Area], string>>>;
};

export type SuperDocStringKey = {
  [Area in keyof EnglishMessages]: `${Area}.${Extract<keyof EnglishMessages[Area], string>}`;
}[keyof EnglishMessages];
