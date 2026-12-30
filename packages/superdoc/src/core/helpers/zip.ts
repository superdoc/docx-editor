import { Zip, ZipDeflate } from 'fflate';
import { readFileAsArrayBuffer } from '../pdf/helpers/read-file.js';

const CHUNK_BYTES = 64 * 1024;
const BROWSER_YIELD_INTERVAL_MS = 8;

const yieldToBrowser = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

export async function createZip(blobs: Blob[], fileNames: string[]): Promise<Blob> {
  const files = new Map<string, Blob>();
  blobs.forEach((blob, index) => files.set(fileNames[index], blob));
  const contents = await Promise.all(
    Array.from(files, async ([name, blob]) => [name, new Uint8Array(await readFileAsArrayBuffer(blob))] as const),
  );

  const output: Uint8Array<ArrayBuffer>[] = [];
  let failure: Error | null = null;
  const zip = new Zip((error, chunk) => {
    if (error) failure ??= error;
    else output.push(chunk.slice());
  });

  let lastYieldAt = performance.now();
  for (const [name, content] of contents) {
    const entry = new ZipDeflate(name, { level: 6 });
    zip.add(entry);
    let offset = 0;
    do {
      const end = Math.min(offset + CHUNK_BYTES, content.length);
      entry.push(content.subarray(offset, end), end === content.length);
      offset = end;
      if (failure) throw failure;
      if (performance.now() - lastYieldAt >= BROWSER_YIELD_INTERVAL_MS) {
        await yieldToBrowser();
        lastYieldAt = performance.now();
      }
    } while (offset < content.length);
  }
  zip.end();
  if (failure) throw failure;

  return new Blob(output, { type: 'application/zip' });
}
