import { isRecord } from '../../../lib/object-guards.ts';
import type { SectionDocuments } from './documents/helpers.mts';

export type { Paragraph, Run, SectionDocuments, TestDocument } from './documents/helpers.mts';

export const SECTION_NUMBERS: readonly number[] = Array.from({ length: 20 }, (_, index) => index + 1);

function exportsSection(module: unknown): module is { section: SectionDocuments } {
  if (!isRecord(module) || !isRecord(module.section)) return false;
  return Array.isArray(module.section.documents) && isRecord(module.section.rowsWithoutDocuments);
}

export async function loadSections(numbers: readonly number[] = SECTION_NUMBERS): Promise<SectionDocuments[]> {
  return Promise.all(
    numbers.map(async (number) => {
      const file = `./documents/section-${String(number).padStart(2, '0')}.mts`;
      const module: unknown = await import(file);
      if (!exportsSection(module)) throw new Error(`${file} does not export a section of test documents.`);
      return module.section;
    }),
  );
}
