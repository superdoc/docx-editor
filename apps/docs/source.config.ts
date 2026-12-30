import { applyMdxPreset, defineCollections, defineConfig, defineDocs } from 'fumadocs-mdx/config';
import { pageSchema } from 'fumadocs-core/source/schema';
import { llmPlaceholderComponents } from './lib/llm-markdown';
import { remarkSearchTableRows, searchStructureOptions } from './lib/search-structure';

const docsPageSchema = pageSchema.extend({
  navTitle: pageSchema.shape.title.optional(),
  searchCatalog: pageSchema.shape.full,
  draft: pageSchema.shape.full,
});

const text = pageSchema.shape.title;

export const changelog = defineCollections({
  type: 'doc',
  dir: 'content/changelog',
  schema: pageSchema.extend({
    description: text,
    date: text.regex(/^\d{4}-\d{2}-\d{2}$/u, 'Use an ISO date: YYYY-MM-DD.'),
    version: text,
    cover: text.regex(/^\/changelog\/covers\/[\w-]+\.webp$/u, 'Use a WebP under /changelog/covers/.').optional(),
  }),
});

export const docs = defineDocs({
  dir: 'content/docs',
  docs: {
    schema: docsPageSchema,
    mdxOptions: applyMdxPreset({
      remarkPlugins: [remarkSearchTableRows],
      remarkStructureOptions: searchStructureOptions,
    }),
    postprocess: {
      includeProcessedMarkdown: {
        mdxAsPlaceholder: [...llmPlaceholderComponents],
        stringify(node) {
          if (node.type !== 'mdxTextExpression') return;
          const anchor = /^<span id=(["'])([a-z][a-z0-9-]*)\1 \/>$/u.exec(node.value);
          if (anchor) return `<span id="${anchor[2]}" />`;
        },
      },
    },
  },
});

export default defineConfig();
