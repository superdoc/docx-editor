import { readFile } from 'node:fs/promises';
import { createAtomicWriter } from './storage/atomic-write.ts';
import { isWriterPolicy, type CollaborationWriterPolicy } from './writer-compatibility.ts';
import { isIPv6 } from 'node:net';
import { join } from 'node:path';

export interface ServerConfig {
  port: number;
  host: string;
  storageDirectory: string;
  boundedTransferDirectory: string;
  auth: { mode: 'example-token'; secret: string } | { mode: 'none' };
  docx: { mode: 'autosave'; directory: string; idleMs: number } | { mode: 'off' };
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): ServerConfig {
  const port = Number(env.PORT ?? '1234');
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`PORT must be a whole number from 1 to 65535. Received "${env.PORT}".`);
  }

  const host = env.HOST ?? '127.0.0.1';
  const storageDirectory = env.COLLABORATION_STORAGE_DIR ?? './collaboration-data';
  const transferFolder = env.COLLABORATION_SQLITE_FILE
    ? `.bounded-transfers-${encodeURIComponent(host)}-${port}`
    : '.bounded-transfers';
  return {
    port,
    host,
    storageDirectory,
    boundedTransferDirectory: env.COLLABORATION_TRANSFER_DIR || join(storageDirectory, transferFolder),
    auth: loadAuth(env),
    docx: loadDocx(env),
  };
}

function loadAuth(env: NodeJS.ProcessEnv): ServerConfig['auth'] {
  const mode = env.COLLABORATION_AUTH ?? 'example-token';
  if (mode === 'none') return { mode };
  if (mode !== 'example-token') {
    throw new Error(`COLLABORATION_AUTH must be "example-token" or "none". Received "${mode}".`);
  }

  const secret = env.COLLABORATION_AUTH_SECRET ?? '';
  if (secret.length < 32) {
    throw new Error(
      'Set COLLABORATION_AUTH_SECRET to a random value of at least 32 characters, ' +
        'or set COLLABORATION_AUTH=none to run without access checks on a private network.',
    );
  }
  return { mode, secret };
}

function loadDocx(env: NodeJS.ProcessEnv): ServerConfig['docx'] {
  const mode = env.COLLABORATION_DOCX ?? 'autosave';
  if (mode === 'off') return { mode };
  if (mode !== 'autosave') throw new Error(`COLLABORATION_DOCX must be "autosave" or "off". Received "${mode}".`);

  const idleMs = Number(env.COLLABORATION_DOCX_IDLE_MS ?? '10000');
  if (!Number.isInteger(idleMs) || idleMs < 0) {
    throw new Error(`COLLABORATION_DOCX_IDLE_MS must be a whole number of milliseconds. Received "${env.COLLABORATION_DOCX_IDLE_MS}".`);
  }
  return { mode, directory: env.COLLABORATION_DOCX_DIR ?? './collaboration-docx', idleMs };
}

export function websocketUrl(host: string, port: number): string {
  return `ws://${isIPv6(host) ? `[${host}]` : host}:${port}`;
}

export function autosaveUrl(config: Pick<ServerConfig, 'host' | 'port'>): string {
  if (config.host === '0.0.0.0') return websocketUrl('127.0.0.1', config.port);
  if (config.host === '::') return websocketUrl('::1', config.port);
  return websocketUrl(config.host, config.port);
}

export async function loadWriterPolicies(file: string): Promise<ReadonlyMap<string, CollaborationWriterPolicy>> {
  const raw: unknown = JSON.parse(await readFile(file, 'utf8'));
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Expected a JSON object keyed by room name.');
  const policies = new Map<string, CollaborationWriterPolicy>();
  for (const [room, value] of Object.entries(raw)) {
    if (!room || !isWriterPolicy(value)) throw new Error(`Invalid editor compatibility policy for room ${room}.`);
    policies.set(room, value);
  }
  return policies;
}

interface WriterPolicyDeployment {
  authenticated?: boolean;
  singleAdmissionOwner?: boolean;
  autosave?: { editorVersion?: string; legacyEditorVersion?: string };
}

function validateDeployment(policies: ReadonlyMap<string, CollaborationWriterPolicy>, deployment: WriterPolicyDeployment) {
  if (deployment.singleAdmissionOwner === false) throw new Error('Use a single admission owner per room when enabling writer compatibility.');
  if (deployment.authenticated === false) throw new Error('Writer compatibility requires authenticated editor identities.');
  if (!deployment.autosave) return;
  const { editorVersion, legacyEditorVersion } = deployment.autosave;
  if (!editorVersion) throw new Error('Set COLLABORATION_AUTOSAVE_EDITOR_VERSION to the editor release qualified with the actual autosave CLI and engine.');
  if (editorVersion !== legacyEditorVersion) {
    throw new Error('The autosaver must also be qualified for unenrolled rooms. Pin its existing deployment in COLLABORATION_LEGACY_AUTOSAVE_EDITOR_VERSION or use separate autosave deployments.');
  }
  for (const [room, policy] of policies) {
    if (!policy.allowedEditorVersions.includes(editorVersion)) {
      throw new Error(`The autosave release ${editorVersion} is not qualified for room ${room}. Keep the existing policy until a qualified autosave deployment is available.`);
    }
  }
}

export async function openWriterPolicies(directory: string, file?: string, deployment: WriterPolicyDeployment = {}) {
  const acceptedFile = join(directory, '.superdoc-writer-policies.json');
  const write = createAtomicWriter(directory);
  let current = await loadWriterPolicies(acceptedFile).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error;
    return undefined;
  });
  async function applyFile(starting: boolean) {
    if (file === undefined) return;
    const next = await loadWriterPolicies(file);
    for (const room of current?.keys() ?? []) {
      if (!next.has(room)) throw new Error(`Cannot remove the writer policy for enrolled room ${room}.`);
    }
    validateDeployment(next, deployment);
    if (!starting && deployment.autosave) {
      throw new Error('Stop the server cleanly to finish pending DOCX autosaves, then restart with the proposed room policies.');
    }
    await write(acceptedFile, Buffer.from(JSON.stringify(Object.fromEntries(next))));
    current = next;
  }
  try { await applyFile(true); }
  catch (error) {
    if (!current) throw error;
    console.error('Using the last accepted room writer policies:', error);
  }
  if (current) validateDeployment(current, deployment);
  return {
    enabled: current !== undefined,
    policyFor: (room: string) => current?.get(room) ?? null,
    reload: () => applyFile(false),
  };
}
