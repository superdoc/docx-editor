import { parseSfntNaturalLineMetrics, type SfntNaturalLineMetrics } from './natural-line-metrics';
import { parseUnicodeCoverage, type UnicodeCoverage } from './unicode-coverage';

type MetricTables = Map<string, Uint8Array>;
type Cursor = { offset: number };

const WOFF_SIGNATURE = 0x774f4646;
const WOFF2_SIGNATURE = 0x774f4632;
const COLLECTION_FLAVOR = 0x74746366;
const WOFF_HEADER_SIZE = 44;
const WOFF_TABLE_ENTRY_SIZE = 20;
const WOFF2_HEADER_SIZE = 48;
const WOFF2_ARBITRARY_TAG_INDEX = 63;
const WOFF2_NULL_GLYF_TRANSFORM = 3;
const MAX_DECOMPRESSED_FONT_BYTES = 128 * 1024 * 1024;
const METRIC_TABLE_TAGS: ReadonlySet<string> = new Set(['head', 'hhea', 'OS/2']);
const READ_TABLE_TAGS: ReadonlySet<string> = new Set([...METRIC_TABLE_TAGS, 'cmap']);
const VARIATION_TABLE_TAGS: ReadonlySet<string> = new Set(['fvar', 'MVAR']);

const WOFF2_KNOWN_TAGS = [
  'cmap',
  'head',
  'hhea',
  'hmtx',
  'maxp',
  'name',
  'OS/2',
  'post',
  'cvt ',
  'fpgm',
  'glyf',
  'loca',
  'prep',
  'CFF ',
  'VORG',
  'EBDT',
  'EBLC',
  'gasp',
  'hdmx',
  'kern',
  'LTSH',
  'PCLT',
  'VDMX',
  'vhea',
  'vmtx',
  'BASE',
  'GDEF',
  'GPOS',
  'GSUB',
  'EBSC',
  'JSTF',
  'MATH',
  'CBDT',
  'CBLC',
  'COLR',
  'CPAL',
  'SVG ',
  'sbix',
  'acnt',
  'avar',
  'bdat',
  'bloc',
  'bsln',
  'cvar',
  'fdsc',
  'feat',
  'fmtx',
  'fvar',
  'gvar',
  'hsty',
  'just',
  'lcar',
  'mort',
  'morx',
  'opbd',
  'prop',
  'trak',
  'Zapf',
  'Silf',
  'Glat',
  'Gloc',
  'Feat',
  'Sill',
] as const;

function readTag(view: DataView, offset: number): string {
  return String.fromCharCode(
    view.getUint8(offset),
    view.getUint8(offset + 1),
    view.getUint8(offset + 2),
    view.getUint8(offset + 3),
  );
}

function sfntFromTables(tables: MetricTables): Uint8Array {
  const directoryLength = 12 + tables.size * 16;
  let length = directoryLength;
  for (const table of tables.values()) length += table.byteLength;
  const bytes = new Uint8Array(length);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, 0x00010000);
  view.setUint16(4, tables.size);
  let record = 12;
  let offset = directoryLength;
  for (const [tag, table] of tables) {
    for (let index = 0; index < 4; index += 1) bytes[record + index] = tag.charCodeAt(index);
    view.setUint32(record + 8, offset);
    view.setUint32(record + 12, table.byteLength);
    bytes.set(table, offset);
    record += 16;
    offset += table.byteLength;
  }
  return bytes;
}

function hasAllMetricTables(tags: ReadonlySet<string>): boolean {
  return [...METRIC_TABLE_TAGS].every((tag) => tags.has(tag));
}

function hasVariationTable(tags: ReadonlySet<string>): boolean {
  return [...VARIATION_TABLE_TAGS].some((tag) => tags.has(tag));
}

function readUIntBase128(view: DataView, cursor: Cursor): number | null {
  let value = 0;
  for (let index = 0; index < 5; index += 1) {
    if (cursor.offset >= view.byteLength) return null;
    const byte = view.getUint8(cursor.offset);
    cursor.offset += 1;
    if ((index === 0 && byte === 0x80) || value > 0x1ffffff) return null;
    value = value * 128 + (byte & 0x7f);
    if ((byte & 0x80) === 0) return value;
  }
  return null;
}

export type BrotliDecompressor = (input: Uint8Array, outputLength: number) => Promise<Uint8Array | null>;

export type FontFileReadOptions = { decompressBrotli?: BrotliDecompressor; includeUnicodeCoverage?: boolean };

async function decompressBrotli(
  input: Uint8Array,
  outputLength: number,
  decompressor: BrotliDecompressor | undefined,
): Promise<Uint8Array | null> {
  if (!decompressor) return null;
  try {
    const output = await decompressor(input, outputLength);
    return output instanceof Uint8Array && output.byteLength === outputLength ? output : null;
  } catch {
    return null;
  }
}

async function readWoff2MetricTables(
  bytes: Uint8Array,
  view: DataView,
  decompressor: BrotliDecompressor | undefined,
): Promise<MetricTables | null> {
  if (bytes.byteLength < WOFF2_HEADER_SIZE || view.getUint32(4) === COLLECTION_FLAVOR) return null;
  const numTables = view.getUint16(12);
  const compressedLength = view.getUint32(20);
  const cursor = { offset: WOFF2_HEADER_SIZE };
  const entries: { tag: string; streamOffset: number; length: number }[] = [];
  let streamLength = 0;
  for (let index = 0; index < numTables; index += 1) {
    if (cursor.offset >= bytes.byteLength) return null;
    const flags = view.getUint8(cursor.offset);
    cursor.offset += 1;
    const tagIndex = flags & 0x3f;
    let tag: string | undefined = WOFF2_KNOWN_TAGS[tagIndex];
    if (tagIndex === WOFF2_ARBITRARY_TAG_INDEX) {
      if (cursor.offset + 4 > bytes.byteLength) return null;
      tag = readTag(view, cursor.offset);
      cursor.offset += 4;
    }
    if (tag === undefined) return null;
    const originalLength = readUIntBase128(view, cursor);
    const transformVersion = flags >> 6;
    const transformed =
      tag === 'glyf' || tag === 'loca' ? transformVersion !== WOFF2_NULL_GLYF_TRANSFORM : transformVersion !== 0;
    const length = transformed ? readUIntBase128(view, cursor) : originalLength;
    if (originalLength === null || length === null) return null;
    entries.push({ tag, streamOffset: streamLength, length });
    streamLength += length;
  }
  const tags = new Set(entries.map((entry) => entry.tag));
  if (hasVariationTable(tags) || !hasAllMetricTables(tags) || streamLength > MAX_DECOMPRESSED_FONT_BYTES) return null;
  const compressedEnd = cursor.offset + compressedLength;
  if (compressedEnd > bytes.byteLength) return null;

  const stream = await decompressBrotli(bytes.subarray(cursor.offset, compressedEnd), streamLength, decompressor);
  if (!stream) return null;
  const tables: MetricTables = new Map();
  for (const entry of entries) {
    if (READ_TABLE_TAGS.has(entry.tag)) {
      tables.set(entry.tag, stream.subarray(entry.streamOffset, entry.streamOffset + entry.length));
    }
  }
  return tables;
}

async function inflateZlib(input: Uint8Array, outputLength: number): Promise<Uint8Array | null> {
  if (typeof DecompressionStream !== 'function') return null;
  try {
    const source = new ReadableStream<Uint8Array<ArrayBuffer>>({
      start(controller) {
        controller.enqueue(input.slice());
        controller.close();
      },
    });
    const reader = source.pipeThrough(new DecompressionStream('deflate')).getReader();
    const output = new Uint8Array(outputLength);
    let written = 0;
    for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
      if (written + chunk.value.byteLength > outputLength) {
        await reader.cancel();
        return null;
      }
      output.set(chunk.value, written);
      written += chunk.value.byteLength;
    }
    return written === outputLength ? output : null;
  } catch {
    return null;
  }
}

async function readWoffMetricTables(bytes: Uint8Array, view: DataView): Promise<MetricTables | null> {
  if (bytes.byteLength < WOFF_HEADER_SIZE || view.getUint32(4) === COLLECTION_FLAVOR) return null;
  const numTables = view.getUint16(12);
  if (WOFF_HEADER_SIZE + numTables * WOFF_TABLE_ENTRY_SIZE > bytes.byteLength) return null;
  const entries: { tag: string; offset: number; compressedLength: number; originalLength: number }[] = [];
  for (let index = 0; index < numTables; index += 1) {
    const record = WOFF_HEADER_SIZE + index * WOFF_TABLE_ENTRY_SIZE;
    entries.push({
      tag: readTag(view, record),
      offset: view.getUint32(record + 4),
      compressedLength: view.getUint32(record + 8),
      originalLength: view.getUint32(record + 12),
    });
  }
  const tags = new Set(entries.map((entry) => entry.tag));
  if (hasVariationTable(tags) || !hasAllMetricTables(tags)) return null;

  const tables: MetricTables = new Map();
  for (const entry of entries) {
    if (!READ_TABLE_TAGS.has(entry.tag)) continue;
    if (entry.offset > bytes.byteLength || entry.compressedLength > bytes.byteLength - entry.offset) return null;
    const stored = bytes.subarray(entry.offset, entry.offset + entry.compressedLength);
    const table =
      entry.compressedLength === entry.originalLength
        ? stored
        : entry.compressedLength < entry.originalLength
          ? await inflateZlib(stored, entry.originalLength)
          : null;
    if (!table) return null;
    tables.set(entry.tag, table);
  }
  return tables;
}

export async function readFontFileNaturalLineMetrics(
  font: ArrayBuffer | ArrayBufferView,
  options: FontFileReadOptions = {},
): Promise<(SfntNaturalLineMetrics & { unicodeCoverage?: UnicodeCoverage | null }) | null> {
  const bytes =
    font instanceof ArrayBuffer ? new Uint8Array(font) : new Uint8Array(font.buffer, font.byteOffset, font.byteLength);
  if (bytes.byteLength < 4) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const signature = view.getUint32(0);
  let sfnt = bytes;
  if (signature === WOFF_SIGNATURE || signature === WOFF2_SIGNATURE) {
    const tables =
      signature === WOFF2_SIGNATURE
        ? await readWoff2MetricTables(bytes, view, options.decompressBrotli)
        : await readWoffMetricTables(bytes, view);
    if (!tables) return null;
    sfnt = sfntFromTables(tables);
  }
  const metrics = parseSfntNaturalLineMetrics(sfnt);
  return metrics && options.includeUnicodeCoverage
    ? { ...metrics, unicodeCoverage: parseUnicodeCoverage(sfnt) }
    : metrics;
}
