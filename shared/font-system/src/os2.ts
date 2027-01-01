import type { FaceKey } from './resolver';

export interface EmbeddingPolicy {
  fsType: number;
  face: FaceKey;
  embeddable: boolean;
}

const FS_TYPE_RESTRICTED = 0x0002;
const FS_SELECTION_ITALIC = 0x0001;
const BOLD_WEIGHT_THRESHOLD = 600;

const SFNT_TABLE_DIR_OFFSET = 12;
const SFNT_TABLE_RECORD_SIZE = 16;
const OS2_USWEIGHTCLASS = 4;
const OS2_FSTYPE = 8;
const OS2_FSSELECTION = 62;
const OS2_MIN_LENGTH = OS2_FSSELECTION + 2;

export function parseEmbeddingPolicy(bytes: ArrayBuffer | ArrayBufferView): EmbeddingPolicy | null {
  const view =
    bytes instanceof ArrayBuffer ? new DataView(bytes) : new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.byteLength < SFNT_TABLE_DIR_OFFSET) return null;

  const numTables = view.getUint16(4);
  let os2Offset = -1;
  for (let i = 0; i < numTables; i += 1) {
    const record = SFNT_TABLE_DIR_OFFSET + i * SFNT_TABLE_RECORD_SIZE;
    if (record + SFNT_TABLE_RECORD_SIZE > view.byteLength) return null;
    const tag = String.fromCharCode(
      view.getUint8(record),
      view.getUint8(record + 1),
      view.getUint8(record + 2),
      view.getUint8(record + 3),
    );
    if (tag === 'OS/2') {
      os2Offset = view.getUint32(record + 8);
      break;
    }
  }
  if (os2Offset < 0 || os2Offset + OS2_MIN_LENGTH > view.byteLength) return null;

  const usWeightClass = view.getUint16(os2Offset + OS2_USWEIGHTCLASS);
  const fsType = view.getUint16(os2Offset + OS2_FSTYPE);
  const fsSelection = view.getUint16(os2Offset + OS2_FSSELECTION);

  const weight: '400' | '700' = usWeightClass >= BOLD_WEIGHT_THRESHOLD ? '700' : '400';
  const style: 'normal' | 'italic' = (fsSelection & FS_SELECTION_ITALIC) !== 0 ? 'italic' : 'normal';
  return {
    fsType,
    face: { weight, style },
    embeddable: (fsType & FS_TYPE_RESTRICTED) === 0,
  };
}
