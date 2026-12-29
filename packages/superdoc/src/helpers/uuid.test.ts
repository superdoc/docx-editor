import { afterEach, expect, it, vi } from 'vite-plus/test';
import { uuidv4 } from './uuid.js';

afterEach(() => vi.unstubAllGlobals());

it('uses the platform UUID when available', () => {
  const id = 'a4479fbe-de38-4f44-83c7-d89c027f3182';
  vi.stubGlobal('crypto', { randomUUID: () => id });
  expect(uuidv4()).toBe(id);
});

it('preserves the random bits and sets the version and variant without randomUUID', () => {
  let fill = 0;
  vi.stubGlobal('crypto', { getRandomValues: (bytes: Uint8Array) => bytes.fill(fill) });
  expect(uuidv4()).toBe('00000000-0000-4000-8000-000000000000');
  fill = 0xff;
  expect(uuidv4()).toBe('ffffffff-ffff-4fff-bfff-ffffffffffff');
});
