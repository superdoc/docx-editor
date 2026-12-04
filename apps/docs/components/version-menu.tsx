'use client';

import { useEffect, useRef, useState } from 'react';
import { ChevronDown, ExternalLink } from 'lucide-react';
import { archiveOrigin } from '@/lib/site-url';

export function VersionMenu() {
  const [open, setOpen] = useState(false);
  const container = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;

    const onPointerDown = (event: MouseEvent) => {
      if (!(event.target instanceof Node) || !container.current?.contains(event.target)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setOpen(false);
      trigger.current?.focus();
    };

    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  return (
    <div className='sd-version' ref={container}>
      <button
        className='sd-version-trigger'
        ref={trigger}
        type='button'
        aria-expanded={open}
        aria-label='Documentation version: SuperDoc v2'
        onClick={() => setOpen((wasOpen) => !wasOpen)}
      >
        v2
        <ChevronDown className='sd-version-chevron' aria-hidden='true' />
      </button>

      {open ? (
        <div className='sd-version-panel'>
          <a className='sd-version-link' href={archiveOrigin}>
            Switch to v1 docs
            <ExternalLink className='sd-version-external' aria-hidden='true' />
          </a>
        </div>
      ) : null}
    </div>
  );
}
