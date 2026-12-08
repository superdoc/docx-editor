export interface TableMoveBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface TableMoveFragment {
  key: string;
  nodeId: string;
  box: TableMoveBox;
  selected: boolean;
  handle: { left: number; top: number } | null;
}

export interface TableMoveDropCue {
  left: number;
  top: number;
  width: number;
}
