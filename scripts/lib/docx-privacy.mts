import { createHash } from 'node:crypto';
import { deflateRawSync, inflateRawSync } from 'node:zlib';

const EOCD_SIGNATURE = 0x06054b50;
const CENTRAL_SIGNATURE = 0x02014b50;
const STORED = 0;
const DEFLATED = 8;
const ENCRYPTED_ENTRY_FLAG = 0x0001;
const LOCAL_SIGNATURE = 0x04034b50;

export function decodeXmlPart(raw: Buffer): string {
  if (raw.length >= 2 && raw[0] === 0xff && raw[1] === 0xfe) return raw.subarray(2).toString('utf16le');
  if (raw.length >= 2 && raw[0] === 0xfe && raw[1] === 0xff) {
    const body = raw.subarray(2);
    const even = body.length % 2 === 0 ? body : body.subarray(0, body.length - 1);
    return Buffer.from(even).swap16().toString('utf16le');
  }
  if (raw.length >= 4 && raw[0] === 0x3c && raw[1] === 0x00 && raw[3] === 0x00) {
    const even = raw.length % 2 === 0 ? raw : raw.subarray(0, raw.length - 1);
    return even.toString('utf16le');
  }
  if (raw.length >= 4 && raw[0] === 0x00 && raw[1] === 0x3c && raw[2] === 0x00) {
    const even = raw.length % 2 === 0 ? raw : raw.subarray(0, raw.length - 1);
    return Buffer.from(even).swap16().toString('utf16le');
  }
  return raw.toString('utf8');
}

export function encodeXmlPart(text: string): Buffer {
  const normalized = text.replace(
    /^(\uFEFF?\s*<\?xml\b[^?>]*?\bencoding\s*=\s*)(["'])[^"']*\2/i,
    (whole: string, head: string, quote: string) => `${head}${quote}UTF-8${quote}`,
  );
  return Buffer.from(normalized, 'utf8');
}

export interface StoredDataSpan {
  start: number;
  end: number;
}

export interface ZipArchive {
  entries: Map<string, Buffer>;
  storedDataSpans: StoredDataSpan[];
}

export function readZipEntries(buffer: Buffer): Map<string, Buffer> {
  return readZipArchive(buffer).entries;
}

export function readZipArchive(buffer: Buffer): ZipArchive {
  const eocdOffset = findEndOfCentralDirectory(buffer);
  if (eocdOffset < 0) {
    throw new Error('Not a ZIP archive (no end-of-central-directory record).');
  }
  const entryCount = buffer.readUInt16LE(eocdOffset + 10);
  let offset = buffer.readUInt32LE(eocdOffset + 16);
  const entries = new Map<string, Buffer>();
  const storedDataSpans: StoredDataSpan[] = [];

  for (let index = 0; index < entryCount; index += 1) {
    if (offset + 46 > buffer.length) {
      throw new Error(`central directory entry ${index} runs past the end of the archive`);
    }
    if (buffer.readUInt32LE(offset) !== CENTRAL_SIGNATURE) {
      throw new Error(`central directory entry ${index} has no central-directory signature`);
    }
    const flags = buffer.readUInt16LE(offset + 8);
    const method = buffer.readUInt16LE(offset + 10);
    const compressedSize = buffer.readUInt32LE(offset + 20);
    const uncompressedSize = buffer.readUInt32LE(offset + 24);
    const nameLength = buffer.readUInt16LE(offset + 28);
    const extraLength = buffer.readUInt16LE(offset + 30);
    const commentLength = buffer.readUInt16LE(offset + 32);
    const localOffset = buffer.readUInt32LE(offset + 42);
    const name = buffer.toString('utf8', offset + 46, offset + 46 + nameLength);
    if (entries.has(name)) {
      throw new Error(`Duplicate archive entry: ${name}.`);
    }
    if (localOffset + 30 > buffer.length || buffer.readUInt32LE(localOffset) !== LOCAL_SIGNATURE) {
      throw new Error(`Archive entry ${name} has no local header.`);
    }

    if ((flags | buffer.readUInt16LE(localOffset + 6)) & ENCRYPTED_ENTRY_FLAG) {
      throw new Error(`Encrypted archive entry: ${name}.`);
    }
    const localNameLength = buffer.readUInt16LE(localOffset + 26);
    const localExtraLength = buffer.readUInt16LE(localOffset + 28);
    if (buffer.toString('utf8', localOffset + 30, localOffset + 30 + localNameLength) !== name) {
      throw new Error(`Archive entry ${name} has a different name in its local header.`);
    }
    const dataStart = localOffset + 30 + localNameLength + localExtraLength;
    if (dataStart + compressedSize > buffer.length) {
      throw new Error(`Archive entry ${name} runs past the end of the archive.`);
    }
    const raw = buffer.subarray(dataStart, dataStart + compressedSize);

    if (method === STORED || method === DEFLATED) {
      const content = method === STORED ? Buffer.from(raw) : inflateRawSync(raw);
      if (content.length !== uncompressedSize || crc32(content) !== buffer.readUInt32LE(offset + 16)) {
        throw new Error(`Archive entry ${name} does not match its declared size and checksum.`);
      }
      entries.set(name, content);
      if (method === STORED) storedDataSpans.push({ start: dataStart, end: dataStart + compressedSize });
    } else {
      throw new Error(`Unsupported compression method ${method} for ${name}.`);
    }

    offset += 46 + nameLength + extraLength + commentLength;
  }
  if (entries.size !== entryCount) {
    throw new Error(`central directory advertises ${entryCount} entries but yielded ${entries.size}`);
  }

  return { entries, storedDataSpans };
}

function describesWholeDirectory(buffer: Buffer, offset: number, size: number, entryCount: number): boolean {
  let cursor = offset;
  for (let seen = 0; seen < entryCount; seen += 1) {
    if (cursor + 46 > buffer.length) return false;
    if (buffer.readUInt32LE(cursor) !== CENTRAL_SIGNATURE) return false;
    const nameLength = buffer.readUInt16LE(cursor + 28);
    const extraLength = buffer.readUInt16LE(cursor + 30);
    const commentLength = buffer.readUInt16LE(cursor + 32);
    cursor += 46 + nameLength + extraLength + commentLength;
  }
  return cursor - offset === size;
}

function findEndOfCentralDirectory(buffer: Buffer): number {
  const minimum = Math.max(0, buffer.length - 66 * 1024);
  for (let index = buffer.length - 22; index >= minimum; index -= 1) {
    if (buffer.readUInt32LE(index) !== EOCD_SIGNATURE) continue;

    const commentLength = buffer.readUInt16LE(index + 20);
    if (index + 22 + commentLength !== buffer.length) continue;

    const entryCount = buffer.readUInt16LE(index + 10);
    const directorySize = buffer.readUInt32LE(index + 12);
    const directoryOffset = buffer.readUInt32LE(index + 16);
    if (entryCount === 0) continue;
    if (directoryOffset + 4 > buffer.length) continue;
    if (buffer.readUInt32LE(directoryOffset) !== CENTRAL_SIGNATURE) continue;

    if (!describesWholeDirectory(buffer, directoryOffset, directorySize, entryCount)) continue;

    if (directoryOffset + directorySize !== index) continue;

    return index;
  }
  return -1;
}

export function writeZipEntries(entries: ReadonlyMap<string, Buffer>): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;

  for (const [name, content] of entries) {
    const nameBuffer = Buffer.from(name, 'utf8');
    const compressed = deflateRawSync(content, { level: 9 });
    const crc = crc32(content);

    const local = Buffer.alloc(30 + nameBuffer.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(DEFLATED, 8);
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(0x0021, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(content.length, 22);
    local.writeUInt16LE(nameBuffer.length, 26);
    local.writeUInt16LE(0, 28);
    nameBuffer.copy(local, 30);
    locals.push(local, compressed);

    const central = Buffer.alloc(46 + nameBuffer.length);
    central.writeUInt32LE(CENTRAL_SIGNATURE, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0, 8);
    central.writeUInt16LE(DEFLATED, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(0x0021, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(compressed.length, 20);
    central.writeUInt32LE(content.length, 24);
    central.writeUInt16LE(nameBuffer.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);
    nameBuffer.copy(central, 46);
    centrals.push(central);

    offset += local.length + compressed.length;
  }

  const centralBuffer = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(EOCD_SIGNATURE, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.size, 8);
  eocd.writeUInt16LE(entries.size, 10);
  eocd.writeUInt32LE(centralBuffer.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...locals, centralBuffer, eocd]);
}

const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let index = 0; index < 256; index += 1) {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) {
      value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    }
    table[index] = value;
  }
  return table;
})();

function crc32(buffer: Uint8Array): number {
  let crc = -1;
  for (let index = 0; index < buffer.length; index += 1) {
    crc = (crc >>> 8) ^ CRC_TABLE[(crc ^ buffer[index]) & 0xff];
  }
  return (crc ^ -1) >>> 0;
}

const SCHEMA_NAMESPACE_HOSTS = [
  'schemas.microsoft.com',
  'schemas.openxmlformats.org',
  'purl.org',
  'www.w3.org',
  'w3.org',
  'dublincore.org',
];

const RFC_2606_RESERVED_HOSTS = ['example.com', 'example.org', 'example.net'];

const STANDARDS_NAMESPACE_HOSTS = [...SCHEMA_NAMESPACE_HOSTS, ...RFC_2606_RESERVED_HOSTS];

const WORD_DEFAULT_CONTENT_TYPE_NAMES = new Set(['document', 'doc', 'item', '']);

export const CONTENT_TYPE_NAME_PATTERN =
  /(?:^|\s)(?:[A-Za-z_][\w.-]*:)?contentTypeName\s*=\s*(?:"([^"]*)"|'([^']*)')/gi;

const START_TAG_PATTERN = /<[A-Za-z_](?:[^>"']|"[^"]*"|'[^']*')*>/g;

export function contentTypeNames(xml: string): string[] {
  const values: string[] = [];
  START_TAG_PATTERN.lastIndex = 0;
  for (const tag of xml.matchAll(START_TAG_PATTERN)) {
    CONTENT_TYPE_NAME_PATTERN.lastIndex = 0;
    for (const match of tag[0].matchAll(CONTENT_TYPE_NAME_PATTERN)) {
      values.push(match[1] ?? match[2] ?? '');
    }
  }
  return values;
}

export const elementNameSource = (localName: string): string => `(?:[A-Za-z_][\\w.-]*:)?${localName}`;

export const elementEndSource = (localName: string): string => `</${elementNameSource(localName)}\\s*>`;

const START_TAG_ATTRIBUTES = String.raw`(?:"[^"]*"|'[^']*'|[^>"'])*`;

export function pairedElementPattern(localName: string, flags = 'gi'): RegExp {
  return new RegExp(
    `(<${elementNameSource(localName)}${START_TAG_ATTRIBUTES}>)([\\s\\S]*?)(${elementEndSource(localName)})`,
    flags,
  );
}

export function emptyElementPattern(localName: string, flags = 'gi'): RegExp {
  const open = `<${elementNameSource(localName)}${START_TAG_ATTRIBUTES}`;
  return new RegExp(`${open}/>|${open}>\\s*${elementEndSource(localName)}`, flags);
}

const RECEIVER_NAME_TAGS = ['Assembly', 'Class'];

const SHIPPED_WITH_SHAREPOINT = /^(?:Microsoft|System)\./;

export interface OrganizationReceiver {
  tag: string;
  value: string;
}

export function organizationReceivers(xml: string): OrganizationReceiver[] {
  const found: OrganizationReceiver[] = [];
  const receiverBlocks = [...xml.matchAll(pairedElementPattern('Receivers'))].map((match) => match[2]);
  if (receiverBlocks.length === 0) return found;
  const insideReceivers = receiverBlocks.join('\n');
  for (const tag of RECEIVER_NAME_TAGS) {
    for (const match of insideReceivers.matchAll(pairedElementPattern(tag))) {
      const value = match[2].trim();
      if (!value || SHIPPED_WITH_SHAREPOINT.test(value)) continue;
      found.push({ tag, value });
    }
  }
  return found;
}

export function isGenericContentTypeName(value: unknown): boolean {
  return WORD_DEFAULT_CONTENT_TYPE_NAMES.has(String(value).trim().toLowerCase());
}

const WORD_DEFAULT_TEMPLATE_NAMES = new Set(['', 'Normal', 'Normal.dotm', 'Normal.dotx']);

const VERSIONED_TEMPLATE_CODE = String.raw`\b[A-Z][A-Z0-9]{2,}(?:[-_][A-Z0-9]+){1,4}\s+(?:VERSION|VER|V)\s*[\d.]+[a-z]?\b`;

const DMS_REFERENCE_NUMBER = String.raw`\b(?:DMS|NRPORTBL|IMANAGE|EDOCS)[-_ ]?\d{4,}\b`;

const DOCUMENT_STAMP_PATTERN = new RegExp(`${VERSIONED_TEMPLATE_CODE}|${DMS_REFERENCE_NUMBER}`, 'g');

const SANITIZER_SYNTHETIC_STAMP = 'SUPERDOC-TEST VERSION 1.0a';

const TOOL_CUSTOM_PROPERTIES = new Set([
  'SuperdocVersion',
  'DocumentGuid',
  'Created',
  'Producer',
  'LastSaved',
  'AppVersion',
]);

const DOCUMENT_MANAGEMENT_PROPERTY_NAME =
  /^(_dlc_|ContentTypeId$|eDOCS|iManage|NRPortbl|ClientID$|MatterID$|db_contract|.*-Document-ID$)/i;

export function isReportableCustomProperty(name: string): boolean {
  return !TOOL_CUSTOM_PROPERTIES.has(name);
}

function customProperties(xml: string): { name: string; value: string }[] {
  const results: { name: string; value: string }[] = [];
  const pattern = new RegExp(
    `<${elementNameSource('property')}\\b[^>]*\\bname\\s*=\\s*(?:"([^"]*)"|'([^']*)')[^>]*>([\\s\\S]*?)${elementEndSource('property')}`,
    'gi',
  );
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(xml)) !== null) {
    const value = match[3].replace(/<[^>]*>/g, '').trim();
    results.push({ name: (match[1] ?? match[2] ?? '').trim(), value });
  }
  return results;
}

function addsCredentialsOrContent(url: URL): boolean {
  return Boolean(url.username || url.password || url.search || url.hash);
}

export function isStandardsNamespace(url: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (addsCredentialsOrContent(parsed)) return false;
  return STANDARDS_NAMESPACE_HOSTS.includes(parsed.hostname.toLowerCase());
}

function blankXmlCommentsKeepingOffsets(xml: string): string {
  return xml.replace(/<!--[\s\S]*?-->/g, (match) => ' '.repeat(match.length));
}

const localNameOf = (tag: string): string => (tag.includes(':') ? (tag.split(':').at(-1) ?? tag) : tag);

function everyTextValueOf(xml: string, tag: string): string[] {
  const localName = escapeRegex(localNameOf(tag));
  return [...blankXmlCommentsKeepingOffsets(xml).matchAll(pairedElementPattern(localName, 'gi'))]
    .map((match) => match[2].trim())
    .filter(Boolean);
}

function escapeRegex(value: string): string {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function startTagAttributeValues(xml: string, attribute: string): string[] {
  const values: string[] = [];
  const pattern = new RegExp(`${attribute}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'gi');
  START_TAG_PATTERN.lastIndex = 0;
  const tags = [...xml.matchAll(START_TAG_PATTERN)].map((tag) => tag[0]).join('\n');
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(tags)) !== null) {
    const value = (match[1] ?? match[2] ?? '').trim();
    if (value) values.push(value);
  }
  return values;
}

const OLE_COMPOUND_FILE_MAGIC = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
const OLE_HEADER_LENGTH = 512;
const OLE_HEADER_FAT_SECTOR_SLOTS = 109;
const OLE_END_OF_CHAIN = 0xfffffffe;
const OLE_FREE_SECTOR = 0xffffffff;
const OLE_DIRECTORY_ENTRY_LENGTH = 128;
const OLE_EMPTY_DIRECTORY_ENTRY = 0;
const ENCRYPTED_PACKAGE_MARKERS = new Set(['ENCRYPTIONINFO', 'ENCRYPTEDPACKAGE', '\u0006DATASPACES']);

export function isOleCompoundFile(buffer: Buffer): boolean {
  return (
    buffer.length >= OLE_COMPOUND_FILE_MAGIC.length &&
    buffer.subarray(0, OLE_COMPOUND_FILE_MAGIC.length).equals(OLE_COMPOUND_FILE_MAGIC)
  );
}

export function oleDirectoryNames(buffer: Buffer): string[] | null {
  if (!isOleCompoundFile(buffer) || buffer.length < OLE_HEADER_LENGTH) return null;
  const sectorShift = buffer.readUInt16LE(30);
  if (sectorShift !== 9 && sectorShift !== 12) return null;
  const sectorSize = 2 ** sectorShift;
  const sectorStart = (sector: number): number => (sector + 1) * sectorSize;
  const sectorIsWhole = (sector: number): boolean => sectorStart(sector) + sectorSize <= buffer.length;
  const fatSectorCount = buffer.readUInt32LE(44);

  const fatSectors: number[] = [];
  for (let slot = 0; slot < OLE_HEADER_FAT_SECTOR_SLOTS && fatSectors.length < fatSectorCount; slot += 1) {
    fatSectors.push(buffer.readUInt32LE(76 + slot * 4));
  }
  const difatSeen = new Set<number>();
  for (let difat = buffer.readUInt32LE(68); fatSectors.length < fatSectorCount;) {
    if (difat === OLE_END_OF_CHAIN || difatSeen.has(difat) || !sectorIsWhole(difat)) return null;
    difatSeen.add(difat);
    for (let slot = 0; slot < sectorSize / 4 - 1 && fatSectors.length < fatSectorCount; slot += 1) {
      fatSectors.push(buffer.readUInt32LE(sectorStart(difat) + slot * 4));
    }
    difat = buffer.readUInt32LE(sectorStart(difat) + sectorSize - 4);
  }
  if (fatSectors.some((sector) => sector === OLE_FREE_SECTOR || !sectorIsWhole(sector))) return null;

  const entriesPerFatSector = sectorSize / 4;
  const nextSector = (sector: number): number | null => {
    const fatSector = fatSectors[Math.floor(sector / entriesPerFatSector)];
    return fatSector === undefined
      ? null
      : buffer.readUInt32LE(sectorStart(fatSector) + (sector % entriesPerFatSector) * 4);
  };

  const names: string[] = [];
  const directorySeen = new Set<number>();
  for (let sector: number | null = buffer.readUInt32LE(48); sector !== OLE_END_OF_CHAIN; sector = nextSector(sector)) {
    if (sector === null || directorySeen.has(sector) || !sectorIsWhole(sector)) return null;
    directorySeen.add(sector);
    for (let entry = 0; entry < sectorSize / OLE_DIRECTORY_ENTRY_LENGTH; entry += 1) {
      const start = sectorStart(sector) + entry * OLE_DIRECTORY_ENTRY_LENGTH;
      if (buffer[start + 66] === OLE_EMPTY_DIRECTORY_ENTRY) continue;
      const nameLength = buffer.readUInt16LE(start + 64);
      if (nameLength < 2 || nameLength > 64 || nameLength % 2 !== 0) return null;
      names.push(buffer.toString('utf16le', start, start + nameLength - 2));
    }
  }
  return names;
}

export function isEncryptedDocx(buffer: Buffer): boolean {
  if (!isOleCompoundFile(buffer)) return false;
  const names = oleDirectoryNames(buffer);
  return names === null || names.some((name) => ENCRYPTED_PACKAGE_MARKERS.has(name.toUpperCase()));
}

const XML_NAMED_ENTITIES = new Map<string, string>([
  ['amp', '&'],
  ['lt', '<'],
  ['gt', '>'],
  ['quot', '"'],
  ['apos', "'"],
]);

export function decodeXmlEntities(text: string): string {
  if (/<!\[CDATA\[[\s\S]*?\]\]>/.test(text)) {
    return text.replace(
      /<!\[CDATA\[([\s\S]*?)\]\]>|([\s\S]+?)(?=<!\[CDATA\[[\s\S]*?\]\]>|$)/g,
      (whole: string, inside: string | undefined, outside: string | undefined) =>
        inside !== undefined ? inside : decodeEntitiesOnly(outside ?? ''),
    );
  }
  return decodeEntitiesOnly(text);
}

function decodeEntitiesOnly(text: string): string {
  if (!text.includes('&')) return text;
  return text.replace(
    /&(?:#(\d+)|#[xX]([0-9a-fA-F]+)|([A-Za-z][A-Za-z0-9]*));/g,
    (whole: string, decimal: string | undefined, hex: string | undefined, named: string) => {
      const digits = decimal ?? hex;
      if (digits !== undefined) {
        const value = Number.parseInt(digits, decimal !== undefined ? 10 : 16);
        return Number.isFinite(value) && value >= 0 && value <= 0x10ffff ? String.fromCodePoint(value) : whole;
      }
      return XML_NAMED_ENTITIES.get(named.toLowerCase()) ?? whole;
    },
  );
}

export function attributeValueOf(element: string, name: string): string {
  const match = new RegExp(`(?:^|\\s)(?:[A-Za-z_][\\w.-]*:)?${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i').exec(
    element,
  );
  return decodeXmlEntities(match?.[1] ?? match?.[2] ?? '');
}

export function encodeXmlText(text: string): string {
  return text.replace(/[&<>]/g, (character) => (character === '&' ? '&amp;' : character === '<' ? '&lt;' : '&gt;'));
}

export const TEXT_ELEMENTS = ['t', 'delText'];

export const VISIBLE_TEXT_PARTS =
  /^word\/(?:document\d*|header\d*|footer\d*|footnotes\d*|endnotes\d*|comments\d*|commentsExtended\d*|commentsIds\d*)\.xml$/i;

export function visibleTextReadings(xml: string): { joined: string; spaced: string } {
  const nodes = TEXT_ELEMENTS.flatMap((localName) => [...xml.matchAll(pairedElementPattern(localName))])
    .sort((left, right) => left.index - right.index)
    .map((match) => decodeXmlEntities(match[2]));
  return { joined: nodes.join(''), spaced: nodes.join(' ') };
}

export const SYNTHETIC_IDENTITIES = new Set([
  'SuperDoc',
  'SuperDoc Test User',
  'ST',
  'S::reviewer@example.com::00000000-0000-0000-0000-000000000000',
  'SuperDoc Legal Team',
  'Reviewer',
  'Author',
  'Editor',
  'Guide',
  'Alex Rivera',
  'Morgan Lee',
  'Default SuperDoc user',
  'python-docx',
  'docx',
  'Word',
  'Microsoft Word',
]);

const APPROVED_RELATIONSHIP_TARGETS = new Set([
  'https://superdoc.dev/',
  'https://docs.superdoc.dev/',
  'https://docs.superdoc.dev/solutions/esign/introduction',
  'https://www.harbourshare.com/',
  'http://www.betterbuildingspartnership.co.uk/working-groups/green-leases/green-lease-toolkit/',
]);

const ENCYCLOPEDIA_ARTICLE = /^https:\/\/en\.wikipedia\.org\/wiki\/[A-Za-z0-9_%(),.'-]+$/;

const APPROVED_RELATIONSHIP_PATTERNS = [ENCYCLOPEDIA_ARTICLE];

const RFC_2606_RESERVED_HOST_OR_SUBDOMAIN = /^(?:[^.]+\.)*example\.(?:com|org|net)$/i;

function isPrivateHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (host === 'localhost' || host === '::1' || host.endsWith('.local') || host.endsWith('.internal')) return true;
  if (!host.includes('.') && !host.includes(':')) return true;
  return (
    host.startsWith('127.') ||
    host.startsWith('10.') ||
    host.startsWith('192.168.') ||
    /^172\.(?:1[6-9]|2\d|3[01])\./.test(host) ||
    host.startsWith('169.254.') ||
    host === '0.0.0.0'
  );
}

function isReviewedTarget(target: string): boolean {
  return (
    APPROVED_RELATIONSHIP_TARGETS.has(target) || APPROVED_RELATIONSHIP_PATTERNS.some((pattern) => pattern.test(target))
  );
}

export function relationshipTargetProblem(target: unknown): string | null {
  const raw = String(target ?? '').trim();
  if (!raw) return null;
  if (isReviewedTarget(raw)) return null;

  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return 'unparseable external target';
  }
  if (url.username || url.password) return 'credentials in an external target';
  const scheme = url.protocol.replace(':', '').toLowerCase();
  if (scheme === 'mailto') return 'email target';
  if (scheme === 'file') return 'file target';
  if (scheme !== 'http' && scheme !== 'https') return `${scheme} target`;
  if (isPrivateHost(url.hostname)) return 'private or local network target';
  if (url.search || url.hash) return 'external target carrying query or fragment';
  if (RFC_2606_RESERVED_HOST_OR_SUBDOMAIN.test(url.hostname)) return null;
  return 'unreviewed external target';
}

const CORE_PROPERTIES_PART = 'docProps/core.xml';
const APP_PROPERTIES_PART = 'docProps/app.xml';
const CUSTOM_PROPERTIES_PART = 'docProps/custom.xml';
const ANY_WORD_XML_PART = /^word\/.*\.xml$/i;
const XML_PART = /\.(?:xml|rels)$/i;
const MARKUP_TAG = /<\/?[^\s>/!?](?:[^>"']|"[^"]*"|'[^']*')*>/g;
const QUOTED_VALUE = /"[^"]*"|'[^']*'/g;
const NON_ASCII = /[^\x00-\x7f]/;

function usesNonAsciiXmlName(xml: string): boolean {
  return [...blankXmlCommentsKeepingOffsets(xml).matchAll(MARKUP_TAG)].some((tag) =>
    NON_ASCII.test(tag[0].replace(QUOTED_VALUE, '""')),
  );
}

const MARKUP_DECLARATION = /<!(?!--|\[CDATA\[)/;
const ANY_RELATIONSHIP_START = /<(?:[A-Za-z_][\w.-]*:)?Relationship[\s/>]/g;

function xmlPartProblem(name: string, raw: Buffer): string | null {
  const xml = decodeXmlPart(raw);
  if (xml.includes('\u0000')) return 'is not in an encoding this reader understands';
  if (MARKUP_DECLARATION.test(blankXmlCommentsKeepingOffsets(xml))) return 'declares a DOCTYPE or entity';
  if (usesNonAsciiXmlName(xml)) return 'uses an XML name outside ASCII';
  if (RELATIONSHIPS_PART.test(name)) {
    const starts = blankXmlCommentsKeepingOffsets(xml).match(ANY_RELATIONSHIP_START)?.length ?? 0;
    const empty = [...blankXmlCommentsKeepingOffsets(xml).matchAll(emptyElementPattern('Relationship'))].filter(
      (element) => !/>\s*<\//.test(element[0]),
    ).length;
    if (starts !== empty) return 'has a relationship this reader cannot parse';
  }
  if (
    !/^word\//i.test(name) &&
    REVIEWER_IDENTITY_ATTRIBUTES.some(({ attribute }) =>
      new RegExp(`\\s${attribute}\\s*=`).test(blankXmlCommentsKeepingOffsets(xml)),
    )
  ) {
    return 'carries reviewer identities outside word/';
  }
  return null;
}
const PACKAGE_RELATIONSHIPS_PART = '_rels/.rels';
const PROPERTY_PART_FOR_TYPE = new Map<string, string>([
  ['core-properties', CORE_PROPERTIES_PART],
  ['extended-properties', APP_PROPERTIES_PART],
  ['custom-properties', CUSTOM_PROPERTIES_PART],
]);
const CUSTOM_XML_STORE_PART = /^customXml\/item(?:Props)?\d*\.xml$/i;
export const RELATIONSHIPS_PART = /(?:^|\/)_rels\/[^/]*\.rels$/i;

const CORE_IDENTITY_TAGS = [
  'dc:creator',
  'cp:lastModifiedBy',
  'dc:title',
  'dc:subject',
  'cp:keywords',
  'dc:description',
];
const APP_IDENTITY_TAGS = ['Company', 'Manager'];

const REVIEWER_IDENTITY_ATTRIBUTES = [
  { kind: 'w:author', attribute: '[A-Za-z0-9_.-]+:author' },
  { kind: 'w:initials', attribute: '[A-Za-z0-9_.-]+:initials' },
  { kind: 'w15:userId', attribute: '[A-Za-z0-9_.-]+:userId' },
];

const HTTP_URL_ANY_SCHEME_CASE = /https?:\/\/[^\s"'<>]+/gi;
const EXTERNAL_TARGET_MODE = /^External$/i;

export interface DocxIdentity {
  kind: string;
  value: string;
}

export interface DocxInspection {
  identities: DocxIdentity[];
  taxonomy: string[];
  bodyStamps: string[];
  relationships: string[];
  encrypted: boolean;
}

export interface DocxPrivacyFinding {
  kind: string;
  detail: string;
}

function addIdentity(identities: DocxIdentity[], kind: string, value: string): void {
  if (value && String(value).trim()) identities.push({ kind, value: String(value).trim() });
}

function addPropertyIdentities(
  identities: DocxIdentity[],
  { core, app, custom }: { core: string; app: string; custom: string },
): void {
  for (const tag of CORE_IDENTITY_TAGS) {
    for (const value of everyTextValueOf(core, tag)) addIdentity(identities, tag, value);
  }
  for (const tag of APP_IDENTITY_TAGS) {
    for (const value of everyTextValueOf(app, tag)) addIdentity(identities, tag, value);
  }
  for (const hyperlinkBase of everyTextValueOf(app, 'HyperlinkBase')) {
    const problem = relationshipTargetProblem(hyperlinkBase);
    if (problem) addIdentity(identities, 'HyperlinkBase', `${problem} ${hyperlinkBase}`);
  }
  for (const template of everyTextValueOf(app, 'Template')) {
    if (!WORD_DEFAULT_TEMPLATE_NAMES.has(template.trim())) addIdentity(identities, 'Template', template.trim());
  }
  if (!custom.trim()) return;
  for (const { name, value } of customProperties(custom)) {
    if (!isReportableCustomProperty(name)) continue;
    const kind = DOCUMENT_MANAGEMENT_PROPERTY_NAME.test(name) ? 'dms-property' : 'custom-property';
    addIdentity(identities, kind, value ? `${name}=${value}` : name);
  }
}

function addReviewerIdentities(identities: DocxIdentity[], entries: ReadonlyMap<string, Buffer>): void {
  for (const [name, content] of entries) {
    if (!ANY_WORD_XML_PART.test(name)) continue;
    const xml = decodeXmlPart(content);
    for (const { kind, attribute } of REVIEWER_IDENTITY_ATTRIBUTES) {
      for (const value of startTagAttributeValues(xml, attribute)) addIdentity(identities, kind, value);
    }
  }
}

function customXmlTaxonomy(entries: ReadonlyMap<string, Buffer>): string[] {
  const taxonomy: string[] = [];
  for (const [name, content] of entries) {
    if (!CUSTOM_XML_STORE_PART.test(name)) continue;
    const xml = decodeXmlPart(content);
    for (const contentTypeValue of contentTypeNames(xml)) {
      if (!isGenericContentTypeName(contentTypeValue)) {
        taxonomy.push(`${name}: contentTypeName="${contentTypeValue}"`);
      }
    }
    for (const { tag, value } of organizationReceivers(xml)) {
      taxonomy.push(`${name}: <${tag}>${value.split(',')[0]}`);
    }
    for (const url of new Set(decodeXmlEntities(xml).match(HTTP_URL_ANY_SCHEME_CASE) ?? [])) {
      if (isStandardsNamespace(url)) continue;
      taxonomy.push(`${name}: external URL ${url}`);
    }
  }
  return taxonomy;
}

const isSanitizerStampOrItsPrefix = (stamp: string): boolean => SANITIZER_SYNTHETIC_STAMP.startsWith(stamp);

function visibleDocumentStamps(entries: ReadonlyMap<string, Buffer>): string[] {
  const bodyStamps: string[] = [];
  for (const [name, content] of entries) {
    if (!VISIBLE_TEXT_PARTS.test(name)) continue;
    const { joined, spaced } = visibleTextReadings(decodeXmlPart(content));
    const seenStamps = new Set<string>();
    for (const text of [spaced, joined]) {
      for (const match of text.matchAll(DOCUMENT_STAMP_PATTERN)) {
        const stamp = match[0].trim();
        if (seenStamps.has(stamp)) continue;
        if (isSanitizerStampOrItsPrefix(stamp)) continue;
        seenStamps.add(stamp);
        bodyStamps.push(`${name}: ${stamp}`);
      }
    }
  }
  return bodyStamps;
}

function unpublishableRelationships(entries: ReadonlyMap<string, Buffer>): string[] {
  const relationships: string[] = [];
  for (const [name, content] of entries) {
    if (!RELATIONSHIPS_PART.test(name)) continue;
    for (const element of decodeXmlPart(content).matchAll(emptyElementPattern('Relationship'))) {
      if (!EXTERNAL_TARGET_MODE.test(attributeValueOf(element[0], 'TargetMode'))) continue;
      const value = attributeValueOf(element[0], 'Target');
      const problem = relationshipTargetProblem(value);
      if (problem) relationships.push(`${name}: ${problem} ${value}`);
    }
  }
  return relationships;
}

export function inspectDocx(buffer: Buffer): DocxInspection {
  if (isEncryptedDocx(buffer)) {
    return { identities: [], taxonomy: [], bodyStamps: [], relationships: [], encrypted: true };
  }
  const entries = readZipEntries(buffer);
  const read = (name: string): string => {
    const content = entries.get(name);
    return content === undefined ? '' : decodeXmlPart(content);
  };
  for (const [name, content] of entries) {
    const problem = XML_PART.test(name) ? xmlPartProblem(name, content) : null;
    if (problem) throw new Error(`Part ${name} ${problem}.`);
  }
  for (const element of read(PACKAGE_RELATIONSHIPS_PART).matchAll(emptyElementPattern('Relationship'))) {
    const expected = PROPERTY_PART_FOR_TYPE.get(attributeValueOf(element[0], 'Type').split('/').at(-1) ?? '');
    if (expected && attributeValueOf(element[0], 'Target').replace(/^\//, '') !== expected) {
      throw new Error(`Package properties are stored outside ${expected}.`);
    }
  }

  const identities: DocxIdentity[] = [];
  addPropertyIdentities(identities, {
    core: read(CORE_PROPERTIES_PART),
    app: read(APP_PROPERTIES_PART),
    custom: read(CUSTOM_PROPERTIES_PART),
  });
  addReviewerIdentities(identities, entries);

  return {
    identities,
    taxonomy: customXmlTaxonomy(entries),
    bodyStamps: visibleDocumentStamps(entries),
    relationships: unpublishableRelationships(entries),
    encrypted: false,
  };
}

const REVIEWED_EXCEPTIONS = new Map<string, string>([]);

const isWordOwnerFile = (relativePath: string): boolean => (relativePath.split('/').at(-1) ?? '').startsWith('~$');

function isApprovedIdentity(value: unknown): boolean {
  const trimmed = String(value ?? '').trim();
  return !trimmed || SYNTHETIC_IDENTITIES.has(trimmed);
}

export function docxPrivacyFindings(relativePath: string, bytes: Buffer): DocxPrivacyFinding[] {
  if (isWordOwnerFile(relativePath)) {
    return [
      {
        kind: 'word-lock-file',
        detail: 'Word owner file (~$*.docx) carries the editor name and must not be committed.',
      },
    ];
  }

  const digest = createHash('sha256').update(bytes).digest('hex');
  if (REVIEWED_EXCEPTIONS.has(digest)) return [];

  let report: DocxInspection;
  try {
    report = inspectDocx(bytes);
  } catch (error) {
    return [{ kind: 'unreadable', detail: error instanceof Error ? error.message : String(error) }];
  }

  const findings: DocxPrivacyFinding[] = [];
  for (const { kind, value } of report.identities) {
    if (!isApprovedIdentity(value)) findings.push({ kind, detail: value });
  }
  for (const detail of report.taxonomy) findings.push({ kind: 'customXml-taxonomy', detail });
  for (const detail of report.bodyStamps) findings.push({ kind: 'document-stamp', detail });
  for (const detail of report.relationships) findings.push({ kind: 'external-relationship', detail });
  if (report.encrypted) {
    findings.push({
      kind: 'encrypted',
      detail: 'contents cannot be inspected; decrypt and review, or record a REVIEWED_EXCEPTIONS entry',
    });
  }
  return findings;
}
