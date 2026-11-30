import type { Run } from '@superdoc/contracts';

export const hashRunVisualMarks = (run: Run): string => {
  const bold = 'bold' in run ? run.bold : false;
  const italic = 'italic' in run ? run.italic : false;
  const smallCaps = 'smallCaps' in run ? run.smallCaps : false;
  const underline = 'underline' in run ? run.underline : undefined;
  const strike = 'strike' in run ? run.strike : false;
  const color = 'color' in run ? run.color : undefined;
  const fontSize = 'fontSize' in run ? run.fontSize : undefined;
  const fontFamily = 'fontFamily' in run ? run.fontFamily : undefined;
  const highlight = 'highlight' in run ? run.highlight : undefined;
  const link = 'link' in run ? run.link : undefined;
  const textTransform = 'textTransform' in run ? run.textTransform : undefined;
  const vanish = 'vanish' in run ? run.vanish : undefined;
  const horizontalScale = 'horizontalScale' in run ? run.horizontalScale : undefined;
  const bidi = 'bidi' in run ? run.bidi : undefined;

  return [
    bold ? 'b' : '',
    italic ? 'i' : '',
    smallCaps ? 'sc:1' : '',
    underline ? `u:${JSON.stringify(underline)}` : '',
    strike ? 's' : '',
    color ?? '',
    fontSize !== undefined ? `fs:${fontSize}` : '',
    fontFamily ? `ff:${fontFamily}` : '',
    highlight ? `hl:${highlight}` : '',
    link ? `ln:${JSON.stringify(link)}` : '',
    textTransform ? `tt:${textTransform}` : '',
    vanish ? 'v:1' : '',
    horizontalScale != null ? `hs:${horizontalScale}` : '',
    bidi ? `bd:${JSON.stringify(bidi)}` : '',
    run.kind === 'lineBreak' ? `br:${JSON.stringify([run.attrs?.lineBreakType, run.attrs?.clear])}` : '',
  ].join('');
};
