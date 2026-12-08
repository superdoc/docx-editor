import Image from 'next/image';
import { releaseNumber, type ChangelogEntry } from '@/lib/changelog';
import styles from './changelog.module.css';

export function ChangelogCover({ entry, priority = false }: { entry: ChangelogEntry; priority?: boolean }) {
  if (entry.cover) {
    return (
      <Image
        className={styles.cover}
        src={entry.cover}
        alt={entry.title}
        width={1600}
        height={840}
        priority={priority}
      />
    );
  }

  const release = releaseNumber(entry.version);
  return (
    <div className={`${styles.cover} ${styles.releaseCover}`} role='img' aria-label={entry.title}>
      <span className={styles.releaseBrand}>
        <Image src='/brand/superdoc-mark.webp' alt='' width={30} height={33} />
        SuperDoc
      </span>
      <span className={styles.releaseNumber}>{release ?? entry.version}</span>
      {release ? (
        <code className={styles.releaseInstall}>
          <span>$</span> npm i superdoc@{release}
        </code>
      ) : null}
    </div>
  );
}
