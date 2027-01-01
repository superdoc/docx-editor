export type HeaderFooterKind = 'header' | 'footer';

export interface HeaderFooterBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface HeaderFooterRegion {
  key: string;
  kind: HeaderFooterKind;
  line: { x: number; y: number; width: number };
  label: { x: number; y: number };
}

export interface HeaderFooterTypingPreview {
  box: HeaderFooterBox;
  text: string;
}

export interface HeaderFooterSectionOptions {
  titlePage?: boolean;
  oddEven?: boolean;
}

export type HeaderFooterDistance = 'header' | 'footer';
