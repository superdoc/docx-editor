import type { DocumentBackground, ResolvedPage } from '@superdoc/contracts';
import { validateDerivedRunTextPlane, type DerivedRunTextPlane } from './derived-run-text-plane.js';
import { computeExpectedSdtLabelKeys } from './sdt/boundaries.js';
import {
  dehydratePageContent,
  applyPmReuseDecision,
  hydratePageContent,
  persistentPageVersionKey,
  patchPage,
  planWindowPositionRemap,
  refreshPageShell,
  refreshPageBreakReviewPlacements,
  renderPageShell,
  resolvedPmInteriorVersion,
  sdtLabelSetsEqual,
  type FragmentDomState,
  type PageContentContext,
  type PageDomState,
  type PaintWorkSummary,
} from './page-content.js';

export type DomPainterPersistentScaffoldPage = {
  index: number;
  topPx: number;
  heightPx: number;
  widthPx: number;
  pageNumber?: number;
};

export type DomPainterPersistentScaffold = {
  generation: number;
  pageCount: number;
  gapPx: number;
  totalHeightPx: number;
  pages: readonly DomPainterPersistentScaffoldPage[];
};

export interface DomPainterPersistentPacketSource {
  get(pageIndex: number): ResolvedPage | undefined;
}

export type DomPainterPersistentPageInput = {
  scaffold: DomPainterPersistentScaffold;
  desiredContentPageIndices: readonly number[];
  pinnedContentPageIndices?: readonly number[];
  packetsByPageIndex: DomPainterPersistentPacketSource;
  sectionPageCounts?: Readonly<Record<string, number>>;
  documentBackground?: DocumentBackground | null;
  derivedRunTextPlane?: DerivedRunTextPlane | null;
  captureSnapshot?: boolean;
  beforePageContentChange?: (pageIndex: number) => void;
  onPageContentRetained?: (pageIndex: number) => void;
};

export type PersistentShellEntry = {
  readonly element: HTMLElement;
  readonly shellKey: string;
};

type ShellRegistryNode = { left?: ShellRegistryNode; right?: ShellRegistryNode; value?: PersistentShellEntry };

class SharedShellRegistry implements ReadonlyMap<number, PersistentShellEntry> {
  readonly [Symbol.toStringTag] = 'Map';
  constructor(
    private readonly root: ShellRegistryNode | undefined = undefined,
    readonly size = 0,
  ) {}
  get(index: number): PersistentShellEntry | undefined {
    if (!Number.isInteger(index) || index < 0 || index >= 2 ** 32) return undefined;
    let node = this.root;
    for (let bit = 31; bit >= 0 && node; bit -= 1) node = index & (2 ** bit) ? node.right : node.left;
    return node?.value;
  }
  has(index: number): boolean {
    return this.get(index) != null;
  }
  withEntry(index: number, value: PersistentShellEntry | undefined): SharedShellRegistry {
    const present = this.has(index);
    const update = (node: ShellRegistryNode | undefined, bit: number): ShellRegistryNode | undefined => {
      if (bit < 0) return value ? { value } : undefined;
      const right = (index & (2 ** bit)) !== 0;
      const next = { ...node, [right ? 'right' : 'left']: update(right ? node?.right : node?.left, bit - 1) };
      return next.left || next.right ? next : undefined;
    };
    return new SharedShellRegistry(update(this.root, 31), this.size + (value ? (present ? 0 : 1) : present ? -1 : 0));
  }
  *entries(): MapIterator<[number, PersistentShellEntry]> {
    function* visit(
      node: ShellRegistryNode | undefined,
      bit: number,
      index: number,
    ): Generator<[number, PersistentShellEntry]> {
      if (!node) return;
      if (bit < 0) {
        if (node.value) yield [index, node.value];
        return;
      }
      yield* visit(node.left, bit - 1, index);
      yield* visit(node.right, bit - 1, index + 2 ** bit);
    }
    yield* visit(this.root, 31, 0);
  }
  *keys(): MapIterator<number> {
    for (const [index] of this.entries()) yield index;
  }
  *values(): MapIterator<PersistentShellEntry> {
    for (const [, value] of this.entries()) yield value;
  }
  [Symbol.iterator](): MapIterator<[number, PersistentShellEntry]> {
    return this.entries();
  }
  forEach(
    callback: (value: PersistentShellEntry, key: number, map: ReadonlyMap<number, PersistentShellEntry>) => void,
    thisArg?: unknown,
  ): void {
    for (const [index, entry] of this) callback.call(thisArg, entry, index, this);
  }
}

export type PersistentContentEntry = {
  state: PageDomState;
  versionKey: string | null;
  sdtLabels: ReadonlySet<string>;
};

type PersistentSurfaceIntegrity = {
  dirty: boolean;
  observer: MutationObserver | null;
  onInvalidated: () => void;
};

export type PersistentPageSurfaceState = {
  mount: HTMLElement;
  scaffold: DomPainterPersistentScaffold;
  shells: ReadonlyMap<number, PersistentShellEntry>;
  content: Map<number, PersistentContentEntry>;
  integrity: PersistentSurfaceIntegrity;
  shellStyleSignature: string;
};

export interface PersistentSurfaceRenderContext {
  contentContext: PageContentContext;
  work: PaintWorkSummary;
  recordPageWork(kind: PersistentPageWorkKind, pageIndex: number): void;
  consumeDecorationsDirty(): boolean;
  shellStyleSignature: string;
  onIntegrityInvalidated: () => void;
}

export type PersistentPageWorkKind =
  | 'createdPersistentPageIndices'
  | 'removedPersistentPageIndices'
  | 'patchedContentPageIndices'
  | 'untouchedContentPageIndices'
  | 'decorationRefreshedContentPageIndices'
  | 'remappedContentPageIndices'
  | 'pmDemotedContentPageIndices'
  | 'hydratedContentPageIndices'
  | 'dehydratedContentPageIndices';

function persistentShellKey(page: DomPainterPersistentScaffoldPage, styleSignature: string): string {
  return `shell|w:${page.widthPx}|h:${page.heightPx}|n:${page.pageNumber ?? ''}|s:${styleSignature}`;
}

const SCAFFOLD_EPSILON_PX = 0.01;

export function validatePersistentScaffold(scaffold: DomPainterPersistentScaffold): void {
  if (!Number.isInteger(scaffold.generation)) {
    throw new Error(`persistent page scaffold requires an integer generation, got ${String(scaffold.generation)}`);
  }
  if (!Number.isFinite(scaffold.gapPx) || scaffold.gapPx < 0) {
    throw new Error(`persistent page scaffold requires gapPx >= 0, got ${String(scaffold.gapPx)}`);
  }
  if (scaffold.pages.length !== scaffold.pageCount) {
    throw new Error(
      `persistent page scaffold is torn: ${scaffold.pages.length} pages for pageCount ${scaffold.pageCount}`,
    );
  }
  let expectedTop = 0;
  for (let index = 0; index < scaffold.pages.length; index += 1) {
    const page = scaffold.pages[index]!;
    if (page.index !== index) {
      throw new Error(`persistent page scaffold page at position ${index} carries index ${page.index}`);
    }
    if (
      !Number.isFinite(page.widthPx) ||
      !Number.isFinite(page.heightPx) ||
      !Number.isFinite(page.topPx) ||
      page.widthPx <= 0 ||
      page.heightPx <= 0
    ) {
      throw new Error(`persistent page scaffold page ${index} has no exact dimensions`);
    }
    if (Math.abs(page.topPx - expectedTop) > SCAFFOLD_EPSILON_PX) {
      throw new Error(
        `persistent page scaffold page ${index} topPx ${page.topPx} breaks the prefix sum (expected ${expectedTop})`,
      );
    }
    expectedTop = page.topPx + page.heightPx + scaffold.gapPx;
  }
  const last = scaffold.pages[scaffold.pages.length - 1];
  const expectedTotal = last ? last.topPx + last.heightPx : 0;
  if (Math.abs(scaffold.totalHeightPx - expectedTotal) > SCAFFOLD_EPSILON_PX) {
    throw new Error(
      `persistent page scaffold totalHeightPx ${scaffold.totalHeightPx} disagrees with pages (expected ${expectedTotal})`,
    );
  }
}

export function resolveDesiredContentPageIndices(input: DomPainterPersistentPageInput): number[] {
  const desired = new Set<number>();
  const admit = (pageIndex: number): void => {
    if (Number.isInteger(pageIndex) && pageIndex >= 0 && pageIndex < input.scaffold.pageCount) {
      desired.add(pageIndex);
    }
  };
  for (const pageIndex of input.desiredContentPageIndices) admit(pageIndex);
  for (const pageIndex of input.pinnedContentPageIndices ?? []) admit(pageIndex);
  return [...desired].sort((left, right) => left - right);
}

function requireDesiredPacket(input: DomPainterPersistentPageInput, pageIndex: number): ResolvedPage {
  const packet = input.packetsByPageIndex.get(pageIndex);
  if (packet == null) {
    throw new Error(
      `persistent page surface: no exact resolved packet for page ${pageIndex} in generation ${input.scaffold.generation}`,
    );
  }
  const epoch = packet.layoutEpoch;
  if (epoch != null && epoch !== input.scaffold.generation) {
    throw new Error(
      `persistent page surface: packet for page ${pageIndex} carries layout epoch ${epoch} ` +
        `but the scaffold claims generation ${input.scaffold.generation}; scaffold and packets are from different layout passes (torn generation)`,
    );
  }
  const band = input.scaffold.pages[pageIndex];
  if (
    band != null &&
    (Math.abs(packet.width - band.widthPx) > SCAFFOLD_EPSILON_PX ||
      Math.abs(packet.height - band.heightPx) > SCAFFOLD_EPSILON_PX)
  ) {
    throw new Error(
      `persistent page surface: packet for page ${pageIndex} is ${packet.width}x${packet.height} ` +
        `but the scaffold band claims ${band.widthPx}x${band.heightPx} (torn generation)`,
    );
  }
  return packet;
}

function stampContentPosture(element: HTMLElement, hydrated: boolean): void {
  element.dataset.v2PageContent = hydrated ? 'filled' : 'shell';
}

function stampPersistentPageRoot(
  ctx: PersistentSurfaceRenderContext,
  element: HTMLElement,
  band: DomPainterPersistentScaffoldPage,
): void {
  refreshPageShell(ctx.contentContext, element, { width: band.widthPx, height: band.heightPx });
  if (band.pageNumber != null) {
    element.dataset.pageNumber = String(band.pageNumber);
  }
  element.dataset.pageIndex = String(band.index);
  element.dataset.v2PersistentPageRuntime = 'true';
  element.dataset.v2PersistentPageExactness = 'exact';
  element.dataset.v2PageState = 'exact';
}

function createPersistentSurfaceIntegrity(mount: HTMLElement, onInvalidated: () => void): PersistentSurfaceIntegrity {
  const integrity: PersistentSurfaceIntegrity = { dirty: false, observer: null, onInvalidated };
  const MutationObserverConstructor = mount.ownerDocument.defaultView?.MutationObserver;
  if (MutationObserverConstructor) {
    integrity.observer = new MutationObserverConstructor(() => {
      const wasDirty = integrity.dirty;
      integrity.dirty = true;
      if (!wasDirty) integrity.onInvalidated();
    });
  }
  return integrity;
}

function observePersistentSurfaceIntegrity(integrity: PersistentSurfaceIntegrity, mount: HTMLElement): void {
  integrity.observer?.observe(mount, { childList: true });
}

function consumePersistentSurfaceIntegrityFailure(state: PersistentPageSurfaceState): boolean {
  if (state.integrity.observer?.takeRecords().length) state.integrity.dirty = true;
  if (state.integrity.dirty) return true;

  const firstShell = state.shells.get(0)?.element ?? null;
  const lastShell = state.shells.get(state.scaffold.pageCount - 1)?.element ?? null;
  return (
    state.mount.children.length !== state.scaffold.pageCount ||
    (state.scaffold.pageCount > 0 &&
      (state.mount.firstElementChild !== firstShell || state.mount.lastElementChild !== lastShell))
  );
}

export function isPersistentPageSurfaceIntact(state: PersistentPageSurfaceState | null): boolean {
  return state != null && !consumePersistentSurfaceIntegrityFailure(state);
}

export function disposePersistentPageSurfaceState(state: PersistentPageSurfaceState | null): void {
  state?.integrity.observer?.disconnect();
}

function reconcileScaffoldShells(
  ctx: PersistentSurfaceRenderContext,
  previous: PersistentPageSurfaceState | null,
  input: DomPainterPersistentPageInput,
  mount: HTMLElement,
): PersistentPageSurfaceState {
  const scaffold = input.scaffold;
  const interval = (
    scaffold as DomPainterPersistentScaffold & {
      [key: symbol]:
        | {
            previous: DomPainterPersistentScaffold;
            startPageIndex: number;
            endPageIndexExclusive: number;
            pendingGeometryFromPageIndex?: number;
          }
        | undefined;
    }
  )[Symbol.for('superdoc.painter-dom.scaffold-interval.v1')];
  if (
    interval &&
    previous?.mount === mount &&
    interval.previous === previous.scaffold &&
    previous.shellStyleSignature === ctx.shellStyleSignature &&
    previous.shells instanceof SharedShellRegistry &&
    !consumePersistentSurfaceIntegrityFailure(previous) &&
    scaffold.gapPx === previous.scaffold.gapPx &&
    Number.isInteger(scaffold.generation) &&
    Number.isInteger(scaffold.pageCount) &&
    scaffold.pageCount >= 0 &&
    scaffold.pages.length === scaffold.pageCount &&
    Number.isInteger(interval.startPageIndex) &&
    Number.isInteger(interval.endPageIndexExclusive) &&
    interval.startPageIndex >= 0 &&
    interval.startPageIndex <= Math.min(previous.scaffold.pageCount, interval.endPageIndexExclusive) &&
    interval.endPageIndexExclusive <= scaffold.pageCount
  ) {
    let expectedTop =
      interval.startPageIndex === 0
        ? 0
        : previous.scaffold.pages[interval.startPageIndex - 1]!.topPx +
          previous.scaffold.pages[interval.startPageIndex - 1]!.heightPx +
          scaffold.gapPx;
    for (let index = interval.startPageIndex; index < interval.endPageIndexExclusive; index += 1) {
      const band = scaffold.pages[index]!;
      if (
        band.index !== index ||
        !Number.isFinite(band.widthPx) ||
        band.widthPx <= 0 ||
        !Number.isFinite(band.heightPx) ||
        band.heightPx <= 0 ||
        Math.abs(band.topPx - expectedTop) > SCAFFOLD_EPSILON_PX
      ) {
        throw new Error('persistent page scaffold interval has invalid geometry');
      }
      expectedTop += band.heightPx + scaffold.gapPx;
    }
    const last = scaffold.pages[scaffold.pageCount - 1];
    if (
      !Number.isFinite(scaffold.totalHeightPx) ||
      Math.abs(scaffold.totalHeightPx - (last ? last.topPx + last.heightPx : 0)) > SCAFFOLD_EPSILON_PX
    ) {
      throw new Error('persistent page scaffold interval has invalid extent');
    }
    const integrity = previous.integrity;
    integrity.onInvalidated = ctx.onIntegrityInvalidated;
    integrity.observer?.disconnect();
    try {
      let shells = previous.shells;
      const content = new Map(previous.content);
      for (let index = interval.startPageIndex; index < interval.endPageIndexExclusive; index += 1) {
        const band = scaffold.pages[index]!;
        const shellKey = persistentShellKey(band, ctx.shellStyleSignature);
        const old = shells.get(index);
        if (old && old.element.parentElement === mount) {
          if (old.shellKey !== shellKey) {
            stampPersistentPageRoot(ctx, old.element, band);
            old.element.dataset.layoutEpoch = String(scaffold.generation);
            ctx.work.persistentPagesUpdated += 1;
            shells = shells.withEntry(index, { element: old.element, shellKey });
          }
        } else {
          const element = renderPageShell(ctx.contentContext, { width: band.widthPx, height: band.heightPx });
          stampPersistentPageRoot(ctx, element, band);
          element.dataset.layoutEpoch = String(scaffold.generation);
          stampContentPosture(element, false);
          shells = shells.withEntry(index, { element, shellKey });
          mount.insertBefore(element, mount.children[index] ?? null);
          ctx.work.persistentPagesCreated += 1;
          ctx.recordPageWork('createdPersistentPageIndices', index);
        }
      }
      for (let index = scaffold.pageCount; index < previous.scaffold.pageCount; index += 1) {
        shells.get(index)?.element.remove();
        shells = shells.withEntry(index, undefined);
        content.delete(index);
        ctx.work.persistentPagesRemoved += 1;
        ctx.recordPageWork('removedPersistentPageIndices', index);
      }
      if (interval.pendingGeometryFromPageIndex == null) delete mount.dataset.v2PendingGeometryFromPageIndex;
      else mount.dataset.v2PendingGeometryFromPageIndex = String(interval.pendingGeometryFromPageIndex);
      mount.dataset.v2ScaffoldEpoch = String(scaffold.generation);
      return { mount, scaffold, shells, content, integrity, shellStyleSignature: ctx.shellStyleSignature };
    } finally {
      observePersistentSurfaceIntegrity(integrity, mount);
    }
  }
  validatePersistentScaffold(scaffold);

  const integrity =
    previous?.mount === mount
      ? previous.integrity
      : createPersistentSurfaceIntegrity(mount, ctx.onIntegrityInvalidated);
  integrity.onInvalidated = ctx.onIntegrityInvalidated;
  integrity.observer?.disconnect();
  integrity.dirty = false;

  try {
    const previousShells =
      previous && previous.mount === mount ? previous.shells : new Map<number, PersistentShellEntry>();
    const previousContent =
      previous && previous.mount === mount ? previous.content : new Map<number, PersistentContentEntry>();

    let shells = new SharedShellRegistry();
    const content = new Map<number, PersistentContentEntry>();
    const desiredChildren: HTMLElement[] = [];
    for (const band of scaffold.pages) {
      const shellKey = persistentShellKey(band, ctx.shellStyleSignature);
      const existing = previousShells.get(band.index);
      const reusable = existing != null && existing.element.parentElement === mount;
      if (reusable) {
        if (existing.shellKey !== shellKey) {
          stampPersistentPageRoot(ctx, existing.element, band);
          existing.element.dataset.layoutEpoch = String(scaffold.generation);
          ctx.work.persistentPagesUpdated += 1;
        }
        shells = shells.withEntry(band.index, { element: existing.element, shellKey });
        const retainedContent = previousContent.get(band.index);
        if (retainedContent) content.set(band.index, retainedContent);
      } else {
        const element = renderPageShell(ctx.contentContext, { width: band.widthPx, height: band.heightPx });
        stampPersistentPageRoot(ctx, element, band);
        element.dataset.layoutEpoch = String(scaffold.generation);
        stampContentPosture(element, false);
        shells = shells.withEntry(band.index, { element, shellKey });
        ctx.work.persistentPagesCreated += 1;
        ctx.recordPageWork('createdPersistentPageIndices', band.index);
      }
      desiredChildren.push(shells.get(band.index)!.element);
    }

    for (const [pageIndex, entry] of previousShells) {
      if (shells.get(pageIndex)?.element === entry.element) continue;
      entry.element.remove();
      content.delete(pageIndex);
      ctx.work.persistentPagesRemoved += 1;
      ctx.recordPageWork('removedPersistentPageIndices', pageIndex);
    }

    if (mount.style.gap !== `${scaffold.gapPx}px`) {
      mount.style.gap = `${scaffold.gapPx}px`;
    }

    const desiredChildSet = new Set(desiredChildren);
    for (const child of Array.from(mount.children)) {
      if (!desiredChildSet.has(child as HTMLElement)) child.remove();
    }

    desiredChildren.forEach((child, index) => {
      if (mount.children[index] !== child) {
        mount.insertBefore(child, mount.children[index] ?? null);
      }
    });
    while (mount.children.length > desiredChildren.length) {
      mount.lastElementChild?.remove();
    }

    if (interval?.pendingGeometryFromPageIndex == null) delete mount.dataset.v2PendingGeometryFromPageIndex;
    else mount.dataset.v2PendingGeometryFromPageIndex = String(interval.pendingGeometryFromPageIndex);
    mount.dataset.v2ScaffoldEpoch = String(scaffold.generation);
    return { mount, scaffold, shells, content, integrity, shellStyleSignature: ctx.shellStyleSignature };
  } finally {
    observePersistentSurfaceIntegrity(integrity, mount);
  }
}

function reconcileContentWindow(
  ctx: PersistentSurfaceRenderContext,
  state: PersistentPageSurfaceState,
  input: DomPainterPersistentPageInput,
  desired: readonly number[],
  validatedPackets: ReadonlyMap<number, ResolvedPage>,
): void {
  const desiredSet = new Set(desired);
  const refreshDecorations = ctx.consumeDecorationsDirty();

  const touched = [...new Set([...desired, ...state.content.keys()])].sort((left, right) => left - right);
  for (const pageIndex of touched) {
    if (!state.shells.has(pageIndex)) {
      throw new Error(`persistent page surface: no shell root for page ${pageIndex}`);
    }
  }

  const expectedSdtLabelsByPage = new Map<number, ReadonlySet<string>>();
  const precomputedSdtLabels = new Set<string>();
  for (const pageIndex of desired) {
    const packet = validatedPackets.get(pageIndex)!;
    const expected = computeExpectedSdtLabelKeys(packet.items, precomputedSdtLabels);
    expectedSdtLabelsByPage.set(pageIndex, expected);
    for (const label of expected) precomputedSdtLabels.add(label);
  }

  const sdtLabelsRendered = ctx.contentContext.sdtLabelsRendered;
  sdtLabelsRendered.clear();

  for (const pageIndex of desired) {
    const shell = state.shells.get(pageIndex)!;
    const entry = state.content.get(pageIndex);
    const packet = validatedPackets.get(pageIndex)!;
    const layoutEpoch = String(input.scaffold.generation);
    if (shell.element.dataset.layoutEpoch !== layoutEpoch) {
      shell.element.dataset.layoutEpoch = layoutEpoch;
    }
    const pageNumber = String(packet.number);
    if (shell.element.dataset.pageNumber !== pageNumber) {
      shell.element.dataset.pageNumber = pageNumber;
    }
    const versionKey = persistentPageVersionKey(
      packet,
      ctx.contentContext.totalPages,
      ctx.contentContext.getSectionPageCount(packet),
      input.derivedRunTextPlane,
    );
    const expectedSdtLabels = expectedSdtLabelsByPage.get(pageIndex)!;

    if (
      entry &&
      versionKey != null &&
      entry.versionKey === versionKey &&
      sdtLabelSetsEqual(entry.sdtLabels, expectedSdtLabels)
    ) {
      const remap = planWindowPositionRemap(entry.state, packet);
      if (remap.kind !== 'demote') {
        if (refreshDecorations) input.beforePageContentChange?.(pageIndex);
        refreshPageBreakReviewPlacements(entry.state, packet, ctx.contentContext.recordChangedRoot, () =>
          input.beforePageContentChange?.(pageIndex),
        );
        for (const label of expectedSdtLabels) sdtLabelsRendered.add(label);
        let decorationsRefreshed = false;
        if (refreshDecorations) {
          ctx.contentContext.renderDecorationsForPage(shell.element, packet, pageIndex);
          decorationsRefreshed = true;
        }
        if (remap.kind === 'remap') {
          for (const { fragmentState, freshItem, decision } of remap.drifted) {
            applyPmReuseDecision(fragmentState.element, decision);
            fragmentState.fragment = freshItem.fragment;
            fragmentState.pmInteriorVersion = resolvedPmInteriorVersion(freshItem);
          }
          ctx.work.contentRemapped += 1;
          ctx.recordPageWork('remappedContentPageIndices', pageIndex);
        } else if (decorationsRefreshed) {
          ctx.work.contentDecorationsRefreshed += 1;
          ctx.recordPageWork('decorationRefreshedContentPageIndices', pageIndex);
        } else {
          ctx.work.contentUntouched += 1;
          ctx.recordPageWork('untouchedContentPageIndices', pageIndex);
        }
        if (!decorationsRefreshed) input.onPageContentRetained?.(pageIndex);
        continue;
      }
      ctx.work.contentPmDemoted += 1;
      ctx.recordPageWork('pmDemotedContentPageIndices', pageIndex);
    }

    input.beforePageContentChange?.(pageIndex);
    if (entry) {
      const work = patchPage(ctx.contentContext, entry.state, packet, pageIndex);
      entry.versionKey = versionKey;
      entry.sdtLabels = expectedSdtLabels;
      ctx.work.contentPatched += 1;
      ctx.recordPageWork('patchedContentPageIndices', pageIndex);
      ctx.work.fragmentsRendered += work.fragmentsRendered;
      ctx.work.fragmentsReused += work.fragmentsReused;
      ctx.work.fragmentsPatchedInPlace += work.fragmentsPatchedInPlace;
      ctx.work.tableCellsRendered += work.tableCellsRendered;
      ctx.work.tableCellsReused += work.tableCellsReused;
    } else {
      const fragments: FragmentDomState[] = hydratePageContent(ctx.contentContext, shell.element, packet, pageIndex);
      state.content.set(pageIndex, {
        state: { element: shell.element, fragments },
        versionKey,
        sdtLabels: expectedSdtLabels,
      });
      ctx.work.contentHydrated += 1;
      ctx.recordPageWork('hydratedContentPageIndices', pageIndex);
      ctx.work.fragmentsRendered += fragments.length;
      stampContentPosture(shell.element, true);
    }
    for (const label of expectedSdtLabels) sdtLabelsRendered.add(label);
  }

  for (const pageIndex of touched) {
    if (desiredSet.has(pageIndex)) continue;
    const shell = state.shells.get(pageIndex)!;
    const entry = state.content.get(pageIndex);
    if (!entry) continue;
    input.beforePageContentChange?.(pageIndex);
    dehydratePageContent(shell.element, entry.state);
    state.content.delete(pageIndex);
    stampContentPosture(shell.element, false);
    ctx.work.contentDehydrated += 1;
    ctx.recordPageWork('dehydratedContentPageIndices', pageIndex);
  }
}

export function reconcilePersistentPageSurface(
  ctx: PersistentSurfaceRenderContext,
  previous: PersistentPageSurfaceState | null,
  input: DomPainterPersistentPageInput,
  mount: HTMLElement,
): PersistentPageSurfaceState {
  validateDerivedRunTextPlane(input.derivedRunTextPlane, input.scaffold.generation);
  const desired = resolveDesiredContentPageIndices(input);
  const validatedPackets = new Map<number, ResolvedPage>();
  for (const pageIndex of desired) {
    validatedPackets.set(pageIndex, requireDesiredPacket(input, pageIndex));
  }

  const sameScaffold =
    previous != null &&
    previous.mount === mount &&
    previous.scaffold === input.scaffold &&
    !consumePersistentSurfaceIntegrityFailure(previous);

  const state = sameScaffold ? previous : reconcileScaffoldShells(ctx, previous, input, mount);
  reconcileContentWindow(ctx, state, input, desired, validatedPackets);
  return state;
}

export function clonePersistentPageSurfaceState(
  state: PersistentPageSurfaceState | null,
  clonePageState: (pageState: PageDomState) => PageDomState,
): PersistentPageSurfaceState | null {
  if (state == null) return null;
  return {
    mount: state.mount,
    scaffold: state.scaffold,
    shells: state.shells,
    content: new Map(
      Array.from(state.content, ([pageIndex, entry]) => [
        pageIndex,
        {
          state: clonePageState(entry.state),
          versionKey: entry.versionKey,
          sdtLabels: new Set(entry.sdtLabels),
        },
      ]),
    ),
    integrity: state.integrity,
    shellStyleSignature: state.shellStyleSignature,
  };
}
