import { isPlainObject } from '@superdoc/contracts';
import { ParagraphProperties, RunFontFamilyProperties, RunProperties } from './ooxml/types';
import type { TableCellProperties, TableProperties } from './ooxml/styles-types';

export type PropertyObject = ParagraphProperties | RunProperties | TableCellProperties | TableProperties;

export function combineProperties<T extends PropertyObject>(
  propertiesArray: T[],
  options: {
    fullOverrideProps?: string[];

    specialHandling?: Record<string, (target: Record<string, unknown>, source: Record<string, unknown>) => unknown>;
  } = {},
): T {
  const { fullOverrideProps = [], specialHandling = {} } = options;

  if (!propertiesArray || propertiesArray.length === 0) {
    return {} as T;
  }

  const merge = (target: Record<string, unknown>, source: Record<string, unknown>): PropertyObject => {
    const output: Record<string, unknown> = { ...target };

    if (isPlainObject(target) && isPlainObject(source)) {
      for (const key in source) {
        if (Object.prototype.hasOwnProperty.call(source, key)) {
          const handler = specialHandling[key];

          if (handler && typeof handler === 'function') {
            output[key] = handler(output, source);
          } else if (!fullOverrideProps.includes(key) && isPlainObject(source[key])) {
            if (key in target && isPlainObject(target[key])) {
              output[key] = merge(target[key] as Record<string, unknown>, source[key] as Record<string, unknown>);
            } else {
              output[key] = source[key];
            }
          } else {
            output[key] = source[key];
          }
        }
      }
    }

    return output;
  };

  return propertiesArray.reduce((acc, current) => merge(acc, (current ?? {}) as Record<string, unknown>), {}) as T;
}

// SD-2894: In Word's style cascade, the higher-priority font name or theme reference wins for each script slot.
export const FONT_SLOT_THEME_PAIRS: Array<[keyof RunFontFamilyProperties, keyof RunFontFamilyProperties]> = [
  ['ascii', 'asciiTheme'],
  ['hAnsi', 'hAnsiTheme'],
  ['eastAsia', 'eastAsiaTheme'],
  ['cs', 'cstheme'],
];

const CONCRETE_FONT_FAMILY_KEYS: Array<keyof RunFontFamilyProperties> = [
  ...FONT_SLOT_THEME_PAIRS.map(([concreteKey]) => concreteKey),
  'val',
];

function omitInheritedFontFamilies(source: RunFontFamilyProperties): RunFontFamilyProperties {
  const result = { ...source };
  for (const key of CONCRETE_FONT_FAMILY_KEYS) {
    const value = result[key];
    if (typeof value === 'string' && value.trim().toLowerCase() === 'inherit') {
      delete result[key];
    }
  }
  return result;
}

function dropConflictingFontSlots(
  target: RunFontFamilyProperties,
  source: RunFontFamilyProperties,
): RunFontFamilyProperties {
  const result = { ...target };
  for (const [concreteKey, themeKey] of FONT_SLOT_THEME_PAIRS) {
    if (source[themeKey] != null) {
      delete result[concreteKey];
      delete result[themeKey];
    } else if (source[concreteKey] != null) {
      delete result[themeKey];
    }
  }
  return result;
}

export function combineRunProperties(propertiesArray: RunProperties[]): RunProperties {
  return combineProperties(propertiesArray, {
    fullOverrideProps: ['color', 'shading'],
    specialHandling: {
      fontFamily: (target: Record<string, unknown>, source: Record<string, unknown>): unknown => {
        const fontFamilySource = omitInheritedFontFamilies(source.fontFamily as RunFontFamilyProperties);
        const fontFamilyTarget = dropConflictingFontSlots(
          (target.fontFamily as RunFontFamilyProperties) ?? {},
          fontFamilySource,
        );
        return { ...(fontFamilyTarget as object), ...(fontFamilySource as object) };
      },
    },
  });
}

export function combineIndentProperties(indentChain: ParagraphProperties[]): ParagraphProperties {
  const indentOnly = indentChain.map((props) => (props.indent != null ? { indent: props.indent } : {}));

  return combineProperties(indentOnly, {
    specialHandling: {
      firstLine: (target: Record<string, unknown>, source: Record<string, unknown>): unknown => {
        if (target.hanging != null && source.firstLine != null) {
          delete target.hanging;
        }
        return source.firstLine;
      },
      hanging: (target: Record<string, unknown>, source: Record<string, unknown>): unknown => {
        if (target.firstLine != null && source.hanging != null) {
          delete target.firstLine;
        }
        return source.hanging;
      },
    },
  });
}
