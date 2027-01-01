import { changelog } from 'collections/server';

export type ChangelogEntry = (typeof changelog)[number] & { slug: string; url: string };

const dateFormat = new Intl.DateTimeFormat('en-US', {
  timeZone: 'UTC',
  year: 'numeric',
  month: 'long',
  day: 'numeric',
});

function slugFromPath(path: string) {
  return path.replace(/\.mdx$/u, '');
}

export const changelogEntries: ChangelogEntry[] = changelog
  .map((entry) => {
    const slug = slugFromPath(entry.info.path);
    return { ...entry, slug, url: `/changelog/${slug}/` };
  })
  .sort((a, b) => b.date.localeCompare(a.date) || a.slug.localeCompare(b.slug));

export function getChangelogEntry(slug: string) {
  return changelogEntries.find((entry) => entry.slug === slug);
}

export function formatChangelogDate(date: string) {
  return dateFormat.format(new Date(`${date}T00:00:00Z`));
}

export function releaseNumber(version: string) {
  return /^superdoc@(\d+\.\d+\.\d+)$/u.exec(version)?.[1];
}
