import type { MetadataRoute } from 'next';
import { canonicalPath, siteOrigin } from '@/lib/site-url';
import { changelogEntries } from '@/lib/changelog';
import { source } from '@/lib/source';

export const dynamic = 'force-static';

export default function sitemap(): MetadataRoute.Sitemap {
  const pageUrls = [
    ...source.getPages().map((page) => page.url),
    '/changelog',
    ...changelogEntries.map((entry) => entry.url),
  ];
  return pageUrls.map((url) => ({ url: new URL(canonicalPath(url), siteOrigin).href }));
}
