import type {
  FontFaceDescriptor,
  FontFaceLoadResult,
  FontFaceRequest,
  FontLoadResult,
  FontLoadStatus,
  RegisteredFace,
  RegisterFaceResult,
  RequiredFace,
} from './types';
import { unicodeCoverageFromCss } from './unicode-coverage';
import { BUNDLED_MANIFEST } from './bundled-manifest';

const BUNDLED_SUBSTITUTE_FAMILIES: ReadonlySet<string> = new Set(BUNDLED_MANIFEST.map((f) => f.family));

export const DEFAULT_FONT_LOAD_TIMEOUT_MS = 3000;

const DEFAULT_PROBE_SIZE = '16px';

export interface FontSetLike {
  add(face: FontFaceLike): void;
  delete?(face: FontFaceLike): boolean;
  load(font: string, text?: string): Promise<FontFaceLike[]>;
  check(font: string, text?: string): boolean;
}

export interface FontFaceLike {
  readonly family: string;
  load(): Promise<FontFaceLike>;
  readonly status?: string;
  readonly unicodeRange?: string;
}

export type FontFaceCtor = new (
  family: string,
  source: string | ArrayBuffer | ArrayBufferView,
  descriptors?: FontFaceDescriptors,
) => FontFaceLike;

export interface OwnedFaceDescriptor {
  family: string;
  source: ArrayBuffer | ArrayBufferView;
  weight: '400' | '700';
  style: 'normal' | 'italic';
  unicodeRange?: string;
}

export interface FontRegistryOptions {
  fontSet?: FontSetLike | null;
  FontFaceCtor?: FontFaceCtor | null;
  probeSize?: string;
  scheduleTimeout?: (cb: () => void, ms: number) => unknown;
  cancelTimeout?: (handle: unknown) => void;
}

function quoteFamily(family: string): string {
  return `"${family.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

function canonicalizeFontSource(source: string): string {
  const match = /^\s*url\(\s*([\s\S]*?)\s*\)\s*$/i.exec(source);
  if (!match) return source;
  let inner = match[1].trim();
  if ((inner.startsWith('"') && inner.endsWith('"')) || (inner.startsWith("'") && inner.endsWith("'"))) {
    inner = inner.slice(1, -1);
  }
  return `url(${JSON.stringify(inner)})`;
}

function normalizeFamilyKey(family: string): string {
  return family
    .trim()
    .replace(/^["']|["']$/g, '')
    .toLowerCase();
}

function normalizeWeight(weight: string | number | undefined): '400' | '700' {
  if (weight === undefined) return '400';
  const w = String(weight).trim().toLowerCase();
  if (w === 'bold' || w === 'bolder') return '700';
  const n = Number(w);
  return Number.isFinite(n) && n >= 600 ? '700' : '400';
}

function normalizeStyle(style: string | undefined): 'normal' | 'italic' {
  if (!style) return 'normal';
  const s = style.trim().toLowerCase();
  return s.startsWith('italic') || s.startsWith('oblique') ? 'italic' : 'normal';
}

function faceKeyOf(family: string, weight: '400' | '700', style: 'normal' | 'italic'): string {
  return `${normalizeFamilyKey(family)}|${weight}|${style}`;
}

function faceProbe(family: string, weight: '400' | '700', style: 'normal' | 'italic', size: string): string {
  const stylePart = style === 'italic' ? 'italic ' : '';
  return `${stylePart}${weight} ${size} ${quoteFamily(family)}`;
}

export class FontRegistry {
  readonly #fontSet: FontSetLike | null;
  readonly #FontFaceCtor: FontFaceCtor | null;
  readonly #probeSize: string;
  readonly #scheduleTimeout: (cb: () => void, ms: number) => unknown;
  readonly #cancelTimeout: (handle: unknown) => void;

  readonly #managed = new Map<string, FontFaceLike>();
  readonly #facesByKey = new Map<string, Set<FontFaceLike>>();
  readonly #status = new Map<string, FontLoadStatus>();
  readonly #sources = new Map<string, string[]>();
  readonly #warnedFailures = new Set<string>();
  #warnedBundledSubstituteFailure = false;
  readonly #inflight = new Map<string, Promise<FontLoadResult>>();

  readonly #faceStatus = new Map<string, FontLoadStatus>();
  readonly #faceInflight = new Map<string, Promise<FontFaceLoadResult>>();
  readonly #faceSources = new Map<string, Map<string, { source: string; face?: FontFaceLike }>>();
  readonly #facesByFamily = new Map<string, Set<string>>();
  readonly #providerFaceKeys = new Set<string>();
  readonly #warnedFaceFailures = new Set<string>();

  constructor(options: FontRegistryOptions = {}) {
    this.#fontSet = options.fontSet ?? null;
    this.#FontFaceCtor = options.FontFaceCtor ?? null;
    this.#probeSize = options.probeSize ?? DEFAULT_PROBE_SIZE;
    this.#scheduleTimeout = options.scheduleTimeout ?? ((cb, ms) => globalThis.setTimeout(cb, ms));
    this.#cancelTimeout =
      options.cancelTimeout ?? ((handle) => globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>));
  }

  register(
    descriptor: FontFaceDescriptor,
    options: {
      preserveDescriptors?: boolean;
      allowUnicodeSubsets?: boolean;
      captureFace?: (face: FontFaceLike, request: FontFaceRequest) => void;
    } = {},
  ): RegisterFaceResult {
    const { family, source, descriptors } = descriptor;
    const identitySource = typeof source === 'string' ? canonicalizeFontSource(source) : source;
    const weight = normalizeWeight(descriptors?.weight as string | undefined);
    const style = normalizeStyle(descriptors?.style as string | undefined);
    const key = faceKeyOf(family, weight, style);
    const rangeKey =
      options.allowUnicodeSubsets && descriptors?.unicodeRange
        ? unicodeCoverageFromCss(descriptors.unicodeRange).cssUnicodeRange
        : 'U+0-10FFFF';
    const registeredSources = this.#faceSources.get(key);
    if (typeof identitySource === 'string') {
      const existing = registeredSources?.get(rangeKey);
      const existingSource = existing?.source;
      if (existingSource === identitySource) {
        const face = existing?.face;
        if (face) options.captureFace?.(face, { family, weight, style });
        return { family, status: this.getStatus(family), changed: false };
      }
      if (existingSource !== undefined) {
        throw new Error(
          `[superdoc] font face "${key}" is already registered from a different source ` +
            `("${existingSource}"); a registered face's source cannot be replaced`,
        );
      }
    }
    let registeredFace: FontFaceLike | undefined;
    if (this.#FontFaceCtor && this.#fontSet) {
      const face = new this.#FontFaceCtor(
        family,
        source,
        options.preserveDescriptors ? { ...descriptors } : { ...descriptors, weight, style },
      );
      this.#fontSet.add(face);
      this.#addManagedFace(family, key, face);
      registeredFace = face;
      options.captureFace?.(face, { family, weight, style });
    }
    if (typeof source === 'string') {
      const list = this.#sources.get(family) ?? [];
      if (!list.includes(source)) list.push(source);
      this.#sources.set(family, list);
    }
    if (!this.#status.has(family)) this.#status.set(family, 'unloaded');
    this.#providerFaceKeys.add(key);
    this.#trackFace(family, key);
    if (!this.#faceStatus.has(key)) this.#faceStatus.set(key, 'unloaded');
    if (typeof identitySource === 'string') {
      const sources = registeredSources ?? new Map<string, { source: string; face?: FontFaceLike }>();
      sources.set(rangeKey, { source: identitySource, face: registeredFace });
      this.#faceSources.set(key, sources);
    }
    return { family, status: this.getStatus(family), changed: true };
  }

  #trackFace(family: string, key: string): void {
    const fam = normalizeFamilyKey(family);
    const set = this.#facesByFamily.get(fam) ?? new Set<string>();
    set.add(key);
    this.#facesByFamily.set(fam, set);
  }

  isManaged(family: string): boolean {
    return this.#managed.has(family);
  }

  registerOwnedFace(descriptor: OwnedFaceDescriptor): (() => boolean) | null {
    const { family, source, weight, style, unicodeRange } = descriptor;
    if (!this.#FontFaceCtor || !this.#fontSet) return null;
    const key = faceKeyOf(family, weight, style);
    const face = new this.#FontFaceCtor(family, source, {
      weight,
      style,
      ...(unicodeRange ? { unicodeRange } : {}),
    });
    this.#fontSet.add(face);
    this.#addManagedFace(family, key, face);
    this.#providerFaceKeys.add(key);
    if (!this.#status.has(family)) this.#status.set(family, 'unloaded');
    this.#trackFace(family, key);
    if (!this.#faceStatus.has(key)) this.#faceStatus.set(key, 'unloaded');
    let released = false;
    return () => {
      if (released) return false;
      released = true;
      return this.#removeManagedFace(family, key, face);
    };
  }

  #addManagedFace(family: string, key: string, face: FontFaceLike): void {
    this.#managed.set(family, face);
    let set = this.#facesByKey.get(key);
    if (!set) {
      set = new Set<FontFaceLike>();
      this.#facesByKey.set(key, set);
    }
    set.add(face);
  }

  #removeManagedFace(family: string, key: string, face: FontFaceLike): boolean {
    const set = this.#facesByKey.get(key);
    if (!set || !set.delete(face)) return false;
    if (typeof this.#fontSet?.delete === 'function') this.#fontSet.delete(face);
    if (set.size > 0) return true;
    this.#facesByKey.delete(key);
    this.#providerFaceKeys.delete(key);
    this.#faceStatus.delete(key);
    this.#faceSources.delete(key);
    const fam = normalizeFamilyKey(family);
    const keys = this.#facesByFamily.get(fam);
    if (keys) {
      keys.delete(key);
      if (keys.size === 0) {
        this.#facesByFamily.delete(fam);
        this.#managed.delete(family);
        this.#status.delete(family);
        this.#sources.delete(family);
      }
    }
    return true;
  }

  getStatus(family: string): FontLoadStatus {
    const statuses: FontLoadStatus[] = [];
    const faceKeys = this.#facesByFamily.get(normalizeFamilyKey(family));
    if (faceKeys) for (const k of faceKeys) statuses.push(this.#faceStatus.get(k) ?? 'unloaded');
    const legacy = this.#status.get(family);
    if (legacy) statuses.push(legacy);
    if (statuses.length === 0) return 'unloaded';
    const priority: FontLoadStatus[] = ['failed', 'timed_out', 'fallback_used', 'loaded', 'loading', 'unloaded'];
    for (const s of priority) if (statuses.includes(s)) return s;
    return 'unloaded';
  }

  hasFace(family: string, weight: '400' | '700', style: 'normal' | 'italic'): boolean {
    const key = faceKeyOf(family, weight, style);
    return this.#providerFaceKeys.has(key) && this.#faceStatus.get(key) !== 'failed';
  }

  snapshotFaces(): Pick<FontRegistry, 'hasFace' | 'getFaceStatus'> {
    const providers = new Set(this.#providerFaceKeys);
    const statuses = new Map(this.#faceStatus);
    return Object.freeze({
      hasFace: (family: string, weight: '400' | '700', style: 'normal' | 'italic') => {
        const key = faceKeyOf(family, weight, style);
        return providers.has(key) && statuses.get(key) !== 'failed';
      },
      getFaceStatus: (request: FontFaceRequest): FontLoadStatus =>
        statuses.get(faceKeyOf(request.family, request.weight, request.style)) ?? 'unloaded',
    });
  }

  isAvailable(family: string): boolean {
    if (!this.#fontSet) return false;
    try {
      return this.#fontSet.check(`${this.#probeSize} ${quoteFamily(family)}`);
    } catch {
      return false;
    }
  }

  awaitFace(family: string, timeoutMs: number = DEFAULT_FONT_LOAD_TIMEOUT_MS): Promise<FontLoadResult> {
    if (this.#status.get(family) === 'loaded') {
      return Promise.resolve({ family, status: 'loaded' });
    }
    const existing = this.#inflight.get(family);
    if (existing) return existing;

    const probe = this.#loadOne(family, timeoutMs).finally(() => {
      this.#inflight.delete(family);
    });
    this.#inflight.set(family, probe);
    return probe;
  }

  async awaitFaces(families: Iterable<string>, options: { timeoutMs?: number } = {}): Promise<FontLoadResult[]> {
    const unique = [...new Set(families)];
    const timeoutMs = options.timeoutMs ?? DEFAULT_FONT_LOAD_TIMEOUT_MS;
    return Promise.all(unique.map((family) => this.awaitFace(family, timeoutMs)));
  }

  getRequiredFaces(families: Iterable<string>, timeoutMs: number = DEFAULT_FONT_LOAD_TIMEOUT_MS): RequiredFace[] {
    return [...new Set(families)].map((family) => ({
      family,
      status: this.getStatus(family),
      ready: this.awaitFace(family, timeoutMs),
    }));
  }

  getStates(): RegisteredFace[] {
    return [...this.#status.entries()].map(([family, status]) => ({ family, status }));
  }

  getFaceStatus(request: FontFaceRequest): FontLoadStatus {
    return this.#faceStatus.get(faceKeyOf(request.family, request.weight, request.style)) ?? 'unloaded';
  }

  awaitFaceRequest(
    request: FontFaceRequest,
    timeoutMs: number = DEFAULT_FONT_LOAD_TIMEOUT_MS,
  ): Promise<FontFaceLoadResult> {
    const key = faceKeyOf(request.family, request.weight, request.style);
    if (this.#faceStatus.get(key) === 'loaded') {
      return Promise.resolve({ request, status: 'loaded' });
    }
    const existing = this.#faceInflight.get(key);
    if (existing) return existing;
    const probe = this.#loadOneFace(request, key, timeoutMs).finally(() => {
      this.#faceInflight.delete(key);
    });
    this.#faceInflight.set(key, probe);
    return probe;
  }

  async awaitFaceRequests(
    requests: Iterable<FontFaceRequest>,
    options: { timeoutMs?: number } = {},
  ): Promise<FontFaceLoadResult[]> {
    const timeoutMs = options.timeoutMs ?? DEFAULT_FONT_LOAD_TIMEOUT_MS;
    const byKey = new Map<string, FontFaceRequest>();
    for (const r of requests) {
      const key = faceKeyOf(r.family, r.weight, r.style);
      const existing = byKey.get(key);
      if (!existing) {
        byKey.set(key, { ...r });
        continue;
      }
      if (r.text) {
        const characters = new Set(existing.text ?? '');
        for (const character of r.text) characters.add(character);
        existing.text = [...characters].join('');
      }
    }
    return Promise.all([...byKey.values()].map((r) => this.awaitFaceRequest(r, timeoutMs)));
  }

  async #loadOneFace(request: FontFaceRequest, key: string, timeoutMs: number): Promise<FontFaceLoadResult> {
    this.#trackFace(request.family, key);
    const fontSet = this.#fontSet;
    if (!fontSet) {
      this.#faceStatus.set(key, 'fallback_used');
      return { request, status: 'fallback_used' };
    }
    const managedFaces = this.#facesByKey.get(key);
    if (managedFaces?.size && [...managedFaces].every((face) => face.status === 'error')) {
      this.#faceStatus.set(key, 'failed');
      this.#warnFaceFailureOnce(request, key);
      return { request, status: 'failed' };
    }
    this.#faceStatus.set(key, 'loading');
    const probe = faceProbe(request.family, request.weight, request.style, this.#probeSize);
    const TIMEOUT = Symbol('timeout');
    let handle: unknown;
    const timeout = new Promise<typeof TIMEOUT>((resolve) => {
      handle = this.#scheduleTimeout(() => resolve(TIMEOUT), timeoutMs);
    });
    try {
      const settled = await Promise.race([fontSet.load(probe, request.text), timeout]);
      if (settled === TIMEOUT) {
        this.#faceStatus.set(key, 'timed_out');
        return { request, status: 'timed_out' };
      }
      const faces = settled as FontFaceLike[];
      const status: FontLoadStatus = faces.length > 0 ? 'loaded' : 'fallback_used';
      this.#faceStatus.set(key, status);
      return { request, status };
    } catch {
      this.#faceStatus.set(key, 'failed');
      this.#warnFaceFailureOnce(request, key);
      return { request, status: 'failed' };
    } finally {
      this.#cancelTimeout(handle);
    }
  }

  #warnFaceFailureOnce(request: FontFaceRequest, key: string): void {
    if (BUNDLED_SUBSTITUTE_FAMILIES.has(request.family)) {
      this.#warnBundledSubstituteFailureOnce(request.family);
      return;
    }
    if (this.#warnedFaceFailures.has(key)) return;
    this.#warnedFaceFailures.add(key);
    const src = [...(this.#faceSources.get(key)?.values() ?? [])].map((entry) => entry.source).join(', ');
    const detail = src ? ` from ${src}` : '';
    console.warn(
      `[superdoc] font face failed to load: "${request.family}" ${request.weight} ${request.style}${detail}. ` +
        `Check fonts.assetBaseUrl / fonts.resolveAssetUrl so the bundled .woff2 are served.`,
    );
  }

  async #loadOne(family: string, timeoutMs: number): Promise<FontLoadResult> {
    const fontSet = this.#fontSet;
    if (!fontSet) {
      this.#status.set(family, 'fallback_used');
      return { family, status: 'fallback_used' };
    }

    this.#status.set(family, 'loading');
    const probe = `${this.#probeSize} ${quoteFamily(family)}`;

    const TIMEOUT = Symbol('timeout');
    let handle: unknown;
    const timeout = new Promise<typeof TIMEOUT>((resolve) => {
      handle = this.#scheduleTimeout(() => resolve(TIMEOUT), timeoutMs);
    });

    try {
      const settled = await Promise.race([fontSet.load(probe), timeout]);
      if (settled === TIMEOUT) {
        this.#status.set(family, 'timed_out');
        return { family, status: 'timed_out' };
      }
      const faces = settled as FontFaceLike[];
      const status: FontLoadStatus = faces.length > 0 ? 'loaded' : 'fallback_used';
      this.#status.set(family, status);
      return { family, status };
    } catch {
      this.#status.set(family, 'failed');
      this.#warnLoadFailureOnce(family);
      return { family, status: 'failed' };
    } finally {
      this.#cancelTimeout(handle);
    }
  }

  #warnLoadFailureOnce(family: string): void {
    if (BUNDLED_SUBSTITUTE_FAMILIES.has(family)) {
      this.#warnBundledSubstituteFailureOnce(family);
      return;
    }
    if (this.#warnedFailures.has(family)) return;
    this.#warnedFailures.add(family);
    const sources = this.#sources.get(family);
    const detail = sources && sources.length ? ` from ${sources.join(', ')}` : '';

    console.warn(
      `[superdoc] font asset failed to load for "${family}"${detail}. ` +
        `Check fonts.assetBaseUrl / fonts.resolveAssetUrl so the bundled .woff2 are served.`,
    );
  }

  #warnBundledSubstituteFailureOnce(family: string): void {
    if (this.#warnedBundledSubstituteFailure) return;
    this.#warnedBundledSubstituteFailure = true;
    console.warn(
      `[superdoc] Bundled fallback fonts failed to load (e.g. "${family}"). Text will render with ` +
        `system fallbacks, so some fonts may look unchanged on machines that lack them. Fix one of:\n` +
        `  - install @superdoc/fonts and pass it:\n` +
        `      import { superdocFonts } from '@superdoc/fonts';\n` +
        `      new SuperDoc({ /* ... */ fonts: superdocFonts });\n` +
        `  - or set fonts.assetBaseUrl / fonts.resolveAssetUrl to where the bundled .woff2 are served.\n` +
        `Docs: https://docs.superdoc.dev/getting-started/fonts`,
    );
  }
}

const registriesByFontSet = new WeakMap<FontSetLike, FontRegistry>();
let domlessRegistry: FontRegistry | null = null;

export function getFontRegistryFor(fontSet: FontSetLike | null, FontFaceCtor: FontFaceCtor | null): FontRegistry {
  if (!fontSet) {
    if (!domlessRegistry) domlessRegistry = new FontRegistry({});
    return domlessRegistry;
  }
  let registry = registriesByFontSet.get(fontSet);
  if (!registry) {
    registry = new FontRegistry({ fontSet, FontFaceCtor });
    registriesByFontSet.set(fontSet, registry);
  }
  return registry;
}

export function getDefaultFontRegistry(): FontRegistry {
  const fontSet = (globalThis as { document?: { fonts?: unknown } }).document?.fonts ?? null;
  const FontFaceCtor = (globalThis as { FontFace?: unknown }).FontFace ?? null;
  return getFontRegistryFor(fontSet as FontSetLike | null, FontFaceCtor as FontFaceCtor | null);
}

export function __resetDefaultFontRegistry(): void {
  domlessRegistry = null;
}
