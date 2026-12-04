import type { ParagraphAttrs, TextRun } from '@superdoc/contracts';

export interface TextRunStyleAttrs {
  fontFamily?: string;
  fontSize?: number;
  bold?: boolean;
  italic?: boolean;
  underline?: NonNullable<TextRun['underline']>;
  strike?: boolean;
  doubleStrike?: boolean;
  color?: string;
  highlight?: string;
  textTransform?: TextRun['textTransform'];
  allCaps?: boolean;
  smallCaps?: boolean;
  vertAlign?: TextRun['vertAlign'];
  baselineShift?: number;
  letterSpacing?: number;
  horizontalScale?: number;
  script?: TextRun['script'];
  vanish?: boolean;
  specVanish?: boolean;
  noProof?: boolean;
  bidi?: NonNullable<TextRun['bidi']>;
}

export type { ParagraphAttrs };
