import type { ExportParams } from 'superdoc';

const withColor: ExportParams = { fieldsHighlightColor: '#ff0000' };
const withNull: ExportParams = { fieldsHighlightColor: null };
const omitted: ExportParams = {};

type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
type AssertEqual<A, B> = Equal<A, B> extends true ? true : never;

const _fieldsHighlightColorTypeIsExact: AssertEqual<ExportParams['fieldsHighlightColor'], string | null | undefined> =
  true;

void [withColor, withNull, omitted, _fieldsHighlightColorTypeIsExact];
