import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ChangelogCover } from '@/components/changelog/changelog-cover';
import styles from '@/components/changelog/changelog.module.css';
import { getMDXComponents } from '@/mdx-components';
import { changelogEntries, formatChangelogDate, getChangelogEntry } from '@/lib/changelog';

type PageProps = {
  params: Promise<{ slug: string }>;
};

export default async function ChangelogEntryPage({ params }: PageProps) {
  const { slug } = await params;
  const entry = getChangelogEntry(slug);
  if (!entry) notFound();

  const Mdx = entry.body;
  return (
    <main className={styles.page}>
      <article className={styles.post}>
        <Link className={styles.back} href='/changelog/'>
          <span aria-hidden='true'>←</span> Changelog
        </Link>
        <p className={styles.postMeta}>
          <time dateTime={entry.date}>{formatChangelogDate(entry.date)}</time>
          <code className={styles.version}>{entry.version}</code>
        </p>
        <h1 className={styles.postTitle}>{entry.title}</h1>
        <p className={styles.postDescription}>{entry.description}</p>
        <div className={styles.postCover}>
          <ChangelogCover entry={entry} priority />
        </div>
        <div className={`prose ${styles.postBody}`}>
          <Mdx components={getMDXComponents()} />
        </div>
      </article>
    </main>
  );
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const entry = getChangelogEntry(slug);
  if (!entry) notFound();

  return {
    title: `${entry.title} | Changelog`,
    description: entry.description,
    alternates: { canonical: entry.url },
    openGraph: entry.cover ? { images: [entry.cover] } : undefined,
  };
}

export function generateStaticParams() {
  return changelogEntries.map((entry) => ({ slug: entry.slug }));
}
