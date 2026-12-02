import type {
  BorderProperties,
  ParagraphConditionalFormatting,
  ParagraphProperties,
  RunProperties,
  ShadingProperties,
} from './types';

export interface StylesDocumentProperties {
  docDefaults: DocDefaults;
  latentStyles: LatentStyles;
  styles: Record<string, StyleDefinition>;
}

export interface DocDefaults {
  runProperties?: RunProperties;
  paragraphProperties?: ParagraphProperties;
}

export interface LatentStyles {
  defLockedState?: boolean;
  defUIPriority?: number;
  defSemiHidden?: boolean;
  defUnhideWhenUsed?: boolean;
  defQFormat?: boolean;
  lsdExceptions?: Record<string, LsdException>;
}

export interface LsdException {
  name?: string;
  locked?: boolean;
  qFormat?: boolean;
  semiHidden?: boolean;
  unhideWhenUsed?: boolean;
  uiPriority?: number;
}

export interface StyleDefinition {
  type?: string;
  styleId?: string;
  default?: boolean;
  customStyle?: boolean;
  name?: string;
  aliases?: string;
  basedOn?: string;
  next?: string;
  link?: string;
  autoRedefine?: boolean;
  hidden?: boolean;
  semiHidden?: boolean;
  unhideWhenUsed?: boolean;
  qFormat?: boolean;
  locked?: boolean;
  personal?: boolean;
  personalCompose?: boolean;
  personalReply?: boolean;
  uiPriority?: number;
  rsid?: number;
  paragraphProperties?: ParagraphProperties;
  runProperties?: RunProperties;
  tableProperties?: TableProperties;
  tableRowProperties?: TableRowProperties;
  tableCellProperties?: TableCellProperties;
  tableStyleProperties?: Record<TableStyleType, TableStyleProperties>;
}

export interface MeasurementProperties {
  value?: number;
  type?: string;
}

export interface TableProperties {
  rightToLeft?: boolean;
  justification?: string;
  shading?: ShadingProperties;
  caption?: string;
  tableCellSpacing?: MeasurementProperties;
  description?: string;
  tableIndent?: MeasurementProperties;
  tableLayout?: string;
  tblLook?: TableLookProperties;
  overlap?: string;
  tableStyleId?: string;
  tableStyleColBandSize?: number;
  tableStyleRowBandSize?: number;
  tableWidth?: MeasurementProperties;
  floatingTableProperties?: TableFloatingProperties;
  borders?: TableBorders;
  cellMargins?: TableCellMargins;
}

export interface TableLookProperties {
  firstColumn?: boolean;
  firstRow?: boolean;
  lastColumn?: boolean;
  lastRow?: boolean;
  noHBand?: boolean;
  noVBand?: boolean;
  val?: string;
}

export interface TableFloatingProperties {
  leftFromText?: number;
  rightFromText?: number;
  topFromText?: number;
  bottomFromText?: number;
  tblpX?: number;
  tblpY?: number;
  horzAnchor?: string;
  vertAnchor?: string;
  tblpXSpec?: string;
  tblpYSpec?: string;
}

export interface TableBorders {
  bottom?: BorderProperties;
  end?: BorderProperties;
  insideH?: BorderProperties;
  insideV?: BorderProperties;
  left?: BorderProperties;
  right?: BorderProperties;
  start?: BorderProperties;
  top?: BorderProperties;
}

export interface TableCellBorders {
  top?: BorderProperties;
  start?: BorderProperties;
  left?: BorderProperties;
  bottom?: BorderProperties;
  end?: BorderProperties;
  right?: BorderProperties;
  insideH?: BorderProperties;
  insideV?: BorderProperties;
  tl2br?: BorderProperties;
  tr2bl?: BorderProperties;
}

export interface TableCellMargins {
  marginBottom?: MeasurementProperties;
  marginEnd?: MeasurementProperties;
  marginLeft?: MeasurementProperties;
  marginRight?: MeasurementProperties;
  marginStart?: MeasurementProperties;
  marginTop?: MeasurementProperties;
}

export interface TableRowProperties {
  cantSplit: boolean;
  cnfStyle?: ParagraphConditionalFormatting;
  divId?: string;
  gridAfter?: number;
  gridBefore?: number;
  hidden: boolean;
  justification?: string;
  tblPrExBorders?: TableBorders;
  tableCellSpacing?: MeasurementProperties;
  repeatHeader: boolean;
  rowHeight?: TableRowHeight;
  wAfter?: MeasurementProperties;
  wBefore?: MeasurementProperties;
}

export interface TableRowHeight {
  value?: number;
  rule?: string;
}

export interface TableCellProperties {
  cnfStyle?: ParagraphConditionalFormatting;
  cellWidth?: MeasurementProperties;
  gridSpan?: number;
  vMerge?: string;
  borders?: TableCellBorders;
  shading?: ShadingProperties;
  noWrap?: boolean;
  cellMargins?: TableCellMargins;
  textDirection?: string;
  tcFitText?: boolean;
  vAlign?: string;
  hideMark?: boolean;
  headers?: TableHeaderReference[];
}

export interface TableHeaderReference {
  header: string;
}

export type TableStyleType =
  | 'wholeTable'
  | 'firstRow'
  | 'lastRow'
  | 'firstCol'
  | 'lastCol'
  | 'band1Vert'
  | 'band2Vert'
  | 'band1Horz'
  | 'band2Horz'
  | 'neCell'
  | 'nwCell'
  | 'seCell'
  | 'swCell';
export interface TableStyleProperties {
  type?: TableStyleType;
  paragraphProperties?: ParagraphProperties;
  runProperties?: RunProperties;
  tableProperties?: TableProperties;
  tableRowProperties?: TableRowProperties;
  tableCellProperties?: TableCellProperties;
}
