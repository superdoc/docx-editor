import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { autosaveUrl, loadConfig, openWriterPolicies, websocketUrl } from '../src/config.ts';

const SECRET = 'test-secret-that-is-at-least-32-characters';

test('defaults to loopback, local storage, token checks and DOCX autosave', () => {
  assert.deepEqual(loadConfig({ COLLABORATION_AUTH_SECRET: SECRET }), {
    port: 1234,
    host: '127.0.0.1',
    storageDirectory: './collaboration-data',
    boundedTransferDirectory: 'collaboration-data/.bounded-transfers',
    auth: { mode: 'example-token', secret: SECRET },
    docx: { mode: 'autosave', directory: './collaboration-docx', idleMs: 10000 },
  });
});

test('DOCX autosave can be tuned or turned off', () => {
  const base = { COLLABORATION_AUTH: 'none' };
  assert.deepEqual(loadConfig({ ...base, COLLABORATION_DOCX: 'off' }).docx, { mode: 'off' });
  assert.deepEqual(loadConfig({ ...base, COLLABORATION_DOCX_DIR: '/data/docx', COLLABORATION_DOCX_IDLE_MS: '3000' }).docx, {
    mode: 'autosave',
    directory: '/data/docx',
    idleMs: 3000,
  });
  assert.throws(() => loadConfig({ ...base, COLLABORATION_DOCX: 'sometimes' }), /"autosave" or "off"/);
  assert.throws(() => loadConfig({ ...base, COLLABORATION_DOCX_IDLE_MS: 'soon' }), /COLLABORATION_DOCX_IDLE_MS/);
});

test('refuses to start with token checks but no usable secret', () => {
  assert.throws(() => loadConfig({}), /COLLABORATION_AUTH_SECRET/);
  assert.throws(() => loadConfig({ COLLABORATION_AUTH_SECRET: 'too-short' }), /at least 32 characters/);
});

test('access checks turn off only when asked explicitly', () => {
  assert.deepEqual(loadConfig({ COLLABORATION_AUTH: 'none' }).auth, { mode: 'none' });
  assert.throws(() => loadConfig({ COLLABORATION_AUTH: 'off' }), /"example-token" or "none"/);
});

test('rejects an invalid port', () => {
  assert.throws(() => loadConfig({ PORT: '0', COLLABORATION_AUTH: 'none' }), /PORT/);
  assert.throws(() => loadConfig({ PORT: 'http', COLLABORATION_AUTH: 'none' }), /PORT/);
});

test('the autosave connects to loopback in the address family the server listens on', () => {
  assert.equal(autosaveUrl({ host: '127.0.0.1', port: 1234 }), 'ws://127.0.0.1:1234');
  assert.equal(autosaveUrl({ host: '0.0.0.0', port: 1234 }), 'ws://127.0.0.1:1234');
  assert.equal(autosaveUrl({ host: '::1', port: 1234 }), 'ws://[::1]:1234');
  assert.equal(autosaveUrl({ host: '::', port: 1234 }), 'ws://[::1]:1234');
  assert.equal(autosaveUrl({ host: 'collab.internal', port: 1234 }), 'ws://collab.internal:1234');
  assert.doesNotThrow(() => new URL(websocketUrl('::1', 1234)));
});

test('SQLite endpoints own stable transfer spools and can designate the previous spool on restart', () => {
  const env = { COLLABORATION_AUTH: 'none', COLLABORATION_SQLITE_FILE: '/data/rooms.sqlite', COLLABORATION_STORAGE_DIR: '/data' };
  const first = loadConfig({ ...env, PORT: '1234' });
  const second = loadConfig({ ...env, PORT: '1235' });
  assert.equal(first.storageDirectory, second.storageDirectory);
  assert.equal(first.boundedTransferDirectory, '/data/.bounded-transfers-127.0.0.1-1234');
  assert.equal(second.boundedTransferDirectory, '/data/.bounded-transfers-127.0.0.1-1235');
  const legacy = loadConfig({ ...env, COLLABORATION_TRANSFER_DIR: '/data/.bounded-transfers' });
  assert.equal(legacy.boundedTransferDirectory, '/data/.bounded-transfers');
});

test('room enrollment accepts exact qualified editor releases and rejects unusable policies', async () => {
  const { isWriterPolicy } = await import('../src/writer-compatibility.ts');
  const policyFor = (release: string) => ({ allowedEditorVersions: [release], requiredVersion: release });
  assert.equal(isWriterPolicy(policyFor('2.38.0-next.8')), true);
  assert.equal(isWriterPolicy(policyFor('2.38.0-next.08')), false);
  assert.equal(isWriterPolicy(policyFor('^2.37.0')), false);
  assert.equal(isWriterPolicy({ allowedEditorVersions: ['2.37.0'], requiredVersion: '2.26.0' }), false);
});

test('DOCX enrollment only commits policies that its actual autosaver can serve after a clean restart', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'autosave-policies-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const source = join(directory, 'proposal.json');
  const accepted = join(directory, '.superdoc-writer-policies.json');
  const legacy = '2.34.0';
  const incoming = '2.37.0';
  const deployment = { autosave: { editorVersion: legacy, legacyEditorVersion: legacy } };
  const one = { room: { allowedEditorVersions: [legacy, incoming], requiredVersion: incoming } };
  await writeFile(source, JSON.stringify(one));
  await assert.rejects(openWriterPolicies(directory, source, { autosave: {} }), /AUTOSAVE_EDITOR_VERSION/);
  await assert.rejects(readFile(accepted), { code: 'ENOENT' });
  await assert.rejects(openWriterPolicies(directory, source, { authenticated: false }), /authenticated/);
  await assert.rejects(readFile(accepted), { code: 'ENOENT' });
  await writeFile(source, '{}');
  const live = await openWriterPolicies(directory, source, deployment);
  await writeFile(source, JSON.stringify(one));
  await assert.rejects(live.reload(), /stop.*DOCX.*restart/i);
  assert.equal(live.policyFor('room'), null);
  assert.deepEqual(JSON.parse(await readFile(accepted, 'utf8')), {});
  const restarted = await openWriterPolicies(directory, source, deployment);
  assert.deepEqual(restarted.policyFor('room'), one.room);
  await writeFile(source, JSON.stringify({ room: { allowedEditorVersions: [incoming], requiredVersion: incoming } }));
  await assert.rejects(restarted.reload(), /autosave.*2.34.0.*room/i);
  assert.deepEqual(JSON.parse(await readFile(accepted, 'utf8')), one);
  await assert.rejects(openWriterPolicies(directory, undefined, {
    autosave: { editorVersion: incoming, legacyEditorVersion: legacy },
  }), /unenrolled rooms/);
});

test('accepted enrollment survives a rejected reload and a restart without its input file', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'writer-policies-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const source = join(directory, 'enroll.json');
  const release = { allowedEditorVersions: ['2.37.0'], requiredVersion: '2.37.0' };
  await writeFile(source, JSON.stringify({ room: release }));
  const active = await openWriterPolicies(directory, source);
  assert.deepEqual(active.policyFor('room'), release);
  await writeFile(source, '{}');
  await assert.rejects(active.reload(), /Cannot remove/);
  const restarted = await openWriterPolicies(directory);
  assert.equal(restarted.enabled, true);
  assert.deepEqual(restarted.policyFor('room'), release);
});
