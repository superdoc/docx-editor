'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { UIConfig } from 'superdoc';
import { CollapsibleEditorPreview } from './collapsible-editor-preview';
import { EDITOR_DEMO_FIT_WIDTH_PADDING, fitRuntimeEditorToWidth } from './editor-demo-zoom';
import { loadRuntime, type SuperDocInstance } from './superdoc-runtime';

const DEMO_DOCUMENT = '/fixtures/localization-sample.docx';
const SIDEBAR_MIN_WIDTH = 520;

const languages = [
  { id: 'en', label: 'English' },
  { id: 'pt-BR', label: 'Português' },
  { id: 'es', label: 'Español' },
] as const;

type LanguageId = (typeof languages)[number]['id'];
type DemoState = 'idle' | 'loading' | 'ready' | 'error';

export function LocalizationPlayground() {
  const rootRef = useRef<HTMLElement>(null);
  const toolbarRef = useRef<HTMLDivElement>(null);
  const mountRef = useRef<HTMLDivElement>(null);
  const instanceRef = useRef<SuperDocInstance | null>(null);
  const mountedRef = useRef(true);
  const loadIdRef = useRef(0);

  const [locale, setLocale] = useState<LanguageId>('en');
  const [state, setState] = useState<DemoState>('idle');
  const [error, setError] = useState('');

  const teardown = useCallback(() => {
    instanceRef.current?.destroy();
    instanceRef.current = null;
  }, []);

  const start = useCallback(
    async (language: LanguageId) => {
      const loadId = (loadIdRef.current += 1);
      const isCurrent = () => mountedRef.current && loadId === loadIdRef.current;
      const toolbar = toolbarRef.current;

      teardown();
      setLocale(language);
      setState('loading');
      setError('');

      if (!toolbar || !mountRef.current) {
        setState('error');
        setError('The language example could not be mounted.');
        return;
      }

      try {
        const runtime = await loadRuntime();
        if (!isCurrent() || !mountRef.current) return;

        const editorUi = {
          comments: {
            layout: 'auto',
            responsive: { target: rootRef.current ?? undefined, breakpoint: SIDEBAR_MIN_WIDTH },
          },
          loading: false,
          toolbar: {
            container: toolbar,
            groups: {
              left: ['undo', 'redo'],
              center: ['bold', 'italic', 'fontFamily', 'fontSize'],
              right: ['documentMode', 'zoom', 'overflow'],
            },
            responsiveToContainer: true,
          },
        } satisfies UIConfig;

        const instance = new runtime({
          selector: mountRef.current,
          document: DEMO_DOCUMENT,
          documentMode: 'suggesting',
          locale: language,
          ui: editorUi,
          user: { name: 'Docs visitor', email: 'docs@example.com' },
          zoom: {
            mode: 'manual',
            fitWidth: { min: 10, max: 200, padding: EDITOR_DEMO_FIT_WIDTH_PADDING },
          },
          onReady: ({ superdoc }) => {
            if (!isCurrent()) return;
            const fitWhenMeasured = (attempt: number) => {
              if (!isCurrent() || fitRuntimeEditorToWidth(superdoc) || attempt >= 10) return;
              requestAnimationFrame(() => fitWhenMeasured(attempt + 1));
            };
            fitWhenMeasured(0);
            setState('ready');
          },
          onContentError: () => {
            if (!isCurrent()) return;
            teardown();
            setState('error');
            setError('The sample document could not be read.');
          },
          onException: () => {
            if (isCurrent()) setError('The Editor reported a runtime error.');
          },
        });
        instanceRef.current = instance;

        if (!isCurrent()) teardown();
      } catch (cause) {
        if (!isCurrent()) return;
        teardown();
        setState('error');
        setError(cause instanceof Error ? cause.message : 'The language example could not start.');
      }
    },
    [teardown],
  );

  useEffect(() => {
    const node = rootRef.current;
    if (!node || state !== 'idle') return;

    if (typeof IntersectionObserver === 'undefined') {
      void start(locale);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        observer.disconnect();
        void start(locale);
      },
      { rootMargin: '240px 0px' },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [locale, start, state]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      loadIdRef.current += 1;
      teardown();
    };
  }, [teardown]);

  const activeLanguage = languages.find((language) => language.id === locale) ?? languages[0];
  const status =
    state === 'ready'
      ? `Opened with locale: '${activeLanguage.id}'. Right-click the text to read the menu in ${activeLanguage.label}.`
      : state === 'error'
        ? 'The sample is not running.'
        : `Opening the sample in ${activeLanguage.label}…`;

  return (
    <figure className='sd-localization-playground' data-localization-playground data-state={state} ref={rootRef}>
      <CollapsibleEditorPreview
        contentClassName='sd-localization-playground-workspace'
        defaultExpanded
        onCollapse={() => mountRef.current?.scrollTo({ top: 0 })}
      >
        <div className='sd-localization-playground-controls'>
          <div className='sd-localization-playground-languages' role='group' aria-label='Editor language'>
            {languages.map((language) => (
              <button
                aria-pressed={locale === language.id}
                key={language.id}
                lang={language.id}
                onClick={() => void start(language.id)}
                type='button'
              >
                {language.label}
              </button>
            ))}
          </div>
          <output aria-live='polite'>{status}</output>
        </div>

        {error ? (
          <div className='sd-localization-playground-error' role='alert'>
            <p>{error}</p>
            <button onClick={() => void start(locale)} type='button'>
              Try again
            </button>
          </div>
        ) : null}

        <div className='sd-localization-playground-toolbar' ref={toolbarRef} />
        <div className='sd-localization-playground-canvas' ref={mountRef} />
      </CollapsibleEditorPreview>
    </figure>
  );
}
