export const pageListPath = '/api/pages.json';

export interface PageLink {
  url: string;
  title: string;
}

const exactUrlWordScore = 3;
const exactTitleWordScore = 2;
const partialWordScore = 1;
const minimumPartialLength = 3;

function wordsOf(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9]+/u)
    .filter((word) => word.length > 0);
}

export function pathTerms(pathname: string): string[] {
  return wordsOf(pathname.replace(/\.[a-z0-9]+$/iu, ''));
}

function isPartialMatch(term: string, word: string): boolean {
  if (term.length < minimumPartialLength || word.length < minimumPartialLength) return false;
  return word.startsWith(term) || term.startsWith(word);
}

function termScore(term: string, urlWords: string[], titleWords: string[]): number {
  if (urlWords.includes(term)) return exactUrlWordScore;
  if (titleWords.includes(term)) return exactTitleWordScore;
  if ([...urlWords, ...titleWords].some((word) => isPartialMatch(term, word))) return partialWordScore;
  return 0;
}

function pageScore(terms: string[], page: PageLink): number {
  const urlWords = wordsOf(page.url);
  const titleWords = wordsOf(page.title);
  return terms.reduce((total, term) => total + termScore(term, urlWords, titleWords), 0);
}

export function closestPages(pathname: string, pages: PageLink[], limit: number): PageLink[] {
  const terms = [...new Set(pathTerms(pathname))];
  if (terms.length === 0) return [];

  return pages
    .map((page) => ({ page, score: pageScore(terms, page) }))
    .filter(({ score }) => score > 0)
    .sort((left, right) => right.score - left.score || left.page.url.length - right.page.url.length)
    .slice(0, limit)
    .map(({ page }) => page);
}
