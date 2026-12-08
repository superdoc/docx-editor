import { describe, expect, it } from 'vite-plus/test';
import { normalizeInteractionConfig } from './normalize-interaction-config.js';
import { normalizeSurfacesConfig } from './normalize-surfaces-config.js';

describe('normalizeInteractionConfig', () => {
  it('permits mutations and shows resolve by default', () => {
    expect(normalizeInteractionConfig({})).toEqual({
      comments: { level: 'resolve', readOnly: false, allowResolve: true },
      trackedChanges: { allowDecisions: true },
      contentControls: { atomicLockedBlocks: false },
      touch: { gestures: false },
      writingAssistance: { enabled: false, autocorrect: false, autocapitalize: 'off', spellcheck: false },
    });
  });

  it.each([
    [undefined, false],
    [{}, false],
    [{ gestures: false }, false],
    [{ gestures: true }, true],
    [{ gestures: 'true' }, false],
    [{ gestures: 1 }, false],
  ])('enables touch gestures only for an explicit true (%o)', (touch, gestures) => {
    expect(normalizeInteractionConfig({ interaction: { touch } as never }).touch).toEqual({ gestures });
  });

  it('keeps touch gestures off when only other interaction policy is configured', () => {
    expect(normalizeInteractionConfig({ interaction: { comments: { level: 'read' } } }).touch).toEqual({
      gestures: false,
    });
  });

  it.each([
    ['read', true, false],
    ['write', false, false],
    ['resolve', false, true],
  ])('resolves the %s comment level', (level, readOnly, allowResolve) => {
    expect(normalizeInteractionConfig({ interaction: { comments: { level } } }).comments).toEqual({
      level,
      readOnly,
      allowResolve,
    });
  });

  it('resolves tracked-change decisions independently from comment capability', () => {
    const policy = normalizeInteractionConfig({
      interaction: { comments: { level: 'read' }, trackedChanges: { allowDecisions: true } },
    });

    expect(policy.comments).toEqual({ level: 'read', readOnly: true, allowResolve: false });
    expect(policy.trackedChanges).toEqual({ allowDecisions: true });
  });

  it('still reads the deprecated fields on modules.comments', () => {
    const policy = normalizeInteractionConfig({
      modules: { comments: { readOnly: true, allowResolve: false } },
    });

    expect(policy).toEqual({
      comments: { level: 'read', readOnly: true, allowResolve: false },
      trackedChanges: { allowDecisions: false },
      contentControls: { atomicLockedBlocks: false },
      touch: { gestures: false },
      writingAssistance: { enabled: false, autocorrect: false, autocapitalize: 'off', spellcheck: false },
    });
  });

  it('keeps the deprecated interaction booleans backward compatible', () => {
    const policy = normalizeInteractionConfig({
      interaction: { comments: { readOnly: true, allowResolve: true } },
    });

    expect(policy).toEqual({
      comments: { level: 'read', readOnly: true, allowResolve: true },
      trackedChanges: { allowDecisions: false },
      contentControls: { atomicLockedBlocks: false },
      touch: { gestures: false },
      writingAssistance: { enabled: false, autocorrect: false, autocapitalize: 'off', spellcheck: false },
    });
  });

  it('prefers canonical fields on their own interaction axis', () => {
    const policy = normalizeInteractionConfig({
      interaction: {
        comments: { level: 'write', readOnly: true },
        trackedChanges: { allowDecisions: true },
      },
      modules: { comments: { readOnly: true, allowResolve: true } },
    });

    expect(policy).toEqual({
      comments: { level: 'write', readOnly: false, allowResolve: false },
      trackedChanges: { allowDecisions: true },
      contentControls: { atomicLockedBlocks: false },
      touch: { gestures: false },
      writingAssistance: { enabled: false, autocorrect: false, autocapitalize: 'off', spellcheck: false },
    });
  });

  it('ignores an invalid level and falls back to the supported configuration', () => {
    const policy = normalizeInteractionConfig({
      interaction: { comments: { level: 'comment', allowResolve: false } },
    });

    expect(policy.comments).toEqual({ level: 'write', readOnly: false, allowResolve: false });
  });

  it('survives modules.comments: false without reading it as permissive', () => {
    expect(normalizeInteractionConfig({ modules: { comments: false } })).toEqual({
      comments: { level: 'resolve', readOnly: false, allowResolve: true },
      trackedChanges: { allowDecisions: true },
      contentControls: { atomicLockedBlocks: false },
      touch: { gestures: false },
      writingAssistance: { enabled: false, autocorrect: false, autocapitalize: 'off', spellcheck: false },
    });

    const policy = normalizeInteractionConfig({
      ui: false,
      modules: { comments: false },
      interaction: { comments: { readOnly: true } },
    });

    expect(policy.comments.readOnly).toBe(true);
    expect(policy.trackedChanges.allowDecisions).toBe(false);
  });

  it('keeps policy independent of whether SuperDoc renders comments', () => {
    const policy = normalizeInteractionConfig({ ui: false, interaction: { comments: { readOnly: true } } });

    expect(policy.comments.readOnly).toBe(true);
  });
});

describe('normalizeInteractionConfig writing assistance', () => {
  const off = { enabled: false, autocorrect: false, autocapitalize: 'off', spellcheck: false };

  it('is disabled when omitted or empty', () => {
    expect(normalizeInteractionConfig({}).writingAssistance).toEqual(off);
    expect(normalizeInteractionConfig({ interaction: { writingAssistance: {} } }).writingAssistance).toEqual(off);
  });

  it('stays disabled when every field is explicitly off', () => {
    const config = { autocorrect: false, autocapitalize: 'off', spellcheck: false } as const;
    expect(normalizeInteractionConfig({ interaction: { writingAssistance: config } }).writingAssistance).toEqual(off);
  });

  it.each([
    [{ autocorrect: true }, { enabled: true, autocorrect: true, autocapitalize: 'off', spellcheck: false }],
    [{ spellcheck: true }, { enabled: true, autocorrect: false, autocapitalize: 'off', spellcheck: true }],
    [
      { autocapitalize: 'sentences' },
      { enabled: true, autocorrect: false, autocapitalize: 'sentences', spellcheck: false },
    ],
    [{ autocapitalize: 'words' }, { enabled: true, autocorrect: false, autocapitalize: 'words', spellcheck: false }],
    [
      { autocapitalize: 'characters' },
      { enabled: true, autocorrect: false, autocapitalize: 'characters', spellcheck: false },
    ],
  ] as const)('enables on %j', (writingAssistance, expected) => {
    expect(normalizeInteractionConfig({ interaction: { writingAssistance } }).writingAssistance).toEqual(expected);
  });

  it('ignores truthy non-boolean and invalid values', () => {
    const invalid = { autocorrect: 'yes', autocapitalize: 'always', spellcheck: 1 };
    expect(
      normalizeInteractionConfig({ interaction: { writingAssistance: invalid as never } }).writingAssistance,
    ).toEqual(off);
    expect(normalizeInteractionConfig({ interaction: { writingAssistance: 'on' as never } }).writingAssistance).toEqual(
      off,
    );
  });
});

describe('normalizeSurfacesConfig', () => {
  it('defaults to no resolver and empty presets', () => {
    expect(normalizeSurfacesConfig({})).toEqual({ resolver: null, dialog: {}, floating: {} });
  });

  it('reads the canonical top-level block', () => {
    const resolver = () => null;
    const surfaces = normalizeSurfacesConfig({ surfaces: { resolver, dialog: { maxWidth: 480 } } });

    expect(surfaces.resolver).toBe(resolver);
    expect(surfaces.dialog).toEqual({ maxWidth: 480 });
  });

  it('still reads the legacy modules.surfaces block', () => {
    const resolver = () => null;
    const surfaces = normalizeSurfacesConfig({ modules: { surfaces: { resolver } } });

    expect(surfaces.resolver).toBe(resolver);
  });

  it('merges presets per key across both spellings', () => {
    const surfaces = normalizeSurfacesConfig({
      surfaces: { dialog: { maxWidth: 480 } },
      modules: { surfaces: { dialog: { closeOnEscape: false } } },
    });

    expect(surfaces.dialog).toEqual({ closeOnEscape: false, maxWidth: 480 });
  });

  it('ignores a non-function resolver rather than forwarding it', () => {
    expect(normalizeSurfacesConfig({ surfaces: { resolver: 'nope' } }).resolver).toBeNull();
  });

  it('lets an explicit null resolver clear the legacy one', () => {
    const legacy = () => ({ type: 'none' });
    const surfaces = normalizeSurfacesConfig({
      surfaces: { resolver: null },
      modules: { surfaces: { resolver: legacy } },
    });

    expect(surfaces.resolver).toBeNull();
  });

  it('treats an undefined nested preset as unset rather than an override', () => {
    const undefinedOption = undefined;
    const surfaces = normalizeSurfacesConfig({
      surfaces: { dialog: { closeOnEscape: undefinedOption, maxWidth: 480 } },
      modules: { surfaces: { dialog: { closeOnEscape: false } } },
    });

    expect(surfaces.dialog).toEqual({ closeOnEscape: false, maxWidth: 480 });
  });

  it('treats an undefined resolver as unset rather than a clear', () => {
    const legacy = () => ({ type: 'none' });
    const surfaces = normalizeSurfacesConfig({
      surfaces: { resolver: undefined },
      modules: { surfaces: { resolver: legacy } },
    });

    expect(surfaces.resolver).toBe(legacy);
  });

  it('stays live under ui: false', () => {
    const resolver = () => null;
    const surfaces = normalizeSurfacesConfig({ ui: false, surfaces: { resolver, floating: { placement: 'top' } } });

    expect(surfaces.resolver).toBe(resolver);
    expect(surfaces.floating).toEqual({ placement: 'top' });
  });

  it('does not carry built-in surface intents', () => {
    const surfaces = normalizeSurfacesConfig({ modules: { surfaces: { findReplace: true } } });

    expect(surfaces).toEqual({ resolver: null, dialog: {}, floating: {} });
  });
});
