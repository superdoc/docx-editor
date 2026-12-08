import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isRecord } from '../../../lib/object-guards.ts';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DOCS_ROOT = path.resolve(HERE, '../../..');

export const PUBLIC_DIR = '/fixtures/word-compatibility';
export const OUTPUT_DIR = path.join(DOCS_ROOT, 'public', PUBLIC_DIR);
export const MANIFEST_PATH = path.join(DOCS_ROOT, 'lib/word-compatibility-test-docs.json');

export type WordCompatibilityTestDocument = {
  rowId: string;
  title: string;
  docx: string;
  wordImages: string[];
};

export type WordCompatibilityManifest = {
  word: { application: string; version: string } | null;
  documents: WordCompatibilityTestDocument[];
};

const fileStem = (document: { rowId: string; slug: string }) => `${document.rowId.replace('.', '-')}-${document.slug}`;

export function documentFiles(document: { rowId: string; slug: string }) {
  const docxName = `${fileStem(document)}.docx`;
  return { docxName, docx: `${PUBLIC_DIR}/${docxName}` };
}

export function pageImages(document: { rowId: string; slug: string; pages?: number }): string[] {
  const stem = fileStem(document);
  return Array.from(
    { length: document.pages ?? 1 },
    (_, index) => `${PUBLIC_DIR}/${stem}.word${index === 0 ? '' : `-${index + 1}`}.webp`,
  );
}

const isString = (value: unknown): value is string => typeof value === 'string';

function isTestDocument(value: unknown): value is WordCompatibilityTestDocument {
  if (!isRecord(value) || !Array.isArray(value.wordImages)) return false;
  return isString(value.rowId) && isString(value.title) && isString(value.docx) && value.wordImages.every(isString);
}

function isManifest(value: unknown): value is WordCompatibilityManifest {
  if (!isRecord(value) || !Array.isArray(value.documents)) return false;
  const { word } = value;
  const wordIsNamed = word === null || (isRecord(word) && isString(word.application) && isString(word.version));
  return wordIsNamed && value.documents.every(isTestDocument);
}

export async function readManifest(): Promise<WordCompatibilityManifest | null> {
  let text: string;
  try {
    text = await readFile(MANIFEST_PATH, 'utf8');
  } catch (error) {
    if (isRecord(error) && error.code === 'ENOENT') return null;
    throw error;
  }
  const manifest: unknown = JSON.parse(text);
  if (!isManifest(manifest)) throw new Error(`${MANIFEST_PATH} is not a Word comparison manifest.`);
  return manifest;
}
