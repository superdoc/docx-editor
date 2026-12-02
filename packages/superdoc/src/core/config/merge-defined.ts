export function mergeDefined(...sources: unknown[]): Record<string, unknown> {
  const merged: Record<string, unknown> = {};
  for (const source of sources) {
    if (typeof source !== 'object' || source === null) continue;
    const entries: Array<[string, unknown]> = Object.entries(source);
    for (const [key, value] of entries) {
      if (value === undefined) continue;
      merged[key] = value;
    }
  }
  return merged;
}

export function mergeDefinedFields<T extends object>(...sources: Array<T | undefined>): Partial<T> {
  const merged: Partial<T> = {};
  for (const source of sources) {
    if (typeof source !== 'object' || source === null) continue;
    for (const key in source) {
      if (!Object.prototype.hasOwnProperty.call(source, key)) continue;
      const value = source[key];
      if (value === undefined) continue;
      merged[key] = value;
    }
  }
  return merged;
}

export function firstDefined(...values: unknown[]): unknown {
  for (const value of values) {
    if (value !== undefined) return value;
  }
  return undefined;
}
