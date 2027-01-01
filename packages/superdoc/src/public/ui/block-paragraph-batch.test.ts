import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import type { PlanExecuteResult } from '@superdoc/document-api';
import {
  createSuperDocUI,
  executeFirstPartyCommandAsync,
  registerFirstPartyCommandMutation,
} from './create-super-doc-ui.js';
import { readRecord } from './loose-record.js';

const cleanups: Array<() => void> = [];
afterEach(() => cleanups.splice(0).forEach((cleanup) => cleanup()));

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((onResolve) => {
    resolve = onResolve;
  });
  return { promise, resolve };
}

const ids = (count: number) => Array.from({ length: count }, (_, index) => `P${index + 1}`);

function rangeSelection(blockIds: readonly string[]) {
  const first = blockIds[0];
  const last = blockIds[blockIds.length - 1];
  return {
    empty: false,
    target: { kind: 'text', segments: blockIds.map((blockId) => ({ blockId, range: { start: 0, end: 4 } })) },
    selectionTarget: {
      kind: 'selection',
      start: { kind: 'text', blockId: first, offset: 0 },
      end: { kind: 'text', blockId: last, offset: 4 },
    },
    activeMarks: [],
    activeCommentIds: [],
    activeChangeIds: [],
    text: 'text',
  };
}

function caretSelection(blockId: string) {
  return {
    empty: true,
    target: { kind: 'text', segments: [{ blockId, range: { start: 2, end: 2 } }] },
    selectionTarget: {
      kind: 'selection',
      start: { kind: 'text', blockId, offset: 2 },
      end: { kind: 'text', blockId, offset: 2 },
    },
    activeMarks: [],
    activeCommentIds: [],
    activeChangeIds: [],
    text: '',
  };
}

type Options = {
  selection?: unknown;
  mode?: string;
  batchAvailable?: boolean;
  asyncCapabilities?: boolean;
  withCapabilities?: boolean;
  withPlan?: boolean;
  applyBatchResult?: () => unknown;
  planResult?: () => unknown;
  getNode?: (target: unknown) => unknown;
};

function mount(options: Options = {}) {
  const writer = vi.fn((_input: unknown, _options?: unknown): unknown => Promise.resolve({ success: true }));
  const applyBatch = vi.fn(
    (_input: unknown, _options?: unknown): unknown =>
      options.applyBatchResult?.() ?? Promise.resolve({ success: true, resolution: { targets: [] } }),
  );
  const execute = vi.fn((_input: unknown): unknown => options.planResult?.() ?? Promise.resolve({ success: true }));
  const beginGroup = vi.fn(() => Promise.resolve({ groupId: 'paragraph-fallback' }));
  const endGroup = vi.fn(() => Promise.resolve({ groupId: 'paragraph-fallback', closed: true }));
  const capabilities = {
    operations: { 'format.paragraph.applyBatch': { available: options.batchAvailable ?? true } },
  };
  const getCapabilities = vi.fn(() => (options.asyncCapabilities ? Promise.resolve(capabilities) : capabilities));
  let selection: unknown = options.selection ?? rangeSelection(ids(250));
  const getNode = vi.fn((target: unknown) => options.getNode?.(target));
  const doc: Record<string, unknown> = {
    selection: { current: () => selection },
    comments: { list: () => ({ items: [] }) },
    trackChanges: { list: () => ({ items: [] }) },
    contentControls: { list: () => ({ items: [] }) },
    format: {
      paragraph: {
        setAlignment: writer,
        setSpacing: writer,
        setDirection: writer,
        applyBatch,
      },
    },
    styles: { paragraph: { setStyle: writer } },
    history: { beginGroup, endGroup },
  };
  if (options.getNode) doc.getNode = getNode;
  if (options.withPlan !== false) doc.plan = { execute };
  if (options.withCapabilities !== false) doc.capabilities = { get: getCapabilities };
  const superdoc = {
    activeEditor: { editorVersion: 2, doc },
    config: { documentMode: options.mode ?? 'editing' },
    on: vi.fn(),
    off: vi.fn(),
  };
  const ui = createSuperDocUI({ superdoc });
  cleanups.push(() => ui.destroy());
  const select = (next: unknown) => {
    selection = next;
  };
  return { ui, superdoc, doc, writer, applyBatch, execute, getCapabilities, beginGroup, endGroup, getNode, select };
}

const targetsOf = (input: unknown) => (readRecord(input)?.targets ?? []) as unknown[];
const batchTargets = (input: unknown) => targetsOf(input).map((target) => readRecord(target)?.nodeId);

describe('SD-8275 multi-block paragraph commands commit as one batch', () => {
  it.each([false, true])(
    'aligns 250 selected paragraphs with one applyBatch call (async capabilities=%s)',
    async (asyncCapabilities) => {
      const h = mount({ asyncCapabilities });
      expect(await h.ui.commands.executeAsync('text-align', 'right')).toMatchObject({ success: true });
      expect(h.writer).not.toHaveBeenCalled();
      expect(h.applyBatch).toHaveBeenCalledTimes(1);
      const [input, mutationOptions] = h.applyBatch.mock.calls[0];
      expect(batchTargets(input)).toEqual(ids(250));
      expect(readRecord(input)?.operations).toEqual([
        { operationId: 'format.paragraph.setAlignment', input: { alignment: 'right' } },
      ]);
      expect(targetsOf(input)[0]).toEqual({
        kind: 'block',
        nodeType: 'paragraph',
        nodeId: 'P1',
      });
      expect(mutationOptions).toBeUndefined();
    },
  );

  it.each(['left', 'center', 'right', 'justify'])('batches %s alignment', async (alignment) => {
    const h = mount({ selection: rangeSelection(ids(3)) });
    expect(await h.ui.commands.executeAsync('text-align', alignment)).toMatchObject({ success: true });
    expect(h.writer).not.toHaveBeenCalled();
    expect(readRecord(h.applyBatch.mock.calls[0][0])?.operations).toEqual([
      { operationId: 'format.paragraph.setAlignment', input: { alignment } },
    ]);
  });

  it('batches line height and direction with their per-block action', async () => {
    const h = mount({ selection: rangeSelection(ids(3)) });
    expect(await h.ui.commands.executeAsync('line-height', 1.5)).toMatchObject({ success: true });
    expect(await h.ui.commands.executeAsync('direction-rtl')).toMatchObject({ success: true });
    expect(h.writer).not.toHaveBeenCalled();
    expect(h.applyBatch.mock.calls.map(([input]) => readRecord(input)?.operations)).toEqual([
      [{ operationId: 'format.paragraph.setSpacing', input: { line: 360, lineRule: 'auto' } }],
      [{ operationId: 'format.paragraph.setDirection', input: { direction: 'rtl' } }],
    ]);
  });

  it('keeps linked styles per block because applyBatch has no setStyle action', async () => {
    const h = mount({ selection: rangeSelection(ids(3)) });
    expect(await h.ui.commands.executeAsync('linked-style', 'Heading1')).toMatchObject({ success: true });
    expect(h.applyBatch).not.toHaveBeenCalled();
    expect(h.writer).toHaveBeenCalledTimes(3);
  });

  it('keeps a collapsed caret on the single-paragraph writer without reading capabilities', async () => {
    const h = mount({ selection: caretSelection('P7') });
    expect(await h.ui.commands.executeAsync('text-align', 'center')).toMatchObject({ success: true });
    expect(h.applyBatch).not.toHaveBeenCalled();
    expect(h.getCapabilities).not.toHaveBeenCalled();
    expect(h.writer).toHaveBeenCalledExactlyOnceWith({
      target: { kind: 'block', nodeType: 'paragraph', nodeId: 'P7' },
      alignment: 'center',
    });
  });

  it('batches exactly the paragraphs a partial multi-paragraph selection covers', async () => {
    const h = mount({ selection: rangeSelection(['P4', 'P5', 'P6']) });
    expect(await h.ui.commands.executeAsync('text-align', 'justify')).toMatchObject({ success: true });
    expect(batchTargets(h.applyBatch.mock.calls[0][0])).toEqual(['P4', 'P5', 'P6']);
  });

  it.each([
    ['reports applyBatch unavailable', { batchAvailable: false }],
    ['has no capabilities read', { withCapabilities: false }],
  ] as const)('falls back to one writer per block when the document %s', async (_case, options) => {
    const h = mount({ ...options, selection: rangeSelection(ids(4)) });
    expect(await h.ui.commands.executeAsync('text-align', 'right')).toMatchObject({ success: true });
    expect(h.applyBatch).not.toHaveBeenCalled();
    expect(h.writer.mock.calls.map(([input]) => readRecord(readRecord(input)?.target)?.nodeId)).toEqual(ids(4));
  });

  it.each([
    ['a failure receipt', () => Promise.resolve({ success: false, failure: { code: 'TARGET_NOT_FOUND' } })],
    ['a rejected promise', () => Promise.reject(new Error('Paragraph batch targets must resolve to paragraphs.'))],
    [
      'a synchronous throw',
      () => {
        throw new Error('INVALID_INPUT');
      },
    ],
  ] as const)('falls back to one atomic per-block plan when the atomic batch returns %s', async (_case, result) => {
    const h = mount({ selection: rangeSelection(ids(3)), applyBatchResult: result });
    expect(await h.ui.commands.executeAsync('text-align', 'center')).toMatchObject({ success: true });
    expect(h.applyBatch).toHaveBeenCalledTimes(1);
    expect(h.writer).not.toHaveBeenCalled();
    expect(h.beginGroup).not.toHaveBeenCalled();
    expect(h.execute).toHaveBeenCalledTimes(1);
    const plan = readRecord(h.execute.mock.calls[0][0]);
    expect(plan?.atomic).toBe(true);
    const entries = plan?.entries as Array<{ operationId: string; input: unknown }>;
    expect(entries.map((entry) => entry.operationId)).toEqual(Array(3).fill('format.paragraph.setAlignment'));
    expect(entries.map((entry) => readRecord(readRecord(entry.input)?.target)?.nodeId)).toEqual(ids(3));
  });

  it.each([
    ['opens', () => Promise.resolve({ groupId: 'paragraph-fallback' })],
    [
      'is blocked by a caller group',
      () => {
        throw new Error('Another history owner is active.');
      },
    ],
  ] as const)(
    'writes no paragraph when the atomic per-block fallback is refused and a history group %s',
    async (_case, openGroup) => {
      const h = mount({
        selection: rangeSelection(ids(3)),
        applyBatchResult: () => Promise.resolve({ success: false, failure: { code: 'TARGET_NOT_FOUND' } }),
        planResult: () =>
          Promise.resolve({
            receipts: [],
            captures: {},
            failure: {
              entryIndex: 1,
              operationId: 'format.paragraph.setAlignment',
              message: 'The atomic plan could not be staged safely.',
            },
          }),
      });
      h.beginGroup.mockImplementation(openGroup);
      expect(await h.ui.commands.executeAsync('text-align', 'center')).toMatchObject({ success: false });
      expect(h.execute).toHaveBeenCalledTimes(1);
      expect(h.writer).not.toHaveBeenCalled();
      expect(h.beginGroup).not.toHaveBeenCalled();
    },
  );

  it('keeps a refused batch as one history group while preserving per-block fallback writes', async () => {
    const h = mount({
      selection: rangeSelection(ids(3)),
      withPlan: false,
      applyBatchResult: () => Promise.resolve({ success: false, failure: { code: 'TARGET_NOT_FOUND' } }),
    });
    expect(await h.ui.commands.executeAsync('text-align', 'center')).toMatchObject({ success: true });
    expect(h.beginGroup).toHaveBeenCalledTimes(1);
    expect(h.endGroup).toHaveBeenCalledWith({ groupId: 'paragraph-fallback' });
    expect(h.writer).toHaveBeenCalledTimes(3);
  });

  it('closes the fallback history group without writing if edit mode changes while the group opens', async () => {
    const h = mount({
      selection: rangeSelection(ids(3)),
      withPlan: false,
      applyBatchResult: () => ({ success: false, failure: { code: 'REVISION_MISMATCH' } }),
    });
    const { promise, resolve } = deferred<{ groupId: string }>();
    h.beginGroup.mockReturnValue(promise);

    const pending = h.ui.commands.executeAsync('text-align', 'right');
    await vi.waitFor(() => expect(h.beginGroup).toHaveBeenCalledTimes(1));
    h.superdoc.config.documentMode = 'viewing';
    resolve({ groupId: 'paragraph-fallback' });

    expect(await pending).toBe(false);
    expect(h.writer).not.toHaveBeenCalled();
    expect(h.endGroup).toHaveBeenCalledExactlyOnceWith({ groupId: 'paragraph-fallback' });
  });

  it.each(['throws synchronously', 'rejects asynchronously'])(
    'SD-8275 preserves a public paragraph adapter when history group opening %s',
    async (refusal) => {
      const h = mount({
        selection: rangeSelection(ids(3)),
        withPlan: false,
        applyBatchResult: () => ({ success: false, failure: { code: 'REVISION_MISMATCH' } }),
      });
      const busy = new Error('Another history owner is active.');
      h.beginGroup.mockImplementation(() => {
        if (refusal === 'throws synchronously') throw busy;
        return Promise.reject(busy);
      });

      expect(await h.ui.commands.executeAsync('text-align', 'right')).toMatchObject({ success: true });
      expect(h.writer.mock.calls.map(([input]) => readRecord(readRecord(input)?.target)?.nodeId)).toEqual(ids(3));
      expect(h.endGroup).not.toHaveBeenCalled();
    },
  );

  it('does not run the per-block fallback if ownership changes while the group cannot open', async () => {
    const h = mount({
      selection: rangeSelection(ids(3)),
      withPlan: false,
      applyBatchResult: () => Promise.resolve({ success: false, failure: { code: 'REVISION_MISMATCH' } }),
    });
    h.beginGroup.mockImplementation(async () => {
      h.superdoc.config.documentMode = 'viewing';
      throw new Error('Another history owner is active.');
    });

    const outcome = await h.ui.commands.executeAsync('text-align', 'right');
    expect(outcome).toMatchObject({ success: false });
    expect(h.writer).not.toHaveBeenCalled();
    expect(h.endGroup).not.toHaveBeenCalled();
  });

  it('closes the API fallback group at commit time and returns the write result when cleanup throws', async () => {
    const h = mount({
      selection: rangeSelection(ids(3)),
      withPlan: false,
      applyBatchResult: () => ({ success: false, failure: { code: 'TARGET_NOT_FOUND' } }),
    });
    const { promise: paint, resolve: finishPaint } = deferred<void>();
    Object.assign(h.superdoc.activeEditor, { documentMutationReadiness: { whenPainted: () => paint } });
    h.endGroup.mockRejectedValue(new Error('An unrelated edit already closed the group.'));
    let settled = false;
    const result = h.ui.commands.executeAsync('text-align', 'right').then((receipt) => {
      settled = true;
      return receipt;
    });
    await vi.waitFor(() => expect(h.endGroup).toHaveBeenCalledExactlyOnceWith({ groupId: 'paragraph-fallback' }));
    expect(h.writer).toHaveBeenCalledTimes(3);
    expect(settled).toBe(false);
    finishPaint();
    expect(await result).toMatchObject({ success: true });
  });

  it('retries a revision-conflicted batch atomically without splitting the mounted undo entry', async () => {
    const h = mount({
      mode: 'suggesting',
      selection: rangeSelection(ids(3)),
      applyBatchResult: () => ({ success: false, failure: { code: 'REVISION_MISMATCH' } }),
    });

    expect(await h.ui.commands.executeAsync('text-align', 'center')).toMatchObject({ success: true });
    const [batch] = h.applyBatch.mock.calls[0];
    expect(h.execute).toHaveBeenCalledExactlyOnceWith({
      atomic: true,
      entries: [
        {
          operationId: 'format.paragraph.applyBatch',
          input: batch,
          options: { changeMode: 'tracked' },
        },
      ],
    });
    expect(h.writer).not.toHaveBeenCalled();
    expect(h.beginGroup).not.toHaveBeenCalled();
  });

  it('passes tracked change mode to the batch in suggesting mode', async () => {
    const h = mount({ mode: 'suggesting', selection: rangeSelection(ids(3)) });
    expect(await h.ui.commands.executeAsync('text-align', 'right')).toMatchObject({ success: true });
    expect(h.writer).not.toHaveBeenCalled();
    expect(h.applyBatch).toHaveBeenCalledExactlyOnceWith(expect.anything(), { changeMode: 'tracked' });
  });

  const staleBatch = { success: false, failure: { code: 'REVISION_MISMATCH' } };
  const refusedPlan: PlanExecuteResult = {
    receipts: [],
    captures: {},
    failure: {
      entryIndex: 0,
      operationId: 'format.paragraph.applyBatch',
      message: 'The document changed during atomic plan execution.',
    },
  };
  const readSurvivingTarget = (address: unknown) => {
    if (readRecord(address)?.nodeId === 'P2') {
      throw Object.assign(new Error('Paragraph P2 was removed'), { code: 'TARGET_NOT_FOUND' });
    }
    return { address, node: { kind: 'paragraph' } };
  };

  it('keeps a durable refusal after one atomic attempt on the surviving original targets', async () => {
    const h = mount({
      selection: rangeSelection(ids(3)),
      applyBatchResult: () => staleBatch,
      planResult: () => refusedPlan,
      getNode: readSurvivingTarget,
    });
    expect(await h.ui.commands.executeAsync('text-align', 'left')).toMatchObject({ success: false });
    expect(h.getNode).toHaveBeenCalledTimes(3);
    expect(h.execute).toHaveBeenCalledTimes(2);
    expect(h.execute.mock.calls[1][0]).toMatchObject({
      atomic: true,
      entries: [{ input: { targets: [{ nodeId: 'P1' }, { nodeId: 'P3' }] } }],
    });
    expect(h.writer).not.toHaveBeenCalled();
    expect(h.beginGroup).not.toHaveBeenCalled();
  });

  it.each(['owner', 'selection'] as const)(
    'leaves the prior refusal in place when the %s changes during survivor reads',
    async (change) => {
      const { promise, resolve } = deferred<unknown>();
      const h = mount({
        selection: rangeSelection(ids(3)),
        applyBatchResult: () => staleBatch,
        planResult: () => refusedPlan,
        getNode: (address) => (readRecord(address)?.nodeId === 'P1' ? promise : readSurvivingTarget(address)),
      });
      const pending = h.ui.commands.executeAsync('text-align', 'right');
      await vi.waitFor(() => expect(h.getNode).toHaveBeenCalledTimes(3));
      if (change === 'owner') h.superdoc.activeEditor = { ...h.superdoc.activeEditor };
      else h.select(rangeSelection(['P7', 'P8', 'P9']));
      resolve(readSurvivingTarget({ kind: 'block', nodeType: 'paragraph', nodeId: 'P1' }));
      expect(await pending).toMatchObject({ success: false });
      expect(h.execute).toHaveBeenCalledTimes(1);
      expect(h.writer).not.toHaveBeenCalled();
    },
  );

  it('does not retry when a surviving block resolves to a different story', async () => {
    const h = mount({
      selection: rangeSelection(ids(3)),
      applyBatchResult: () => staleBatch,
      planResult: () => refusedPlan,
      getNode: (address) =>
        readSurvivingTarget(
          readRecord(address)?.nodeId === 'P1'
            ? { ...readRecord(address), story: { kind: 'story', storyType: 'footnote', noteId: '1' } }
            : address,
        ),
    });
    expect(await h.ui.commands.executeAsync('text-align', 'right')).toMatchObject({ success: false });
    expect(h.getNode).toHaveBeenCalledTimes(3);
    expect(h.execute).toHaveBeenCalledTimes(1);
    expect(h.writer).not.toHaveBeenCalled();
  });

  it('commits more than 1000 paragraphs as batches inside one atomic plan', async () => {
    const h = mount({ mode: 'suggesting', selection: rangeSelection(ids(1500)) });
    expect(await h.ui.commands.executeAsync('text-align', 'left')).toMatchObject({ success: true });
    expect(h.applyBatch).not.toHaveBeenCalled();
    expect(h.writer).not.toHaveBeenCalled();
    expect(h.execute).toHaveBeenCalledTimes(1);
    const plan = readRecord(h.execute.mock.calls[0][0]);
    expect(plan?.atomic).toBe(true);
    const entries = plan?.entries as Array<{ operationId: string; input: unknown; options: unknown }>;
    expect(entries.map((entry) => entry.operationId)).toEqual([
      'format.paragraph.applyBatch',
      'format.paragraph.applyBatch',
    ]);
    expect(entries.map((entry) => batchTargets(entry.input).length)).toEqual([1000, 500]);
    expect(entries.every((entry) => readRecord(entry.options)?.changeMode === 'tracked')).toBe(true);
  });

  it.each(
    [
      { name: 'one transient conflict', refusals: 1, planCalls: 2, succeeds: true },
      { name: 'a persistent conflict', refusals: 2, planCalls: 2, succeeds: false },
      { name: 'payload above the aggregate limit', refusals: 2, planCalls: 1, succeeds: false, oversized: true },
      { name: 'changed selected paragraph membership', refusals: 1, planCalls: 2, succeeds: true, moved: true },
    ].flatMap((scenario) => [
      { ...scenario, firstParty: true, entry: 'first-party' },
      { ...scenario, firstParty: false, entry: 'public' },
    ]),
  )(
    'bounds a 1,003-paragraph $entry retry after $name',
    async ({ refusals, planCalls, succeeds, oversized, moved, firstParty }) => {
      const blockIds = ids(1003).map((id) => (oversized ? id + 'o'.repeat(1100) : id));
      const h = mount({ selection: rangeSelection(blockIds) });
      const host = {};
      Object.assign(h.superdoc.activeEditor, { host });
      Object.assign(h.doc, { info: () => ({ revision: 'current-plan-revision' }) });
      const refusal: PlanExecuteResult = {
        receipts: [],
        captures: {},
        failure: {
          entryIndex: 0,
          operationId: 'format.paragraph.applyBatch',
          message: 'The document changed during atomic plan execution.',
        },
      };
      const seenPlans: unknown[] = [];
      const executePlan = async (plan: unknown) => {
        seenPlans.push(plan);
        if (moved && seenPlans.length === 1) {
          const next = [...blockIds];
          next.splice(500, 1, 'uncaptured-paragraph');
          h.select(rangeSelection(next));
        }
        return seenPlans.length <= refusals ? refusal : { receipts: [{ status: 'passed' }] };
      };
      const run = vi.fn(async (operationId: string, args: readonly unknown[]) =>
        operationId === 'plan.execute' ? executePlan(args[0]) : { success: true },
      );
      h.execute.mockImplementation(executePlan);
      registerFirstPartyCommandMutation(h.superdoc, host, {
        supports: (path) => ['plan.execute', 'format.paragraph.setAlignment'].includes(path),
        run,
        runListApply: async () => false,
      });
      const outcome = firstParty
        ? await executeFirstPartyCommandAsync(h.ui, 'text-align', 'right')
        : await h.ui.commands.executeAsync('text-align', 'right');
      expect(outcome).toMatchObject({ success: succeeds });
      expect(run.mock.calls.map(([path]) => path)).toEqual(firstParty ? Array(planCalls).fill('plan.execute') : []);
      expect(h.execute).toHaveBeenCalledTimes(firstParty ? 0 : planCalls);
      expect(h.writer).not.toHaveBeenCalled();
      expect(h.beginGroup).not.toHaveBeenCalled();
      const entriesOf = (plan: unknown) =>
        readRecord(plan)?.entries as Array<{ operationId: string; input: unknown; options?: unknown }>;
      expect(entriesOf(seenPlans[0]).map((entry) => batchTargets(entry.input).length)).toEqual([1000, 3]);
      if (planCalls === 2) {
        const retry = entriesOf(seenPlans[1]);
        expect(retry.map((entry) => entry.operationId)).toEqual([
          'format.paragraph.applyBatch',
          'format.paragraph.applyBatch',
        ]);
        expect(retry.flatMap((entry) => batchTargets(entry.input))).toEqual(
          moved ? blockIds.filter((id) => id !== blockIds[500]) : blockIds,
        );
        expect(retry[0]?.options).toMatchObject({ expectedRevision: 'current-plan-revision' });
        expect(readRecord(retry[1]?.options)?.expectedRevision).toBeUndefined();
      }
    },
  );

  it.each([
    {
      name: 'a non-conflict plan refusal',
      message: 'The atomic plan could not be staged safely.',
      planCalls: 1,
      perParagraph: true,
    },
    {
      name: 'a conflict followed by a passing retry',
      message: 'The document changed during atomic plan execution.',
      planCalls: 2,
      perParagraph: false,
    },
  ])(
    'keeps a public 1,003-paragraph command working inside a caller history group after $name',
    async ({ message, planCalls, perParagraph }) => {
      const h = mount({ selection: rangeSelection(ids(1003)) });
      Object.assign(h.doc, { info: () => ({ revision: 'current-plan-revision' }) });
      const refusal: PlanExecuteResult = {
        receipts: [],
        captures: {},
        failure: { entryIndex: 0, operationId: 'format.paragraph.applyBatch', message },
      };
      h.execute.mockImplementation(async () =>
        h.execute.mock.calls.length === 1 ? refusal : { receipts: [{ status: 'passed' }] },
      );
      h.beginGroup.mockImplementation(() => {
        throw new Error('Another history owner is active.');
      });

      expect(await h.ui.commands.executeAsync('text-align', 'right')).toMatchObject({ success: true });
      expect(h.execute).toHaveBeenCalledTimes(planCalls);
      expect(h.beginGroup).toHaveBeenCalledTimes(perParagraph ? 1 : 0);
      expect(h.endGroup).not.toHaveBeenCalled();
      expect(h.writer.mock.calls.map(([input]) => readRecord(readRecord(input)?.target)?.nodeId)).toEqual(
        perParagraph ? ids(1003) : [],
      );
    },
  );

  it('settles with the batch receipt and reports the command pending until it does', async () => {
    let resolve!: (value: unknown) => void;
    const receipt = { success: true, resolution: { targets: [] } };
    const h = mount({
      selection: rangeSelection(ids(3)),
      applyBatchResult: () =>
        new Promise((settle) => {
          resolve = settle;
        }),
    });
    const pending = h.ui.commands.executeAsync('text-align', 'center');
    await vi.waitFor(() => expect(h.applyBatch).toHaveBeenCalled());
    let settled = false;
    void pending.then(() => {
      settled = true;
    });
    await Promise.resolve();
    expect(settled).toBe(false);
    resolve(receipt);
    expect(await pending).toEqual(receipt);
  });

  it('does not write when the editor changes before async capabilities resolve', async () => {
    let release!: (value: unknown) => void;
    const h = mount({ selection: rangeSelection(ids(3)) });
    h.getCapabilities.mockImplementation(
      () =>
        new Promise((resolve) => {
          release = resolve;
        }) as never,
    );
    const pending = h.ui.commands.executeAsync('text-align', 'center');
    await vi.waitFor(() => expect(h.getCapabilities).toHaveBeenCalled());
    h.superdoc.config.documentMode = 'viewing';
    release({ operations: { 'format.paragraph.applyBatch': { available: true } } });
    expect(await pending).toBe(false);
    expect(h.applyBatch).not.toHaveBeenCalled();
    expect(h.writer).not.toHaveBeenCalled();
  });
  it('falls back to the per-block writers when the atomic plan resolves with a non-conflict failure', async () => {
    const refused: PlanExecuteResult = {
      receipts: [],
      captures: {},
      failure: {
        entryIndex: 0,
        operationId: 'format.paragraph.applyBatch',
        message: 'The atomic plan could not be staged safely.',
      },
    };
    const h = mount({ selection: rangeSelection(ids(1500)), planResult: () => Promise.resolve(refused) });
    expect(await h.ui.commands.executeAsync('text-align', 'left')).toMatchObject({ success: true });
    expect(h.execute).toHaveBeenCalledTimes(1);
    expect(h.writer.mock.calls.map(([input]) => readRecord(readRecord(input)?.target)?.nodeId)).toEqual(ids(1500));
  });

  it('waits for the paint boundary after a successful atomic plan', async () => {
    const committed: PlanExecuteResult = {
      receipts: [0, 1].map((entryIndex) => ({
        entryIndex,
        operationId: 'format.paragraph.applyBatch',
        status: 'passed',
        captureAs: null,
      })),
      captures: {},
    };
    const h = mount({ selection: rangeSelection(ids(1500)), planResult: () => Promise.resolve(committed) });
    let painted!: () => void;
    const whenPainted = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          painted = resolve;
        }),
    );
    Object.assign(h.superdoc.activeEditor, { documentMutationReadiness: { whenPainted } });
    const pending = h.ui.commands.executeAsync('text-align', 'left');
    await vi.waitFor(() => expect(whenPainted).toHaveBeenCalledTimes(1));
    let settled = false;
    void pending.then(() => {
      settled = true;
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(settled).toBe(false);
    painted();
    expect(await pending).toMatchObject({ success: true });
    expect(h.writer).not.toHaveBeenCalled();
  });
});
