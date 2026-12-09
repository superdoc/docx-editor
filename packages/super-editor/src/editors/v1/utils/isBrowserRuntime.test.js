import { describe, it, expect } from 'vitest';
import { isBrowserRuntime } from './isBrowserRuntime.js';

const browserPage = () => ({ window: {}, document: {} });

describe('isBrowserRuntime', () => {
  it('is true for a page with a window and document and no server runtime', () => {
    expect(isBrowserRuntime(browserPage())).toBe(true);
  });

  it('ignores a page-level process shim without a Node version', () => {
    expect(isBrowserRuntime({ ...browserPage(), process: { env: {}, versions: {} } })).toBe(true);
  });

  it('is false in Node even when a DOM shim defines window and document', () => {
    expect(isBrowserRuntime({ ...browserPage(), process: { versions: { node: '22.21.1' } } })).toBe(false);
  });

  it('is true in an Electron renderer with Node integration', () => {
    expect(isBrowserRuntime({ ...browserPage(), process: { type: 'renderer', versions: { node: '22.21.1' } } })).toBe(
      true,
    );
  });

  it('is false in Deno', () => {
    expect(isBrowserRuntime({ ...browserPage(), Deno: {} })).toBe(false);
  });

  it('is false without a window or document, such as in a worker', () => {
    expect(isBrowserRuntime({ document: {} })).toBe(false);
    expect(isBrowserRuntime({ window: {} })).toBe(false);
  });

  it('is false for the test runner itself, which runs in Node', () => {
    expect(isBrowserRuntime()).toBe(false);
  });
});
