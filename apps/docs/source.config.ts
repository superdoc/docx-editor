import { defineCollections, defineConfig, defineDocs } from 'fumadocs-mdx/config';
import { pageSchema } from 'fumadocs-core/source/schema';
import { llmPlaceholderComponents } from './lib/llm-markdown';

const docsPageSchema = pageSchema.extend({
  navTitle: pageSchema.shape.title.optional(),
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
    postprocess: {
      includeProcessedMarkdown: {
        mdxAsPlaceholder: [...llmPlaceholderComponents],
      },
    },
  },
});

export default defineConfig();
