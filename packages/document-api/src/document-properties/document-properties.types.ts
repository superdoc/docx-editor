import type { AdapterMutationFailure } from '../types/adapter-result.js';

export type DocumentPropertyName = 'title' | 'subject' | 'author' | 'keywords' | 'description';
export type DocumentProperties = Record<DocumentPropertyName, string | null>;
export interface DocumentPropertiesUpdateInput {
  properties: Partial<DocumentProperties>;
}
export type DocumentPropertiesUpdateResult = { success: true; properties: DocumentProperties } | AdapterMutationFailure;
