import type { EditorRuntime, EditorRuntimeId } from './types.js';
import { RUNTIME_ROOT_ATTRIBUTE } from './root-marker.js';

export interface EditorRuntimeRegistryActiveChange {
  readonly previousRuntimeId: EditorRuntimeId | null;
  readonly nextRuntimeId: EditorRuntimeId | null;
  readonly reason: string;
  readonly legacyEditorProjection: unknown | null;
}

type EditorRuntimeRegistryListener = (change: EditorRuntimeRegistryActiveChange) => void;
export type EditorRuntimeRegistryUnsubscribe = () => void;

export class EditorRuntimeRegistry {
  readonly #runtimes = new Map<EditorRuntimeId, EditorRuntime>();
  readonly #rootToId = new Map<HTMLElement, EditorRuntimeId>();
  #activeId: EditorRuntimeId | null = null;
  readonly #listeners = new Set<EditorRuntimeRegistryListener>();

  register(runtime: EditorRuntime): void {
    if (this.#runtimes.has(runtime.id)) {
      throw new Error(`EditorRuntimeRegistry: duplicate runtime id "${runtime.id}"`);
    }
    const root = runtime.root;
    const existingForRoot = root ? this.#rootToId.get(root) : undefined;
    if (existingForRoot !== undefined && existingForRoot !== runtime.id) {
      throw new Error(`EditorRuntimeRegistry: root element already registered to runtime "${existingForRoot}"`);
    }
    this.#runtimes.set(runtime.id, runtime);
    if (root) this.#rootToId.set(root, runtime.id);
  }

  unregister(runtimeId: EditorRuntimeId): boolean {
    const runtime = this.#runtimes.get(runtimeId);
    if (!runtime) return false;

    this.#runtimes.delete(runtimeId);
    if (runtime.root) this.#rootToId.delete(runtime.root);

    if (this.#activeId === runtimeId) {
      this.#activeId = null;
      this.#emit({
        previousRuntimeId: runtimeId,
        nextRuntimeId: null,
        reason: 'active-runtime-unregistered',
        legacyEditorProjection: null,
      });
    }
    return true;
  }

  get(runtimeId: EditorRuntimeId): EditorRuntime | null {
    return this.#runtimes.get(runtimeId) ?? null;
  }

  getAll(): EditorRuntime[] {
    return Array.from(this.#runtimes.values());
  }

  getAllByDocumentId(documentId: string): EditorRuntime[] {
    const matches: EditorRuntime[] = [];
    for (const runtime of this.#runtimes.values()) {
      if (runtime.documentId === documentId) matches.push(runtime);
    }
    return matches;
  }

  getActive(): EditorRuntime | null {
    if (this.#activeId === null) return null;
    return this.#runtimes.get(this.#activeId)!;
  }

  getActiveId(): EditorRuntimeId | null {
    return this.#activeId;
  }

  setActive(runtimeId: EditorRuntimeId | null, reason: string): void {
    if (runtimeId !== null && !this.#runtimes.has(runtimeId)) {
      throw new Error(`EditorRuntimeRegistry: cannot activate unknown runtime "${runtimeId}"`);
    }
    if (runtimeId === this.#activeId) return;

    const previousRuntimeId = this.#activeId;
    this.#activeId = runtimeId;

    let legacyEditorProjection: unknown | null = null;
    if (runtimeId !== null) {
      const runtime = this.#runtimes.get(runtimeId)!;
      legacyEditorProjection = runtime.getLegacyEditorProjection?.() ?? null;
    }

    this.#emit({ previousRuntimeId, nextRuntimeId: runtimeId, reason, legacyEditorProjection });
  }

  resolveFromEventTarget(target: EventTarget | null): EditorRuntime | null {
    const element = target instanceof Element ? target : target instanceof Node ? target.parentElement : null;
    if (!element) return null;
    const host = element.closest(`[${RUNTIME_ROOT_ATTRIBUTE}]`);
    if (!host) return null;
    const id = host.getAttribute(RUNTIME_ROOT_ATTRIBUTE);
    const runtime = id ? this.get(id) : null;
    if (!runtime) return null;
    return runtime.root === host ? runtime : null;
  }

  subscribe(listener: EditorRuntimeRegistryListener): EditorRuntimeRegistryUnsubscribe {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  clear(): void {
    this.#runtimes.clear();
    this.#rootToId.clear();
    this.#activeId = null;
    this.#listeners.clear();
  }

  #emit(change: EditorRuntimeRegistryActiveChange): void {
    for (const listener of Array.from(this.#listeners)) {
      try {
        listener(change);
      } catch {}
    }
  }
}
