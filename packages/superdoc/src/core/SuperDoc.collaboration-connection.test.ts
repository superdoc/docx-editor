/** @vitest-environment jsdom */

import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';

vi.mock('./v2-integration/v2-integration.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./v2-integration/v2-integration.js')>()),
  loadDefaultV2IntegrationOrFallback: () => Promise.resolve(),
}));

const { SuperDoc } = await import('./SuperDoc.js');

type Snapshot = {
  connectionId?: string;
  scope?: 'unknown' | 'readonly' | 'read-write';
  state: 'connecting' | 'synced' | 'degraded' | 'failed';
  detail: string | null;
};

const instances: InstanceType<typeof SuperDoc>[] = [];
const blankDocx = readFileSync(
  resolve(dirname(fileURLToPath(import.meta.url)), '../../../../shared/common/data/blank.docx'),
);

afterEach(() => {
  for (const instance of instances.splice(0)) instance.destroy();
  document.body.innerHTML = '';
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function createConnectionFacade(documentId: string, initial: Snapshot | null, replayOnSubscribe = false) {
  let snapshot = initial;
  const listeners = new Set<(next: Snapshot) => void>();
  return {
    facade: {
      documentId,
      getSnapshot: () => snapshot,
      subscribe(listener: (next: Snapshot) => void) {
        listeners.add(listener);
        if (replayOnSubscribe && snapshot) listener(snapshot);
        return () => listeners.delete(listener);
      },
    },
    push(next: Snapshot) {
      snapshot = next;
      for (const listener of [...listeners]) listener(next);
    },
    listenerCount: () => listeners.size,
  };
}

type ChannelSnapshot = { remoteActors: Array<{ actorLabel: string }>; isLocked: boolean };

function createChannelFacade(replayOnSubscribe: boolean) {
  let snapshot: ChannelSnapshot = { remoteActors: [], isLocked: true };
  const listeners = new Set<(snapshot: ChannelSnapshot) => void>();
  const captured: Array<(snapshot: ChannelSnapshot) => void> = [];
  return {
    facade: {
      getSnapshot: () => snapshot,
      subscribe(listener: (next: ChannelSnapshot) => void) {
        listeners.add(listener);
        captured.push(listener);
        if (replayOnSubscribe) listener(snapshot);
        return () => listeners.delete(listener);
      },
    },
    push(next: ChannelSnapshot) {
      snapshot = next;
      for (const listener of listeners) listener(next);
    },
    pushStale(next: ChannelSnapshot) {
      for (const listener of captured) listener(next);
    },
    listenerCount: () => listeners.size,
  };
}

async function createInstance(onCollaborationConnectionChange = vi.fn(), onCollaborationSessionChange = vi.fn()) {
  const selector = document.createElement('div');
  document.body.append(selector);
  const docxFile = new File([blankDocx], 'blank.docx', {
    type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  });
  const instance = new SuperDoc({
    selector,
    document: docxFile,
    telemetry: { enabled: false },
    onCollaborationConnectionChange,
    onCollaborationSessionChange,
  } as never);
  instances.push(instance);
  // Listeners attach after async init; the bridge is registered in the same pass.
  await vi.waitFor(() => expect(instance.listenerCount('collaboration-connection-change')).toBe(1));
  return { instance, onCollaborationConnectionChange };
}

describe('SuperDoc collaboration-connection-change (SD-4997)', () => {
  it('reports initial sync, post-sync loss, reconnect attempts, and recovery with the room id', async () => {
    const { instance, onCollaborationConnectionChange } = await createInstance();
    const connection = createConnectionFacade('room-1', { state: 'synced', detail: null });

    instance.emit('collaboration-ready', { editor: { editorVersion: 2, connection: connection.facade } } as never);
    connection.push({ state: 'degraded', detail: null });
    connection.push({ state: 'degraded', detail: 'reconnecting' });
    connection.push({ state: 'degraded', detail: 'reconnecting' });
    connection.push({ state: 'synced', detail: null });

    const payloads = onCollaborationConnectionChange.mock.calls.map(([payload]) => payload);
    expect(
      payloads.map(({ kind, state, previousState, detail, documentId }) => ({
        kind,
        state,
        previousState,
        detail,
        documentId,
      })),
    ).toEqual([
      { kind: 'initial', state: 'synced', previousState: null, detail: null, documentId: 'room-1' },
      { kind: 'lost', state: 'degraded', previousState: 'synced', detail: null, documentId: 'room-1' },
      {
        kind: 'reconnecting',
        state: 'degraded',
        previousState: 'degraded',
        detail: 'reconnecting',
        documentId: 'room-1',
      },
      { kind: 'recovered', state: 'synced', previousState: 'degraded', detail: null, documentId: 'room-1' },
    ]);
    expect(payloads.every((payload) => payload.superdoc === instance)).toBe(true);
    expect(instance.getCollaborationConnectionState()).toMatchObject({ kind: 'recovered', state: 'synced' });
  });

  it('reports a terminal failure as failed', async () => {
    const { instance, onCollaborationConnectionChange } = await createInstance();
    const connection = createConnectionFacade('room-fail', { state: 'connecting', detail: null });

    instance.emit('collaboration-ready', { editor: { editorVersion: 2, connection: connection.facade } } as never);
    connection.push({ state: 'failed', detail: null });

    expect(onCollaborationConnectionChange.mock.calls.map(([payload]) => payload.kind)).toEqual(['initial', 'failed']);
  });

  it('keeps room history across a remount so a replayed synced is not reported twice', async () => {
    const { instance, onCollaborationConnectionChange } = await createInstance();
    const first = createConnectionFacade('room-2', { state: 'synced', detail: null });
    instance.emit('collaboration-ready', { editor: { editorVersion: 2, connection: first.facade } } as never);
    first.push({ state: 'degraded', detail: null });

    const second = createConnectionFacade('room-2', { state: 'synced', detail: null });
    instance.emit('collaboration-ready', { editor: { editorVersion: 2, connection: second.facade } } as never);

    expect(first.listenerCount()).toBe(0);
    expect(onCollaborationConnectionChange.mock.calls.map(([payload]) => payload.kind)).toEqual([
      'initial',
      'lost',
      'recovered',
    ]);
  });

  it('starts fresh history for a different room and stops listening on destroy', async () => {
    const { instance, onCollaborationConnectionChange } = await createInstance();
    const first = createConnectionFacade('room-a', { state: 'synced', detail: null });
    instance.emit('collaboration-ready', { editor: { editorVersion: 2, connection: first.facade } } as never);

    const second = createConnectionFacade('room-b', { state: 'synced', detail: null });
    instance.emit('collaboration-ready', { editor: { editorVersion: 2, connection: second.facade } } as never);
    expect(onCollaborationConnectionChange.mock.calls.at(-1)?.[0]).toMatchObject({
      documentId: 'room-b',
      kind: 'initial',
      previousState: null,
    });

    instance.destroy();
    instances.splice(instances.indexOf(instance), 1);
    expect(second.listenerCount()).toBe(0);
  });

  it('does nothing for editors without a connection facade', async () => {
    const { instance, onCollaborationConnectionChange } = await createInstance();
    instance.emit('collaboration-ready', { editor: { editorVersion: 2 } } as never);
    expect(onCollaborationConnectionChange).not.toHaveBeenCalled();
    expect(instance.getCollaborationConnectionState()).toBeNull();
  });
});

describe('SuperDoc awareness-update from v2 presence (SD-673)', () => {
  it('emits exactly { states, added, removed, superdoc } when a remote actor joins and leaves', async () => {
    const { instance } = await createInstance();
    type PresenceSnapshot = { remoteActors: Array<{ actorLabel: string; email?: string }> };
    const listeners = new Set<(next: PresenceSnapshot) => void>();
    const presence = {
      getSnapshot: (): PresenceSnapshot => ({ remoteActors: [] }),
      subscribe(listener: (next: PresenceSnapshot) => void) {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    };
    const payloads: Array<Record<string, unknown>> = [];
    instance.on('awareness-update', (payload) => payloads.push(payload as unknown as Record<string, unknown>));

    instance.emit('collaboration-ready', { editor: { editorVersion: 2, presence } } as never);
    const push = (next: PresenceSnapshot) => {
      for (const listener of [...listeners]) listener(next);
    };
    push({ remoteActors: [{ actorLabel: 'Ana', email: 'ana@example.com' }] });
    push({ remoteActors: [] });

    expect(payloads).toHaveLength(3);
    for (const payload of payloads) {
      expect(Object.keys(payload).sort()).toEqual(['added', 'removed', 'states', 'superdoc']);
      expect(payload.superdoc).toBe(instance);
    }
    expect(payloads[1]).toMatchObject({ added: [1], removed: [] });
    expect(payloads[2]).toMatchObject({ added: [], removed: [1] });
  });
});

describe('SuperDoc v1 modules.collaboration config', () => {
  it('records collaboration-v1-config-unsupported and attaches no provider or ydoc', async () => {
    const selector = document.createElement('div');
    document.body.append(selector);
    const provider = { on: vi.fn(), connect: vi.fn() };
    const ydoc = { getArray: vi.fn(), getMap: vi.fn() };
    const instance = new SuperDoc({
      selector,
      telemetry: { enabled: false },
      modules: { collaboration: { url: 'ws://legacy', providerType: 'hocuspocus', provider, ydoc } },
    } as never);
    instances.push(instance);

    await vi.waitFor(() =>
      expect(instance.config.v2CollaborationPreflightFailure).toMatchObject({
        code: 'collaboration-v1-config-unsupported',
      }),
    );
    expect(instance.isCollaborative).toBe(false);
    expect(provider.on).not.toHaveBeenCalled();
    expect(provider.connect).not.toHaveBeenCalled();
    expect(ydoc.getArray).not.toHaveBeenCalled();
    expect(ydoc.getMap).not.toHaveBeenCalled();
  });
});

describe('SD-7118 collaboration session state', () => {
  it.each(
    ['presence', 'lock'].flatMap((kind) =>
      [false, true].flatMap((replay) => ['detach', 'replace'].map((action) => ({ kind, replay, action }))),
    ),
  )(
    'fences $kind setup when the initial callback chooses $action (replay: $replay)',
    async ({ kind, replay, action }) => {
      const { instance } = await createInstance();
      const oldChannel = createChannelFacade(replay);
      const nextChannel = createChannelFacade(replay);
      const nextConnection = createConnectionFacade('replacement-room', {
        state: 'synced',
        detail: null,
        scope: 'read-write',
      });
      const nextEditor = {
        editorVersion: 2,
        connection: nextConnection.facade,
        presence: kind === 'presence' ? nextChannel.facade : undefined,
        lock: kind === 'lock' ? nextChannel.facade : undefined,
      };
      const onChange = vi.fn().mockImplementationOnce(() => {
        Reflect.apply(instance.setActiveEditor, instance, [action === 'detach' ? null : nextEditor]);
        throw new Error('Host callback failed after changing the active editor');
      });
      if (kind === 'presence') instance.on('awareness-update', onChange);
      else instance.on('locked', onChange);
      const oldConnection = createConnectionFacade('old-room', { state: 'synced', detail: null, scope: 'read-write' });
      const oldEditor = {
        editorVersion: 2,
        connection: oldConnection.facade,
        presence: kind === 'presence' ? oldChannel.facade : undefined,
        lock: kind === 'lock' ? oldChannel.facade : undefined,
      };
      const originalToolbar = instance.toolbar;
      const setToolbarEditor = vi.fn();
      Reflect.set(instance, 'toolbar', { setActiveEditor: setToolbarEditor });
      Reflect.apply(instance.setActiveEditor, instance, [oldEditor]);
      Reflect.set(instance, 'toolbar', originalToolbar);
      expect(setToolbarEditor).not.toHaveBeenCalledWith(oldEditor);
      expect(oldChannel.listenerCount()).toBe(0);
      expect(oldConnection.listenerCount()).toBe(0);
      const calls = onChange.mock.calls.length;
      const locked = instance.isLocked;
      oldChannel.pushStale({ remoteActors: [{ actorLabel: 'Old' }], isLocked: !locked });
      expect(onChange).toHaveBeenCalledTimes(calls);
      expect(instance.isLocked).toBe(locked);
      if (action === 'detach') {
        expect(instance.activeEditor).toBeNull();
        expect(instance.getCollaborationSessionState()).toBeNull();
      } else {
        expect(instance.activeEditor).toBe(nextEditor);
        expect(instance.getCollaborationSessionState()?.documentId).toBe('replacement-room');
        expect(nextChannel.listenerCount()).toBe(1);
        nextChannel.push({ remoteActors: [{ actorLabel: 'Current' }], isLocked: !locked });
        expect(onChange).toHaveBeenCalledTimes(calls + 1);
        nextConnection.push({ state: 'degraded', detail: null, scope: 'unknown' });
        expect(instance.getCollaborationSessionState()).toMatchObject({
          documentId: 'replacement-room',
          state: 'degraded',
        });
      }
      instance.destroy();
      expect(nextChannel.listenerCount()).toBe(0);
      expect(nextConnection.listenerCount()).toBe(0);
    },
  );

  it.each(['presence', 'lock'])('keeps the %s subscription when a host callback throws', async (kind) => {
    const onSession = vi.fn();
    const { instance } = await createInstance(vi.fn(), onSession);
    const onChange = vi.fn().mockImplementationOnce(() => {
      throw new Error('Host callback failed');
    });
    if (kind === 'presence') instance.on('awareness-update', onChange);
    else instance.on('locked', onChange);
    type ChannelSnapshot = { remoteActors: Array<{ actorLabel: string }>; isLocked: boolean };
    const listeners = new Set<(snapshot: ChannelSnapshot) => void>();
    const channel = {
      getSnapshot: (): ChannelSnapshot => ({ remoteActors: [], isLocked: true }),
      subscribe(listener: (snapshot: ChannelSnapshot) => void) {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    };
    const connection = createConnectionFacade('retry-channel', { state: 'synced', detail: null, scope: 'read-write' });
    const editor = {
      editorVersion: 2,
      connection: connection.facade,
      presence: kind === 'presence' ? channel : undefined,
      lock: kind === 'lock' ? channel : undefined,
    };
    Reflect.apply(instance.setActiveEditor, instance, [editor]);
    expect(listeners.size).toBe(1);
    Reflect.apply(instance.emit, instance, ['collaboration-ready', { editor }]);
    expect(listeners.size).toBe(1);
    expect(onSession).toHaveBeenCalledTimes(1);
    for (const listener of listeners) listener({ remoteActors: [{ actorLabel: 'Remote' }], isLocked: false });
    expect(onChange).toHaveBeenCalledTimes(2);
    instance.destroy();
    expect(listeners.size).toBe(0);
  });

  it.each([false, true])(
    'keeps the connection subscription when the initial legacy callback throws (replay: %s)',
    async (replay) => {
      const onConnection = vi.fn().mockImplementationOnce(() => {
        throw new Error('Host callback failed');
      });
      const onSession = vi.fn();
      const { instance } = await createInstance(onConnection, onSession);
      const connection = createConnectionFacade(
        'throwing-host',
        {
          state: 'synced',
          detail: null,
          connectionId: 'first',
          scope: 'read-write',
        },
        replay,
      );
      const editor = { editorVersion: 2, connection: connection.facade };
      Reflect.apply(instance.setActiveEditor, instance, [editor]);
      Reflect.apply(instance.emit, instance, ['collaboration-ready', { editor }]);
      expect(connection.listenerCount()).toBe(1);
      expect(onSession).toHaveBeenCalledTimes(1);
      connection.push({ state: 'degraded', detail: null, connectionId: 'second', scope: 'unknown' });
      expect(instance.getCollaborationSessionState()).toMatchObject({ state: 'degraded', scope: 'unknown' });
      expect(onConnection.mock.calls.map(([payload]) => payload.kind)).toEqual(['initial', 'lost']);
      instance.destroy();
      expect(connection.listenerCount()).toBe(0);
    },
  );

  it('retries subscription setup for the same editor after the provider throws', async () => {
    const { instance } = await createInstance();
    const connection = createConnectionFacade('retry-subscribe', {
      state: 'synced',
      detail: null,
      scope: 'read-write',
    });
    const subscribe = vi.fn(connection.facade.subscribe).mockImplementationOnce(() => {
      throw new Error('Provider unavailable');
    });
    const editor = { editorVersion: 2, connection: { ...connection.facade, subscribe } };
    Reflect.apply(instance.setActiveEditor, instance, [editor]);
    Reflect.apply(instance.emit, instance, ['collaboration-ready', { editor }]);
    expect(connection.listenerCount()).toBe(1);
    connection.push({ state: 'degraded', detail: null, scope: 'unknown' });
    expect(instance.getCollaborationSessionState()).toMatchObject({ state: 'degraded', scope: 'unknown' });
  });

  it('starts and reconnects without crypto.randomUUID on a non-secure origin', async () => {
    const { instance } = await createInstance();
    vi.stubGlobal('crypto', { getRandomValues: globalThis.crypto.getRandomValues.bind(globalThis.crypto) });
    const connection = createConnectionFacade('http-room', { state: 'synced', detail: null, scope: 'read-write' });
    const editor = { editorVersion: 2, connection: connection.facade };
    expect(() => Reflect.apply(instance.emit, instance, ['collaboration-ready', { editor }])).not.toThrow();
    expect(instance.getCollaborationSessionState()).toMatchObject({
      connectionId: expect.any(String),
      state: 'synced',
    });
    connection.push({ state: 'degraded', detail: null, scope: 'unknown' });
    connection.push({ state: 'synced', detail: null, scope: 'readonly' });
    expect(instance.getCollaborationSessionState()).toMatchObject({ state: 'synced', scope: 'readonly' });
  });

  it.each(['activate-first', 'ready-first'])(
    'keeps one subscription and session for the same editor: %s',
    async (order) => {
      const onSession = vi.fn();
      const { instance } = await createInstance(vi.fn(), onSession);
      const connection = createConnectionFacade('same-room', { state: 'synced', detail: null, scope: 'read-write' });
      const editor = { editorVersion: 2, connection: connection.facade };
      const activate = () => Reflect.apply(instance.setActiveEditor, instance, [editor]);
      const ready = () => Reflect.apply(instance.emit, instance, ['collaboration-ready', { editor }]);
      if (order === 'activate-first') {
        activate();
        ready();
      } else {
        ready();
        activate();
      }
      expect(onSession).toHaveBeenCalledTimes(1);
      expect(connection.listenerCount()).toBe(1);
      expect(instance.getCollaborationSessionState()).toMatchObject({ state: 'synced', scope: 'read-write' });
    },
  );

  it('publishes one terminal null snapshot on destroy before releasing listeners', async () => {
    const onSession = vi.fn();
    const { instance } = await createInstance(vi.fn(), onSession);
    const connection = createConnectionFacade('destroyed-room', { state: 'synced', detail: null, scope: 'read-write' });
    Reflect.apply(instance.emit, instance, [
      'collaboration-ready',
      { editor: { editorVersion: 2, connection: connection.facade } },
    ]);
    instance.on('collaboration-session-change', ({ session }) =>
      expect(instance.getCollaborationSessionState()).toEqual(session),
    );
    instance.destroy();
    instance.destroy();
    expect(onSession.mock.calls.map(([payload]) => payload.session)).toEqual([
      expect.objectContaining({ scope: 'read-write' }),
      null,
    ]);
    expect(connection.listenerCount()).toBe(0);
    connection.push({ state: 'synced', detail: null, scope: 'read-write' });
    expect(instance.getCollaborationSessionState()).toBeNull();
  });

  it('publishes scope changes without repeating legacy recovery and returns isolated snapshots', async () => {
    const { instance, onCollaborationConnectionChange } = await createInstance();
    const sessions: unknown[] = [];
    instance.on('collaboration-session-change', ({ session }) => {
      expect(instance.getCollaborationSessionState()).toEqual(session);
      sessions.push(session);
      if (session) session.scope = 'unknown';
    });
    const connection = createConnectionFacade('permission-room', {
      state: 'connecting',
      detail: null,
      connectionId: 'attempt-1',
      scope: 'unknown',
    });
    Reflect.apply(instance.emit, instance, [
      'collaboration-ready',
      { editor: { editorVersion: 2, connection: connection.facade } },
    ]);
    connection.push({ state: 'connecting', detail: null, connectionId: 'attempt-1', scope: 'readonly' });
    connection.push({ state: 'synced', detail: null, connectionId: 'attempt-1', scope: 'readonly' });
    expect(instance.getCollaborationSessionState()).toEqual({
      documentId: 'permission-room',
      connectionId: 'attempt-1',
      state: 'synced',
      scope: 'readonly',
    });
    connection.push({ state: 'synced', detail: null, connectionId: 'attempt-1', scope: 'read-write' });
    expect(sessions).toHaveLength(4);
    expect(onCollaborationConnectionChange.mock.calls.map(([payload]) => payload.kind)).toEqual(['initial', 'initial']);
    const snapshot = instance.getCollaborationSessionState();
    if (!snapshot) throw new Error('Expected current session');
    snapshot.scope = 'readonly';
    expect(instance.getCollaborationSessionState()?.scope).toBe('read-write');
    connection.push({ state: 'degraded', detail: null, connectionId: 'attempt-2', scope: 'unknown' });
    expect(instance.getCollaborationSessionState()?.scope).toBe('unknown');
    connection.push({ state: 'synced', detail: null, connectionId: 'attempt-2', scope: 'readonly' });
    expect(onCollaborationConnectionChange.mock.calls.at(-1)?.[0].kind).toBe('recovered');
  });

  it('ignores callbacks captured before a document replacement', async () => {
    const { instance } = await createInstance();
    let stale: (snapshot: Snapshot) => void = () => {
      throw new Error('Expected subscription');
    };
    const first = {
      documentId: 'old-room',
      subscribe(listener: (snapshot: Snapshot) => void) {
        stale = listener;
        return () => {};
      },
    };
    Reflect.apply(instance.emit, instance, [
      'collaboration-ready',
      { editor: { editorVersion: 2, connection: first } },
    ]);
    const second = createConnectionFacade('new-room', {
      state: 'connecting',
      detail: null,
      connectionId: 'new-attempt',
      scope: 'unknown',
    });
    Reflect.apply(instance.emit, instance, [
      'collaboration-ready',
      { editor: { editorVersion: 2, connection: second.facade } },
    ]);
    stale({ state: 'synced', detail: null, connectionId: 'old-attempt', scope: 'read-write' });
    expect(instance.getCollaborationSessionState()).toEqual({
      documentId: 'new-room',
      connectionId: 'new-attempt',
      state: 'connecting',
      scope: 'unknown',
    });
    instance.destroy();
    expect(instance.getCollaborationSessionState()).toBeNull();
  });
});

it('SD-7118 calls the configuration callback and clears admission when the editor detaches', async () => {
  const onSession = vi.fn();
  const { instance } = await createInstance(vi.fn(), onSession);
  const connection = createConnectionFacade('detached-room', {
    state: 'synced',
    detail: null,
    connectionId: 'detached-attempt',
    scope: 'read-write',
  });
  Reflect.apply(instance.emit, instance, [
    'collaboration-ready',
    { editor: { editorVersion: 2, connection: connection.facade } },
  ]);
  expect(onSession).toHaveBeenCalledWith({
    superdoc: instance,
    session: { documentId: 'detached-room', connectionId: 'detached-attempt', state: 'synced', scope: 'read-write' },
  });
  instance.setActiveEditor(null);
  expect(instance.getCollaborationSessionState()).toBeNull();
  expect(connection.listenerCount()).toBe(0);
  expect(onSession).toHaveBeenLastCalledWith({ superdoc: instance, session: null });
});
