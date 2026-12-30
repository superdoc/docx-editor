'use client';

import { Download, X } from 'lucide-react';
import Image from 'next/image';
import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { UIConfig } from 'superdoc';
import {
  ratingSlugs,
  testDocumentRenderer,
  type CompatibilityRow,
  type CompatibilityTestDocument,
} from '@/lib/word-compatibility';
import { EDITOR_DEMO_FIT_WIDTH_PADDING } from './editor-demo-zoom';
import { loadRuntime, type SuperDocInstance } from './superdoc-runtime';

type EditorState = 'loading' | 'ready' | 'error';

const ZOOM = { min: 25, max: 150 } as const;
const WORD_IMAGE_SIZE = { width: 1020, height: 1320 } as const;

function WordGlyph() {
  return (
    <svg aria-hidden='true' className='sd-wordcompat-dialog-pane-icon' height='16' viewBox='0 0 16 16' width='16'>
      <rect fill='#185abd' height='14' rx='3' width='14' x='1' y='1' />
      <path
        d='M4 5l1.4 6 1.8-4.6L9 11l1.4-6'
        fill='none'
        stroke='#ffffff'
        strokeLinecap='round'
        strokeLinejoin='round'
        strokeWidth='1.4'
      />
    </svg>
  );
}

type WordCompatibilityTestDocDialogProps = {
  row: CompatibilityRow;
  testDocument: CompatibilityTestDocument;
  open: boolean;
  onClose: () => void;
  onPrevious?: () => void;
  onNext?: () => void;
  onReadyChange?: (ready: boolean) => void;
};

function scaleWordPageLikeWidestPage(width: number | undefined, widest: number) {
  return width && widest > width ? { width: `${(width / widest) * 100}%` } : undefined;
}

function keyStepsRows(target: EventTarget | null, dialog: HTMLElement | null) {
  if (target === document.body) return true;
  if (!dialog || !(target instanceof Element) || !dialog.contains(target)) return false;
  return !target.closest('.sd-wordcompat-dialog-toolbar, .sd-wordcompat-dialog-editor');
}

const BACKDROP_CLASS = 'sd-wordcompat-dialog-backdrop';
const TABBABLE =
  'a[href], button, input, select, textarea, summary, iframe, [tabindex], [contenteditable]:not([contenteditable="false"])';

function makePageInert(): () => void {
  const madeInert: HTMLElement[] = [];
  for (const element of Array.from(document.body.children)) {
    if (!(element instanceof HTMLElement) || element instanceof HTMLScriptElement) continue;
    if (element.classList.contains(BACKDROP_CLASS) || element.inert) continue;
    element.inert = true;
    madeInert.push(element);
  }
  return () => {
    for (const element of madeInert) element.inert = false;
  };
}

function tabbableElements(dialog: HTMLElement): HTMLElement[] {
  return Array.from(dialog.querySelectorAll<HTMLElement>(TABBABLE)).filter(
    (element) =>
      element.tabIndex >= 0 &&
      !element.matches(':disabled') &&
      !element.closest('[inert]') &&
      element.getClientRects().length > 0,
  );
}

function keepTabInDialog(event: KeyboardEvent, dialog: HTMLElement | null) {
  if (!dialog) return;
  const tabbable = tabbableElements(dialog);
  const first = tabbable[0];
  const last = tabbable[tabbable.length - 1];
  if (!first || !last) return;
  const active = document.activeElement;
  const lost = !active || active === document.body;
  if (lost || active === (event.shiftKey ? first : last)) {
    event.preventDefault();
    (event.shiftKey ? last : first).focus();
  }
}

export function WordCompatibilityTestDocDialog({
  row,
  testDocument,
  open,
  onClose,
  onPrevious,
  onNext,
  onReadyChange,
}: WordCompatibilityTestDocDialogProps) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const toolbarRef = useRef<HTMLDivElement>(null);
  const mountRef = useRef<HTMLDivElement>(null);
  const wordRef = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<EditorState>('loading');
  const [error, setError] = useState('');
  const noteId = useId();
  const noteRef = useRef<HTMLParagraphElement>(null);
  const [noteExpanded, setNoteExpanded] = useState(false);
  const [noteClamped, setNoteClamped] = useState(false);
  const handlersRef = useRef({ onClose, onPrevious, onNext, onReadyChange });

  useEffect(() => {
    handlersRef.current = { onClose, onPrevious, onNext, onReadyChange };
  });

  useEffect(() => {
    if (state !== 'ready') return;
    handlersRef.current.onReadyChange?.(true);
    return () => handlersRef.current.onReadyChange?.(false);
  }, [state]);

  useEffect(() => {
    if (!open) return;
    const root = document.documentElement;
    const previousOverflow = root.style.overflow;
    root.style.overflow = 'hidden';
    const restorePage = makePageInert();
    closeRef.current?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      const handlers = handlersRef.current;
      if (event.key === 'Escape') {
        handlers.onClose();
        return;
      }
      if (event.key === 'Tab') {
        keepTabInDialog(event, dialogRef.current);
        return;
      }
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      const step =
        event.key === 'ArrowLeft' ? handlers.onPrevious : event.key === 'ArrowRight' ? handlers.onNext : undefined;
      if (!step || !keyStepsRows(event.target, dialogRef.current)) return;
      event.preventDefault();
      step();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      restorePage();
      root.style.overflow = previousOverflow;
    };
  }, [open]);

  const wordPageCount = testDocument.wordImages.length;
  const [wordPageWidths, setWordPageWidths] = useState<Readonly<Record<string, number>>>({});
  const widestWordPage = Math.max(0, ...testDocument.wordImages.map((image) => wordPageWidths[image] ?? 0));
  const recordWordPageWidth = (image: string, width: number) =>
    setWordPageWidths((widths) => (widths[image] === width ? widths : { ...widths, [image]: width }));

  useEffect(() => {
    const editor = mountRef.current;
    const word = wordRef.current;
    if (state !== 'ready' || wordPageCount < 2 || !editor || !word) return;
    const matchPageGap = () => {
      const pages = editor.querySelectorAll<HTMLElement>('.superdoc-page');
      if (pages.length < 2) return;
      const gap = pages[1].getBoundingClientRect().top - pages[0].getBoundingClientRect().bottom;
      word.style.setProperty('--site-wordcompat-word-page-gap', `${Math.max(0, gap)}px`);
    };
    matchPageGap();
    const observer = new ResizeObserver(matchPageGap);
    observer.observe(editor);
    return () => observer.disconnect();
  }, [state, wordPageCount]);

  useEffect(() => {
    const note = noteRef.current;
    if (!note) return;
    const measure = () => setNoteClamped(note.scrollHeight > note.clientHeight + 1);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(note);
    return () => observer.disconnect();
  }, [row.note]);

  useEffect(() => {
    const editor = mountRef.current;
    const word = wordRef.current;
    if (!editor || !word) return;

    const echoedScrollTops = new Map<HTMLElement, number>();
    const follow = (source: HTMLElement, target: HTMLElement) => () => {
      const moved = echoedScrollTops.get(source);
      echoedScrollTops.delete(source);
      if (moved !== undefined && Math.abs(source.scrollTop - moved) < 1) return;
      const before = target.scrollTop;
      target.scrollTop = source.scrollTop;
      if (target.scrollTop !== before) echoedScrollTops.set(target, target.scrollTop);
    };
    const editorScrolled = follow(editor, word);
    const wordScrolled = follow(word, editor);
    editor.addEventListener('scroll', editorScrolled, { passive: true });
    word.addEventListener('scroll', wordScrolled, { passive: true });
    return () => {
      editor.removeEventListener('scroll', editorScrolled);
      word.removeEventListener('scroll', wordScrolled);
    };
  }, []);

  useEffect(() => {
    let active = true;
    let instance: SuperDocInstance | null = null;
    setState('loading');
    setError('');

    const markError = (payload?: { error?: unknown }) => {
      if (!active) return;
      setState('error');
      setError(payload?.error instanceof Error ? payload.error.message : 'The test document could not be opened.');
    };

    loadRuntime()
      .then((SuperDoc) => {
        const mount = mountRef.current;
        const toolbar = toolbarRef.current;
        if (!active || !mount || !toolbar) return;

        const ui = {
          loading: false,
          toolbar: { container: toolbar, responsiveTo: 'container' },
        } satisfies UIConfig;

        instance = new SuperDoc({
          selector: mount,
          document: testDocument.docx,
          documentMode: 'editing',
          ui,
          zoom: {
            mode: 'fit-width',
            fitWidth: { min: ZOOM.min, max: ZOOM.max, padding: EDITOR_DEMO_FIT_WIDTH_PADDING },
          },
          user: { name: 'Docs visitor', email: 'docs@example.com' },
          onReady: () => {
            if (active) setState('ready');
          },
          onContentError: markError,
          onException: markError,
        });
      })
      .catch((cause: unknown) => markError({ error: cause }));

    return () => {
      active = false;
      instance?.destroy();
    };
  }, [testDocument.docx]);

  const wordLabel = testDocumentRenderer
    ? `${testDocumentRenderer.application} ${testDocumentRenderer.version}`
    : 'Microsoft Word';

  return createPortal(
    <div
      className={BACKDROP_CLASS}
      data-open={open ? '' : undefined}
      inert={!open}
      onMouseDown={(event) => event.target === event.currentTarget && onClose()}
    >
      <div aria-labelledby={titleId} aria-modal='true' className='sd-wordcompat-dialog' ref={dialogRef} role='dialog'>
        <header className='sd-wordcompat-dialog-header'>
          <div className='sd-wordcompat-dialog-heading'>
            <p>Comparison test</p>
            <h2 id={titleId}>{row.feature}</h2>
          </div>
          <div className='sd-wordcompat-dialog-actions'>
            <a download href={testDocument.docx}>
              <Download aria-hidden='true' />
              <span>Download DOCX</span>
            </a>
            <button aria-label='Close' onClick={onClose} ref={closeRef} type='button'>
              <X aria-hidden='true' />
            </button>
          </div>
        </header>
        <div className='sd-wordcompat-dialog-panes'>
          <section aria-label='SuperDoc' className='sd-wordcompat-dialog-pane'>
            <h3>
              <Image
                alt=''
                className='sd-wordcompat-dialog-pane-icon'
                height={80}
                src='/brand/superdoc-mark.webp'
                width={72}
              />
              SuperDoc <span>Web-based editor</span>
            </h3>
            <div className='sd-wordcompat-dialog-toolbar' ref={toolbarRef} />
            <div
              className='sd-wordcompat-dialog-editor sd-wordcompat-dialog-scroller'
              data-state={state}
              ref={mountRef}
            />
            {state === 'ready' ? null : (
              <p className='sd-wordcompat-dialog-status' role={state === 'error' ? 'alert' : 'status'}>
                {state === 'error' ? error : 'Opening the test document…'}
              </p>
            )}
          </section>
          <section aria-label='Microsoft Word' className='sd-wordcompat-dialog-pane'>
            <h3>
              <WordGlyph />
              MS Word <span title={wordLabel}>Desktop screenshot</span>
            </h3>
            <div aria-hidden='true' className='sd-wordcompat-dialog-toolbar-spacer' />
            <div
              aria-label={wordPageCount > 1 ? 'Word pages' : 'Word page'}
              className='sd-wordcompat-dialog-word sd-wordcompat-dialog-scroller'
              ref={wordRef}
              role='group'
              tabIndex={0}
            >
              {testDocument.wordImages.map((image, index) => (
                <img
                  alt={
                    testDocument.wordImages.length > 1
                      ? `Page ${index + 1} of the ${row.feature} test document as ${wordLabel} lays it out.`
                      : `The ${row.feature} test document as ${wordLabel} lays it out.`
                  }
                  height={WORD_IMAGE_SIZE.height}
                  key={image}
                  onLoad={(event) => recordWordPageWidth(image, event.currentTarget.naturalWidth)}
                  src={image}
                  style={scaleWordPageLikeWidestPage(wordPageWidths[image], widestWordPage)}
                  width={WORD_IMAGE_SIZE.width}
                />
              ))}
            </div>
          </section>
        </div>
        <footer className='sd-wordcompat-dialog-summary'>
          <p
            className='sd-wordcompat-dialog-note'
            data-expanded={noteExpanded ? '' : undefined}
            id={noteId}
            ref={noteRef}
          >
            <span
              className='sd-wordcompat-rating'
              data-rating={ratingSlugs[row.ratings.rendering]}
              title={`Editor rendering: ${row.ratings.rendering}`}
            >
              {row.ratings.rendering}
            </span>
            {row.note ? ` ${row.note}` : null}
            {row.apiRefs.length > 0 ? (
              <span aria-label='Document API' className='sd-wordcompat-dialog-api' role='group'>
                {row.apiRefs.map((link) => (
                  <a
                    className='sd-wordcompat-api'
                    href={link.url}
                    key={link.url}
                    rel='noreferrer'
                    target='_blank'
                    title={`Document API reference: ${link.title} (opens in a new tab)`}
                  >
                    {link.title}
                  </a>
                ))}
              </span>
            ) : null}
          </p>
          {noteClamped || noteExpanded ? (
            <button
              aria-controls={noteId}
              aria-expanded={noteExpanded}
              className='sd-wordcompat-dialog-more'
              onClick={() => setNoteExpanded((expanded) => !expanded)}
              type='button'
            >
              {noteExpanded ? 'Less' : 'More'}
            </button>
          ) : null}
        </footer>
      </div>
    </div>,
    document.body,
  );
}
