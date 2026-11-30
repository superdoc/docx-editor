import type { MetadataRoute } from 'next';
import { canonicalPath, siteOrigin } from '@/lib/site-url';
import { source } from '@/lib/source';

export const dynamic = 'force-static';

export default function sitemap(): MetadataRoute.Sitemap {
  return source.getPages().map((page) => ({
    url: new URL(canonicalPath(page.url), siteOrigin).href,
  }));
}
