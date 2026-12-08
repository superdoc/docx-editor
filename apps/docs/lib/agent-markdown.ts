import { getMarkdownUrl } from './markdown-url.ts';

const markdownMediaTypes = new Set(['text/markdown', 'text/x-markdown']);
const htmlMediaType = 'text/html';
const homeMarkdownPath = '/llms.txt';

type MediaRange = { type: string; quality: number };

function mediaRanges(accept: string): MediaRange[] {
  return accept.split(',').flatMap((part) => {
    const [type = '', ...parameters] = part.trim().toLowerCase().split(';');
    const qualityParameter = parameters
      .map((parameter) => parameter.trim())
      .find((parameter) => parameter.startsWith('q='));
    const quality = qualityParameter ? Number(qualityParameter.slice(2)) : 1;
    return type.trim() && Number.isFinite(quality) ? [{ type: type.trim(), quality }] : [];
  });
}

function highestQuality(ranges: MediaRange[], matches: (type: string) => boolean): number {
  return Math.max(0, ...ranges.filter((range) => matches(range.type)).map((range) => range.quality));
}

export function prefersMarkdown(accept: string | null): boolean {
  if (!accept) return false;
  const ranges = mediaRanges(accept);
  const markdown = highestQuality(ranges, (type) => markdownMediaTypes.has(type));
  const html = highestQuality(ranges, (type) => type === htmlMediaType);
  return markdown > 0 && markdown >= html;
}

export function markdownPathFor(pathname: string): string | undefined {
  const slug = pathname.replace(/^\/+|\/+$/g, '');
  if (slug === '') return homeMarkdownPath;
  if (slug.includes('.') || slug.startsWith('_') || slug.startsWith('md/') || slug.startsWith('api/')) return undefined;
  return getMarkdownUrl(`/${slug}`);
}
