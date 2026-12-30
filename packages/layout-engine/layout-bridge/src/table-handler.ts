export interface TableLayoutState {
  tableIndex: number;
  columnWidths: number[];
  rowHeights: number[];
  dirty: boolean;
}

export class TableHandler {
  private tableStates: Map<number, TableLayoutState> = new Map();
  private columnRecalcDebounce: number = 100;
  private recalcTimers: Map<number, ReturnType<typeof setTimeout>> = new Map();

  onCellEdit(tableIndex: number, _cellIndex: number): void {
    let state = this.tableStates.get(tableIndex);

    if (!state) {
      state = {
        tableIndex,
        columnWidths: [],
        rowHeights: [],
        dirty: true,
      };
      this.tableStates.set(tableIndex, state);
    } else {
      state.dirty = true;
    }

    this.scheduleColumnRecalc(tableIndex);
  }

  getTableState(tableIndex: number): TableLayoutState | undefined {
    return this.tableStates.get(tableIndex);
  }

  markColumnsDirty(tableIndex: number): void {
    const state = this.tableStates.get(tableIndex);
    if (state) {
      state.dirty = true;
    }
  }

  shouldDeferColumnRecalc(): boolean {
    return this.recalcTimers.size > 0;
  }

  updateTableState(tableIndex: number, columnWidths: number[], rowHeights: number[]): void {
    const state = this.tableStates.get(tableIndex);
    if (state) {
      state.columnWidths = columnWidths;
      state.rowHeights = rowHeights;
      state.dirty = false;
    } else {
      this.tableStates.set(tableIndex, {
        tableIndex,
        columnWidths,
        rowHeights,
        dirty: false,
      });
    }
  }

  clear(): void {
    for (const timer of this.recalcTimers.values()) {
      clearTimeout(timer);
    }
    this.recalcTimers.clear();
    this.tableStates.clear();
  }

  getDirtyTables(): number[] {
    const dirty: number[] = [];
    for (const [index, state] of this.tableStates) {
      if (state.dirty) {
        dirty.push(index);
      }
    }
    return dirty;
  }

  private scheduleColumnRecalc(tableIndex: number): void {
    const existingTimer = this.recalcTimers.get(tableIndex);
    if (existingTimer) {
      clearTimeout(existingTimer);
    }

    const timer = setTimeout(() => {
      this.recalcTimers.delete(tableIndex);
    }, this.columnRecalcDebounce);

    this.recalcTimers.set(tableIndex, timer);
  }
}
