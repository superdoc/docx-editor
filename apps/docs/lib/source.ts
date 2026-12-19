import { docs } from 'collections/server';
import { loader } from 'fumadocs-core/source';
import { withoutDraftPages } from './draft-pages';

export const source = loader({
  baseUrl: '/',
  source: withoutDraftPages(docs.toFumadocsSource(), process.env.NODE_ENV === 'development'),
  pageTree: {
    transformers: [
      {
        file(node, filePath) {
          const file = filePath ? this.storage.read(filePath) : undefined;
          if (file?.format !== 'page' || !file.data.navTitle) return node;
          return { ...node, name: file.data.navTitle };
        },
      },
    ],
  },
});
