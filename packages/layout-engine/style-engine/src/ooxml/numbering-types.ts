import type { ParagraphProperties, RunProperties } from './types';

export interface NumberingProperties {
  nsid?: number;
  tmpl?: number;
  name?: string;
  styleLink?: string;
  numStyleLink?: string;
  multiLevelType?: string;
  numIdMacAtCleanup?: number;
  pictureBullets?: Record<string, { relationshipId: string; widthPx: number; heightPx: number }>;
  abstracts?: Record<string, AbstractNumberingDefinition>;
  definitions?: Record<string, NumberingDefinition>;
}

export interface AbstractNumberingDefinition {
  abstractNumId?: number;
  restartNumberingAfterBreak?: boolean;
  nsid?: number;
  tmpl?: number;
  name?: string;
  styleLink?: string;
  numStyleLink?: string;
  multiLevelType?: string;
  levels?: Record<string, NumberingLevel>;
}

export interface NumberingDefinition {
  numId?: number;
  abstractNumId?: number;
  lvlOverrides?: Record<string, NumberingLevelOverride>;
}

export interface NumberingLevel {
  ilvl?: number;
  tplc?: number;
  tentative?: boolean;
  start?: number;
  lvlPicBulletId?: number;
  isLgl?: boolean;
  styleId?: string;
  suff?: string;
  lvlText?: string;
  lvlJc?: string;
  numFmt?: NumberingFormat;
  legacy?: NumberingLegacyProperties;
  lvlRestart?: number;
  paragraphProperties?: ParagraphProperties;
  runProperties?: RunProperties;
}

export interface NumberingLevelOverride {
  ilvl?: number;
  startOverride?: number;
  lvl?: NumberingLevel;
}

export interface NumberingFormat {
  val?: string;
  format?: string;
}

export interface NumberingLegacyProperties {
  legacy?: boolean;
  legacySpace?: number;
  legacyIndent?: number;
}
