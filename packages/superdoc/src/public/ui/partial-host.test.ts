import { describe, expect, it } from 'vite-plus/test';

import { createSuperDocUI } from './create-super-doc-ui.js';
import type { SuperDocUI } from './types.js';

function mountPartialHost(): SuperDocUI {
  return createSuperDocUI({ superdoc: { activeEditor: { editorVersion: 2, doc: {} } } as never });
}

describe('controller against a partial host', () => {
  it('reports built-in commands unsupported rather than throwing', () => {
    const ui = mountPartialHost();

    const state = ui.commands.get('bold').getState();

    expect(state).toMatchObject({ enabled: false, supported: false, reason: 'operation-unavailable' });
  });

  it('declines execution instead of calling a missing operation', async () => {
    const ui = mountPartialHost();

    expect(ui.commands.execute('bold')).toBe(false);
    await expect(ui.commands.executeAsync('bold')).resolves.toBe(false);
  });

  it('offers the built-in Watermark dialog only through a full SuperDoc', () => {
    let opened = 0;
    const ui = createSuperDocUI({
      superdoc: {
        activeEditor: {
          editorVersion: 2,
          doc: { watermarks: { list() {}, apply() {} }, sections: { list() {} } },
          host: { watermarkPreview() {} },
        },
        openSurface: () => {
          opened += 1;
          return { id: 'watermark', result: new Promise(() => {}), close() {} };
        },
      } as never,
    });

    expect(ui.watermark.open()).toEqual({ ok: false, reason: 'operation-unavailable' });
    expect(opened).toBe(0);
  });

  it('answers slice reads', () => {
    const ui = mountPartialHost();

    expect(() => ui.comments.getSnapshot()).not.toThrow();
    expect(ui.comments.getSnapshot().total).toBe(0);
  });

  it('attributes benchmark state computation by phase without changing the snapshot', () => {
    const timingGlobal = globalThis as typeof globalThis & {
      __superdocV2BenchPipelineTiming?: (event: Record<string, unknown>) => void;
    };
    const events: Record<string, unknown>[] = [];
    timingGlobal.__superdocV2BenchPipelineTiming = (event) => events.push(event);
    try {
      const ui = mountPartialHost();
      expect(ui.comments.getSnapshot().total).toBe(0);
      expect(events).toContainEqual(
        expect.objectContaining({
          stage: 'superdoc-ui-compute-state',
          reason: 'initial',
          phaseMs: expect.objectContaining({
            selection: expect.any(Number),
            toolbarCommands: expect.any(Number),
          }),
        }),
      );
    } finally {
      delete timingGlobal.__superdocV2BenchPipelineTiming;
    }
  });

  it('gives a custom command a failure receipt from insertText', async () => {
    const ui = mountPartialHost();
    let receipt: unknown;
    let docKeyCount = -1;

    const registration = ui.commands.register({
      id: 'partial-host-probe',
      getState: () => ({ enabled: true, disabled: false, active: false, supported: true }),
      execute: (context) => {
        docKeyCount = context.doc ? Object.keys(context.doc).length : -1;
        receipt = context.insertText('hello');
        return true as never;
      },
    });

    await registration.handle.executeAsync();

    expect(docKeyCount).toBe(0);
    expect(receipt).toMatchObject({
      success: false,
      failure: { code: 'CAPABILITY_UNAVAILABLE' },
    });
  });

  it('settles a runtime rejection as false, never as the raw rejected shape', async () => {
    const ui = mountPartialHost();
    const rejection = { status: 'rejected', reason: 'command-failed' };

    const registration = ui.commands.register({
      id: 'partial-host-rejection',
      getState: () => ({ enabled: true, disabled: false, active: false, supported: true }),
      execute: () => rejection as never,
    });

    expect(registration.handle.execute()).toBe(false);
    await expect(registration.handle.executeAsync()).resolves.toBe(false);
    await expect(ui.commands.executeAsync('partial-host-rejection')).resolves.toBe(false);
  });
});
