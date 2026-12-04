import { readFile } from 'node:fs/promises';
import { describe, it, expect } from 'vite-plus/test';

const source = new URL('./extract.types.ts', import.meta.url);

describe('shared extract types stay surface-neutral', () => {
  it("does not prescribe one surface's tracked-change replacement spelling", async () => {
    const text = await readFile(source, 'utf8');
    const prescribes = /set\s+`?trackChanges\.(replacementMode|replacements)/u.test(text);
    expect(prescribes).toBe(false);

    if (/replacementMode/u.test(text)) {
      expect(text).toMatch(/trackChanges\.replacements/u);
    }
  });
});
