interface SvgPathStyle {
  fill?: string;
  stroke?: string;
  strokeWidth?: number;
  fillRule?: string;
  clipRule?: string;
}
interface SvgPathDefinition extends SvgPathStyle {
  d: string;
}

interface PresetShape {
  preset: string;
  viewBox: string;
  paths: SvgPathDefinition[];
}
type PresetStyleOverrideInput =
  | SvgPathStyle
  | SvgPathStyle[]
  | ((path: SvgPathDefinition, index: number) => SvgPathStyle | null | undefined);
interface PresetShapeOptions {
  preset: string;
  styleOverrides?: PresetStyleOverrideInput;
  width?: number;
  height?: number;
  parseXml?: (xml: string) => { documentElement: Element };
}
declare function listPresetNames(): string[];
declare function createPresetShape(options: PresetShapeOptions): PresetShape;
declare function getPresetShapeSvg(options: PresetShapeOptions): string;

export {
  PresetShape,
  PresetShapeOptions,
  PresetStyleOverrideInput,
  createPresetShape,
  getPresetShapeSvg,
  listPresetNames,
};
