import type { SearchMatch, SuperDoc } from 'superdoc';

declare const sd: SuperDoc;

const results: SearchMatch[] | undefined = sd.search('hello');
sd.search(/hello/i);

if (results && results.length > 0) {
  const first: SearchMatch = results[0];

  const id: string = first.id;
  const from: number = first.from;
  const to: number = first.to;
  const text: string = first.text;

  sd.goToSearchResult(first);

  void [id, from, to, text];
}

type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
type AssertEqual<A, B> = Equal<A, B> extends true ? true : never;

const _searchReturnTypeIsExact: AssertEqual<ReturnType<SuperDoc['search']>, SearchMatch[] | undefined> = true;
const _searchParamTypeIsExact: AssertEqual<Parameters<SuperDoc['search']>[0], string | RegExp> = true;
const _goToParamTypeIsExact: AssertEqual<Parameters<SuperDoc['goToSearchResult']>[0], SearchMatch> = true;

void [_searchReturnTypeIsExact, _searchParamTypeIsExact, _goToParamTypeIsExact, results];
