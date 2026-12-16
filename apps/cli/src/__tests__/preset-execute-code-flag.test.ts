import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { run } from '../index';
import { resolveSourceDocFixture } from './fixtures';

type Envelope = { ok?: boolean; data?: Record<string, unknown>; error?: { code?: string; details?: unknown } };

let stateDir = '';

async function cli(args: string[]): Promise<{ code: number; envelope: Envelope }> {
  let stdout = '';
  let stderr = '';
  const code = await run(
    args,
    {
      stdout: (message: string) => {
        stdout += message;
      },
      stderr: (message: string) => {
        stderr += message;
      },
      readStdinBytes: async () => new Uint8Array(),
    },
    { stateDir },
  );
  return { code, envelope: JSON.parse(stdout.trim() || stderr.trim()) as Envelope };
}

function toolNames(envelope: Envelope): string[] {
  const tools = (envelope.data?.tools ?? []) as Array<{ name?: string; function?: { name?: string } }>;
  return tools.map((tool) => tool.function?.name ?? tool.name ?? '');
}

async function documentText(sessionId: string): Promise<string> {
  const { envelope } = await cli(['get-text', '--session', sessionId]);
  return JSON.stringify(envelope.data);
}

beforeAll(async () => {
  stateDir = await mkdtemp(join(tmpdir(), 'superdoc-execute-code-flag-'));
});

afterAll(async () => {
  await rm(stateDir, { recursive: true, force: true });
});

describe('preset get-tools --allowExecuteCode', () => {
  test('advertises superdoc_execute_code on core only with the flag', async () => {
    const plain = await cli(['preset', 'get-tools', '--provider', 'openai', '--preset', 'core']);
    expect(plain.code).toBe(0);
    expect(toolNames(plain.envelope)).toEqual(['superdoc_inspect', 'superdoc_perform_action']);
    const opted = await cli(['preset', 'get-tools', '--provider', 'openai', '--preset', 'core', '--allowExecuteCode']);
    expect(opted.code).toBe(0);
    expect(toolNames(opted.envelope)).toEqual(['superdoc_inspect', 'superdoc_perform_action', 'superdoc_execute_code']);
  });

  test('refuses the flag where the tool cannot be offered', async () => {
    for (const extra of [[], ['--preset', 'legacy']]) {
      const result = await cli(['preset', 'get-tools', '--provider', 'generic', ...extra, '--allowExecuteCode']);
      expect(result.code).toBe(1);
      expect(result.envelope.error?.code).toBe('INVALID_ARGUMENT');
    }
  });
});

describe('preset dispatch --allowExecuteCode', () => {
  const sessionId = 'execute-code-flag';

  beforeAll(async () => {
    expect((await cli(['open', await resolveSourceDocFixture(), '--session', sessionId])).code).toBe(0);
  });

  afterAll(async () => {
    await cli(['close', '--discard', '--session', sessionId]);
  });

  const marker = 'EXECUTE_CODE_FLAG_MARKER';
  const calls = [
    ['superdoc_execute_code', { code: `doc.create.paragraph({ text: '${marker}' }); return 'ran';` }],
    [
      'agent_operation',
      { operationId: 'doc.executeCode', args: { code: `doc.create.paragraph({ text: '${marker}' }); return 'ran';` } },
    ],
    [
      'agent_operation',
      {
        operationId: 'doc.preset.dispatch',
        args: {
          preset: 'core',
          toolName: 'superdoc_execute_code',
          args: { code: `doc.create.paragraph({ text: '${marker}' }); return 'ran';` },
          allowExecuteCode: true,
        },
      },
    ],
  ] as const;

  test('refuses code execution without the flag and leaves the document unchanged', async () => {
    const before = await documentText(sessionId);
    for (const [toolName, args] of calls) {
      const result = await cli([
        'preset',
        'dispatch',
        '--session',
        sessionId,
        '--preset',
        'core',
        '--tool-name',
        toolName,
        '--args-json',
        JSON.stringify(args),
      ]);
      expect(result.code).toBe(1);
      expect(result.envelope.error?.code).toBe('INVALID_ARGUMENT');
    }
    const after = await documentText(sessionId);
    expect(after).toBe(before);
    expect(after).not.toContain(marker);
  });

  test('does not refuse read-only preset operations for the missing flag', async () => {
    const before = await documentText(sessionId);
    const result = await cli([
      'preset',
      'dispatch',
      '--session',
      sessionId,
      '--preset',
      'core',
      '--tool-name',
      'agent_operation',
      '--args-json',
      JSON.stringify({ operationId: 'doc.preset.getTools', args: { provider: 'generic' } }),
    ]);
    expect(result.envelope.error?.details).not.toMatchObject({ reason: 'execute-code-not-allowed' });
    expect(await documentText(sessionId)).toBe(before);
  });

  test('accepts an exclusion owned by a wrapping preset with the flag', async () => {
    const result = await cli([
      'preset',
      'dispatch',
      '--session',
      sessionId,
      '--preset',
      'core',
      '--excludeActions',
      'insert_signature_block',
      '--allowExecuteCode',
      '--tool-name',
      'superdoc_inspect',
      '--args-json',
      JSON.stringify({ countsOnly: true }),
    ]);
    expect(result.code).toBe(0);
  });

  test('runs code execution with the flag', async () => {
    const result = await cli([
      'preset',
      'dispatch',
      '--session',
      sessionId,
      '--preset',
      'core',
      '--tool-name',
      'superdoc_execute_code',
      '--allowExecuteCode',
      '--args-json',
      JSON.stringify(calls[0][1]),
    ]);
    expect(result.code).toBe(0);
    expect(await documentText(sessionId)).toContain(marker);
  });
});
