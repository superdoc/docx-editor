import type { Metadata } from 'next';
import Link from 'next/link';
import { ChangelogCover } from '@/components/changelog/changelog-cover';
import styles from '@/components/changelog/changelog.module.css';
import { changelogEntries, formatChangelogDate } from '@/lib/changelog';
import { repositoryUrl } from '@/lib/site-url';

export const metadata: Metadata = {
  title: 'Changelog',
  description: 'New features, fixes, and API changes in every SuperDoc release.',
  alternates: { canonical: '/changelog/' },
};

export default function ChangelogIndexPage() {
  return (
    <main className={styles.page}>
      <header className={styles.intro}>
        <p className={styles.eyebrow}>Changelog</p>
        <h1 className={styles.title}>
          What&apos;s <span>new</span> in SuperDoc
        </h1>
        <p className={styles.lede}>New features, fixes, and API changes in every SuperDoc release.</p>
        <div className={styles.actions}>
          <a className={styles.action} href={`${repositoryUrl}/releases`}>
            GitHub releases
          </a>
        </div>
      </header>

      <ol className={styles.feed}>
        {changelogEntries.map((entry, index) => (
          <li className={styles.entry} key={entry.slug}>
            <div className={styles.rail}>
              <time dateTime={entry.date}>{formatChangelogDate(entry.date)}</time>
              <code className={styles.version}>{entry.version}</code>
            </div>
            <article className={styles.card}>
              <Link className={styles.coverLink} href={entry.url} tabIndex={-1} aria-hidden='true'>
                <ChangelogCover entry={entry} priority={index === 0} />
              </Link>
              <h2 className={styles.entryTitle}>
                <Link href={entry.url}>{entry.title}</Link>
              </h2>
              <p className={styles.entryDescription}>{entry.description}</p>
              <div className={styles.entryFooter}>
                <Link className={styles.readMore} href={entry.url}>
                  Read more <span aria-hidden='true'>→</span>
                </Link>
              </div>
            </article>
          </li>
        ))}
      </ol>
    </main>
  );
}
