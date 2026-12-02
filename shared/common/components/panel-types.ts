export type V2TablePropertiesScope = 'cell' | 'table';
export type V2TablePropertiesBorderTarget =
  | 'all'
  | 'outside'
  | 'inside'
  | 'top'
  | 'bottom'
  | 'left'
  | 'right'
  | 'insideH'
  | 'insideV';

export type V2TablePropertiesBorderValue =
  | { kind: 'set'; lineStyle: string; lineWeightPt: number; color: string }
  | { kind: 'none' }
  | { kind: 'inherit' };

export interface V2TablePropertiesBorder {
  applyTo: V2TablePropertiesBorderTarget | V2TablePropertiesBorderTarget[];
  value: V2TablePropertiesBorderValue;
}

export type V2TablePropertiesShading = { kind: 'color'; color: string } | { kind: 'none' } | { kind: 'inherit' };

export type V2TablePropertiesMargin = number | 'inherit';

export interface V2TablePropertiesPadding {
  topPt?: V2TablePropertiesMargin;
  rightPt?: V2TablePropertiesMargin;
  bottomPt?: V2TablePropertiesMargin;
  leftPt?: V2TablePropertiesMargin;
}

export interface V2TablePropertiesPatch {
  applyTo: V2TablePropertiesScope;
  border?: V2TablePropertiesBorder;
  shading?: V2TablePropertiesShading;
  padding?: V2TablePropertiesPadding;
  verticalAlign?: 'top' | 'center' | 'bottom' | 'inherit';
  horizontalAlign?: 'left' | 'center' | 'right' | 'inherit';
}

export interface V2TablePropertiesState {
  cellCount: number;
  cell: {
    marginsPt: {
      topPt?: number | 'mixed';
      rightPt?: number | 'mixed';
      bottomPt?: number | 'mixed';
      leftPt?: number | 'mixed';
    };
    hasDirectMargins: boolean;
    hasDirectBorders: boolean;
    hasDirectShading: boolean;
    borders?: {
      mode: 'set' | 'none' | 'inherit' | 'mixed';
      targets: V2TablePropertiesBorderTarget[];
      lineStyle?: string | 'mixed';
      lineWeightPt?: number | 'mixed';
      color?: string | 'mixed';
    };
    shadingColor?: string | 'mixed';
    verticalAlign?: 'top' | 'center' | 'bottom' | 'mixed';
    horizontalAlign?: 'left' | 'center' | 'right' | 'mixed';
  };
  table: {
    marginsPt: { topPt?: number; rightPt?: number; bottomPt?: number; leftPt?: number };
    hasDirectMargins: boolean;
    hasDirectBorders: boolean;
    hasDirectShading: boolean;
    borders?: {
      mode: 'set' | 'none' | 'inherit' | 'mixed';
      targets: V2TablePropertiesBorderTarget[];
      lineStyle?: string | 'mixed';
      lineWeightPt?: number | 'mixed';
      color?: string | 'mixed';
    };
    shadingColor?: string;
  };
}

export type V2CrossReferenceTarget = { kind: 'heading'; nodeId: string } | { kind: 'bookmark'; name: string };

export interface V2CrossReferenceCandidate {
  id: string;
  label: string;
  target: V2CrossReferenceTarget;
  unavailable?: boolean;
}

export type V2LoaderPhase = 'opening' | 'preparing' | 'almost-ready' | 'hidden';

export type V2LoaderTerminal = 'none' | 'render-complete' | 'degraded' | 'failed' | 'cancelled';

export interface V2LoaderState {
  visible: boolean;
  phase: V2LoaderPhase;
  message: string;
  title: string;
  progressLabel: string;
  progressPercent: number;
  progressValueText: string;
  terminal: V2LoaderTerminal;
  accessibleLabel: string;
  progressAriaLabel: string;
}
