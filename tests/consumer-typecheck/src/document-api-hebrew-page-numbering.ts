import type { DocumentApi } from 'superdoc/ui';

declare const doc: DocumentApi;

const hebrewNumeral: Parameters<DocumentApi['sections']['setPageNumbering']>[0] = {
  target: { kind: 'section', sectionId: 'section-1' },
  format: 'hebrew1',
  start: 1,
};

const hebrewAlphabetic: Parameters<DocumentApi['sections']['setPageNumbering']>[0] = {
  target: { kind: 'section', sectionId: 'section-1' },
  format: 'hebrew2',
};

const applied: ReturnType<DocumentApi['sections']['setPageNumbering']> = doc.sections.setPageNumbering(hebrewNumeral);
const appliedAlphabetic: ReturnType<DocumentApi['sections']['setPageNumbering']> =
  doc.sections.setPageNumbering(hebrewAlphabetic);

type ListedSection = Awaited<ReturnType<DocumentApi['sections']['list']>>['items'][number];
type ReadPageNumberingFormat = NonNullable<NonNullable<ListedSection['pageNumbering']>['format']>;
type WritePageNumberingFormat = NonNullable<Parameters<DocumentApi['sections']['setPageNumbering']>[0]['format']>;

declare const readFormat: ReadPageNumberingFormat;
const roundTripped: WritePageNumberingFormat = readFormat;

const readHebrewNumeral: ReadPageNumberingFormat = 'hebrew1';
const readHebrewAlphabetic: ReadPageNumberingFormat = 'hebrew2';

void applied;
void appliedAlphabetic;
void roundTripped;
void readHebrewNumeral;
void readHebrewAlphabetic;
