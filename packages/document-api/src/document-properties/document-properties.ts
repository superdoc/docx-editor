import { DocumentApiValidationError } from '../errors.js';
import { isRecord } from '../object-guards.js';
import { normalizeMutationOptions, type MutationOptions } from '../write/write.js';
import type {
  DocumentProperties,
  DocumentPropertiesUpdateInput,
  DocumentPropertiesUpdateResult,
} from './document-properties.types.js';

export interface DocumentPropertiesApi {
  get(input?: Record<string, never>): DocumentProperties;
  update(input: DocumentPropertiesUpdateInput, options?: MutationOptions): DocumentPropertiesUpdateResult;
}
export type DocumentPropertiesAdapter = DocumentPropertiesApi;

const names = new Set(['title', 'subject', 'author', 'keywords', 'description']);
const legalXml = /^[\u0009\u000A\u000D\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]*$/u;

export function snapshotDocumentPropertiesUpdateInput(input: unknown): DocumentPropertiesUpdateInput {
  if (!isRecord(input) || Object.keys(input).some((key) => key !== 'properties')) {
    throw new DocumentApiValidationError('INVALID_INPUT', 'Provide a non-empty properties patch.');
  }
  const source = input.properties;
  if (!isRecord(source)) throw new DocumentApiValidationError('INVALID_INPUT', 'Provide a non-empty properties patch.');
  const properties = Object.fromEntries(Object.entries(source));
  if (!Object.keys(properties).length)
    throw new DocumentApiValidationError('INVALID_INPUT', 'Provide a non-empty properties patch.');
  for (const [name, value] of Object.entries(properties)) {
    if (!names.has(name) || (value !== null && (typeof value !== 'string' || !legalXml.test(value)))) {
      throw new DocumentApiValidationError('INVALID_INPUT', `Invalid document property: ${name}.`);
    }
  }
  return { properties };
}

export function validateDocumentPropertiesUpdateInput(input: unknown): asserts input is DocumentPropertiesUpdateInput {
  snapshotDocumentPropertiesUpdateInput(input);
}

export function executeDocumentPropertiesGet(adapter: DocumentPropertiesAdapter): DocumentProperties {
  return adapter.get();
}
export function executeDocumentPropertiesUpdate(
  adapter: DocumentPropertiesAdapter,
  input: DocumentPropertiesUpdateInput,
  options?: MutationOptions,
): DocumentPropertiesUpdateResult {
  const snapshot = snapshotDocumentPropertiesUpdateInput(input);
  return adapter.update(snapshot, normalizeMutationOptions(options));
}
