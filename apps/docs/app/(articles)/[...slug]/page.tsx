import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { DocsBody, DocsDescription, DocsPage, DocsTitle } from 'fumadocs-ui/layouts/docs/page';
import { ArticleActions } from '@/components/article-actions';
import { getMDXComponents } from '@/mdx-components';
import { getMarkdownUrl } from '@/lib/llm-text';
import { descriptionParts, plainDescription } from '@/lib/page-description';
import { canonicalPath } from '@/lib/site-url';
import { source } from '@/lib/source';
import styles from './article.module.css';

function DescriptionPart({ part }: { part: ReturnType<typeof descriptionParts>[number] }) {
  if (part.kind === 'text') return part.text;
  if (part.url.startsWith('/')) return <Link href={part.url}>{part.text}</Link>;
  return (
    <a href={part.url} rel='noreferrer' target='_blank'>
      {part.text}
    </a>
  );
}

function PageDescription({ description }: { description: string }) {
  return descriptionParts(description).map((part, index) => <DescriptionPart key={index} part={part} />);
}

type PageProps = {
  params: Promise<{ slug: string[] }>;
};

export default async function DocumentationPage({ params }: PageProps) {
  const { slug } = await params;
  const page = source.getPage(slug);
  if (!page) notFound();

  const Mdx = page.data.body;
  const markdownUrl = getMarkdownUrl(page.url);
  return (
    <DocsPage className={styles.page} toc={page.data.toc} full={page.data.full}>
      {page.data.draft ? (
        <p className={styles.draftBanner} role='note'>
          <span aria-hidden='true'>✏️</span> <strong>This is a draft page.</strong> It is not available on the deployed
          site.
        </p>
      ) : null}
      <header className={styles.header}>
        <div className={styles.headerCopy}>
          <DocsTitle className={styles.title}>{page.data.title}</DocsTitle>
          <DocsDescription className={styles.description}>
            {page.data.description ? <PageDescription description={page.data.description} /> : null}
          </DocsDescription>
        </div>
        <ArticleActions markdownUrl={markdownUrl} />
      </header>
      <DocsBody className={styles.body}>
        <Mdx components={getMDXComponents()} />
      </DocsBody>
    </DocsPage>
  );
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const page = source.getPage(slug);

  if (!page) notFound();

  return {
    title: page.data.title,
    description: plainDescription(page.data.description),
    alternates: { canonical: canonicalPath(page.url), types: { 'text/markdown': getMarkdownUrl(page.url) } },
  };
}

export function generateStaticParams() {
  return source.generateParams().filter(({ slug }) => slug.length > 0);
}
