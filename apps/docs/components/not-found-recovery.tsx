'use client';

import { useEffect, useState } from 'react';
import { closestPages, pageListPath, type PageLink } from '@/lib/not-found-suggestions';
import { archiveOrigin, repositoryUrl } from '@/lib/site-url';
import styles from './not-found-recovery.module.css';

const resultLimit = 3;

async function fetchPageList(): Promise<PageLink[]> {
  try {
    const response = await fetch(pageListPath);
    return response.ok ? await response.json() : [];
  } catch {
    return [];
  }
}

export function NotFoundRecovery() {
  const [pathname, setPathname] = useState('');
  const [results, setResults] = useState<PageLink[]>([]);

  useEffect(() => {
    const requested = window.location.pathname;
    setPathname(requested);
    void fetchPageList().then((pages) => setResults(closestPages(requested, pages, resultLimit)));
  }, []);

  const archiveUrl = pathname ? `${archiveOrigin}${pathname}` : archiveOrigin;

  return (
    <div className={styles.recovery}>
      {pathname ? (
        <p className={styles.requested}>
          Nothing is published at <code>{pathname}</code>.
        </p>
      ) : null}

      {results.length > 0 ? (
        <section>
          <h2 className={styles.heading}>Closest matches in these docs</h2>
          <ul className={styles.results}>
            {results.map((result) => (
              <li key={result.url}>
                <a href={result.url}>{result.title}</a>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section>
        <h2 className={styles.heading}>If you followed a link to the older docs</h2>
        <p>
          SuperDoc v1 documentation moved to a separate site and kept its own paths.{' '}
          <a href={archiveUrl} rel='nofollow'>
            Try this page on the v1 archive
          </a>
          .
        </p>
      </section>

      <p className={styles.actions}>
        <a href='/'>Documentation home</a>
        <a
          href={`${repositoryUrl}/issues/new?title=${encodeURIComponent(
            `Broken documentation link: ${pathname || 'unknown path'}`,
          )}`}
          rel='nofollow'
        >
          Report a broken link
        </a>
      </p>
    </div>
  );
}
