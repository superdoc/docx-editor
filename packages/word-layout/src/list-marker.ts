import { generateOrderedListIndex, legalNumberFormat, normalizeLvlTextChar } from '@superdoc/common/list-numbering';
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
}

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
  manager.setCounter(definition.numId, definition.ilvl, paragraphOrdinal, counter, definition.abstractId);
  const path = manager.calculatePath(definition.numId, definition.ilvl, paragraphOrdinal);

  const numberingType = definition.numFmt ?? 'decimal';
  let markerText = '';
  if (numberingType === 'bullet') {
    const bulletText = definition.isLegal
      ? formatNumberingTemplate(definition, path, numberingType)
      : definition.lvlText;
    markerText = normalizeLvlTextChar(bulletText) ?? '';
  } else {
    markerText = formatNumberingTemplate(definition, path, numberingType);
  }

  return {
    listRenderingAttrs: {
      markerText,
      numberingType,
      path,
      suffix: normalizeSuffix(definition.suffix),
      justification: normalizeJustification(definition.justification),
    },
    path,
    counter,
  };
}

function formatNumberingTemplate(definition: WordListMarkerDefinition, path: number[], numberingType: string): string {
  const template = definition.lvlText ?? '';
  if (!definition.levelNumberingFormats || definition.levelNumberingFormats.length === 0) {
    if (numberingType === 'none') return '';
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
  return template.replace(/%(\d+)/g, (match, oneBasedLiteral: string) => {
    const referencedLevel = Number.parseInt(oneBasedLiteral, 10) - 1;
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
