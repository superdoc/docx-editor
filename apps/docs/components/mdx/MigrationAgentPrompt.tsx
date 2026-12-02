'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { getMarkdownUrl } from '@/lib/markdown-url';
import styles from './migration-agent-prompt.module.css';

const GUIDE_HREF = '/editor/migrate-from-v1/overview';
const CATALOG_PATH = '/migration/v1-to-v2.json';

function buildPrompt(markdownUrl: string, catalogUrl: string) {
  return `Help me migrate this project from SuperDoc v1 to v2.

First, read these sources of truth:
${markdownUrl}
${catalogUrl}

Inspect the project and report:
1. Removed imports and package subpaths
2. Any direct editor.* access, including commands, state, view, chain(), helpers, comments, presentationEditor, and on()
3. Legacy configuration and collaboration usage
4. Custom UI, extensions, and DOM selectors that require redesign
5. Synchronous Document API reads such as doc.extract(), doc.getMarkdown(), and doc.selection.current(), which the browser resolves as Promises

Do not change code yet. Classify each finding using the migration catalog, then propose the smallest safe migration sequence and a verification plan.`;
}

function resolvePrompt(origin: string) {
  const markdownPath = getMarkdownUrl(GUIDE_HREF);
  return buildPrompt(
    origin ? new URL(markdownPath, origin).href : markdownPath,
    origin ? new URL(CATALOG_PATH, origin).href : CATALOG_PATH,
  );
}

export function MigrationAgentPrompt() {
  const [origin, setOrigin] = useState('');
  const [status, setStatus] = useState<'idle' | 'copied' | 'error'>('idle');
  const resetTimerRef = useRef<number>(undefined);

  useEffect(() => setOrigin(window.location.origin), []);

  useEffect(
    () => () => {
      if (resetTimerRef.current) window.clearTimeout(resetTimerRef.current);
    },
    [],
  );

  async function copyPrompt() {
    try {
      await navigator.clipboard.writeText(resolvePrompt(window.location.origin));
      setStatus('copied');
    } catch {
      setStatus('error');
    }

    if (resetTimerRef.current) window.clearTimeout(resetTimerRef.current);
    resetTimerRef.current = window.setTimeout(() => setStatus('idle'), 1600);
  }

  return (
    <section className={styles.card} aria-labelledby='migration-agent-prompt'>
      <div className={styles.header}>
        <h2 id='migration-agent-prompt' className={styles.title}>
          Migrating with an AI coding agent?
        </h2>
        <p className={styles.summary}>
          Copy this prompt to have your agent inspect the project against the current migration documentation.
        </p>
      </div>

      <div className={styles.promptShell}>
        <button className={styles.copy} type='button' onClick={copyPrompt}>
          <span aria-live='polite'>
            {status === 'copied' ? 'Copied' : status === 'error' ? 'Copy failed' : 'Copy prompt'}
          </span>
        </button>
        <pre className={styles.prompt}>{resolvePrompt(origin)}</pre>
      </div>

      <p className={styles.footer}>
        <Link href={getMarkdownUrl(GUIDE_HREF)}>Open this guide as Markdown</Link>
      </p>
    </section>
  );
}
