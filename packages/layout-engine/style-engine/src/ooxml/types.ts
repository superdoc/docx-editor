export interface ParagraphProperties {
  adjustRightInd?: boolean;
  autoSpaceDE?: boolean;
  autoSpaceDN?: boolean;
  cnfStyle?: ParagraphConditionalFormatting;
  contextualSpacing?: boolean;
  divId?: string;
  framePr?: ParagraphFrameProperties;
  indent?: ParagraphIndentation;
  justification?: string;
  keepLines?: boolean;
  keepNext?: boolean;
  kinsoku?: boolean;
  mirrorIndents?: boolean;
  numberingProperties?: ParagraphNumberingProperties;
  outlineLvl?: number;
  overflowPunct?: boolean;
  borders?: ParagraphBorders;
  styleId?: string;
  pageBreakBefore?: boolean;
  shading?: ShadingProperties;
  snapToGrid?: boolean;
  spacing?: ParagraphSpacing;
  suppressAutoHyphens?: boolean;
  suppressLineNumbers?: boolean;
  suppressOverlap?: boolean;
  tabStops?: ParagraphTabStop[];
  textAlignment?: 'top' | 'center' | 'baseline' | 'bottom' | 'auto';
  textDirection?: string;
  textboxTightWrap?: string;
  topLinePunct?: boolean;
  widowControl?: boolean;
  wordWrap?: boolean;
  runProperties?: RunProperties;
  rightToLeft?: boolean;
}

export interface ParagraphConditionalFormatting {
  evenHBand?: boolean;
  evenVBand?: boolean;
  firstColumn?: boolean;
  firstRow?: boolean;
  firstRowFirstColumn?: boolean;
  firstRowLastColumn?: boolean;
  lastColumn?: boolean;
  lastRow?: boolean;
  lastRowFirstColumn?: boolean;
  lastRowLastColumn?: boolean;
  oddHBand?: boolean;
  oddVBand?: boolean;
  val?: string;
}

export interface ParagraphFrameProperties {
  anchorLock?: boolean;
  dropCap?: string;
  h?: number;
  hAnchor?: string;
  hRule?: string;
  hSpace?: number;
  lines?: number;
  vAnchor?: string;
  vSpace?: number;
  w?: number;
  wrap?: 'auto' | 'notBeside' | 'around' | 'tight' | 'through' | 'none';
  x?: number;
  xAlign?: string;
  y?: number;
  yAlign?: string;
}

export interface ParagraphIndentation {
  end?: number;
  endChars?: number;
  firstLine?: number;
  firstLineChars?: number;
  hanging?: number;
  hangingChars?: number;
  left?: number;
  leftChars?: number;
  right?: number;
  rightChars?: number;
  start?: number;
  startChars?: number;
}

export interface ParagraphSpacing {
  after?: number;
  afterAutospacing?: boolean;
  afterLines?: number;
  before?: number;
  beforeAutospacing?: boolean;
  beforeLines?: number;
  line?: number;
  lineRule?: string;
}

export interface ParagraphNumberingProperties {
  ilvl?: number;
  numId?: number;
}

export interface ParagraphBorders {
  bar?: BorderProperties;
  between?: BorderProperties;
  bottom?: BorderProperties;
  left?: BorderProperties;
  right?: BorderProperties;
  top?: BorderProperties;
}

export interface BorderProperties {
  val?: string;
  color?: string;
  themeColor?: string;
  themeTint?: string;
  themeShade?: string;
  size?: number;
  space?: number;
  shadow?: boolean;
  frame?: boolean;
}

export interface ShadingProperties {
  color?: string;
  fill?: string;
  themeColor?: string;
  themeFill?: string;
  themeFillShade?: string;
  themeFillTint?: string;
  themeShade?: string;
  themeTint?: string;
  val?: string;
}

export interface ParagraphTabStop {
  tab: TabStopProperties;
}

export interface TabStopProperties {
  tabType?: string;
  pos?: number;
  leader?: string;
}

export interface RunProperties {
  boldCs?: boolean;
  bold?: boolean;
  borders?: BorderProperties;
  textTransform?: 'uppercase' | 'none';
  color?: RunColorProperties;
  cs?: boolean;
  dstrike?: boolean;
  eastAsianLayout?: RunEastAsianLayoutProperties;
  effect?: string;
  em?: string;
  emboss?: boolean;
  fitText?: RunFitTextProperties;
  fontFamily?: RunFontFamilyProperties;
  fontSizeCs?: number;
  fontSize?: number;
  highlight?: HighlightProperties;
  imprint?: boolean;
  italic?: boolean;
  iCs?: boolean;
  kern?: number;
  lang?: RunLangProperties;
  letterSpacing?: number;
  noProof?: boolean;
  oMath?: boolean;
  outline?: boolean;
  position?: number;
  rtl?: boolean;
  styleId?: string;
  shadow?: boolean;
  shading?: ShadingProperties;
  smallCaps?: boolean;
  snapToGrid?: boolean;
  specVanish?: boolean;
  strike?: boolean;
  underline?: UnderlineProperties;
  vanish?: boolean;
  vertAlign?: string;
  webHidden?: boolean;
  w?: string;
}

export interface RunColorProperties {
  val?: string;
  themeColor?: string;
  themeTint?: string;
  themeShade?: string;
}

export interface RunFontFamilyProperties {
  hint?: string;
  ascii?: string;
  hAnsi?: string;
  eastAsia?: string;
  cs?: string;
  val?: string;
  asciiTheme?: string;
  hAnsiTheme?: string;
  eastAsiaTheme?: string;
  cstheme?: string;
}

export interface RunEastAsianLayoutProperties {
  id?: number;
  combine?: boolean;
  combineBrackets?: string;
  vert?: boolean;
  vertCompress?: boolean;
}

export interface RunFitTextProperties {
  val?: number;
  id?: number;
}

export interface RunLangProperties {
  val?: string;
  eastAsia?: string;
  bidi?: string;
}

export interface UnderlineProperties {
  'w:val'?: string | null;
  'w:color'?: string;
  'w:themeColor'?: string;
  'w:themeTint'?: string;
  'w:themeShade'?: string;
}

export interface HighlightProperties {
  'w:val'?: string | null;
  'w:fill'?: string;
}
