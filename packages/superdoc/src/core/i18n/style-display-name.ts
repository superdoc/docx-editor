import type { SuperDocTranslate } from './create-i18n.js';
import { styles } from '@superdoc/common/ui-strings/styles';

type BuiltInStyleKey = keyof typeof styles;

export interface NamedStyle {
  readonly id?: string | null;
  readonly name?: string | null;
}

const STORED_NAMES_UNLIKE_ENGLISH_LABELS: ReadonlyArray<readonly [string, BuiltInStyleKey]> = [
  ['annotation text', 'commentText'],
  ['annotation reference', 'commentReference'],
  ['macro', 'macroText'],
];

function isBuiltInStyleKey(key: string): key is BuiltInStyleKey {
  return Object.prototype.hasOwnProperty.call(styles, key);
}

function builtInStyleKeysByStoredName(): ReadonlyMap<string, BuiltInStyleKey> {
  const keys = new Map<string, BuiltInStyleKey>(STORED_NAMES_UNLIKE_ENGLISH_LABELS);
  const keysWithOtherStoredNames = new Set(keys.values());
  for (const [key, englishLabel] of Object.entries(styles)) {
    if (isBuiltInStyleKey(key) && !keysWithOtherStoredNames.has(key)) keys.set(englishLabel.toLowerCase(), key);
  }
  return keys;
}

const BUILT_IN_STYLE_KEYS = builtInStyleKeysByStoredName();

function builtInStyleKey(style: NamedStyle): BuiltInStyleKey | undefined {
  return BUILT_IN_STYLE_KEYS.get((style.name ?? style.id ?? '').toLowerCase());
}

export function isBuiltInStyle(style: NamedStyle): boolean {
  return builtInStyleKey(style) !== undefined;
}

export function styleDisplayName(style: NamedStyle, t: SuperDocTranslate): string {
  const key = builtInStyleKey(style);
  return key ? t(`styles.${key}`) : (style.name ?? style.id ?? '');
}
