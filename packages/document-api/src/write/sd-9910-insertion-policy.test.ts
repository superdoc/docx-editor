import { expect, test } from 'bun:test';
import { normalizeMutationOptions, normalizeTrackedInsertionOptions } from './write.ts';

test('tracked insertion policy is explicit, tracked-only and preserved by normalization', () => {
  for (const trackedInsertionPolicy of ['fold', 'independent'] as const)
    expect(normalizeTrackedInsertionOptions({ changeMode: 'tracked', trackedInsertionPolicy })).toMatchObject({
      changeMode: 'tracked',
      trackedInsertionPolicy,
    });
  expect(normalizeTrackedInsertionOptions({ changeMode: 'tracked' })).not.toHaveProperty('trackedInsertionPolicy');
  for (const trackedInsertionPolicy of [null, true, '', 'other', 1])
    expect(() => normalizeTrackedInsertionOptions({ changeMode: 'tracked', trackedInsertionPolicy })).toThrow();
  expect(() =>
    normalizeTrackedInsertionOptions({ changeMode: 'direct', trackedInsertionPolicy: 'independent' }),
  ).toThrow();
  expect(() =>
    normalizeMutationOptions({ changeMode: 'tracked', trackedInsertionPolicy: 'independent' } as never),
  ).toThrow();
});

test('rich-content normalization identifies the insertion policy before attribution validation', () => {
  expect(() =>
    normalizeMutationOptions({ changeMode: 'tracked', trackedInsertionPolicy: 'independent' } as never),
  ).toThrow('trackedInsertionPolicy requires tracked plain-text doc.insert.');
});
