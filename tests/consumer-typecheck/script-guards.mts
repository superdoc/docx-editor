import { readFileSync } from 'node:fs';

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function readJsonFile(path: string): unknown {
  return JSON.parse(readFileSync(path, 'utf8'));
}

export function stringField(value: unknown, key: string): string | undefined {
  if (!isRecord(value)) return undefined;
  const field = value[key];
  return typeof field === 'string' ? field : undefined;
}

export function recordField(value: unknown, key: string): Record<string, unknown> | undefined {
  if (!isRecord(value)) return undefined;
  const field = value[key];
  return isRecord(field) ? field : undefined;
}

export function arrayField(value: unknown, key: string): readonly unknown[] {
  if (!isRecord(value)) return [];
  const field = value[key];
  return Array.isArray(field) ? field : [];
}

export function errorMessage(error: unknown): string | undefined {
  return stringField(error, 'message');
}

export interface ClassificationRow {
  name: string;
  bucket: string | undefined;
  inDts: unknown;
  inEsm: unknown;
  inCjs: unknown;
}

export function classificationRows(classification: unknown): ClassificationRow[] {
  return arrayField(classification, 'rows').flatMap((row) => {
    const name = stringField(row, 'name');
    if (name === undefined || !isRecord(row)) return [];
    return [{ name, bucket: stringField(row, 'bucket'), inDts: row.inDts, inEsm: row.inEsm, inCjs: row.inCjs }];
  });
}
