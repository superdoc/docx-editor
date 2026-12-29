import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test, { type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createSuperDocClient } from '@superdoc/sdk';
import { signExampleToken } from '../src/auth/example-token.ts';
import { connect, freePort, open, startServer, waitFor, type Client } from './helpers.ts';

const SECRET = 'test-secret-that-is-at-least-32-characters';
const ROOM = 'sd2/v2.1/contract-42';
const templateDirectory = fileURLToPath(new URL('..', import.meta.url));

const token = (secret: string) =>
  signExampleToken(secret, { sub: 'alice', documents: ['contract-42'], exp: Math.floor(Date.now() / 1000) + 60 });

interface RunningEntry {
  child: ChildProcess;
  output: () => string;
  exited: Promise<number | null>;
}

function runEntry(t: TestContext, env: Record<string, string>): RunningEntry {
  const child = spawn(process.env.SUPERDOC_NODE_EXECUTABLE ?? process.execPath, ['--import', 'tsx', 'server.ts'], {
    cwd: templateDirectory,
    env: { PATH: process.env.PATH ?? '', HOST: '127.0.0.1', COLLABORATION_DOCX: 'off', ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  child.stdout?.on('data', (chunk) => (output += chunk));
  child.stderr?.on('data', (chunk) => (output += chunk));
  const exited = new Promise<number | null>((resolve) => child.once('exit', (code) => resolve(code)));
  t.after(() => {
    if (child.exitCode === null) child.kill('SIGKILL');
  });
  return { child, output: () => output, exited };
}

async function waitForOutput(entry: RunningEntry, text: string, timeoutMs = 30_000) {
  const deadline = Date.now() + timeoutMs;
  while (!entry.output().includes(text)) {
    if (entry.child.exitCode !== null) throw new Error(`server.ts exited early:\n${entry.output()}`);
    if (Date.now() > deadline) throw new Error(`Timed out waiting for "${text}":\n${entry.output()}`);
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

async function storageDirectory(t: TestContext) {
  const directory = await mkdtemp(path.join(tmpdir(), 'collaboration-server-entry-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return directory;
}

test('pnpm start serves rooms, checks tokens and stops cleanly on SIGTERM', async (t) => {
  const port = await freePort();
  const directory = await storageDirectory(t);
  const entry = runEntry(t, {
    PORT: String(port),
    COLLABORATION_AUTH_SECRET: SECRET,
    COLLABORATION_STORAGE_DIR: directory,
  });
  await waitForOutput(entry, 'Collaboration server listening');

  const clients: Client[] = [];
  t.after(() => clients.forEach((client) => client.leave()));
  const running = { port, clients };
  const writer = await connect(running, ROOM, { token: token(SECRET) });
  writer.document.getText('body').insert(0, 'Acknowledged before SIGTERM.');
  await waitFor(() => writer.pendingChanges() === 0, 'the edit acknowledgement');
  assert.equal(
    (await open(running, ROOM, { token: token('a-different-secret-of-at-least-32-chars') })).outcome,
    'denied',
  );
  entry.child.kill('SIGTERM');
  assert.equal(await entry.exited, 0);

  const restarted = await startServer(t, { storageDirectory: directory });
  const reloaded = await connect(restarted, ROOM);
  assert.equal(reloaded.document.getText('body').toString(), 'Acknowledged before SIGTERM.');
});

test('SIGTERM flushes a connected writer’s pending DOCX with an autosave build and no enrollment file', async (t) => {
  const port = await freePort();
  const directory = await storageDirectory(t);
  const env = {
    PORT: String(port),
    COLLABORATION_AUTH_SECRET: SECRET,
    COLLABORATION_STORAGE_DIR: path.join(directory, 'rooms'),
    COLLABORATION_DOCX: 'autosave',
    COLLABORATION_DOCX_DIR: directory,
    COLLABORATION_DOCX_IDLE_MS: '60000',
    COLLABORATION_AUTOSAVE_EDITOR_VERSION: '2.37.0',
    ...(process.env.SUPERDOC_CLI_BIN && { SUPERDOC_CLI_BIN: process.env.SUPERDOC_CLI_BIN }),
  };
  const entry = runEntry(t, env);
  await waitForOutput(entry, 'Collaboration server listening');
  const sdk = createSuperDocClient();
  t.after(() => sdk.dispose());
  const seedPath = path.join(directory, 'seed.docx');
  const seed = await sdk.open({});
  await seed.save({ out: seedPath, force: true });
  await seed.close({ discard: true });
  const room = { providerType: 'hocuspocus' as const, url: `ws://127.0.0.1:${port}`, documentId: 'contract-42' };
  const auth = { collaborationAuth: { type: 'token' as const, token: token(SECRET) } };
  const doc = await sdk.open({ doc: seedPath, collaboration: { ...room, roomMode: 'create' } }, auth);
  const finalEdit = 'Last acknowledged edit before shutdown.';
  assert.equal((await doc.create.paragraph({ text: finalEdit })).success, true);
  await doc.save({ out: path.join(directory, 'writer.docx'), force: true });
  const peer = await sdk.open({ collaboration: { ...room, roomMode: 'join' } }, auth);
  assert.ok((await peer.getText({})).includes(finalEdit));
  await peer.close({ discard: true });
  const output = path.join(directory, 'contract-42.docx');
  await assert.rejects(readFile(output), { code: 'ENOENT' });
  entry.child.kill('SIGTERM');
  assert.equal(await entry.exited, 0);
  assert.match(entry.output(), /Saved contract-42\.docx/);
  const saved = await sdk.open({ doc: output });
  assert.ok((await saved.getText({})).includes(finalEdit));
  await saved.close({ discard: true });
  const restarted = runEntry(t, env);
  await waitForOutput(restarted, 'Collaboration server listening');
  await doc.close({ discard: true });
  restarted.child.kill('SIGTERM');
  assert.equal(await restarted.exited, 0);
});

test('rejected SQLite writer enrollment leaves the existing room and restart configuration intact', async (t) => {
  const directory = await storageDirectory(t);
  const port = await freePort();
  const env = {
    PORT: String(port),
    COLLABORATION_AUTH_SECRET: SECRET,
    COLLABORATION_STORAGE_DIR: directory,
    COLLABORATION_SQLITE_FILE: path.join(directory, 'rooms.sqlite'),
  };
  const clients: Client[] = [];
  t.after(() => clients.forEach((client) => client.leave()));
  const original = runEntry(t, env);
  await waitForOutput(original, 'Collaboration server listening');
  const writer = await connect({ port, clients }, ROOM, { token: token(SECRET) });
  writer.document.getText('body').insert(0, 'Existing shared SQLite room.');
  await waitFor(() => writer.pendingChanges() === 0, 'stored edit');
  original.child.kill('SIGTERM');
  assert.equal(await original.exited, 0);
  writer.leave();

  const proposal = path.join(directory, 'policies.json');
  await writeFile(proposal, JSON.stringify({ [ROOM]: { allowedEditorVersions: ['2.37.0'], requiredVersion: '2.37.0' } }));
  const refused = runEntry(t, { ...env, COLLABORATION_WRITER_POLICIES_FILE: proposal });
  assert.notEqual(await refused.exited, 0);
  assert.match(refused.output(), /single admission owner/);
  await assert.rejects(readFile(path.join(directory, '.superdoc-writer-policies.json')), { code: 'ENOENT' });

  const restarted = runEntry(t, env);
  await waitForOutput(restarted, 'Collaboration server listening');
  const reader = await connect({ port, clients }, ROOM, { token: token(SECRET) });
  assert.equal(reader.document.getText('body').toString(), 'Existing shared SQLite room.');
  restarted.child.kill('SIGTERM');
  assert.equal(await restarted.exited, 0);
});

test('pnpm start refuses to run with token checks but no secret', async (t) => {
  const entry = runEntry(t, { PORT: String(await freePort()), COLLABORATION_STORAGE_DIR: await storageDirectory(t) });

  assert.notEqual(await entry.exited, 0);
  assert.match(entry.output(), /COLLABORATION_AUTH_SECRET/);
});

test('pnpm start reads enrolled room releases and admits the matching deployed editor', async (t) => {
  const port = await freePort();
  const directory = await storageDirectory(t);
  const config = path.join(directory, 'room-releases.json');
  await writeFile(config, '{}');
  const entry = runEntry(t, {
    PORT: String(port),
    COLLABORATION_AUTH_SECRET: SECRET,
    COLLABORATION_STORAGE_DIR: directory,
    COLLABORATION_WRITER_POLICIES_FILE: config,
  });
  await waitForOutput(entry, 'Collaboration server listening');
  const clients: Client[] = [];
  t.after(() => { for (const client of clients) client.leave(); });
  const active = await connect({ port, clients }, ROOM, { token: token(SECRET) });
  await writeFile(config, JSON.stringify({
    [ROOM]: { allowedEditorVersions: ['2.37.0'], requiredVersion: '2.37.0' },
  }));
  entry.child.kill('SIGHUP');
  await waitForOutput(entry, 'Room writer policies reloaded');
  const old = await open({ port, clients }, ROOM, { token: token(SECRET) });
  assert.equal(old.outcome, 'denied');
  assert.match(old.denialReason ?? '', /Update SuperDoc to 2\.37\.0/);
  const upgraded = signExampleToken(SECRET, {
    sub: 'web', documents: ['contract-42'], editorVersion: '2.37.0', requiresEnrolledRoom: true,
    exp: Math.floor(Date.now() / 1000) + 60,
  });
  assert.match((await open({ port, clients }, ROOM, { token: upgraded })).denialReason ?? '', /wait/i);
  active.document.getText('body').insert(0, 'Final edit on the old release.');
  await waitFor(() => active.pendingChanges() === 0, 'the active writer to save');
  active.leave();
  const fresh = await connect({ port, clients }, ROOM, { token: upgraded });
  assert.equal(fresh.document.getText('body').toString(), 'Final edit on the old release.');
});
