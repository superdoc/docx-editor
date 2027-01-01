import {
  formatBulletListTemplate,
  generateOrderedListIndex,
  legalNumberFormat,
  normalizeLvlTextChar,
} from '@superdoc/common/list-numbering';
import type { NumberingManager } from './numbering-manager.js';
import type { ListRenderingAttrs, WordListJustification } from './types.js';

export interface WordListMarkerDefinition {
  numId: number | string;
  abstractId: number | string;
  ilvl: number;
  start: number;
  startOverridden: boolean;
  restart?: number;
  lvlText?: string;
  numFmt?: string;
  customFormat?: string;
  pictureBulletId?: number;
  isLegal?: boolean;
  levelNumberingFormats?: Array<{
    ilvl: number;
    numFmt?: string;
    customFormat?: string;
  }>;
  suffix?: string;
  justification?: string;
  ancestorStartSettings?: Array<{
    ilvl: number;
    start: number;
    restart?: number;
    startOverridden: boolean;
  }>;
}

export interface ComputeWordListMarkerInput {
  definition: WordListMarkerDefinition;
  manager: NumberingManager;
  paragraphOrdinal: number;
}

export interface ComputeWordListMarkerResult {
  listRenderingAttrs: ListRenderingAttrs;
  path: number[];
  counter: number;
  initializedLevels?: readonly number[];
  restartedAncestorLevel?: number;
}

const NUMERIC_LEVEL_REFERENCE = /%[1-9]\d*/;

export function computeWordListMarker(input: ComputeWordListMarkerInput): ComputeWordListMarkerResult {
  const { definition, manager, paragraphOrdinal } = input;
  if (definition.ancestorStartSettings) {
    for (const ancestor of definition.ancestorStartSettings) {
      manager.ensureStartSettings(
        definition.numId,
        ancestor.ilvl,
        ancestor.start,
        ancestor.restart,
        ancestor.startOverridden,
      );
    }
  }
  manager.setStartSettings(
    definition.numId,
    definition.ilvl,
    definition.start,
    definition.restart,
    definition.startOverridden,
  );

  const counter = manager.calculateCounter(definition.numId, definition.ilvl, paragraphOrdinal, definition.abstractId);
  const initializedCounter = manager.setCounter(
    definition.numId,
    definition.ilvl,
    paragraphOrdinal,
    counter,
    definition.abstractId,
  );
  const ancestorChanges =
    definition.ilvl > 0
      ? manager.recordImplicitAncestors(definition.numId, definition.ilvl, paragraphOrdinal)
      : undefined;
  const initializedLevels = initializedCounter
    ? [...(ancestorChanges?.initializedLevels ?? []), definition.ilvl]
    : ancestorChanges?.initializedLevels;
  const path = manager.calculatePath(definition.numId, definition.ilvl, paragraphOrdinal);

  const numberingType = definition.numFmt ?? 'decimal';
  let markerText = '';
  let omitMarker = false;
  if (numberingType === 'bullet') {
    const template =
      definition.isLegal || definition.pictureBulletId != null
        ? definition.lvlText
        : formatBulletListTemplate(definition.lvlText ?? '', path, definition.ilvl);
    const bulletText =
      definition.isLegal || (definition.pictureBulletId == null && NUMERIC_LEVEL_REFERENCE.test(template ?? ''))
        ? formatNumberingTemplate({ ...definition, lvlText: template }, path, numberingType)
        : template;
    omitMarker = bulletText === null;
    markerText = normalizeLvlTextChar(bulletText ?? '') ?? '';
  } else {
    const text = formatNumberingTemplate(definition, path, numberingType);
    omitMarker = text === null;
    markerText = text ?? '';
  }

  return {
    listRenderingAttrs: {
      markerText,
      ...(omitMarker ? { omitMarker: true } : {}),
      numberingType,
      path,
      suffix: normalizeSuffix(definition.suffix),
      justification: normalizeJustification(definition.justification),
    },
    path,
    counter,
    ...(initializedLevels ? { initializedLevels } : {}),
    ...(ancestorChanges?.restartedLevel !== undefined
      ? { restartedAncestorLevel: ancestorChanges.restartedLevel }
      : {}),
  };
}

function formatNumberingTemplate(
  definition: WordListMarkerDefinition,
  path: number[],
  numberingType: string,
): string | null {
  const template = definition.lvlText ?? '';
  if (!definition.levelNumberingFormats || definition.levelNumberingFormats.length === 0) {
    if (numberingType === 'none') return '';
    for (const match of template.matchAll(/%(\d+)/g)) {
      if (Number.parseInt(match[1] ?? '', 10) > definition.ilvl + 1) return null;
    }
    return (
      generateOrderedListIndex({
        listLevel: path,
        lvlText: template,
        listNumberingType: legalNumberFormat(numberingType, definition.isLegal),
        customFormat: definition.customFormat,
      }) ?? ''
    );
  }
  const formats = new Map(definition.levelNumberingFormats.map((format) => [format.ilvl, format] as const));
  let referencesForwardLevel = false;
  const marker = template.replace(/%(\d+)/g, (match, oneBasedLiteral: string) => {
    const referencedLevel = Number.parseInt(oneBasedLiteral, 10) - 1;
    if (referencedLevel > definition.ilvl) {
      referencesForwardLevel = true;
      return '';
    }
    const ordinal = path[referencedLevel];
    if (!Number.isFinite(ordinal)) return match;
    const format = formats.get(referencedLevel);
    const effectiveNumberingType = format?.numFmt ?? (referencedLevel === definition.ilvl ? numberingType : 'decimal');
    const listNumberingType = legalNumberFormat(effectiveNumberingType, definition.isLegal);
    return (
      generateOrderedListIndex({
        listLevel: path,
        lvlText: `%${referencedLevel + 1}`,
        listNumberingType,
        customFormat: format?.customFormat,
      }) ?? ''
    );
  });
  return referencesForwardLevel ? null : marker;
}

function normalizeSuffix(suffix: string | undefined): ListRenderingAttrs['suffix'] {
  if (suffix === 'tab' || suffix === 'space' || suffix === 'nothing') return suffix;
  return 'tab';
}

function normalizeJustification(jc: string | undefined): WordListJustification {
  if (jc === 'center') return 'center';
  if (jc === 'right' || jc === 'end') return 'right';
  return 'left';
}
