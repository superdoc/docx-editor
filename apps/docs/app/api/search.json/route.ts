import { createFromSource } from 'fumadocs-core/search/server';
import { plainDescription } from '@/lib/page-description';
import { source } from '@/lib/source';

export const revalidate = false;
export const { staticGET: GET } = createFromSource(source, {
  buildIndex: (page) => ({
    title: page.data.title,
    description: plainDescription(page.data.description),
    url: page.url,
    id: page.url,
    structuredData: page.data.structuredData,
  }),
});
