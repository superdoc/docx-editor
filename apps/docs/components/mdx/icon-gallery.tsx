'use client';

import { Check, Copy } from 'lucide-react';
import { useState } from 'react';
import { iconGallery, iconSurfacesText, type IconGalleryEntry } from '@/lib/icon-gallery';
import styles from './icon-gallery.module.css';

function CopyKey({ id }: { id: string }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(id);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  }

  return (
    <button aria-label={`Copy ${id}`} className={styles.key} onClick={copy} type='button'>
      <code>{id}</code>
      {copied ? <Check aria-hidden='true' /> : <Copy aria-hidden='true' />}
      <span aria-live='polite' className={styles.status}>
        {copied ? 'Copied' : ''}
      </span>
    </button>
  );
}

function Glyph({ svg, className = '' }: { svg?: string; className?: string }) {
  if (!svg) return null;
  return <span className={`${styles.glyph} ${className}`.trim()} dangerouslySetInnerHTML={{ __html: svg }} />;
}

function IconRow({ entry }: { entry: IconGalleryEntry }) {
  return (
    <tr>
      <th scope='row'>
        <CopyKey id={entry.id} />
      </th>
      <td>
        <Glyph className={styles.toolbarGlyph} svg={entry.toolbar} />
      </td>
      <td>
        <Glyph svg={entry.shared} />
      </td>
      <td>{iconSurfacesText(entry)}</td>
    </tr>
  );
}

export function IconGallery() {
  return (
    <div aria-label='Built-in icons' className={`not-prose ${styles.scroll}`} role='region' tabIndex={0}>
      <table className={styles.table}>
        <thead>
          <tr>
            <th scope='col'>
              <code>ui.icons</code> key
            </th>
            <th scope='col'>Toolbar icon</th>
            <th scope='col'>Menu and dialog icon</th>
            <th scope='col'>Appears in</th>
          </tr>
        </thead>
        <tbody>
          {iconGallery.icons.map((entry) => (
            <IconRow entry={entry} key={entry.id} />
          ))}
        </tbody>
      </table>
    </div>
  );
}
