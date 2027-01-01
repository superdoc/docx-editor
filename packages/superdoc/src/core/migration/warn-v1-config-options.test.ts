import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { warnAboutV1ConfigOptions } from './warn-v1-config-options.js';

afterEach(() => {
  vi.restoreAllMocks();
});

function warnings(configs: object[]): unknown[][] {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const warned = new Set<string>();
  for (const config of configs) warnAboutV1ConfigOptions(config, { warned });
  return warn.mock.calls;
}

describe('warnAboutV1ConfigOptions', () => {
  it('warns once per v1 option with its replacement and docs link', () => {
    const calls = warnings([{ editorExtensions: [{}] }, { editorExtensions: [{}, {}] }]);

    expect(calls).toHaveLength(1);
    expect(calls[0]?.[0]).toMatch(/^\[SuperDoc\] "editorExtensions" is a SuperDoc v1 option/u);
    expect(calls[0]?.[0]).toContain('The v2 replacement is "extensions"');
    expect(calls[0]?.[0]).toContain('See https://docs.superdoc.dev/editor/custom-ui/review-highlights');
  });

  it('reads nested v1 options', () => {
    const calls = warnings([{ modules: { collaboration: { url: 'wss://example.test' } } }]);

    expect(calls).toHaveLength(1);
    expect(calls[0]?.[0]).toContain('"modules.collaboration" is a SuperDoc v1 option');
    expect(calls[0]?.[0]).toContain('The v2 replacement is "document.collaboration"');
  });

  it('does not warn for v2 options, including v2 collaboration and wrapper callbacks', () => {
    const calls = warnings([
      {
        extensions: [{}],
        modules: { comments: {} },
        document: { id: 'doc', collaboration: { serverUrl: 'wss://example.test' } },
        onTransaction: () => {},
      },
    ]);

    expect(calls).toEqual([]);
  });

  it('does not warn for v1 options that are present but empty', () => {
    expect(warnings([{ editorExtensions: [], modules: { collaboration: false } }, { modules: null }])).toEqual([]);
  });

  it('never throws on unusual configuration shapes', () => {
    expect(() => warnings([{ modules: 'collaboration' }, { modules: [{ collaboration: true }] }])).not.toThrow();
  });
});
