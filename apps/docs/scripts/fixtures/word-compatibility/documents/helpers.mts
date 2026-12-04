export type Run = string | { text: string; rPr: string } | { xml: string };

export type Paragraph =
  | { kind: 'item'; runs: readonly Run[] }
  | { kind: 'plain'; runs: readonly Run[]; pPr?: string; markRPr?: string }
  | { kind: 'xml'; xml: string };

export type Group = { heading: string; paragraphs: readonly Paragraph[] };

export type ExtraNumbering = { abstractNums: string; nums: string };

export type TestDocument = {
  rowId: string;
  slug: string;
  title: string;
  groups: readonly Group[];
  pages?: number;
  sectionProperties?: string;
  parts?: Readonly<Record<string, string>>;
  files?: Readonly<Record<string, string>>;
  relationships?: string;
  contentTypes?: string;
  settings?: (settingsXml: string) => string;
  styles?: (stylesXml: string) => string;
  numbering?: ExtraNumbering;
  theme?: (themeXml: string) => string;
  fonts?: string;
  embeddedFont?: { name: string; file: string; license: string; fontKey: string };
};

export type SectionDocuments = {
  documents: readonly TestDocument[];
  rowsWithoutDocuments: Readonly<Record<string, string>>;
};

export const HEADER_FOOTER_REFERENCES =
  '<w:headerReference w:type="default" r:id="rId7"/><w:footerReference w:type="default" r:id="rId8"/>';
export const LETTER_PAGE =
  '<w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/>';
export const DEFAULT_SECTION_PROPERTIES = `<w:sectPr>${HEADER_FOOTER_REFERENCES}${LETTER_PAGE}<w:cols w:space="720"/><w:docGrid w:linePitch="360"/></w:sectPr>`;

export const item = (...runs: Run[]): Paragraph => ({ kind: 'item', runs });
export const plain = (runs: readonly Run[], options: { pPr?: string; markRPr?: string } = {}): Paragraph => ({
  kind: 'plain',
  runs,
  ...options,
});
export const block = (xml: string): Paragraph => ({ kind: 'xml', xml });
export const example = (rPr: string, text: string): Paragraph => item('I am ', { text, rPr }, ' example.');
export const run = (rPr: string, text: string): Run => ({ text, rPr });
export const rawRun = (xml: string): Run => ({ xml });
export const group = (heading: string, ...paragraphs: Paragraph[]): Group => ({ heading, paragraphs });
export const pageBreak = (): Paragraph => block('<w:p><w:r><w:br w:type="page"/></w:r></w:p>');

export const escapeXml = (text: string): string =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');

export const size = (halfPoints: number) => `<w:sz w:val="${halfPoints}"/><w:szCs w:val="${halfPoints}"/>`;
export const font = (name: string) => `<w:rFonts w:ascii="${name}" w:hAnsi="${name}"/>`;
export const sym = (fontName: string, char: string): Run => ({
  xml: `<w:r><w:sym w:font="${fontName}" w:char="${char}"/></w:r>`,
});

export const ARABIC = 'مرحبا';
export const JAPANESE = 'こんにちは';
export const BOLD = '<w:b/><w:bCs/>';
export const ITALIC = '<w:i/><w:iCs/>';
export const SUP = '<w:vertAlign w:val="superscript"/>';
export const SUB = '<w:vertAlign w:val="subscript"/>';
export const shading = (fill: string) => `<w:shd w:val="clear" w:color="auto" w:fill="${fill}"/>`;
export const border = (style: string, eighths: number, color = 'auto', extra = '') =>
  `<w:bdr w:val="${style}" w:sz="${eighths}" w:space="0" w:color="${color}"${extra}/>`;

export function replaceOnce(text: string, pattern: RegExp, replacement: string): string {
  if (!pattern.test(text)) throw new Error(`The template part no longer matches ${pattern}.`);
  return text.replace(pattern, replacement);
}
