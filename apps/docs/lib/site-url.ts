export const siteOrigin = 'https://docs.superdoc.dev';

export const archiveOrigin = 'https://docs-v1.superdoc.dev';

export const repositoryUrl = 'https://github.com/superdoc/docx-editor';

export const repositoryApiUrl = 'https://api.github.com/repos/superdoc/docx-editor';

export function searchTermsFromPath(pathname: string) {
  return pathname
    .replace(/\.[a-z0-9]+$/iu, '')
    .split('/')
    .flatMap((segment) => segment.split(/[-_]/u))
    .filter((word) => word.length > 0)
    .join(' ');
}

export function canonicalPath(pageUrl: string) {
  return pageUrl.endsWith('/') ? pageUrl : `${pageUrl}/`;
}
