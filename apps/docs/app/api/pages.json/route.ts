import type { PageLink } from '@/lib/not-found-suggestions';
import { canonicalPath } from '@/lib/site-url';
import { source } from '@/lib/source';

export const dynamic = 'force-static';

export function GET() {
  const pages: PageLink[] = source.getPages().map((page) => ({ url: canonicalPath(page.url), title: page.data.title }));
  return Response.json(pages);
}
