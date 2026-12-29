import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SuperDocClient, SuperDocCliError, type SuperDocDocument } from '@superdoc/sdk';
import { redoWithReceipt } from '../src/agent/confirmed-history.ts';
import { SuggestionHistoryStore } from '../src/agent/suggestion-history.ts';

test('a local Redo error cannot discard the document, even if it resembles a refusal', async () => {
  let closes = 0;
  let receipts = 0;
  let rejoins = 0;
  const document = {
    history: { redo: async () => { throw new Error('Local dispatch failed'); } },
    collaboration: { waitForServerReceipt: async () => { receipts++; } },
    close: async () => { closes++; },
  };
  const result = await redoWithReceipt(document, { timeoutMs: 100, isRefusal: () => true, isSessionReleased,
    rejoin: async () => { rejoins++; return document; },
  });
  assert.equal(result.status, 'unconfirmed');
  assert.deepEqual({ closes, receipts, rejoins }, { closes: 0, receipts: 0, rejoins: 0 });
});

test('an incorrectly supplied async persistence callback cannot publish live metadata', () => {
  const store = new SuggestionHistoryStore((() => Promise.resolve()) as unknown as (value: string) => undefined);
  assert.throws(() => store.commit(new Uint8Array(), [], 'writer'), /synchronously/);
  assert.equal(store.owners.size, 0);
  assert.equal(store.history.size, 0);
  assert.equal(store.inverses.size, 0);
});

const sdkCompatible: SuperDocDocument extends Parameters<typeof redoWithReceipt>[0] ? true : false = true;
test('accepts the actual SDK native history contract', () => { assert.equal(sdkCompatible, true); });

const isSessionReleased = (error: unknown): boolean => error instanceof SuperDocCliError && error.details != null
  && typeof error.details === 'object' && 'sessionReleased' in error.details && error.details.sessionReleased === true;

const refusal = new SuperDocCliError('History refused', { code: 'COLLABORATION_CONNECTION_FAILED' });
const closeFailure = (sessionReleased?: unknown) => new SuperDocCliError('Close acknowledgment failed', {
  code: 'COLLABORATION_CONNECTION_FAILED', details: { sessionReleased },
});
function refusedHistory(closeError?: unknown) {
  const calls = { closes: 0, rejoins: 0 };
  type HistoryDocument = Parameters<typeof redoWithReceipt>[0];
  const fresh: HistoryDocument = { history: { redo: async () => ({ noop: false }) },
    collaboration: { waitForServerReceipt: async () => ({ received: true }) }, close: async () => {} };
  const document: HistoryDocument = { ...fresh, collaboration: { waitForServerReceipt: async () => { throw refusal; } },
    close: async (options: { discard: true }) => { assert.equal(options.discard, true); calls.closes++; if (closeError !== undefined) throw closeError; } };
  const options = { timeoutMs: 100, isRefusal: (error: unknown) => error === refusal, isSessionReleased,
    rejoin: async () => { calls.rejoins++; return fresh; } };
  return { document, fresh, calls, options };
}
test('rejoins after the SDK confirms release and retains both refusal and close diagnostics', async () => {
  const closeError = closeFailure(true), fixture = refusedHistory(closeError);
  const result = await redoWithReceipt(fixture.document, fixture.options);
  assert.equal(result.status, 'incomplete'); assert.equal(result.document, fixture.fresh);
  assert.equal(result.error, refusal);
  assert.equal((result as { closeError?: unknown }).closeError, closeError);
  assert.deepEqual(fixture.calls, { closes: 1, rejoins: 1 });
});
test('rejoins once after a successful discard', async () => {
  const fixture = refusedHistory(), result = await redoWithReceipt(fixture.document, fixture.options);
  assert.equal(result.status, 'incomplete'); assert.equal(result.document, fixture.fresh);
  assert.equal(result.error, refusal); assert.deepEqual(fixture.calls, { closes: 1, rejoins: 1 });
});
for (const [label, error] of [['missing', closeFailure()], ['false', closeFailure(false)],
  ['truthy', closeFailure('true')], ['unrelated', new Error('Disk failure')],
  ['lookalike', { details: { sessionReleased: true } }]] as const) {
  test(`does not rejoin on an unproven close (${label})`, async () => {
    const fixture = refusedHistory(error);
    await assert.rejects(redoWithReceipt(fixture.document, fixture.options), actual => actual === error);
    assert.deepEqual(fixture.calls, { closes: 1, rejoins: 0 });
  });
}
test('does not discard or rejoin after an unknown receipt failure', async () => {
  const fixture = refusedHistory(); fixture.options.isRefusal = () => false;
  const result = await redoWithReceipt(fixture.document, fixture.options);
  assert.equal(result.status, 'unconfirmed'); assert.equal(result.document, fixture.document);
  assert.equal(result.error, refusal); assert.deepEqual(fixture.calls, { closes: 0, rejoins: 0 });
});
test('propagates a failed fresh join rather than claiming recovery', async () => {
  const fixture = refusedHistory(closeFailure(true)), error = new Error('Fresh join failed');
  fixture.options.rejoin = async () => { fixture.calls.rejoins++; throw error; };
  await assert.rejects(redoWithReceipt(fixture.document, fixture.options), actual => actual === error);
  assert.deepEqual(fixture.calls, { closes: 1, rejoins: 1 });
});

const releaseHost = String.raw`
import { createInterface } from 'node:readline';
const send = (request, result) => process.stdout.write(JSON.stringify({ jsonrpc:'2.0', id:request.id, result })+'\n');
const fail = (request, details) => process.stdout.write(JSON.stringify({ jsonrpc:'2.0', id:request.id,
  error:{code:-32000,message:'History refused',data:{cliCode:'COLLABORATION_CONNECTION_FAILED',details}} })+'\n');
createInterface({input:process.stdin}).on('line',line=>{
 const request=JSON.parse(line);
 if(request.method==='host.capabilities') return send(request,{protocolVersion:'1.0',features:['cli.invoke','host.shutdown','document.waitForServerReceipt']});
 if(request.method==='host.shutdown') { send(request,{shutdown:true});process.exit(0); }
 if(request.method==='document.waitForServerReceipt') return fail(request,{refused:true});
 const argv=request.params.argv;
 if(argv[0]==='close') return fail(request,{sessionReleased:process.env.RELEASED==='true'});
 if(argv[0]==='open') return send(request,{data:{contextId:argv[argv.indexOf('--session')+1],sessionType:'local'}});
 return send(request,{data:{noop:false}});
});
`;
for (const released of [true, false]) test(`actual SDK close preserves released-session semantics (${released})`, async () => {
  const directory = await mkdtemp(join(tmpdir(), 'history-sdk-close-'));
  const host = join(directory, 'host.js'); await writeFile(host, releaseHost);
  const client = new SuperDocClient({env:{SUPERDOC_CLI_BIN:host,SUPERDOC_CLI_STATE_DIR:join(directory,'state'),RELEASED:String(released)}});
  let rejoins = 0;
  try {
    const document = await client.open({doc:'controlled.docx',sessionId:'old'});
    const operation = redoWithReceipt(document, {timeoutMs:500, isSessionReleased,
      isRefusal:error=>error instanceof SuperDocCliError && error.code==='COLLABORATION_CONNECTION_FAILED',
      rejoin:async()=>{rejoins++;return client.open({doc:'accepted.docx',sessionId:'fresh'});},
    });
    if (released) {
      const result = await operation;
      assert.equal(result.status,'incomplete');assert.equal(result.document.sessionId,'fresh');
      assert.equal(result.error instanceof SuperDocCliError,true);
      assert.equal((result as {closeError?:unknown}).closeError instanceof SuperDocCliError,true);
      await assert.rejects(document.save(),error=>error instanceof SuperDocCliError && error.code==='DOCUMENT_CLOSED');
      await client.open({doc:'accepted.docx',sessionId:'old'});
    } else {
      await assert.rejects(operation,error=>error instanceof SuperDocCliError && (error.details as {sessionReleased?:unknown})?.sessionReleased===false);
      await assert.rejects(client.open({doc:'accepted.docx',sessionId:'old'}),error=>error instanceof SuperDocCliError && error.code==='SESSION_ALREADY_OPEN');
    }
    assert.equal(rejoins,released?1:0);
  } finally {await client.dispose();await rm(directory,{recursive:true,force:true});}
});
