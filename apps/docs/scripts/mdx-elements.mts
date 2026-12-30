import { createProcessor } from '@mdx-js/mdx';

export function jsxElementCounts(source: string): Map<string, number> {
  const counts = new Map<string, number>();
  const visit = (node: unknown): void => {
    if (typeof node !== 'object' || node === null) return;
    const isJsx = 'type' in node && (node.type === 'mdxJsxFlowElement' || node.type === 'mdxJsxTextElement');
    if (isJsx && 'name' in node && typeof node.name === 'string')
      counts.set(node.name, (counts.get(node.name) ?? 0) + 1);
    if ('children' in node && Array.isArray(node.children)) node.children.forEach(visit);
  };
  visit(createProcessor().parse(source.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/u, '')));
  return counts;
}
