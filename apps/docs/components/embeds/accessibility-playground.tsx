'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Config, UIConfig } from 'superdoc';
import { EDITOR_DEMO_FIT_WIDTH_PADDING } from './editor-demo-zoom';
import { loadRuntime, type SuperDocInstance } from './superdoc-runtime';

const DEMO_DOCUMENT = '/fixtures/getting-started.docx';

const widths = [
  { id: 'full', label: 'Full width', status: 'Full width, page layout. The page shrinks to fit.' },
  {
    id: 'narrow-web',
    label: 'Narrow, web layout',
    status: 'Narrow container, web layout. The text reflows to fit the width; wide tables still scroll sideways.',
  },
  {
    id: 'narrow-page',
    label: 'Narrow, page layout',
    status: 'Narrow container, page layout. The page keeps its printed width and scrolls sideways.',
  },
] as const;

type WidthId = (typeof widths)[number]['id'];
type DemoState = 'idle' | 'loading' | 'ready' | 'error';

function layoutOptions(width: WidthId): Pick<Config, 'viewOptions' | 'zoom'> {
  if (width === 'narrow-web') return { viewOptions: { layout: 'web' } };
  if (width === 'narrow-page') return {};
  return { zoom: { mode: 'fit-width', fitWidth: { min: 10, max: 200, padding: EDITOR_DEMO_FIT_WIDTH_PADDING } } };
}

export function AccessibilityPlayground() {
  const rootRef = useRef<HTMLElement>(null);
  const toolbarRef = useRef<HTMLDivElement>(null);
  const mountRef = useRef<HTMLDivElement>(null);
  const instanceRef = useRef<SuperDocInstance | null>(null);
  const highContrastRef = useRef(false);
  const mountedRef = useRef(true);
  const loadIdRef = useRef(0);

  const [width, setWidth] = useState<WidthId>('full');
  const [highContrast, setHighContrast] = useState(false);
  const [state, setState] = useState<DemoState>('idle');
  const [error, setError] = useState('');

  const teardown = useCallback(() => {
    instanceRef.current?.destroy();
    instanceRef.current = null;
  }, []);

  const start = useCallback(
    async (nextWidth: WidthId) => {
      const loadId = (loadIdRef.current += 1);
      const isCurrent = () => mountedRef.current && loadId === loadIdRef.current;

      teardown();
      setWidth(nextWidth);
      setState('loading');
      setError('');

      try {
        const runtime = await loadRuntime();
        const toolbar = toolbarRef.current;
        const mount = mountRef.current;
        if (!isCurrent()) return;
        if (!toolbar || !mount) throw new Error('The accessibility example could not be mounted.');

        const editorUi = {
          loading: false,
          toolbar: {
            container: toolbar,
            groups: {
              left: ['undo', 'redo'],
              center: ['bold', 'italic', 'fontFamily', 'fontSize'],
              right: ['overflow'],
            },
            responsiveToContainer: true,
          },
        } satisfies UIConfig;

        const instance = new runtime({
          selector: mount,
          document: DEMO_DOCUMENT,
          ui: editorUi,
          user: { name: 'Docs visitor', email: 'docs@example.com' },
          ...layoutOptions(nextWidth),
          onReady: ({ superdoc }) => {
            if (!isCurrent()) return;
            superdoc.setHighContrastMode(highContrastRef.current);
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
        setError(cause instanceof Error ? cause.message : 'The accessibility example could not start.');
      }
    },
    [teardown],
  );

  function toggleHighContrast() {
    const next = !highContrast;
    highContrastRef.current = next;
    setHighContrast(next);
    if (state === 'ready') instanceRef.current?.setHighContrastMode(next);
  }

  useEffect(() => {
    const node = rootRef.current;
    if (!node || state !== 'idle') return;

    if (typeof IntersectionObserver === 'undefined') {
      void start(width);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        observer.disconnect();
        void start(width);
      },
      { rootMargin: '240px 0px' },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [start, state, width]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      loadIdRef.current += 1;
      teardown();
    };
  }, [teardown]);

  const activeWidth = widths.find((option) => option.id === width) ?? widths[0];
  const status =
    state === 'ready'
      ? `${activeWidth.status} ${highContrast ? 'High contrast is on: hover a toolbar button or open a menu.' : 'High contrast is off.'}`
      : state === 'error'
        ? 'The sample is not running.'
        : 'Opening the sample…';

  return (
    <figure
      data-docs-demo='AccessibilityPlayground'
      className='sd-accessibility-playground'
      data-state={state}
      data-width={width}
      ref={rootRef}
    >
      <div className='sd-accessibility-playground-controls'>
        <button
          aria-pressed={highContrast}
          className='sd-accessibility-playground-toggle'
          onClick={toggleHighContrast}
          type='button'
        >
          High contrast
        </button>
        <div className='sd-accessibility-playground-widths' role='group' aria-label='Container width'>
          {widths.map((option) => (
            <button
              aria-pressed={width === option.id}
              key={option.id}
              onClick={() => {
                if (option.id !== width || state === 'error') void start(option.id);
              }}
              type='button'
            >
              {option.label}
            </button>
          ))}
        </div>
        <output aria-live='polite'>{status}</output>
      </div>

      {error ? (
        <div className='sd-accessibility-playground-error' role='alert'>
          <p>{error}</p>
          <button onClick={() => void start(width)} type='button'>
            Try again
          </button>
        </div>
      ) : null}

      <div className='sd-accessibility-playground-stage'>
        <div className='sd-accessibility-playground-frame'>
          <div className='sd-accessibility-playground-toolbar' ref={toolbarRef} />
          <div className='sd-accessibility-playground-canvas' ref={mountRef} />
        </div>
      </div>
    </figure>
  );
}
