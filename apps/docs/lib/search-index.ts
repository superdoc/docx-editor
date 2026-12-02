import { oramaStaticClient } from 'fumadocs-core/search/client/orama-static';

export const searchIndexPath = '/api/search.json';

export const searchClient = oramaStaticClient({ from: searchIndexPath });
