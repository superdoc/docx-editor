import { describe, expect, it } from 'bun:test';
import { normalizeMutationOptions, normalizeTextMutationOptions, validateChangeMode } from './write.js';
import { DocumentApiValidationError } from '../errors.js';

describe('validateChangeMode', () => {
  it('accepts the canonical values and an absent value', () => {
    expect(() => validateChangeMode('direct')).not.toThrow();
    expect(() => validateChangeMode('tracked')).not.toThrow();
    expect(() => validateChangeMode(undefined)).not.toThrow();
  });

  it('rejects an out-of-enum string as a semantic INVALID_INPUT error', () => {
    let caught: unknown;
    try {
      validateChangeMode('banana');
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(DocumentApiValidationError);
    expect((caught as DocumentApiValidationError).code).toBe('INVALID_INPUT');
    expect((caught as DocumentApiValidationError).details?.field).toBe('changeMode');
  });

  it('rejects malformed values even when a dynamic caller bypasses structural validation', () => {
    for (const value of [123, null, false, {}, []]) {
      try {
        validateChangeMode(value);
        throw new Error('Expected malformed changeMode to be rejected.');
      } catch (error) {
        expect(error).toBeInstanceOf(DocumentApiValidationError);
        expect((error as DocumentApiValidationError).code).toBe('VALIDATION_ERROR');
        expect((error as DocumentApiValidationError).details?.field).toBe('changeMode');
      }
    }
  });
});

describe('normalizeTextMutationOptions', () => {
  it('copies the supplied name before the mutation can be queued', () => {
    const author = { name: 'Automated Reviewer' };
    const normalized = normalizeTextMutationOptions({ changeMode: 'tracked', author });
    author.name = 'Someone Else';
    expect(normalized).toMatchObject({ changeMode: 'tracked', author: { name: 'Automated Reviewer' } });
  });

  it('rejects a direct change, empty name, and additional author fields', () => {
    for (const options of [
      { changeMode: 'direct', author: { name: 'Bot' } },
      { changeMode: 'tracked', author: { name: '  ' } },
      { changeMode: 'tracked', author: { name: 'Bot', email: 'bot@example.com' } },
    ]) {
      try {
        normalizeTextMutationOptions(options as never);
        throw new Error('Expected INVALID_INPUT.');
      } catch (error) {
        expect(error).toBeInstanceOf(DocumentApiValidationError);
        expect((error as DocumentApiValidationError).code).toBe('INVALID_INPUT');
      }
    }
  });
});

describe('normalizeMutationOptions', () => {
  it('rejects null instead of defaulting it to a direct edit', () => {
    expect(() => normalizeMutationOptions({ changeMode: null as never })).toThrow(DocumentApiValidationError);
  });
  it('rejects an unsupported changeMode with INVALID_INPUT', () => {
    expect(() => normalizeMutationOptions({ changeMode: 'banana' as never })).toThrow(DocumentApiValidationError);
  });

  it('defaults changeMode to direct when options are omitted', () => {
    expect(normalizeMutationOptions()).toEqual({ changeMode: 'direct', dryRun: false });
  });

  it('defaults changeMode to direct when changeMode is undefined', () => {
    expect(normalizeMutationOptions({})).toEqual({ changeMode: 'direct', dryRun: false });
  });

  it('preserves explicit direct changeMode', () => {
    expect(normalizeMutationOptions({ changeMode: 'direct' })).toEqual({ changeMode: 'direct', dryRun: false });
  });

  it('preserves explicit tracked changeMode', () => {
    expect(normalizeMutationOptions({ changeMode: 'tracked' })).toEqual({ changeMode: 'tracked', dryRun: false });
  });

  it('preserves explicit dryRun true', () => {
    expect(normalizeMutationOptions({ dryRun: true })).toEqual({ changeMode: 'direct', dryRun: true });
  });
});
