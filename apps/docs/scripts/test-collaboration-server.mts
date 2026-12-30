#!/usr/bin/env node

import { execFileSync, spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { mkdtempSync, openSync, readFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import process from 'node:process';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const serverDirectory = resolve(dirname(fileURLToPath(import.meta.url)), '../collaboration-server');
const host = '127.0.0.1';
const testSecret = 'local-test-only';

type Readiness = 'ready' | 'exited' | 'timed out';

export type CollaborationRun = {
  startServer: (port: number) => ChildProcess;
  runTests: (serverUrl: string) => number | Promise<number>;
  readLog: () => string;
  attempts?: number;
};

export async function freePort(): Promise<number> {
  const probe = createServer();
  await new Promise<void>((resolveListen, rejectListen) => {
    probe.once('error', rejectListen);
    probe.listen(0, host, resolveListen);
  });
  const address = probe.address();
  await new Promise<void>((resolveClose) => probe.close(() => resolveClose()));
  if (address === null || typeof address === 'string') throw new Error('The operating system gave no free TCP port.');
  return address.port;
}

function exitOf(server: ChildProcess): Promise<'exited'> {
  if (server.exitCode !== null || server.signalCode !== null) return Promise.resolve('exited');
  return new Promise((resolveExit) => server.once('exit', () => resolveExit('exited')));
}

async function answers(serverUrl: string): Promise<boolean> {
  try {
    await fetch(serverUrl, { signal: AbortSignal.timeout(1000) });
    return true;
  } catch {
    await delay(500);
    return false;
  }
}

export async function waitForServer(serverUrl: string, server: ChildProcess, attempts: number): Promise<Readiness> {
  const exited = exitOf(server);
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const outcome = await Promise.race([answers(serverUrl), exited]);
    if (outcome === 'exited') return 'exited';
    if (outcome) return server.exitCode === null && server.signalCode === null ? 'ready' : 'exited';
  }
  return 'timed out';
}

function stop(server: ChildProcess): void {
  if (server.pid === undefined || server.exitCode !== null || server.signalCode !== null) return;
  try {
    process.kill(-server.pid, 'SIGTERM');
  } catch {
    server.kill('SIGTERM');
  }
}

export async function runCollaborationTests({ startServer, runTests, readLog, attempts = 60 }: CollaborationRun) {
  const port = await freePort();
  const serverUrl = `http://${host}:${port}`;
  const server = startServer(port);
  try {
    const readiness = await waitForServer(serverUrl, server, attempts);
    if (readiness === 'exited') {
      console.error(`The collaboration server this run started exited before it answered at ${serverUrl}. Its log:`);
      console.error(readLog());
      return 1;
    }
    if (readiness === 'timed out') {
      console.error(`The collaboration server this run started did not answer at ${serverUrl}. Its log:`);
      console.error(readLog());
      return 1;
    }
    return await runTests(serverUrl);
  } finally {
    stop(server);
  }
}

async function main(): Promise<number> {
  execFileSync('pnpm', ['typecheck'], { cwd: serverDirectory, stdio: 'inherit' });
  const logPath = join(mkdtempSync(join(tmpdir(), 'docs-collaboration-')), 'wrangler.log');
  const log = openSync(logPath, 'w');
  return runCollaborationTests({
    startServer: (port) =>
      spawn(
        'pnpm',
        [
          'exec',
          'wrangler',
          'dev',
          '--ip',
          host,
          '--port',
          String(port),
          '--var',
          `ROOM_SECRET:${testSecret}`,
          '--var',
          'ALLOWED_ORIGINS:http://localhost:3016',
        ],
        { cwd: serverDirectory, stdio: ['ignore', log, log], detached: true },
      ),
    runTests: (serverUrl) =>
      spawnSync('pnpm', ['test'], {
        cwd: serverDirectory,
        stdio: 'inherit',
        env: { ...process.env, DEMO_SERVER_URL: serverUrl, DEMO_TEST_SECRET: testSecret },
      }).status ?? 1,
    readLog: () => readFileSync(logPath, 'utf8'),
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await main();
}
