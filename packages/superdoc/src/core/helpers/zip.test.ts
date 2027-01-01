/** @vitest-environment jsdom */

import { unzipSync, type UnzipFileInfo } from 'fflate';
import JSZip from 'jszip';
import { describe, expect, it } from 'vite-plus/test';
import { readFileAsArrayBuffer } from '../pdf/helpers/read-file.js';
import { createZip } from './zip.js';

const encoder = new TextEncoder();
const docx = Uint8Array.from({ length: 4096 }, (_, index) => index % 7);
const audit = 'audit line\n'.repeat(200);
const notes = '{"reviewed":true}';

const exported = [
  { name: 'report.docx', blob: new Blob([docx]) },
  { name: 'audit.txt', blob: new Blob([audit], { type: 'text/plain' }) },
  { name: 'notes/résumé.json', blob: new Blob([notes], { type: 'application/json' }) },
];
const expectedContents = {
  'report.docx': Array.from(docx),
  'audit.txt': Array.from(encoder.encode(audit)),
  'notes/résumé.json': Array.from(encoder.encode(notes)),
};

const byteArrays = (files: Iterable<readonly [string, Uint8Array]>) =>
  Object.fromEntries(Array.from(files, ([name, content]) => [name, Array.from(content)]));

async function zipBytes(files = exported): Promise<Uint8Array> {
  const zip = await createZip(
    files.map(({ blob }) => blob),
    files.map(({ name }) => name),
  );
  return new Uint8Array(await readFileAsArrayBuffer(zip));
}

describe('createZip', () => {
  it('returns a ZIP blob', async () => {
    const zip = await createZip([new Blob(['a'])], ['a.txt']);
    expect(zip.type).toBe('application/zip');
  });

  it('writes every file under its name, in order, compressed with DEFLATE', async () => {
    const archive = await zipBytes();
    const entries: Pick<UnzipFileInfo, 'name' | 'compression'>[] = [];
    const contents = unzipSync(archive, {
      filter: ({ name, compression }) => {
        entries.push({ name, compression });
        return true;
      },
    });

    expect(entries).toEqual(exported.map(({ name }) => ({ name, compression: 8 })));
    expect(byteArrays(Object.entries(contents))).toEqual(expectedContents);
    expect(archive.byteLength).toBeLessThan(docx.byteLength + audit.length);
  });

  it('opens in JSZip with the same files', async () => {
    const zip = await JSZip.loadAsync(await zipBytes());
    const files = Object.values(zip.files).filter((file) => !file.dir);
    const contents = await Promise.all(files.map(async (file) => [file.name, await file.async('uint8array')] as const));

    expect(byteArrays(contents)).toEqual(expectedContents);
  });

  it('keeps the last file when two files share a name', async () => {
    const archive = await zipBytes([
      { name: 'report.docx', blob: new Blob(['first']) },
      { name: 'report.docx', blob: new Blob(['second']) },
    ]);

    expect(byteArrays(Object.entries(unzipSync(archive)))).toEqual({
      'report.docx': Array.from(encoder.encode('second')),
    });
  });

  it('writes a file named __proto__', async () => {
    const names: string[] = [];
    unzipSync(await zipBytes([{ name: '__proto__', blob: new Blob(['x']) }]), {
      filter: ({ name }) => {
        names.push(name);
        return false;
      },
    });

    expect(names).toEqual(['__proto__']);
  });

  it('writes an empty file', async () => {
    const archive = await zipBytes([{ name: 'empty.txt', blob: new Blob([]) }]);

    expect(byteArrays(Object.entries(unzipSync(archive)))).toEqual({ 'empty.txt': [] });
  });
});
