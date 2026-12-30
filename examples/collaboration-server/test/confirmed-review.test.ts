import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SuperDocCliError, SuperDocClient, type SuperDocDocument } from '@superdoc/sdk';
import { decideAllWithReceipt, type ReviewDocument } from '../src/agent/confirmed-review.ts';

const sdkCompatible: SuperDocDocument extends ReviewDocument ? true : false = true;
const isSessionReleased = (error: unknown) => error instanceof SuperDocCliError && error.details != null
  && typeof error.details === 'object' && 'sessionReleased' in error.details && error.details.sessionReleased === true;
const options = { decision: 'accept' as const, timeoutMs: 1000, isSessionReleased,
  isRefusal: (error: unknown) => error instanceof Error && error.message === 'explicit refusal' };
function controlledDocument() {
  const calls = { receipts: 0, closes: 0 };
  const document: ReviewDocument = {
    trackChanges: { decide: async () => ({ success: true }), list: async () => ({ items: [{ id: 'pending' }] }) },
    collaboration: { waitForServerReceipt: async () => { calls.receipts++; } },
    close: async () => { calls.closes++; },
  };
  return { document, calls };
}
test('accepts the actual SDK document contract', () => assert.equal(sdkCompatible, true));
test('keeps a local refusal incomplete before any receipt or close', async () => {
  const { document, calls } = controlledDocument();
  document.trackChanges.decide = async () => ({ success: false });
  const result = await decideAllWithReceipt(document, { ...options, rejoin: async () => { throw new Error('Unexpected join'); } });
  assert.equal(result.status, 'incomplete');
  assert.deepEqual(calls, { receipts: 0, closes: 0 });
});
test('does not turn a pre-dispatch explicit refusal into received', async () => {
  const old = controlledDocument(); const fresh = controlledDocument();
  old.document.trackChanges.decide = async () => { throw new Error('explicit refusal'); };
  const result = await decideAllWithReceipt(old.document, { ...options, rejoin: async () => fresh.document });
  assert.equal(result.status, 'incomplete');
  assert.equal(result.document, fresh.document);
  assert.deepEqual(old.calls, { receipts: 0, closes: 1 });
});
test('keeps unknown failures and unconfirmed local work in the original session', async () => {
  const { document, calls } = controlledDocument();
  document.collaboration.waitForServerReceipt = async () => { throw new Error('timeout'); };
  const result = await decideAllWithReceipt(document, { ...options, rejoin: async () => { throw new Error('Unexpected join'); } });
  assert.equal(result.status, 'unconfirmed');
  assert.equal(result.document, document);
  assert.equal(calls.closes, 0);
});

for (const code of [4003, 4005]) test(`recognizes only the configured refusal in actual SDK error details (${code})`, async () => {
  const old = controlledDocument(); const fresh = controlledDocument();
  old.document.collaboration.waitForServerReceipt = async () => { throw new SuperDocCliError('Server failure', {
    code: 'COLLABORATION_CONNECTION_FAILED', details: { diagnosticDetails: { detail: { providerFamily: 'y-websocket', code } } },
  }); };
  const result = await decideAllWithReceipt(old.document, { ...options, rejoin: async () => fresh.document,
    isRefusal: error => {
      if (!(error instanceof SuperDocCliError) || error.code !== 'COLLABORATION_CONNECTION_FAILED') return false;
      const details = error.details as { diagnosticDetails?: { detail?: { providerFamily?: string; code?: number } } } | undefined;
      return details?.diagnosticDetails?.detail?.providerFamily === 'y-websocket' && details.diagnosticDetails.detail.code === 4003;
    },
  });
  assert.equal(result.status, code === 4003 ? 'incomplete' : 'unconfirmed');
  assert.equal(old.calls.closes, code === 4003 ? 1 : 0);
});

function refusal() {
  return new SuperDocCliError('Review refused', { code: 'COLLABORATION_CONNECTION_FAILED',
    details: { diagnosticDetails: { detail: { providerFamily: 'y-websocket', code: 4003 } } } });
}
const sdkRefusal = (error: unknown) => {
  if (!(error instanceof SuperDocCliError) || error.code !== 'COLLABORATION_CONNECTION_FAILED') return false;
  const details = error.details as { diagnosticDetails?: { detail?: { providerFamily?: string; code?: number } } } | undefined;
  return details?.diagnosticDetails?.detail?.providerFamily === 'y-websocket' && details.diagnosticDetails.detail.code === 4003;
};
test('recovers a released SDK close failure and preserves both diagnostics', async () => {
  const old = controlledDocument(); const fresh = controlledDocument();
  const original = refusal(); const closeError = new SuperDocCliError('Close failed after release', {
    code: original.code, details: { sessionReleased: true },
  });
  old.document.collaboration.waitForServerReceipt = async () => { throw original; };
  old.document.close = async () => { old.calls.closes++; throw closeError; };
  let rejoins = 0;
  const result = await decideAllWithReceipt(old.document, { ...options, isRefusal: sdkRefusal,
    rejoin: async () => { rejoins++; return fresh.document; },
  });
  assert.equal(result.status, 'incomplete'); assert.equal(result.document, fresh.document);
  assert.equal(result.error, original); assert.equal((result as { closeError?: unknown }).closeError, closeError);
  assert.equal(rejoins, 1); assert.equal(old.calls.closes, 1);
});
for (const released of [undefined, false, 'true']) test(`does not rejoin after uncertain SDK close release (${JSON.stringify(released)})`, async () => {
  const old = controlledDocument(); const closeError = new SuperDocCliError('Close failed', {
    code: 'COLLABORATION_CONNECTION_FAILED', details: { sessionReleased: released },
  });
  old.document.collaboration.waitForServerReceipt = async () => { throw refusal(); };
  old.document.close = async () => { throw closeError; };
  await assert.rejects(decideAllWithReceipt(old.document, { ...options, isRefusal: sdkRefusal,
    rejoin: async () => { throw new Error('Must not join'); },
  }), error => error === closeError);
});
test('does not trust an unrelated close error with a release-shaped property', async () => {
  const old = controlledDocument(); const closeError = Object.assign(new Error('Unknown close failure'), { name: 'SuperDocCliError', code: 'COLLABORATION_CONNECTION_FAILED', details: { sessionReleased: true } });
  old.document.collaboration.waitForServerReceipt = async () => { throw refusal(); };
  old.document.close = async () => { throw closeError; };
  await assert.rejects(decideAllWithReceipt(old.document, { ...options, isRefusal: sdkRefusal,
    rejoin: async () => { throw new Error('Must not join'); },
  }), error => error === closeError);
});

for (const released of [true, false]) test(`actual SDK RPC close releases a handle only with proof (${released})`, async () => {
  const directory = await mkdtemp(join(tmpdir(), 'confirmed-review-sdk-'));
  const host = join(directory, 'host.mjs'); const trace = join(directory, 'trace.jsonl');
  await writeFile(host, String.raw`#!/usr/bin/env node
import { appendFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
const write = frame => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...frame }) + '\n');
const failure = released => ({ code: -32010, message: 'Review refused', data: { cliCode: 'COLLABORATION_CONNECTION_FAILED', exitCode: 1, details: {
  diagnosticDetails: { detail: { providerFamily: 'y-websocket', code: 4003 } }, ...(released ? { sessionReleased: true } : {}),
} } });
createInterface({ input: process.stdin }).on('line', line => {
  const request = JSON.parse(line); const { id, method, params = {} } = request;
  appendFileSync(process.env.REVIEW_TEST_TRACE, JSON.stringify(request) + '\n');
  if (method === 'host.capabilities') write({ id, result: { protocolVersion: '1.0', features: ['cli.invoke', 'host.shutdown', 'document.waitForServerReceipt'] } });
  else if (method === 'document.waitForServerReceipt') write({ id, error: failure(false) });
  else if (method === 'cli.invoke') {
    const argv = params.argv;
    if (argv[0] === 'close') write({ id, error: failure(process.env.REVIEW_TEST_RELEASED === 'true') });
    else write({ id, result: { data: argv[0] === 'open' ? { active: true, contextId: 'review', sessionType: 'collab' } : { success: true, items: [{ id: 'authoritative' }] } } });
  } else if (method === 'host.shutdown') process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, result: { shuttingDown: true } }) + '\n', () => process.exit(0));
  else throw new Error('Unexpected method: ' + method);
});
`, { mode: 0o700 });
  const client = new SuperDocClient({ env: { SUPERDOC_CLI_BIN: host, REVIEW_TEST_TRACE: trace, REVIEW_TEST_RELEASED: String(released) }, stateDir: join(directory, 'state') });
  try {
    const old = await client.open({ doc: 'input.docx', sessionId: 'review' });
    let rejoins = 0;
    const operation = decideAllWithReceipt(old, { ...options, isRefusal: sdkRefusal,
      rejoin: async () => { rejoins++; return client.open({ doc: 'input.docx', sessionId: 'review' }); },
    });
    if (!released) {
      await assert.rejects(operation, (error: unknown) => error instanceof SuperDocCliError && error.code === 'COLLABORATION_CONNECTION_FAILED');
      assert.equal(rejoins, 0);
      await old.save();
      await assert.rejects(client.open({ doc: 'input.docx', sessionId: 'review' }),
        (error: unknown) => error instanceof SuperDocCliError && error.code === 'SESSION_ALREADY_OPEN');
      return;
    }
    const result = await operation;
    assert.equal(result.status, 'incomplete'); assert.equal(rejoins, 1); assert.notEqual(result.document, old);
    if (result.status !== 'incomplete') throw new Error('Expected recovered document');
    assert.deepEqual(result.pending, [{ id: 'authoritative' }]);
    assert.ok(result.error instanceof SuperDocCliError);
    assert.ok((result as { closeError?: unknown }).closeError instanceof SuperDocCliError);
    await assert.rejects(old.save(), (error: unknown) => error instanceof SuperDocCliError && error.code === 'DOCUMENT_CLOSED');
    const calls = (await readFile(trace, 'utf8')).trim().split('\n').map(line => JSON.parse(line));
    const closes = calls.filter(call => call.method === 'cli.invoke' && call.params.argv[0] === 'close');
    assert.equal(closes.length, 1); assert.ok(closes[0].params.argv.includes('--discard'));
  } finally { await client.dispose(); await rm(directory, { recursive: true, force: true }); }
});
