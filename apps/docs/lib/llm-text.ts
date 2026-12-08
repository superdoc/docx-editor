import { source } from '@/lib/source';
import { renderLLMMarkdown } from '@/lib/llm-markdown';

export const llmInstallNote =
  '> Install one package for where the code runs: `superdoc` for a browser editor (React: `@superdoc/react superdoc`; Vue: `@superdoc/vue superdoc@2 vue@^3.5.46`, which upgrades `vue` so the app and `superdoc` share one copy), `@superdoc/sdk` for Node.js, `superdoc-sdk` for Python and Rust, `@superdoc/cli` for shell scripts and CI, and `npx @superdoc/mcp` for MCP clients.';

type DocumentationPage = NonNullable<ReturnType<typeof source.getPage>>;

export async function getLLMText(page: DocumentationPage) {
  const markdown = await renderLLMMarkdown(await page.data.getText('processed'));
  const description = page.data.description ? `\n> ${page.data.description}\n` : '';

  return `# ${page.data.title}\n${description}\n${markdown}`;
}

export { getMarkdownUrl } from '@/lib/markdown-url';
