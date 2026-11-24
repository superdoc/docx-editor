import { watermark as englishWatermark } from '../../core/i18n/messages/en/watermark.js';
import { interpolate, type SuperDocMessageParams } from '../../core/i18n/interpolate.js';

export type WatermarkStringKey = `watermark.${Extract<keyof typeof englishWatermark, string>}`;

export interface WatermarkStrings {
  readonly lang: string | undefined;
  t(key: WatermarkStringKey, params?: SuperDocMessageParams): string;
}

const AREA_PREFIX = 'watermark.';
const ENGLISH_TEMPLATES: ReadonlyMap<string, string> = new Map(Object.entries(englishWatermark));

export const ENGLISH_WATERMARK_STRINGS: WatermarkStrings = {
  lang: undefined,
  t: (key, params) => interpolate(ENGLISH_TEMPLATES.get(key.slice(AREA_PREFIX.length)) ?? key, params),
};
