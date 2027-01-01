export function getMarkdownUrl(pageUrl: string) {
  const slug = pageUrl.replace(/^\/+/, '').replace(/\/$/, '');
  return `/md/${slug}.md`;
}
