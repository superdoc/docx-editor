import { expect, it } from 'bun:test';
import { DocumentApiValidationError } from '../errors.js';
import { normalizeMutationOptions, normalizeTextMutationOptions, normalizeTrackedInsertionOptions } from './write.js';
import { validateInsertInput } from '../insert/insert.js';

it('normalizes and copies tracked insertion provenance without granting an actor identity', () => {
  const options = {
    changeMode: 'tracked',
    author: { name: 'External reviewer' },
    date: '2024-01-02T03:04:05Z',
    revisionId: '420001',
  };
  const normalized = normalizeTrackedInsertionOptions(options);
  options.author.name = 'Changed after dispatch';
  expect(normalized).toEqual({
    changeMode: 'tracked',
    dryRun: false,
    expectedRevision: undefined,
    author: { name: 'External reviewer' },
    date: '2024-01-02T03:04:05.000Z',
    revisionId: '420001',
  });
});

it('rejects malformed source IDs, untracked attribution and invalid dates before dispatch', () => {
  const invalid: unknown[] = [
    { revisionId: '42' },
    { changeMode: 'direct', revisionId: '42' },
    ...[42, null, '', '-1', '01', '1.5', 'NaN', '2147483648', '4294967295', '9007199254740991', '9007199254740992'].map(
      (revisionId) => ({ changeMode: 'tracked', revisionId }),
    ),
    { changeMode: 'tracked', author: { name: '' }, revisionId: '42' },
    { changeMode: 'tracked', author: { name: 'External reviewer', email: 'actor@example.com' }, revisionId: '42' },
    { changeMode: 'tracked', date: '2024-02-31T03:04:05Z', revisionId: '42' },
    { changeMode: 'tracked', date: '2024-01-02T03:04:05+01:00', revisionId: '42' },
  ];
  for (const options of invalid)
    expect(() => normalizeTrackedInsertionOptions(options)).toThrow(DocumentApiValidationError);
  expect(normalizeTrackedInsertionOptions({ changeMode: 'tracked', revisionId: '0' })).toMatchObject({
    revisionId: '0',
  });
  expect(normalizeTrackedInsertionOptions({ changeMode: 'tracked', revisionId: '2147483647' })).toMatchObject({
    revisionId: '2147483647',
  });
});

it('keeps omitted defaults and refuses source IDs on other mutation option paths', () => {
  expect(normalizeTrackedInsertionOptions()).toEqual(normalizeMutationOptions());
  const options = { changeMode: 'tracked' as const, revisionId: '42' };
  expect(() => normalizeTextMutationOptions(options)).toThrow(DocumentApiValidationError);
  expect(() => normalizeMutationOptions(options)).toThrow(DocumentApiValidationError);
});

it('validates native revision preservation without changing portable capture copy semantics', () => {
  const input = {
    type: 'ooxml',
    value: '<w:p/>',
    namespaces: { w: 'http://schemas.openxmlformats.org/wordprocessingml/2006/main' },
  };
  for (const preserveRevisionIds of [undefined, false, true])
    expect(() => validateInsertInput({ ...input, preserveRevisionIds })).not.toThrow();
  for (const preserveRevisionIds of ['true', 1, null])
    expect(() => validateInsertInput({ ...input, preserveRevisionIds })).toThrow(DocumentApiValidationError);
  expect(() => validateInsertInput({ capture: {}, preserveRevisionIds: true })).toThrow(DocumentApiValidationError);
});
