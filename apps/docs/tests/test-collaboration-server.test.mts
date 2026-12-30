import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { test, type TestContext } from 'node:test';
import { runCollaborationTests } from '../scripts/test-collaboration-server.mts';

const exitsAtStartup = "console.error('Address already in use'); process.exit(1);";
const answersWithItsPid = `
const { createServer } = require('node:http');
setTimeout(() => {
  createServer((request, response) => response.end(String(process.pid))).listen(Number(process.argv[1]), '127.0.0.1');
}, 300);
`;

function startStub(program: string) {
  return (port: number) =>
    spawn(process.execPath, ['-e', program, String(port)], { stdio: ['ignore', 'ignore', 'ignore'], detached: true });
}

async function listenOnFreePort(t: TestContext, body: string) {
  const server = createServer((request, response) => response.end(body));
  await new Promise<void>((resolveListen) => server.listen(0, '127.0.0.1', resolveListen));
  t.after(() => server.close());
  const address = server.address();
  assert.ok(address !== null && typeof address !== 'string');
  return `http://127.0.0.1:${address.port}`;
}

test('fails at once, without running the tests, when the server it started exits before answering', async (t) => {
  const errors: string[] = [];
  t.mock.method(console, 'error', (message: string) => errors.push(message));
  const testedUrls: string[] = [];
  const started = Date.now();
  const status = await runCollaborationTests({
    startServer: startStub(exitsAtStartup),
    runTests: (serverUrl) => {
      testedUrls.push(serverUrl);
      return 0;
    },
    readLog: () => 'wrangler log: Address already in use',
  });
  assert.equal(status, 1);
  assert.deepEqual(testedUrls, []);
  assert.ok(Date.now() - started < 5000, 'the run kept polling after the server exited');
  assert.match(errors.join('\n'), /exited before it answered[\s\S]*wrangler log: Address already in use/);
});

test('runs the tests against the server it started while another server is already listening', async (t) => {
  const elsewhere = await listenOnFreePort(t, 'another checkout');
  const responders: string[] = [];
  let startedPid = '';
  const status = await runCollaborationTests({
    startServer: (port) => {
      const server = startStub(answersWithItsPid)(port);
      startedPid = String(server.pid);
      return server;
    },
    runTests: async (serverUrl) => {
      assert.notEqual(serverUrl, elsewhere);
      responders.push(await (await fetch(serverUrl)).text());
      return 0;
    },
    readLog: () => '',
  });
  assert.equal(status, 0);
  assert.deepEqual(responders, [startedPid]);
});
