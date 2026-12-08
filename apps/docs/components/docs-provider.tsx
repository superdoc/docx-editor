'use client';

import { useEffect, type ReactNode } from 'react';
import { RootProvider } from 'fumadocs-ui/provider/next';
import { DocsSearchDialog } from '@/components/docs-search-dialog';
import { searchClient } from '@/lib/search-index';

const searchTriggerSelector = '[data-search], [data-search-full]';

function preloadSearchFromTrigger(event: Event) {
  if (event.target instanceof Element && event.target.closest(searchTriggerSelector)) searchClient.preload();
}

function usePreloadSearchOnTriggerIntent() {
  useEffect(() => {
    document.addEventListener('pointerover', preloadSearchFromTrigger);
    document.addEventListener('focusin', preloadSearchFromTrigger);
    return () => {
      document.removeEventListener('pointerover', preloadSearchFromTrigger);
      document.removeEventListener('focusin', preloadSearchFromTrigger);
    };
  }, []);
}

export function DocsProvider({ children }: { children: ReactNode }) {
  usePreloadSearchOnTriggerIntent();
  return <RootProvider search={{ SearchDialog: DocsSearchDialog }}>{children}</RootProvider>;
}
