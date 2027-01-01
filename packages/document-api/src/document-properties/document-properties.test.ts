import { describe, expect, it } from 'bun:test';
import { executeDocumentPropertiesUpdate, validateDocumentPropertiesUpdateInput } from './document-properties.js';

describe('document property patch validation', () => {
  it('accepts empty strings, removals, and valid XML text', () => {
    for (const properties of [{ title: '' }, { author: null }, { description: 'A & B\n\r' }]) {
      expect(() => validateDocumentPropertiesUpdateInput({ properties })).not.toThrow();
    }
  });
  it('rejects empty, unknown, non-string and XML-illegal values', () => {
    for (const properties of [{}, { other: 'x' }, { title: 1 }, { title: '\u0000' }, { title: '\ud800' }]) {
      expect(() => validateDocumentPropertiesUpdateInput({ properties })).toThrow();
    }
  });
});

it('validates and dispatches the same single snapshot of accessor values', () => {
  let reads = 0;
  const input = {
    properties: {
      get title() {
        return ++reads === 1 ? 'First' : 'Second';
      },
    },
  };
  let received = '';
  const properties = { title: null, subject: null, author: null, keywords: null, description: null };
  executeDocumentPropertiesUpdate(
    {
      get: () => properties,
      update: (patch) => {
        received = patch.properties.title ?? '';
        return { success: true, properties };
      },
    },
    input,
  );
  expect(reads).toBe(1);
  expect(received).toBe('First');
});

it('rejects an invalid first accessor value without dispatching', () => {
  let reads = 0;
  let dispatched = false;
  const input = {
    properties: {
      get title() {
        return ++reads === 1 ? '\u0001' : 'Valid';
      },
    },
  };
  const properties = { title: null, subject: null, author: null, keywords: null, description: null };
  expect(() =>
    executeDocumentPropertiesUpdate(
      {
        get: () => properties,
        update: () => {
          dispatched = true;
          return { success: true, properties };
        },
      },
      input,
    ),
  ).toThrow();
  expect(reads).toBe(1);
  expect(dispatched).toBe(false);
});
