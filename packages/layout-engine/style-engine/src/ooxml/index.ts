import { combineIndentProperties, combineProperties, combineRunProperties, FONT_SLOT_THEME_PAIRS } from '../cascade.js';
import type { PropertyObject } from '../cascade.js';
import type { ParagraphConditionalFormatting, ParagraphProperties, ParagraphTabStop, RunProperties } from './types.ts';
import type { NumberingProperties } from './numbering-types.ts';
import type {
  StyleDefinition,
  StylesDocumentProperties,
  TableStyleType,
  TableProperties,
  TableLookProperties,
  TableCellProperties,
} from './styles-types.ts';

export { combineIndentProperties, combineProperties, combineRunProperties, FONT_SLOT_THEME_PAIRS };
export type { PropertyObject };
export type * from './types.ts';
export type * from './numbering-types.ts';
export type * from './styles-types.ts';
export {
  TABLE_STYLE_ID_TABLE_GRID,
  TABLE_STYLE_ID_TABLE_NORMAL,
  TABLE_FALLBACK_BORDER,
  TABLE_FALLBACK_BORDERS,
  TABLE_FALLBACK_CELL_PADDING,
  isKnownTableStyleId,
  findTypeDefaultTableStyleId,
  resolveExistingTableEffectiveStyleId,
  resolvePreferredNewTableStyleId,
} from './table-style-selection.js';
export type { ResolvedStyle, ResolvedStyleSource, TableSemanticStyleHints } from './table-style-selection.js';

export interface OoxmlResolverParams {
  translatedNumbering: NumberingProperties | null | undefined;
  translatedLinkedStyles: StylesDocumentProperties | null | undefined;
  defaultParagraphStyleId?: string;
  styleIdAliases?: Readonly<Record<string, string>>;
  builtInRoleOverrides?: Readonly<Record<string, string>>;
  enableChainMemo?: boolean;
}

export interface TableInfo {
  tableProperties: TableProperties | null | undefined;
  directTableProperties?: TableProperties | null | undefined;
  rowIndex: number;
  cellIndex: number;
  numCells: number;
  numRows: number;
  rowCnfStyle?: ParagraphConditionalFormatting | null;
  cellCnfStyle?: ParagraphConditionalFormatting | null;
}

export const DEFAULT_TBL_LOOK: TableLookProperties = {
  firstRow: true,
  lastRow: false,
  firstColumn: true,
  lastColumn: false,
  noHBand: false,
  noVBand: true,
};

export function resolveRunProperties(
  params: OoxmlResolverParams,
  inlineRpr: RunProperties | null | undefined,
  resolvedPpr: ParagraphProperties | null | undefined,
  tableInfo: TableInfo | null | undefined = null,
  isListNumber = false,
): RunProperties {
  if (!params.translatedLinkedStyles?.styles) {
    return inlineRpr ?? {};
  }
  inlineRpr = inlineRpr ? { ...inlineRpr } : ({} as RunProperties);
  const paragraphStyleId = resolvedPpr?.styleId as string | undefined;
  const paragraphStyleProps = resolveStyleChain('runProperties', params, paragraphStyleId) as RunProperties;

  const defaultProps = params.translatedLinkedStyles.docDefaults?.runProperties ?? {};
  const defaultParagraphStyleId = params.defaultParagraphStyleId ?? 'Normal';
  const normalStyleDef = params.translatedLinkedStyles.styles[defaultParagraphStyleId];
  const normalProps = (normalStyleDef?.runProperties ?? {}) as RunProperties;

  const tableStyleProps = (
    tableInfo?.tableProperties?.tableStyleId
      ? resolveStyleChain('runProperties', params, tableInfo?.tableProperties?.tableStyleId)
      : {}
  ) as RunProperties;

  const cellStyleProps: RunProperties[] = resolveCellStyles<RunProperties>(
    'runProperties',
    tableInfo,
    params.translatedLinkedStyles,
  );

  let runStyleProps = {} as RunProperties;
  if (!paragraphStyleId?.startsWith('TOC')) {
    runStyleProps = (
      inlineRpr?.styleId ? resolveStyleChain('runProperties', params, inlineRpr.styleId as string) : {}
    ) as RunProperties;
  }

  let defaultsChain;
  if (!paragraphStyleId) {
    defaultsChain = [defaultProps, normalProps];
  } else {
    defaultsChain = [defaultProps];
  }
  let styleChain: RunProperties[];

  if (isListNumber) {
    const numberingProperties = resolvedPpr?.numberingProperties;
    const numId = resolvedPpr?.numberingProperties?.numId;
    let numberingProps: RunProperties = {} as RunProperties;
    if (numId != null && numId !== 0) {
      numberingProps = getNumberingProperties('runProperties', params, numberingProperties?.ilvl ?? 0, numId);
    }

    if (inlineRpr?.underline) {
      delete inlineRpr.underline;
    }

    // SD-3269: Paragraph-mark w:vanish hides only the mark in Word, not the list marker.
    if (inlineRpr?.vanish) {
      delete inlineRpr.vanish;
    }
    if (inlineRpr?.specVanish) {
      delete inlineRpr.specVanish;
    }

    styleChain = [
      ...defaultsChain,
      tableStyleProps,
      ...cellStyleProps,
      paragraphStyleProps,
      runStyleProps,
      inlineRpr,
      numberingProps,
    ];
  } else {
    styleChain = [...defaultsChain, tableStyleProps, ...cellStyleProps, paragraphStyleProps, runStyleProps, inlineRpr];
  }

  const finalProps = combineRunProperties(styleChain);

  return finalProps;
}

export function resolveParagraphProperties(
  params: OoxmlResolverParams,
  inlineProps: ParagraphProperties | null | undefined,
  tableInfo: TableInfo | null | undefined,
): ParagraphProperties {
  inlineProps = inlineProps ? { ...inlineProps } : ({} as ParagraphProperties);
  if (!params.translatedLinkedStyles?.styles) {
    return inlineProps;
  }

  const defaultProps = params.translatedLinkedStyles.docDefaults?.paragraphProperties ?? {};
  const defaultParagraphStyleId = params.defaultParagraphStyleId ?? 'Normal';
  const normalStyleDef = params.translatedLinkedStyles.styles[defaultParagraphStyleId];
  const normalProps = (normalStyleDef?.paragraphProperties ?? {}) as ParagraphProperties;

  let styleId = inlineProps.styleId as string | undefined;
  let styleProps = (
    inlineProps.styleId ? resolveStyleChain('paragraphProperties', params, inlineProps.styleId) : {}
  ) as ParagraphProperties;

  let numberingProps = {} as ParagraphProperties;
  const inlineNumbering = inlineProps.numberingProperties;
  const styleNumbering = styleProps.numberingProperties;
  const inlineNumId = inlineNumbering?.numId;
  const numId = inlineNumId ?? styleNumbering?.numId;
  let ilvl = inlineNumbering?.ilvl;
  if (ilvl == null) {
    ilvl = inlineNumId != null ? 0 : resolveStyleImpliedNumberingLevel(params, styleId, numId, styleNumbering?.ilvl);
  }
  const numberingDefinedInline = inlineNumId != null;

  const isList = numId != null && numId !== 0;
  if (isList) {
    const ilvlNum = ilvl != null ? (ilvl as number) : 0;
    numberingProps = getNumberingProperties('paragraphProperties', params, ilvlNum, numId);
    delete numberingProps.styleId;
  }

  const tableProps = (
    tableInfo?.tableProperties?.tableStyleId
      ? resolveStyleChain('paragraphProperties', params, tableInfo?.tableProperties?.tableStyleId)
      : {}
  ) as ParagraphProperties;

  const cellStyleProps: ParagraphProperties[] = resolveCellStyles<ParagraphProperties>(
    'paragraphProperties',
    tableInfo,
    params.translatedLinkedStyles,
  );

  let defaultsChain;
  if (!styleId) {
    defaultsChain = [defaultProps, normalProps];
  } else {
    defaultsChain = [defaultProps];
  }
  const propsChain = [...defaultsChain, tableProps, ...cellStyleProps, numberingProps, styleProps, inlineProps];

  let indentChain: ParagraphProperties[];
  if (isList) {
    if (numberingDefinedInline) {
      indentChain = [...defaultsChain, styleProps, numberingProps, inlineProps];
    } else {
      styleProps = resolveStyleChain('paragraphProperties', params, styleId, false);
      indentChain = [...defaultsChain, numberingProps, styleProps, inlineProps];
    }
  } else {
    indentChain = [...defaultsChain, styleProps, inlineProps];
  }

  const finalProps = combineProperties(propsChain, {
    specialHandling: {
      tabStops: (target: ParagraphProperties, source: ParagraphProperties): unknown => {
        if (target.tabStops != null && source.tabStops != null) {
          const sourceArr = source.tabStops as ParagraphTabStop[];
          const clearPositions = new Set<number>();
          for (const ts of sourceArr) {
            if (ts.tab?.tabType === 'clear' && ts.tab.pos != null) {
              clearPositions.add(ts.tab.pos);
            }
          }
          const targetArr = target.tabStops as ParagraphTabStop[];
          const merged = targetArr.filter((ts) => !(ts.tab?.pos != null && clearPositions.has(ts.tab.pos)));
          for (const ts of sourceArr) {
            if (ts.tab?.tabType !== 'clear') {
              merged.push(ts);
            }
          }
          return merged;
        }
        return source.tabStops;
      },
    },
  });
  const finalIndent = combineIndentProperties(indentChain);
  finalProps.indent = finalIndent.indent;
  if (isList) {
    finalProps.numberingProperties = { numId, ilvl: ilvl ?? 0 };
  }

  return finalProps;
}

const CHAIN_MEMO = new WeakMap<OoxmlResolverParams, Map<string, PropertyObject>>();

export function resolveStyleChain<T extends PropertyObject>(
  propertyType: 'paragraphProperties' | 'runProperties' | 'tableProperties',
  params: OoxmlResolverParams,
  styleId: string | undefined,
  followBasedOnChain = true,
): T {
  if (!styleId) return {} as T;

  const memoOn = params.enableChainMemo === true;
  let memo: Map<string, PropertyObject> | undefined;
  let memoKey: string | undefined;
  if (memoOn) {
    memo = CHAIN_MEMO.get(params);
    if (!memo) {
      memo = new Map();
      CHAIN_MEMO.set(params, memo);
    }
    memoKey = `${propertyType}:${followBasedOnChain ? 'chain' : 'flat'}:${styleId}`;
    const hit = memo.get(memoKey);
    if (hit) return hit as T;
  }

  const resolved = resolveStyleChainUncached<T>(propertyType, params, styleId, followBasedOnChain);
  if (memo && memoKey) {
    Object.freeze(resolved);
    memo.set(memoKey, resolved);
  }
  return resolved;
}

function resolveStyleChainUncached<T extends PropertyObject>(
  propertyType: 'paragraphProperties' | 'runProperties' | 'tableProperties',
  params: OoxmlResolverParams,
  styleId: string,
  followBasedOnChain: boolean,
): T {
  const styles = params.translatedLinkedStyles?.styles;
  const resolvedStyleId =
    params.builtInRoleOverrides?.[styleId] ??
    (styles?.[styleId] ? styleId : (params.styleIdAliases?.[styleId] ?? styleId));
  const styleDef = styles?.[resolvedStyleId];
  if (!styleDef) return {} as T;

  const styleProps = (styleDef[propertyType as keyof typeof styleDef] ?? {}) as T;
  const basedOn = styleDef.basedOn;

  let styleChain: T[] = [styleProps];
  const seenStyles = new Set<string>([resolvedStyleId]);
  let nextBasedOn = basedOn;
  while (followBasedOnChain && nextBasedOn) {
    const resolvedBasedOn =
      params.builtInRoleOverrides?.[nextBasedOn] ??
      (styles?.[nextBasedOn] ? nextBasedOn : (params.styleIdAliases?.[nextBasedOn] ?? nextBasedOn));
    if (seenStyles.has(resolvedBasedOn as string)) {
      break;
    }
    seenStyles.add(resolvedBasedOn as string);
    const basedOnStyleDef = styles?.[resolvedBasedOn];
    const basedOnProps = basedOnStyleDef?.[propertyType as keyof typeof basedOnStyleDef] as T;

    if (basedOnProps && Object.keys(basedOnProps).length) {
      styleChain.push(basedOnProps);
    }
    nextBasedOn = basedOnStyleDef?.basedOn;
  }
  styleChain = styleChain.reverse();
  if (propertyType === 'runProperties') {
    return combineRunProperties(styleChain as RunProperties[]) as T;
  }
  return combineProperties(styleChain);
}

export function getNumberingProperties<T extends ParagraphProperties | RunProperties>(
  propertyType: 'paragraphProperties' | 'runProperties',
  params: OoxmlResolverParams,
  ilvl: number,
  numId: number,
  tries = 0,
): T {
  const numbering = params.translatedNumbering;
  if (!numbering) return {} as T;
  const { definitions, abstracts } = numbering;
  if (!definitions || !abstracts) return {} as T;

  const propertiesChain: T[] = [];

  const numDefinition = definitions[String(numId)];
  if (!numDefinition) return {} as T;

  const abstractNumId = numDefinition.abstractNumId!;

  const listDefinitionForThisNumId = abstracts[String(abstractNumId)];
  if (!listDefinitionForThisNumId) return {} as T;

  const numStyleLinkId = listDefinitionForThisNumId.numStyleLink;

  if (numStyleLinkId && tries < 1) {
    const styleDef = params.translatedLinkedStyles?.styles?.[numStyleLinkId];
    const styleProps = styleDef?.paragraphProperties;
    const numIdFromStyle = styleProps?.numberingProperties?.numId;
    if (numIdFromStyle) {
      return getNumberingProperties(propertyType, params, ilvl, numIdFromStyle, tries + 1);
    }
  }

  const lvlOverride = numDefinition.lvlOverrides?.[String(ilvl)];
  const fullOverrideLevel = lvlOverride?.lvl;
  const legacyOverrideProps = lvlOverride?.[propertyType as keyof typeof lvlOverride] as T;
  const fullOverrideProps = fullOverrideLevel?.[propertyType as keyof typeof fullOverrideLevel] as T;
  if (fullOverrideLevel) {
    if (!fullOverrideProps) return {} as T;
    return {
      ...fullOverrideProps,
      ...(fullOverrideLevel.styleId ? { styleId: fullOverrideLevel.styleId } : {}),
    } as T;
  }

  if (legacyOverrideProps) {
    propertiesChain.push(legacyOverrideProps);
  }

  const levelDefinition = listDefinitionForThisNumId.levels?.[String(ilvl)];
  if (!levelDefinition) return {} as T;

  const abstractProps = levelDefinition[propertyType as keyof typeof levelDefinition] as T;

  if (abstractProps != null) {
    propertiesChain.push({
      ...abstractProps,
      ...(levelDefinition.styleId ? { styleId: levelDefinition.styleId } : {}),
    } as T);
  }

  propertiesChain.reverse();
  return combineProperties(propertiesChain);
}

function resolveStyleImpliedNumberingLevel(
  params: OoxmlResolverParams,
  paragraphStyleId: string | undefined,
  numId: number | undefined,
  fallbackIlvl: number | undefined,
): number | undefined {
  if (numId == null || numId === 0) return fallbackIlvl;
  const abstract = resolveConcreteNumberingAbstract(params, numId);
  const styles = params.translatedLinkedStyles?.styles;
  if (!abstract?.levels || !styles || !paragraphStyleId) return fallbackIlvl ?? 0;

  const seen = new Set<string>();
  let current: string | undefined = paragraphStyleId;
  while (current && !seen.has(current)) {
    seen.add(current);
    for (const [key, level] of Object.entries(abstract.levels)) {
      if (level?.styleId !== current) continue;
      const candidate = level.ilvl ?? Number(key);
      if (Number.isInteger(candidate) && candidate >= 0) return candidate;
    }
    const style: StyleDefinition | undefined = styles[current];
    if (style?.paragraphProperties?.numberingProperties?.numId != null) break;
    current = style?.basedOn;
  }
  return fallbackIlvl ?? 0;
}

function resolveConcreteNumberingAbstract(params: OoxmlResolverParams, numId: number) {
  const numbering = params.translatedNumbering;
  const definition = numbering?.definitions?.[String(numId)];
  const abstractId = definition?.abstractNumId;
  let abstract = abstractId == null ? undefined : numbering?.abstracts?.[String(abstractId)];
  const link = abstract?.numStyleLink;
  if (!link) return abstract;
  const linkedNumId = params.translatedLinkedStyles?.styles?.[link]?.paragraphProperties?.numberingProperties?.numId;
  if (linkedNumId == null || linkedNumId === 0 || linkedNumId === numId) return undefined;
  const linkedDefinition = numbering?.definitions?.[String(linkedNumId)];
  const linkedAbstractId = linkedDefinition?.abstractNumId;
  abstract = linkedAbstractId == null ? undefined : numbering?.abstracts?.[String(linkedAbstractId)];
  return abstract?.numStyleLink ? undefined : abstract;
}

export function resolveTableProperties(
  tableStyleId: string | null | undefined,
  translatedLinkedStyles: StylesDocumentProperties | null | undefined,
): TableProperties {
  if (!tableStyleId || !translatedLinkedStyles?.styles) {
    return {} as TableProperties;
  }

  const params: OoxmlResolverParams = {
    translatedLinkedStyles,
    translatedNumbering: null,
  };

  return resolveStyleChain<TableProperties>('tableProperties', params, tableStyleId);
}

export function resolveDocxFontFamily(
  attributes: Record<string, unknown> | null | undefined,
  docx: Record<string, unknown> | null | undefined,
  toCssFontFamily?: (fontName: string, docx?: Record<string, unknown>) => string,
): string | null {
  if (!attributes || typeof attributes !== 'object') return null;

  const ascii = (attributes['w:ascii'] ?? attributes['ascii'] ?? attributes['eastAsia']) as string | undefined;
  let themeAscii = (attributes['w:asciiTheme'] ?? attributes['asciiTheme']) as string | undefined;
  if ((!ascii && attributes.hint === 'default') || (!ascii && !themeAscii)) {
    themeAscii = 'major';
  }

  let resolved = ascii;
  if (docx && themeAscii) {
    const theme = docx['word/theme/theme1.xml'] as Record<string, unknown> | undefined;
    const themeElements = theme?.elements as Array<Record<string, unknown>> | undefined;
    if (themeElements?.length) {
      const topElement = themeElements[0];
      const topElementElements = topElement?.elements as Array<Record<string, unknown>> | undefined;
      const themeElementsNode = topElementElements?.find((el) => el.name === 'a:themeElements');
      const themeElementsElements = themeElementsNode?.elements as Array<Record<string, unknown>> | undefined;
      const fontScheme = themeElementsElements?.find((el) => el.name === 'a:fontScheme');
      const fontSchemeElements = fontScheme?.elements as Array<Record<string, unknown>> | undefined;
      const prefix = themeAscii.startsWith('minor') ? 'minor' : 'major';
      const font = fontSchemeElements?.find((el) => el.name === `a:${prefix}Font`);
      const fontElements = font?.elements as Array<Record<string, unknown>> | undefined;
      const latin = fontElements?.find((el) => el.name === 'a:latin');
      const typeface = (latin?.attributes as Record<string, unknown> | undefined)?.typeface as string | undefined;
      resolved = typeface || resolved;
    }
  }

  if (!resolved) return null;
  if (toCssFontFamily) {
    return toCssFontFamily(resolved, docx ?? undefined);
  }
  return resolved;
}

function resolveEffectiveBandSizes(
  styleId: string,
  translatedLinkedStyles: StylesDocumentProperties,
): { rowBandSize: number; colBandSize: number } {
  const seen = new Set<string>();
  let currentId: string | undefined = styleId;
  let rowBandSize: number | undefined;
  let colBandSize: number | undefined;
  while (currentId && !seen.has(currentId)) {
    seen.add(currentId);
    const def: StyleDefinition | undefined = translatedLinkedStyles.styles?.[currentId];
    const tblProps = def?.tableProperties;
    if (rowBandSize == null && tblProps?.tableStyleRowBandSize != null) {
      rowBandSize = tblProps.tableStyleRowBandSize;
    }
    if (colBandSize == null && tblProps?.tableStyleColBandSize != null) {
      colBandSize = tblProps.tableStyleColBandSize;
    }
    if (rowBandSize != null && colBandSize != null) break;
    currentId = def?.basedOn;
  }
  return { rowBandSize: rowBandSize ?? 1, colBandSize: colBandSize ?? 1 };
}

function resolveConditionalProps<T extends PropertyObject>(
  propertyType: 'paragraphProperties' | 'runProperties' | 'tableCellProperties',
  styleType: TableStyleType,
  styleId: string,
  translatedLinkedStyles: StylesDocumentProperties,
): T | undefined {
  const chain: T[] = [];
  const seen = new Set<string>();
  let currentId: string | undefined = styleId;
  while (currentId && !seen.has(currentId)) {
    seen.add(currentId);
    const def: StyleDefinition | undefined = translatedLinkedStyles.styles?.[currentId];
    const props = def?.tableStyleProperties?.[styleType]?.[propertyType] as T | undefined;
    if (props) chain.push(props);
    currentId = def?.basedOn;
  }
  if (chain.length === 0) return undefined;
  chain.reverse();
  return combineProperties(chain) as T;
}

export function resolveCellStyles<T extends PropertyObject>(
  propertyType: 'paragraphProperties' | 'runProperties' | 'tableCellProperties',
  tableInfo: TableInfo | null | undefined,
  translatedLinkedStyles: StylesDocumentProperties,
): T[] {
  if (tableInfo == null || !tableInfo.tableProperties?.tableStyleId) {
    return [];
  }
  const cellStyleProps: T[] = [];
  const tableStyleId = tableInfo.tableProperties.tableStyleId;
  const { rowBandSize, colBandSize } = resolveEffectiveBandSizes(tableStyleId, translatedLinkedStyles);
  const cellStyleTypes = determineCellStyleTypes(
    tableInfo.tableProperties?.tblLook ?? DEFAULT_TBL_LOOK,
    tableInfo.rowIndex,
    tableInfo.cellIndex,
    tableInfo.numRows,
    tableInfo.numCells,
    rowBandSize,
    colBandSize,
    tableInfo.rowCnfStyle,
    tableInfo.cellCnfStyle,
  );
  cellStyleTypes.forEach((styleType) => {
    const typeProps = resolveConditionalProps<T>(propertyType, styleType, tableStyleId, translatedLinkedStyles);
    if (typeProps) {
      cellStyleProps.push(typeProps);
    }
  });
  return cellStyleProps;
}

export function resolveTableCellProperties(
  inlineProps: TableCellProperties | null | undefined,
  tableInfo: TableInfo | null | undefined,
  translatedLinkedStyles: StylesDocumentProperties | null | undefined,
): TableCellProperties {
  const directTableProperties = tableInfo?.directTableProperties;
  const directTableShading = directTableProperties?.shading;
  const hasDirectTableShading = directTableProperties != null && directTableShading != null;

  const cellStyleProps = translatedLinkedStyles
    ? resolveCellStyles<TableCellProperties>('tableCellProperties', tableInfo, translatedLinkedStyles)
    : [];

  if (cellStyleProps.length === 0 && !hasDirectTableShading) {
    return (inlineProps ?? {}) as TableCellProperties;
  }

  const chain: TableCellProperties[] = [...cellStyleProps];
  if (hasDirectTableShading) {
    chain.push({ shading: directTableShading });
  }
  if (inlineProps && Object.keys(inlineProps).length > 0) {
    chain.push(inlineProps);
  }

  return combineProperties(chain, { fullOverrideProps: ['shading'] });
}

const CNF_STYLE_MAP: ReadonlyArray<[keyof ParagraphConditionalFormatting, TableStyleType]> = [
  ['oddHBand', 'band1Horz'],
  ['evenHBand', 'band2Horz'],
  ['oddVBand', 'band1Vert'],
  ['evenVBand', 'band2Vert'],
  ['firstRow', 'firstRow'],
  ['firstColumn', 'firstCol'],
  ['lastRow', 'lastRow'],
  ['lastColumn', 'lastCol'],
  ['firstRowFirstColumn', 'nwCell'],
  ['firstRowLastColumn', 'neCell'],
  ['lastRowFirstColumn', 'swCell'],
  ['lastRowLastColumn', 'seCell'],
];

const TABLE_STYLE_PRECEDENCE: TableStyleType[] = [
  'wholeTable',
  'band1Horz',
  'band2Horz',
  'band1Vert',
  'band2Vert',
  'firstCol',
  'lastCol',
  'firstRow',
  'lastRow',
  'nwCell',
  'neCell',
  'swCell',
  'seCell',
];

function determineCellStyleTypes(
  tblLook: TableLookProperties | null | undefined,
  rowIndex: number,
  cellIndex: number,
  numRows?: number | null,
  numCells?: number | null,
  rowBandSize = 1,
  colBandSize = 1,
  rowCnfStyle?: ParagraphConditionalFormatting | null,
  cellCnfStyle?: ParagraphConditionalFormatting | null,
): TableStyleType[] {
  const applicable = new Set<TableStyleType>(['wholeTable']);

  const normalizedRowBandSize = rowBandSize > 0 ? rowBandSize : 1;
  const normalizedColBandSize = colBandSize > 0 ? colBandSize : 1;

  const bandRowIndex = Math.max(0, rowIndex - (tblLook?.firstRow ? 1 : 0));
  const bandColIndex = Math.max(0, cellIndex - (tblLook?.firstColumn ? 1 : 0));
  const rowGroup = Math.floor(bandRowIndex / normalizedRowBandSize);
  const colGroup = Math.floor(bandColIndex / normalizedColBandSize);

  const isFirstRow = !!tblLook?.firstRow && rowIndex === 0;
  const isLastRow = !!tblLook?.lastRow && numRows != null && numRows > 0 && rowIndex === numRows - 1;
  const isFirstCol = !!tblLook?.firstColumn && cellIndex === 0;
  const isLastCol = !!tblLook?.lastColumn && numCells != null && numCells > 0 && cellIndex === numCells - 1;

  const conditionalEdge = (flag: 'firstRow' | 'lastRow' | 'firstColumn' | 'lastColumn') =>
    !!tblLook?.[flag] && (rowCnfStyle?.[flag] === true || cellCnfStyle?.[flag] === true);
  const inHeaderOrTotalRow = isFirstRow || isLastRow || conditionalEdge('firstRow') || conditionalEdge('lastRow');
  const inFirstOrLastColumn =
    isFirstCol || isLastCol || conditionalEdge('firstColumn') || conditionalEdge('lastColumn');

  if (!tblLook?.noHBand && !inHeaderOrTotalRow) {
    applicable.add(rowGroup % 2 === 0 ? 'band1Horz' : 'band2Horz');
  }

  if (!tblLook?.noVBand && !inFirstOrLastColumn) {
    applicable.add(colGroup % 2 === 0 ? 'band1Vert' : 'band2Vert');
  }

  if (isFirstRow) applicable.add('firstRow');
  if (isFirstCol) applicable.add('firstCol');
  if (isLastRow) applicable.add('lastRow');
  if (isLastCol) applicable.add('lastCol');

  if (isFirstRow && isFirstCol) applicable.add('nwCell');
  if (isFirstRow && isLastCol) applicable.add('neCell');
  if (isLastRow && isFirstCol) applicable.add('swCell');
  if (isLastRow && isLastCol) applicable.add('seCell');

  if (rowCnfStyle || cellCnfStyle) {
    for (const [flag, styleType] of CNF_STYLE_MAP) {
      const rowFlag = rowCnfStyle?.[flag];
      const cellFlag = cellCnfStyle?.[flag];
      if (rowFlag === true || cellFlag === true) {
        applicable.add(styleType);
      }
    }
  }

  return TABLE_STYLE_PRECEDENCE.filter((t) => applicable.has(t));
}
