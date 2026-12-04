'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import { useDocsSearch } from 'fumadocs-core/search/client';
import { buttonVariants } from 'fumadocs-ui/components/ui/button';
import {
  SearchDialog,
  SearchDialogClose,
  SearchDialogContent,
  SearchDialogHeader,
  SearchDialogIcon,
  SearchDialogInput,
  SearchDialogList,
  SearchDialogOverlay,
  type SharedProps,
} from 'fumadocs-ui/components/dialog/search';
import { trackSearchWithoutResults } from '@/lib/analytics';
import { searchClient, type SearchIndexStatus } from '@/lib/search-index';

const settledSearchDelayMs = 1000;
const statusClassName = 'flex flex-col items-center gap-3 px-4 py-12 text-center text-sm text-fd-muted-foreground';

function LoadingStatus() {
  return (
    <div role='status' className={statusClassName}>
      Loading search…
    </div>
  );
}

function ErrorStatus({ onRetry }: { onRetry: () => void }) {
  return (
    <div role='alert' className={statusClassName}>
      <p>Search could not load. Check your connection and try again.</p>
      <button type='button' className={buttonVariants({ color: 'secondary' })} onClick={onRetry}>
        Retry
      </button>
    </div>
  );
}

function useTrackSearchWithoutResults(search: string, hasNoResults: boolean) {
  useEffect(() => {
    if (!hasNoResults) return;
    const timer = window.setTimeout(trackSearchWithoutResults, settledSearchDelayMs);
    return () => window.clearTimeout(timer);
  }, [search, hasNoResults]);
}

function serverIndexStatus(): SearchIndexStatus {
  return 'idle';
}

function useSearchIndexStatus() {
  return useSyncExternalStore(searchClient.subscribeToIndexStatus, searchClient.getIndexStatus, serverIndexStatus);
}

export function DocsSearchDialog(props: SharedProps) {
  const [attempt, setAttempt] = useState(0);
  const { search, setSearch, query } = useDocsSearch({ client: searchClient }, [attempt]);

  useEffect(() => {
    if (props.open) searchClient.preload();
  }, [props.open]);

  const indexStatus = useSearchIndexStatus();
  useEffect(() => {
    if (indexStatus === 'ready') setAttempt((current) => current + 1);
  }, [indexStatus]);
  const failed = indexStatus === 'failed';
  const loadingIndex = indexStatus === 'loading';
  const items = query.data !== 'empty' && !failed ? query.data : null;

  useTrackSearchWithoutResults(search, items?.length === 0 && !query.isLoading);

  function retry() {
    searchClient.preload();
    setAttempt((current) => current + 1);
  }

  return (
    <SearchDialog search={search} onSearchChange={setSearch} isLoading={query.isLoading} {...props}>
      <SearchDialogOverlay />
      <SearchDialogContent>
        <SearchDialogHeader>
          <SearchDialogIcon />
          <SearchDialogInput />
          <SearchDialogClose />
        </SearchDialogHeader>
        {loadingIndex ? <LoadingStatus /> : null}
        {failed ? <ErrorStatus onRetry={retry} /> : null}
        <SearchDialogList
          items={items}
          Empty={() => <div className={statusClassName}>No results for “{search}”.</div>}
        />
      </SearchDialogContent>
    </SearchDialog>
  );
}
