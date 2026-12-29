export type TableResizeAxis = 'column' | 'row';

export interface TableResizeHandle {
  axis: TableResizeAxis;
  boundaryIndex: number;
  resizable: boolean;
  interactive: boolean;
  left: number;
  top: number;
  width: number;
  height: number;
  guideLeft?: number;
}

export interface TableResizeTable {
  key: string;
  blockId: string;
  handles: readonly TableResizeHandle[];
}

export interface TableResizeGuideline {
  axis: TableResizeAxis;
  left: number;
  top: number;
  width: number;
  height: number;
}
