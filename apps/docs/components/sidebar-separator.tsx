'use client';

import type * as PageTree from 'fumadocs-core/page-tree';
import { useFolderDepth } from 'fumadocs-ui/components/sidebar/base';
import { useTreeContext } from 'fumadocs-ui/contexts/tree';
import type { ReactNode } from 'react';
import { SidebarSectionLink } from '@/components/SidebarSectionLink';
import { resourcesGroupId, resourcesSection } from '@/lib/sidebar-tree';

function SeparatorLabel({ children, depth, flushFirst }: { children: ReactNode; depth: number; flushFirst: boolean }) {
  return (
    <p
      className={`inline-flex items-center gap-2 mb-1 px-2 mt-6 empty:mb-0 [&_svg]:size-4 [&_svg]:shrink-0${flushFirst ? ' first:mt-0' : ''}`}
      style={{ paddingInlineStart: `calc(${2 + 3 * depth} * var(--spacing))` }}
    >
      {children}
    </p>
  );
}

function ResourcesGroup() {
  const { full } = useTreeContext();
  const resources = resourcesSection(full);
  if (!resources) return null;

  return (
    <div className='sd-sidebar-resources'>
      <SeparatorLabel depth={0} flushFirst={false}>
        {resources.name}
      </SeparatorLabel>
      {resources.children.map((node) =>
        node.type === 'page' ? (
          <SidebarSectionLink activePrefix={node.url} href={node.url} key={node.url}>
            {node.name}
          </SidebarSectionLink>
        ) : null,
      )}
    </div>
  );
}

export function SidebarSeparator({ item }: { item: PageTree.Separator }) {
  const depth = useFolderDepth();
  if (item.$id === resourcesGroupId) return <ResourcesGroup />;

  return (
    <SeparatorLabel depth={depth} flushFirst={depth === 0}>
      {item.icon}
      {item.name}
    </SeparatorLabel>
  );
}
