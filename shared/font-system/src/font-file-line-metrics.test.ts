import { readFileSync } from 'node:fs';
import { brotliCompressSync, brotliDecompressSync, deflateSync } from 'node:zlib';
import { describe, expect, it } from 'vite-plus/test';
import { readFontFileNaturalLineMetrics, type BrotliDecompressor } from './font-file-line-metrics';
import { parseSfntNaturalLineMetrics } from './natural-line-metrics';

type FontTable = { tag: string; data: Uint8Array; transformedLength?: number };

const WOFF2_KNOWN_TAG_INDEX: Record<string, number> = {
  head: 1,
  hhea: 2,
  hmtx: 3,
  'OS/2': 6,
  glyf: 10,
  loca: 11,
  fvar: 47,
};

function metricTables(options: { typo?: boolean; variable?: boolean } = {}): FontTable[] {
  const head = new Uint8Array(54);
  new DataView(head.buffer).setUint16(18, 2048);
  const hhea = new Uint8Array(36);
  const hheaView = new DataView(hhea.buffer);
  hheaView.setInt16(4, 1993);
  hheaView.setInt16(6, -588);
  hheaView.setInt16(8, 0);
  const os2 = new Uint8Array(96);
  const os2View = new DataView(os2.buffer);
  os2View.setUint16(0, options.typo ? 4 : 3);
  os2View.setUint16(62, options.typo ? 1 << 7 : 0);
  os2View.setInt16(68, 1462);
  os2View.setInt16(70, -586);
  os2View.setInt16(72, 410);
  os2View.setUint16(74, 1993);
  os2View.setUint16(76, 588);
  return [
    { tag: 'OS/2', data: os2 },
    { tag: 'glyf', data: new Uint8Array(12).fill(7), transformedLength: 12 },
    { tag: 'head', data: head },
    { tag: 'hhea', data: hhea },
    { tag: 'loca', data: new Uint8Array(0), transformedLength: 0 },
    { tag: 'Zapf', data: new Uint8Array(5).fill(3) },
    ...(options.variable ? [{ tag: 'fvar', data: new Uint8Array(16) }] : []),
  ];
}

function concat(parts: readonly (Uint8Array | readonly number[])[]): Uint8Array {
  const length = parts.reduce((sum, part) => sum + part.length, 0);
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const part of parts) {
    bytes.set(part, offset);
    offset += part.length;
  }
  return bytes;
}

function tagBytes(tag: string): number[] {
  return [...tag].map((char) => char.charCodeAt(0));
}

function sfnt(tables: readonly FontTable[]): Uint8Array {
  const directoryLength = 12 + tables.length * 16;
  const header = new Uint8Array(directoryLength);
  const view = new DataView(header.buffer);
  view.setUint32(0, 0x00010000);
  view.setUint16(4, tables.length);
  let offset = directoryLength;
  tables.forEach((table, index) => {
    header.set(tagBytes(table.tag), 12 + index * 16);
    view.setUint32(12 + index * 16 + 8, offset);
    view.setUint32(12 + index * 16 + 12, table.data.length);
    offset += table.data.length;
  });
  return concat([header, ...tables.map((table) => table.data)]);
}

function uintBase128(value: number): number[] {
  const bytes = [value & 0x7f];
  for (let rest = Math.floor(value / 128); rest > 0; rest = Math.floor(rest / 128)) bytes.unshift((rest & 0x7f) | 0x80);
  return bytes;
}

function woff2(tables: readonly FontTable[], options: { flavor?: number; compressed?: Uint8Array } = {}): Uint8Array {
  const directory = tables.flatMap((table) => {
    const knownIndex = WOFF2_KNOWN_TAG_INDEX[table.tag];
    const flags = [knownIndex ?? 63];
    const tag = knownIndex === undefined ? tagBytes(table.tag) : [];
    const transformed = table.transformedLength === undefined ? [] : uintBase128(table.transformedLength);
    return [...flags, ...tag, ...uintBase128(table.data.length + (transformed.length ? 20 : 0)), ...transformed];
  });
  const compressed = options.compressed ?? brotliCompressSync(concat(tables.map((table) => table.data)));
  const header = new Uint8Array(48);
  const view = new DataView(header.buffer);
  view.setUint32(0, 0x774f4632);
  view.setUint32(4, options.flavor ?? 0x00010000);
  view.setUint32(8, 48 + directory.length + compressed.length);
  view.setUint16(12, tables.length);
  view.setUint32(16, sfnt(tables).length);
  view.setUint32(20, compressed.length);
  return concat([header, directory, compressed]);
}

function woff(tables: readonly FontTable[], options: { corruptTag?: string } = {}): Uint8Array {
  const directoryLength = 44 + tables.length * 20;
  const bodies = tables.map((table, index) => {
    if (options.corruptTag === table.tag) return { table, body: new Uint8Array([0x78, 0x9c, 1, 2, 3]) };
    const deflated = deflateSync(table.data);
    return { table, body: index % 2 === 0 && deflated.length < table.data.length ? deflated : table.data };
  });
  const header = new Uint8Array(directoryLength);
  const view = new DataView(header.buffer);
  view.setUint32(0, 0x774f4646);
  view.setUint32(4, 0x00010000);
  view.setUint16(12, tables.length);
  let offset = directoryLength;
  bodies.forEach(({ table, body }, index) => {
    const record = 44 + index * 20;
    header.set(tagBytes(table.tag), record);
    view.setUint32(record + 4, offset);
    view.setUint32(record + 8, body.length);
    view.setUint32(record + 12, table.data.length);
    offset += body.length;
  });
  view.setUint32(8, offset);
  return concat([header, ...bodies.map(({ body }) => body)]);
}

const decompressBrotli: BrotliDecompressor = async (input) => new Uint8Array(brotliDecompressSync(input));

function read(font: ArrayBuffer | ArrayBufferView) {
  return readFontFileNaturalLineMetrics(font, { decompressBrotli });
}

function bundledFace(file: string): Uint8Array {
  return readFileSync(new URL(`../assets/${file}`, import.meta.url));
}

describe('readFontFileNaturalLineMetrics', () => {
  it('reads the line height of real WOFF2 faces the way the source TTF reports it', async () => {
    expect(await read(bundledFace('Carlito-Regular.woff2'))).toEqual({
      unitsPerEm: 2048,
      lineHeightUnits: 2500,
      lineHeightMultiplier: 2500 / 2048,
      source: 'legacy-win-hhea',
    });
    expect((await read(bundledFace('LiberationSans-Regular.woff2')))?.lineHeightMultiplier).toBe(2355 / 2048);
  });

  it('matches the TTF reading for WOFF2 and WOFF wrappers of the same tables', async () => {
    for (const typo of [false, true]) {
      const tables = metricTables({ typo });
      const expected = parseSfntNaturalLineMetrics(sfnt(tables));
      expect(expected?.source).toBe(typo ? 'os2-typo' : 'legacy-win-hhea');
      expect(await read(sfnt(tables))).toEqual(expected);
      expect(await read(woff2(tables))).toEqual(expected);
      expect(await read(woff(tables))).toEqual(expected);
      expect(await read(woff2(tables).buffer)).toEqual(expected);
    }
  });

  it('rejects variable WOFF2 and WOFF faces', async () => {
    const tables = metricTables({ variable: true });
    expect(parseSfntNaturalLineMetrics(sfnt(tables))).toBeNull();
    expect(await read(woff2(tables))).toBeNull();
    expect(await read(woff(tables))).toBeNull();
  });

  it('reads no WOFF2 metrics without a working Brotli decoder', async () => {
    const font = woff2(metricTables());
    const failing = async (decompressor: BrotliDecompressor) =>
      readFontFileNaturalLineMetrics(font, { decompressBrotli: decompressor });
    expect(await readFontFileNaturalLineMetrics(font)).toBeNull();
    expect(await failing(async () => null)).toBeNull();
    expect(await failing(async () => Promise.reject(new Error('blocked by CSP')))).toBeNull();
    expect(
      await failing(() => {
        throw new Error('missing asset');
      }),
    ).toBeNull();
    expect(await failing(async (input) => new Uint8Array(brotliDecompressSync(input)).subarray(1))).toBeNull();
    expect(await readFontFileNaturalLineMetrics(woff(metricTables()))).not.toBeNull();
  });

  it('rejects collections, missing metric tables, and corrupt or truncated data', async () => {
    const tables = metricTables();
    const valid = woff2(tables);
    expect(await read(woff2(tables, { flavor: 0x74746366 }))).toBeNull();
    expect(await read(woff2(tables.filter((table) => table.tag !== 'hhea')))).toBeNull();
    expect(await read(woff2(tables, { compressed: new Uint8Array([1, 2, 3, 4]) }))).toBeNull();
    expect(await read(valid.subarray(0, valid.length - 4))).toBeNull();
    expect(await read(valid.subarray(0, 60))).toBeNull();
    expect(await read(woff(tables, { corruptTag: 'OS/2' }))).toBeNull();
    expect(await read(woff(tables).subarray(0, 100))).toBeNull();
    expect(await read(new Uint8Array([0x77, 0x4f]))).toBeNull();
  });
});
