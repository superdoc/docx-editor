import type * as PageTree from 'fumadocs-core/page-tree';
import type { LayoutTab } from 'fumadocs-ui/layouts/shared';

export const resourcesGroupId = 'sd-resources-group';
const resourcesUrlPrefix = '/resources/';

function sectionFolders(tree: PageTree.Root): PageTree.Folder[] {
  return tree.children.filter((node): node is PageTree.Folder => node.type === 'folder' && node.root === true);
}

function pageUrls(folder: PageTree.Root | PageTree.Folder, urls: string[] = []): string[] {
  if ('index' in folder && folder.index) urls.push(folder.index.url);
  for (const child of folder.children) {
    if (child.type === 'page' && !child.external) urls.push(child.url);
    if (child.type === 'folder') pageUrls(child, urls);
  }
  return urls;
}

export function resourcesSection(tree: PageTree.Root): PageTree.Folder | undefined {
  return sectionFolders(tree).find((folder) => pageUrls(folder).some((url) => url.startsWith(resourcesUrlPrefix)));
}

export function resourcesGroupLinks(tree: PageTree.Root, section: PageTree.Root | PageTree.Folder): PageTree.Item[] {
  const resources = resourcesSection(tree);
  if (!resources) return [];
  const shown = new Set(pageUrls(section));
  return resources.children.filter((node): node is PageTree.Item => node.type === 'page' && !shown.has(node.url));
}

export function withResourcesGroup(tree: PageTree.Root): PageTree.Root {
  const resources = resourcesSection(tree);
  const group: PageTree.Separator = { type: 'separator', $id: resourcesGroupId, name: resources?.name };
  return {
    ...tree,
    children: tree.children.map((node) =>
      node.type === 'folder' && node.root === true && node !== resources
        ? { ...node, children: [...node.children, group] }
        : node,
    ),
  };
}

export function sectionTabs(tree: PageTree.Root): LayoutTab[] {
  const resources = resourcesSection(tree);
  const resourceUrls = new Set(resources ? pageUrls(resources) : []);
  const claimed = new Set<string>();
  return sectionFolders(tree).flatMap((folder) => {
    const urls = new Set(pageUrls(folder).filter((pageUrl) => !claimed.has(pageUrl)));
    for (const pageUrl of urls) claimed.add(pageUrl);
    const url = folder.index?.url ?? folder.children.find((node) => node.type === 'page')?.url;
    if (!url) return [];
    const unlisted = folder !== resources && resourceUrls.has(url);
    return [{ title: folder.name, description: folder.description, icon: folder.icon, url, urls, unlisted }];
  });
}
