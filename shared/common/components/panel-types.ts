export type TablePropertiesScope = 'cell' | 'table';
export type TablePropertiesBorderTarget =
  | 'all'
  | 'outside'
  | 'inside'
  | 'top'
  | 'bottom'
  | 'left'
  | 'right'
  | 'insideH'
  | 'insideV';

export type TablePropertiesBorderValue =
  | { kind: 'set'; lineStyle: string; lineWeightPt: number; color: string }
  | { kind: 'none' }
  | { kind: 'inherit' };

export interface TablePropertiesBorder {
  applyTo: TablePropertiesBorderTarget | TablePropertiesBorderTarget[];
  value: TablePropertiesBorderValue;
}

export type TablePropertiesShading = { kind: 'color'; color: string } | { kind: 'none' } | { kind: 'inherit' };

export type TablePropertiesMargin = number | 'inherit';

export interface TablePropertiesPadding {
  topPt?: TablePropertiesMargin;
  rightPt?: TablePropertiesMargin;
  bottomPt?: TablePropertiesMargin;
  leftPt?: TablePropertiesMargin;
}

export interface TablePropertiesPatch {
  applyTo: TablePropertiesScope;
  border?: TablePropertiesBorder;
  shading?: TablePropertiesShading;
  padding?: TablePropertiesPadding;
  verticalAlign?: 'top' | 'center' | 'bottom' | 'inherit';
  horizontalAlign?: 'left' | 'center' | 'right' | 'inherit';
}

export interface TablePropertiesState {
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
      targets: TablePropertiesBorderTarget[];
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
      targets: TablePropertiesBorderTarget[];
      lineStyle?: string | 'mixed';
      lineWeightPt?: number | 'mixed';
      color?: string | 'mixed';
    };
    shadingColor?: string;
  };
}

export type CrossReferenceTarget = { kind: 'heading'; nodeId: string } | { kind: 'bookmark'; name: string };

export interface CrossReferenceCandidate {
  id: string;
  label: string;
  target: CrossReferenceTarget;
  unavailable?: boolean;
}

export type LoadingOverlayPhase = 'opening' | 'preparing' | 'almost-ready' | 'hidden';

export type LoadingOverlayTerminal = 'none' | 'render-complete' | 'degraded' | 'failed' | 'cancelled';

export interface LoadingOverlayState {
  visible: boolean;
  phase: LoadingOverlayPhase;
  message: string;
  title: string;
  progressLabel: string;
  progressPercent: number;
  progressValueText: string;
  terminal: LoadingOverlayTerminal;
  accessibleLabel: string;
  progressAriaLabel: string;
}
