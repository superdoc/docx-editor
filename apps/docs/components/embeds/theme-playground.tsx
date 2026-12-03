'use client';

import { DynamicCodeBlock } from 'fumadocs-ui/components/dynamic-codeblock';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { SurfaceHandle, UIConfig } from 'superdoc';
import type { ZoomSlice } from 'superdoc/ui';
import {
  CORE_COLOR_CONTROLS,
  CORE_VARIABLES,
  EXAMPLE_THEME_NAME,
  FONT_OPTIONS,
  LIGHT_DEFAULTS,
  RADIUS_OPTIONS,
  THEME_PLAYGROUND_PRESETS,
  definedValues,
  effectiveValues,
  isHexColor,
  presetClassName,
  renderThemeCode,
  themeClassList,
  toHexColor,
  toThemeConfig,
  type CoreValueKey,
  type CoreValues,
  type ThemeAppearance,
  type ThemeDraft,
  type ThemePresetId,
} from '@/lib/theme-playground';
import { CollapsibleEditorPreview } from './collapsible-editor-preview';
import { EditorDemoViewControls } from './editor-demo-view-controls';
import { EDITOR_DEMO_FIT_WIDTH_PADDING, fitRuntimeEditorToWidth } from './editor-demo-zoom';
import { loadRuntime, type SuperDocConstructor, type SuperDocInstance } from './superdoc-runtime';

const DEMO_DOCUMENT = '/fixtures/comments-sample.docx';
const THEME_NAME = 'docs-playground';
const NARROW_DEMO_WIDTH = 520;
const INITIAL_ZOOM = {
  max: 200,
  min: 10,
  fitWidth: { min: 10, max: 200 },
  mode: 'manual',
  value: 80,
} satisfies ZoomSlice;
const READY_MESSAGE = 'Change a value, open a toolbar menu or the dialog, or select a comment.';

type DemoState = 'idle' | 'loading' | 'ready' | 'error';
type CodeView = 'ts' | 'css';

const INITIAL_DRAFT: ThemeDraft = {
  preset: 'none',
  appearance: 'light',
  values: { action: '#4f46e5', bg: '#f8fafc', text: '#1e293b', border: '#cbd5e1', radius: '8px' },
  toolbarOverride: false,
};

function HexColorInput({
  disabled,
  label,
  value,
  onChange,
}: {
  disabled: boolean;
  label: string;
  value: string;
  onChange(value: string): void;
}) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  const valid = isHexColor(text);
  return (
    <input
      aria-label={`${label} hex color`}
      aria-invalid={!valid}
      disabled={disabled}
      maxLength={7}
      spellCheck={false}
      title='Use a six-digit hex color, such as #1355ff.'
      type='text'
      value={text}
      onChange={(event) => {
        const next = event.currentTarget.value;
        setText(next);
        if (isHexColor(next)) onChange(next.toLowerCase());
      }}
      onBlur={() => setText(value)}
    />
  );
}

function SegmentedControl<T extends string>({
  disabled,
  label,
  options,
  unavailable,
  value,
  onChange,
}: {
  disabled: boolean;
  label: string;
  options: readonly { id: T; label: string }[];
  unavailable?: ReadonlySet<string>;
  value: T;
  onChange(value: T): void;
}) {
  return (
    <div className='sd-theme-playground-choice'>
      <span>{label}</span>
      <div className='sd-theme-playground-presets' role='group' aria-label={label}>
        {options.map((option) => (
          <button
            aria-pressed={value === option.id}
            disabled={disabled || unavailable?.has(option.id)}
            key={option.id}
            onClick={() => onChange(option.id)}
            title={unavailable?.has(option.id) ? 'Not included in the SuperDoc version this page loads.' : undefined}
            type='button'
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}

const APPEARANCES = [
  { id: 'light', label: 'Light' },
  { id: 'dark', label: 'Dark' },
] as const satisfies readonly { id: ThemeAppearance; label: string }[];

const CODE_VIEWS = [
  { id: 'ts', label: 'createTheme' },
  { id: 'css', label: 'CSS' },
] as const satisfies readonly { id: CodeView; label: string }[];

function withoutPageTheme<T>(appliedClasses: readonly string[], read: () => T): T {
  const root = document.documentElement;
  root.classList.remove(...appliedClasses);
  try {
    return read();
  } finally {
    root.classList.add(...appliedClasses);
  }
}

function findMissingPresets(): ReadonlySet<string> {
  const base = document.createElement('div');
  const probe = document.createElement('div');
  base.hidden = true;
  probe.hidden = true;
  document.body.append(base, probe);
  const baseStyle = getComputedStyle(base);
  const missing = new Set<string>();
  for (const preset of THEME_PLAYGROUND_PRESETS) {
    if (!preset.className) continue;
    probe.className = preset.className;
    const style = getComputedStyle(probe);
    const differs = preset.tokens.some((token) => style.getPropertyValue(token) !== baseStyle.getPropertyValue(token));
    if (!differs) missing.add(preset.id);
  }
  base.remove();
  probe.remove();
  return missing;
}

function readPresetDefaults(preset: ThemePresetId): CoreValues {
  const probe = document.createElement('div');
  probe.hidden = true;
  const className = presetClassName(preset);
  if (className) probe.className = className;
  document.body.append(probe);
  const style = getComputedStyle(probe);
  const read = (key: CoreValueKey) => style.getPropertyValue(CORE_VARIABLES[key]).trim() || LIGHT_DEFAULTS[key];
  const color = (key: CoreValueKey) => toHexColor(read(key)) ?? LIGHT_DEFAULTS[key];
  const defaults: CoreValues = {
    action: color('action'),
    bg: color('bg'),
    text: color('text'),
    border: color('border'),
    radius: read('radius'),
    font: read('font'),
  };
  probe.remove();
  return defaults;
}

export function ThemePlayground() {
  const rootRef = useRef<HTMLElement>(null);
  const toolbarRef = useRef<HTMLDivElement>(null);
  const mountRef = useRef<HTMLDivElement>(null);
  const instanceRef = useRef<SuperDocInstance | null>(null);
  const dialogRef = useRef<SurfaceHandle | null>(null);
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [isPreviewExpanded, setIsPreviewExpanded] = useState(true);
  const openDialogButtonRef = useRef<HTMLButtonElement>(null);
  const restoreOpenerFocusRef = useRef(false);
  const readyRef = useRef(false);
  const cleanupRef = useRef<(() => void) | null>(null);
  const appliedClassesRef = useRef<string[]>([]);
  const ownsFullscreenRef = useRef(false);
  const loadIdRef = useRef(0);
  const mountedRef = useRef(true);
  const zoomRef = useRef<ZoomSlice>(INITIAL_ZOOM);

  const [runtime, setRuntime] = useState<SuperDocConstructor | null>(null);
  const [draft, setDraft] = useState<ThemeDraft>(INITIAL_DRAFT);
  const [presetDefaults, setPresetDefaults] = useState<CoreValues>(LIGHT_DEFAULTS);
  const [missingPresets, setMissingPresets] = useState<ReadonlySet<string>>(new Set());
  const [state, setState] = useState<DemoState>('idle');
  const [error, setError] = useState('');
  const [message, setMessage] = useState(READY_MESSAGE);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [zoom, setZoom] = useState<ZoomSlice>(INITIAL_ZOOM);
  const [codeView, setCodeView] = useState<CodeView>('ts');

  const previewConfig = useMemo(() => toThemeConfig(draft, THEME_NAME), [draft]);
  const values = useMemo(() => effectiveValues(draft, presetDefaults), [draft, presetDefaults]);
  const generatedCode = useMemo(() => renderThemeCode(draft), [draft]);
  const generatedCss = useMemo(
    () => (runtime ? runtime.buildTheme(toThemeConfig(draft, EXAMPLE_THEME_NAME)).css : ''),
    [draft, runtime],
  );
  const uiFont = draft.values.font;
  const uiFontRef = useRef(uiFont);
  uiFontRef.current = uiFont;

  const removeTheme = useCallback(() => {
    const root = document.documentElement;
    root.classList.remove(...appliedClassesRef.current);
    root.removeAttribute('data-sd-theme-active');
    document.querySelector(`[data-sd-theme="sd-theme-${THEME_NAME}"]`)?.remove();
    appliedClassesRef.current = [];
  }, []);

  const applyTheme = useCallback(
    (loaded: SuperDocConstructor) => {
      const hasDeclarations = loaded.buildTheme(previewConfig).css !== '';
      if (!hasDeclarations) document.querySelector(`[data-sd-theme="sd-theme-${THEME_NAME}"]`)?.remove();
      const themeClass = hasDeclarations ? loaded.createTheme(previewConfig) : null;
      const preset = presetClassName(draft.preset);
      const next = [preset, themeClass].filter((name): name is string => Boolean(name));
      const root = document.documentElement;
      root.classList.remove(...appliedClassesRef.current.filter((name) => !next.includes(name)));
      root.classList.add(...next);
      root.setAttribute('data-sd-theme-active', '');
      appliedClassesRef.current = next;
    },
    [draft.preset, previewConfig],
  );

  const teardown = useCallback(() => {
    cleanupRef.current?.();
    cleanupRef.current = null;
    dialogRef.current?.close('destroyed');
    dialogRef.current = null;
    setIsDialogOpen(false);
    instanceRef.current?.destroy();
    instanceRef.current = null;
  }, []);

  const start = useCallback(
    async (edited?: File) => {
      const loadId = (loadIdRef.current += 1);
      readyRef.current = false;
      const isCurrent = () => mountedRef.current && loadId === loadIdRef.current;
      const toolbar = toolbarRef.current;

      teardown();
      setState('loading');
      setError('');
      setMessage('Loading the document…');
      zoomRef.current = INITIAL_ZOOM;
      setZoom(INITIAL_ZOOM);

      if (!toolbar || !mountRef.current) {
        setState('error');
        setError('The theme example could not be mounted.');
        return;
      }

      try {
        const loaded = await loadRuntime();
        if (!isCurrent() || !mountRef.current) return;

        setRuntime(() => loaded);

        const editorUi = {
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

        const instance = new loaded({
          selector: mountRef.current,
          document: edited ?? DEMO_DOCUMENT,
          documentMode: 'editing',
          ui: editorUi,
          uiDisplayFallbackFont: uiFontRef.current,
          user: { name: 'Docs visitor', email: 'docs@example.com' },
          zoom: {
            mode: 'manual',
            fitWidth: {
              min: INITIAL_ZOOM.min,
              max: INITIAL_ZOOM.max,
              padding: EDITOR_DEMO_FIT_WIDTH_PADDING,
            },
          },
          onReady: ({ superdoc }) => {
            if (!isCurrent()) return;
            if ((rootRef.current?.clientWidth ?? NARROW_DEMO_WIDTH) < NARROW_DEMO_WIDTH) {
              const fitWhenMeasured = (attempt: number) => {
                if (!isCurrent() || fitRuntimeEditorToWidth(superdoc) || attempt >= 10) return;
                requestAnimationFrame(() => fitWhenMeasured(attempt + 1));
              };
              fitWhenMeasured(0);
            } else {
              superdoc.ui.zoom.set(INITIAL_ZOOM.value);
            }
            readyRef.current = true;
            setState('ready');
            setMessage(READY_MESSAGE);
          },
          onContentError: () => {
            if (!isCurrent()) return;
            if (readyRef.current) {
              setMessage('The Editor could not apply that change. Your edits are still here.');
              return;
            }
            teardown();
            setState('error');
            setError('The sample document could not be read.');
          },
          onException: () => {
            if (isCurrent()) setMessage('The Editor reported a runtime error.');
          },
        });
        instanceRef.current = instance;

        const stopZoom = instance.ui.zoom.observe((snapshot) => {
          zoomRef.current = snapshot;
          if (isCurrent()) setZoom(snapshot);
        });
        cleanupRef.current = stopZoom;

        if (!isCurrent()) teardown();
      } catch (cause) {
        if (!isCurrent()) return;
        teardown();
        setState('error');
        setError(cause instanceof Error ? cause.message : 'The theme example could not start.');
      }
    },
    [teardown],
  );

  useEffect(() => {
    if (runtime) applyTheme(runtime);
  }, [applyTheme, runtime]);

  useEffect(() => {
    if (!runtime) return;
    setPresetDefaults(withoutPageTheme(appliedClassesRef.current, () => readPresetDefaults(draft.preset)));
  }, [draft.preset, runtime]);

  useEffect(() => {
    if (runtime) setMissingPresets(withoutPageTheme(appliedClassesRef.current, findMissingPresets));
  }, [runtime]);

  const startedFontRef = useRef(uiFont);
  useEffect(() => {
    if (startedFontRef.current === uiFont) return;
    startedFontRef.current = uiFont;
    const instance = instanceRef.current;
    if (!readyRef.current || !instance) return;
    setMessage('Applying the font…');
    instance
      .export({ triggerDownload: false })
      .then((exported) => {
        if (instanceRef.current !== instance) return;
        if (!(exported instanceof Blob)) throw new Error('The edited document could not be read.');
        void start(new File([exported], 'theme-playground.docx', { type: exported.type }));
      })
      .catch(() => {
        if (instanceRef.current === instance) setMessage('The font could not be applied without losing your edits.');
      });
  }, [start, uiFont]);

  useEffect(() => {
    const node = rootRef.current;
    if (!node || state !== 'idle') return;

    if (typeof IntersectionObserver === 'undefined') {
      void start();
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        observer.disconnect();
        void start();
      },
      { rootMargin: '240px 0px' },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [start, state]);

  useEffect(() => {
    mountedRef.current = true;

    const syncFullscreen = () => {
      const root = rootRef.current;
      const active = document.fullscreenElement === document.documentElement && root?.dataset.fullscreen === 'true';
      ownsFullscreenRef.current = active;
      if (!active && root) delete root.dataset.fullscreen;
      setIsFullscreen(active);
    };
    document.addEventListener('fullscreenchange', syncFullscreen);

    return () => {
      mountedRef.current = false;
      loadIdRef.current += 1;
      document.removeEventListener('fullscreenchange', syncFullscreen);
      if (ownsFullscreenRef.current && document.fullscreenElement === document.documentElement) {
        ownsFullscreenRef.current = false;
        void document.exitFullscreen().catch(() => {});
      }
      teardown();
      removeTheme();
    };
  }, [removeTheme, teardown]);

  function updateDraft(patch: Partial<ThemeDraft>) {
    setDraft((current) => ({ ...current, ...patch }));
  }

  function updateValue(key: CoreValueKey, value: string) {
    setDraft((current) => ({ ...current, values: definedValues({ ...current.values, [key]: value }) }));
  }

  function selectPreset(preset: ThemePresetId) {
    updateDraft({ preset, values: {}, ...(preset === 'none' ? {} : { appearance: 'light' as const }) });
  }

  function selectAppearance(appearance: ThemeAppearance) {
    setDraft((current) => ({
      ...current,
      appearance,
      preset: appearance === 'dark' ? 'none' : current.preset,
      values: definedValues({ radius: current.values.radius, font: current.values.font }),
    }));
  }

  function openDialog() {
    const instance = instanceRef.current;
    if (!instance) return;

    dialogRef.current?.close('replaced');
    const handle = instance.openSurface({
      mode: 'dialog',
      title: 'Theme reaches this dialog',
      render: ({ container, close }) => {
        const description = document.createElement('p');
        description.className = 'sd-theme-playground-dialog-copy';
        description.textContent = 'This surface is mounted under document.body and inherits the same semantic tokens.';

        const done = document.createElement('button');
        done.className = 'sd-theme-playground-dialog-button';
        done.type = 'button';
        done.textContent = 'Done';

        const closeDialog = () => close('done');
        done.addEventListener('click', closeDialog);
        container.append(description, done);

        return {
          destroy() {
            done.removeEventListener('click', closeDialog);
          },
        };
      },
    });

    document.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Escape' }));

    dialogRef.current = handle;
    setIsDialogOpen(true);
    setMessage('The dialog uses the same theme even though it is mounted under document.body.');
    void handle.result.then(() => {
      if (dialogRef.current !== handle) return;
      dialogRef.current = null;
      setIsDialogOpen(false);
      restoreOpenerFocusRef.current = true;
    });
  }

  useLayoutEffect(() => {
    if (isDialogOpen || !restoreOpenerFocusRef.current) return;
    restoreOpenerFocusRef.current = false;
    openDialogButtonRef.current?.focus();
  }, [isDialogOpen]);

  function changeZoom(direction: -1 | 1) {
    const current = zoomRef.current;
    const next = Math.max(1, current.value + direction * 10);
    instanceRef.current?.ui.zoom.set(next);
  }

  function fitToWidth() {
    if (instanceRef.current) fitRuntimeEditorToWidth(instanceRef.current);
  }

  async function toggleFullscreen() {
    const root = rootRef.current;
    if (!root) return;

    if (document.fullscreenElement === document.documentElement && root.dataset.fullscreen === 'true') {
      await document.exitFullscreen();
      return;
    }

    root.dataset.fullscreen = 'true';
    try {
      await document.documentElement.requestFullscreen();
      if (!mountedRef.current) {
        void document.exitFullscreen().catch(() => {});
        return;
      }
      ownsFullscreenRef.current = true;
    } catch {
      ownsFullscreenRef.current = false;
      delete root.dataset.fullscreen;
      setMessage('Fullscreen could not start in this browser.');
    }
  }

  function collapseDemo() {
    dialogRef.current?.close('collapsed');
    mountRef.current?.scrollTo({ top: 0 });
  }

  const controlsReady = state === 'ready';
  const cssOutput =
    generatedCss || (runtime ? 'The selected values match the defaults.' : 'Loading the SuperDoc runtime…');
  const radiusOptions: readonly string[] = RADIUS_OPTIONS.includes(values.radius as (typeof RADIUS_OPTIONS)[number])
    ? RADIUS_OPTIONS
    : [values.radius, ...RADIUS_OPTIONS];

  return (
    <figure className='sd-theme-playground' data-state={state} data-theme-playground ref={rootRef}>
      <CollapsibleEditorPreview
        className='sd-theme-playground-preview'
        contentClassName='sd-theme-playground-workspace'
        defaultExpanded
        expandedMaxHeight='90rem'
        onCollapse={collapseDemo}
        onExpandedChange={setIsPreviewExpanded}
        toggleDisabled={isDialogOpen}
      >
        <div className='sd-theme-playground-controls' inert={isDialogOpen}>
          <div className='sd-theme-playground-choices'>
            <SegmentedControl
              disabled={!controlsReady}
              label='Preset'
              onChange={selectPreset}
              options={THEME_PLAYGROUND_PRESETS}
              unavailable={missingPresets}
              value={draft.preset}
            />
            <SegmentedControl
              disabled={!controlsReady}
              label='Appearance'
              onChange={selectAppearance}
              options={APPEARANCES}
              value={draft.appearance}
            />
          </div>

          <div className='sd-theme-playground-tokens'>
            {CORE_COLOR_CONTROLS.map(({ key, label }) => (
              <div className='sd-theme-playground-token' role='group' aria-label={label} key={key}>
                <span>{label}</span>
                <input
                  aria-label={`${label} color`}
                  disabled={!controlsReady}
                  onChange={(event) => updateValue(key, event.target.value)}
                  type='color'
                  value={values[key]}
                />
                <HexColorInput
                  disabled={!controlsReady}
                  label={label}
                  value={values[key]}
                  onChange={(value) => updateValue(key, value)}
                />
              </div>
            ))}
            <label>
              <span>Radius</span>
              <select
                aria-label='Border radius'
                disabled={!controlsReady}
                onChange={(event) => updateValue('radius', event.target.value)}
                value={values.radius}
              >
                {radiusOptions.map((radius) => (
                  <option key={radius} value={radius}>
                    {radius}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span>Font</span>
              <select
                aria-label='Interface font'
                disabled={!controlsReady}
                onChange={(event) => updateValue('font', event.target.value)}
                value={uiFont ?? ''}
              >
                <option value=''>Default</option>
                {FONT_OPTIONS.map((font) => (
                  <option key={font.value} value={font.value}>
                    {font.label}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className='sd-theme-playground-actions'>
            <label className='sd-theme-playground-toolbar-toggle'>
              <input
                checked={draft.toolbarOverride}
                disabled={!controlsReady}
                onChange={(event) => updateDraft({ toolbarOverride: event.target.checked })}
                type='checkbox'
              />
              Toolbar override
            </label>
            <button disabled={!controlsReady} onClick={() => updateDraft({ values: {} })} type='button'>
              Reset values
            </button>
            <button
              disabled={!controlsReady || !isPreviewExpanded}
              onClick={openDialog}
              ref={openDialogButtonRef}
              type='button'
            >
              Open dialog
            </button>
            <output aria-live='polite'>{message}</output>
          </div>
        </div>

        <div className='sd-theme-playground-editor-header'>
          <span>SuperDoc UI</span>
          <EditorDemoViewControls
            disabled={!controlsReady || isDialogOpen || !isPreviewExpanded}
            fitActive={zoom.mode === 'fit-width'}
            isFullscreen={isFullscreen}
            onFit={fitToWidth}
            onFullscreen={() => void toggleFullscreen()}
            onZoom={changeZoom}
            zoom={zoom}
          />
        </div>
        <div className='sd-theme-playground-toolbar' inert={isDialogOpen} ref={toolbarRef} />

        {error ? (
          <div className='sd-theme-playground-error' role='alert'>
            <p>{error}</p>
            <button onClick={() => void start()} type='button'>
              Try again
            </button>
          </div>
        ) : null}

        <div className='sd-theme-playground-canvas' ref={mountRef} />
        <div className='sd-theme-playground-output' inert={isDialogOpen}>
          <SegmentedControl
            disabled={false}
            label='Copy as'
            onChange={(view: CodeView) => setCodeView(view)}
            options={CODE_VIEWS}
            value={codeView}
          />
          {codeView === 'ts' ? (
            <DynamicCodeBlock
              code={generatedCode}
              codeblock={{ className: 'sd-theme-playground-code', title: 'theme.ts' }}
              lang='ts'
            />
          ) : (
            <>
              <p className='sd-theme-playground-output-note'>
                Load this after <code>superdoc/style.css</code>, then add{' '}
                <code>{`class="${themeClassList(draft)}"`}</code> to <code>&lt;html&gt;</code>.
              </p>
              <DynamicCodeBlock
                code={cssOutput}
                codeblock={{ className: 'sd-theme-playground-code', title: 'theme.css' }}
                lang={generatedCss ? 'css' : 'text'}
              />
            </>
          )}
        </div>
      </CollapsibleEditorPreview>
    </figure>
  );
}
