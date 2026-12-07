import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test, { type TestContext } from 'node:test';
import { createExampleAuthorize, signExampleToken, type ExampleTokenClaims } from '../src/auth/example-token.ts';
import { createFileRoomStore } from '../src/storage/file.ts';
import { connect, open, startServer, waitFor } from './helpers.ts';

const SECRET = 'test-secret-that-is-at-least-32-characters';
const ROOM = 'sd2/v2.1/contract-42';

const token = (claims: Partial<ExampleTokenClaims>, secret = SECRET) =>
  signExampleToken(secret, { sub: 'alice', documents: ['contract-42'], exp: Math.floor(Date.now() / 1000) + 60, ...claims });

async function start(t: TestContext) {
  const storageDirectory = await mkdtemp(path.join(tmpdir(), 'collaboration-server-'));
  const server = await startServer(t, { storageDirectory, authorize: createExampleAuthorize(SECRET) });
  t.after(() => rm(storageDirectory, { recursive: true, force: true }));
  return server;
}

test('a public room admits readers with or without an empty authentication greeting', async (t) => {
  const storageDirectory = await mkdtemp(path.join(tmpdir(), 'collaboration-server-'));
  const running = await startServer(t, { storageDirectory });
  t.after(() => rm(storageDirectory, { recursive: true, force: true }));
  const writer = await connect(running, ROOM, { token: () => '' });
  writer.document.getText('body').insert(0, 'public change');
  await waitFor(() => writer.pendingChanges() === 0, 'the public edit to reach the server');
  const reader = await connect(running, ROOM);
  assert.equal(reader.document.getText('body').toString(), 'public change');
});

test('a valid token for the document opens the room', async (t) => {
  const running = await start(t);
  assert.equal((await open(running, ROOM, { token: token({}) })).outcome, 'synced');
});

test('a connection without a token never gets into the room', async (t) => {
  const running = await start(t);
  for (const value of [undefined, '']) {
    assert.equal((await open(running, ROOM, { token: value, waitMs: 1000 })).outcome, 'pending');
  }
  assert.equal(running.server.getConnectionsCount(), 0);
});

test('a connection without a valid token for the document is refused', async (t) => {
  const running = await start(t);
  const refused = {
    'wrong secret': token({}, 'a-different-secret-of-at-least-32-chars'),
    expired: token({ exp: Math.floor(Date.now() / 1000) - 1 }),
    'another document': token({ documents: ['contract-43'] }),
    'not a token': 'hello',
  };
  for (const [name, value] of Object.entries(refused)) {
    assert.equal((await open(running, ROOM, { token: value })).outcome, 'denied', name);
  }
  assert.equal(
    (await open(running, 'not-a-superdoc-room', { token: token({ documents: '*' }) })).outcome,
    'denied',
    'a room name that is not a SuperDoc room',
  );
});

test('a read-only token follows the room but its edits are dropped', async (t) => {
  const running = await start(t);
  const writer = await connect(running, ROOM, { token: token({ sub: 'alice' }) });
  const reader = await connect(running, ROOM, { token: token({ sub: 'bob', readOnly: true }) });

  writer.document.getText('body').insert(0, 'From Alice. ');
  await waitFor(() => reader.document.getText('body').toString() === 'From Alice. ', 'the reader to receive the writer edit');

  reader.document.getText('body').insert(0, 'From Bob. ');
  await new Promise((resolve) => setTimeout(resolve, 200));
  assert.equal(writer.document.getText('body').toString(), 'From Alice. ', 'the reader edit never reaches the writer');
  assert.equal(running.server.documents.get(ROOM)?.getText('body').toString(), 'From Alice. ', 'or the server');
});

for (const legacyVersion of [undefined, '2.26.0']) {
  test(`an enrolled room tells a ${legacyVersion ?? 'version-unknown'} writer to upgrade before reconnecting`, async (t) => {
    const storageDirectory = await mkdtemp(path.join(tmpdir(), 'collaboration-server-'));
    const roomStore = createFileRoomStore(storageDirectory);
    const authenticate = createExampleAuthorize(SECRET);
    const legacyToken = token({ sub: 'desktop-user' });
    const upgradedToken = token({ sub: 'web-user' });
    const releases = new Map([[legacyToken, legacyVersion], [upgradedToken, '2.37.0']]);
    let enrolled = false;
    const admissions: Array<[string, string | null, string, string | null]> = [];
    const running = await startServer(t, {
      storageDirectory,
      roomStore,
      async authorize(request) {
        const access = await authenticate(request);
        return access && { ...access, editorVersion: releases.get(request.token) };
      },
      writerCompatibility({ userId, documentId, roomName, editorVersion }) {
        admissions.push([userId, documentId, roomName, editorVersion ?? null]);
        return enrolled ? { allowedEditorVersions: ['2.34.0', '2.37.0'], requiredVersion: '2.37.0' } : null;
      },
    });
    t.after(() => rm(storageDirectory, { recursive: true, force: true }));

    const legacy = await connect(running, ROOM, { token: legacyToken });
    legacy.document.getText('body').insert(0, 'Original agreement.');
    await waitFor(() => legacy.pendingChanges() === 0, 'the legacy edit to sync');
    legacy.leave();
    await waitFor(() => running.server.getDocumentsCount() === 0, 'the existing room to persist');
    const before = await roomStore.load(ROOM);
    assert.ok(before);

    enrolled = true;
    legacy.document.getText('body').insert(0, 'Offline note. ');
    const reconnect = await open(running, ROOM, { token: legacyToken, document: legacy.document });
    assert.equal(reconnect.outcome, 'denied', 'the old writer must receive a decision before sync');
    assert.match(reconnect.denialReason ?? '', /up(?:date|grade)/i);
    assert.match(reconnect.denialReason ?? '', /2\.37\.0/);
    assert.deepEqual(admissions.at(-1), ['desktop-user', 'contract-42', ROOM, legacyVersion ?? null]);
    assert.deepEqual(await roomStore.load(ROOM), before, 'refusal must preserve the stored room');
    assert.equal(legacy.document.getText('body').toString(), 'Offline note. Original agreement.', 'the unsaved edit remains local');

    const upgraded = await connect(running, ROOM, { token: upgradedToken });
    assert.deepEqual(admissions.at(-1), ['web-user', 'contract-42', ROOM, '2.37.0']);
    assert.equal(upgraded.document.getText('body').toString(), 'Original agreement.');
    upgraded.document.getText('body').insert(0, 'Signed. ');
    await waitFor(() => upgraded.pendingChanges() === 0, 'the qualified edit to sync');
    upgraded.leave();
    await waitFor(() => running.server.getDocumentsCount() === 0, 'the qualified edit to persist');
    const reader = await connect(running, ROOM, { token: upgradedToken });
    assert.equal(reader.document.getText('body').toString(), 'Signed. Original agreement.');
  });
}

test('an active legacy writer can finish and save while the room holds a new editor on upgrade', async (t) => {
  const storageDirectory = await mkdtemp(path.join(tmpdir(), 'collaboration-server-'));
  const authenticate = createExampleAuthorize(SECRET);
  const legacyToken = token({ sub: 'legacy' });
  const upgradedToken = token({ sub: 'upgraded' });
  let enrolled = false;
  const running = await startServer(t, {
    storageDirectory,
    async authorize(request) {
      const access = await authenticate(request);
      return access && { ...access, editorVersion: request.token === upgradedToken ? '2.37.0' : undefined };
    },
    writerCompatibility() {
      return enrolled ? { allowedEditorVersions: ['2.37.0'], requiredVersion: '2.37.0' } : null;
    },
  });
  t.after(() => rm(storageDirectory, { recursive: true, force: true }));
  const legacy = await connect(running, ROOM, { token: legacyToken });
  enrolled = true;
  const waiting = await open(running, ROOM, { token: upgradedToken });
  assert.equal(waiting.outcome, 'denied');
  assert.match(waiting.denialReason ?? '', /wait|finish/i);

  legacy.document.getText('body').insert(0, 'Final edit before upgrade.');
  await waitFor(() => legacy.pendingChanges() === 0, 'the active writer to save');
  legacy.leave();
  await waitFor(() => running.server.getDocumentsCount() === 0, 'the room to unload');
  const upgraded = await connect(running, ROOM, { token: upgradedToken });
  assert.equal(upgraded.document.getText('body').toString(), 'Final edit before upgrade.');
});

test('authorized viewers can follow an existing room throughout a writer upgrade', async (t) => {
  const storageDirectory = await mkdtemp(path.join(tmpdir(), 'collaboration-server-'));
  let enrolled = false;
  const running = await startServer(t, {
    storageDirectory,
    authorize: createExampleAuthorize(SECRET),
    writerCompatibility: () => enrolled ? { allowedEditorVersions: ['2.37.0'], requiredVersion: '2.37.0' } : null,
  });
  t.after(() => rm(storageDirectory, { recursive: true, force: true }));

  const legacy = await connect(running, ROOM, { token: token({ sub: 'legacy' }) });
  enrolled = true;
  const viewer = await connect(running, ROOM, { token: token({ sub: 'viewer', readOnly: true }) });
  legacy.document.getText('body').insert(0, 'Old edit.');
  await waitFor(() => viewer.document.getText('body').toString() === 'Old edit.', 'the viewer to receive the legacy edit');
  legacy.leave();
  await waitFor(() => running.server.documents.get(ROOM)?.getConnectionsCount() === 1, 'the writer to leave');

  const writer = await connect(running, ROOM, { token: token({ sub: 'new', editorVersion: '2.37.0', requiresEnrolledRoom: true }) });
  writer.document.getText('body').insert(0, 'New edit. ');
  await waitFor(() => viewer.document.getText('body').toString() === 'New edit. Old edit.', 'the same viewer to receive the upgraded edit');
});

test('rollout credentials wait for enrollment while an existing room stays open to its old deployment', async (t) => {
  const storageDirectory = await mkdtemp(path.join(tmpdir(), 'collaboration-server-'));
  const authenticate = createExampleAuthorize(SECRET);
  const existing = token({ sub: 'existing' });
  const rollout = token({ sub: 'rollout', editorVersion: '2.37.0', requiresEnrolledRoom: true });
  const running = await startServer(t, {
    storageDirectory,
    authorize: authenticate,
    writerCompatibility: () => null,
  });
  t.after(() => rm(storageDirectory, { recursive: true, force: true }));
  const original = await connect(running, ROOM, { token: existing });
  original.document.getText('body').insert(0, 'Still editing.');
  await waitFor(() => original.pendingChanges() === 0, 'the original edit to sync');
  const held = await open(running, ROOM, { token: rollout });
  assert.equal(held.outcome, 'denied');
  assert.match(held.denialReason ?? '', /wait/i);
  await assert.rejects(running.server.openDirectConnection(ROOM, { editorVersion: '2.37.0', requiresEnrolledRoom: true }), /wait/i);
  assert.equal(original.document.getText('body').toString(), 'Still editing.');
});
