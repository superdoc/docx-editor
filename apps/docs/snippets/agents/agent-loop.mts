import { resolve } from 'node:path';
import { createAgentToolkit, createSuperDocClient, getActionDispositions } from '@superdoc/sdk';

type ToolDefinition = {
  type: 'function';
  function: { name: string; description?: string; parameters?: Record<string, unknown> };
};

type ToolCall = { id: string; type: 'function'; function: { name: string; arguments: string } };

type AssistantMessage = { role: 'assistant'; content: string | null; tool_calls?: ToolCall[] };

type ChatMessage =
  | { role: 'system' | 'user'; content: string }
  | AssistantMessage
  | { role: 'tool'; tool_call_id: string; content: string };

export type CallModel = (input: { messages: ChatMessage[]; tools: ToolDefinition[] }) => Promise<unknown>;

type RunAgentOptions = {
  input: string;
  output: string;
  instruction: string;
  callModel: CallModel;
  author: { name: string; email?: string };
};

type Receipt = {
  status: string | undefined;
  verificationPassed: boolean | undefined;
  revisionBefore: string | undefined;
  revisionAfter: string | undefined;
};

const MAX_TURNS = 16;

const ADVERTISED_TOOLS = new Set(['superdoc_inspect', 'superdoc_perform_action']);

const MUTATING_TOOLS = new Set(['superdoc_perform_action']);

const TRACKED_CAPABLE_ACTIONS = new Set(
  Object.entries(getActionDispositions())
    .filter(([, disposition]) => disposition === 'tracked')
    .map(([action]) => action),
);

export async function runAgent({ input, output, instruction, callModel, author }: RunAgentOptions): Promise<void> {
  const client = createSuperDocClient({ user: author });

  try {
    await client.connect();
    const doc = await client.open({ doc: input });

    try {
      const toolkit = await createAgentToolkit({
        provider: 'openai',
        preset: 'core',
      });
      const { systemPrompt, dispatch } = toolkit;
      const tools = toolkit.tools.map(parseToolDefinition);

      const messages: ChatMessage[] = [
        { role: 'system', content: systemPrompt },
        {
          role: 'user',
          content: `${instruction}\n\nMake every edit a tracked change so a reviewer can accept or reject it.`,
        },
      ];

      const failures: string[] = [];
      let completed = false;
      let mutations = 0;

      for (let turn = 0; turn < MAX_TURNS; turn += 1) {
        const reply = parseAssistantMessage(await callModel({ messages, tools }));
        messages.push(reply);

        if (!reply.tool_calls) {
          console.log(reply.content ?? '(no final message)');
          completed = true;
          break;
        }

        for (const call of reply.tool_calls) {
          let receipt: unknown;
          let label = call.function.name;
          let dispatched = false;

          try {
            const args = toRecord(JSON.parse(call.function.arguments));
            if (!args) throw new Error('Tool arguments must be a JSON object.');
            if (typeof args.action === 'string') label = args.action;

            if (!ADVERTISED_TOOLS.has(call.function.name)) {
              receipt = {
                status: 'failed',
                error: {
                  code: 'TOOL_NOT_ADVERTISED',
                  message: `"${call.function.name}" is not an available tool. Use one of: ${[...ADVERTISED_TOOLS].join(', ')}.`,
                },
              };
              console.error(`${call.function.name}: rejected, not an advertised tool`);
              failures.push(`${call.function.name} is not an available tool`);
              messages.push({ role: 'tool', tool_call_id: call.id, content: JSON.stringify(receipt) });
              continue;
            }

            if (MUTATING_TOOLS.has(call.function.name)) {
              const refusal =
                args.changeMode !== 'tracked'
                  ? 'Every edit must set changeMode: "tracked". Retry this action with that argument.'
                  : typeof args.action !== 'string' || !TRACKED_CAPABLE_ACTIONS.has(args.action)
                    ? `The action "${String(args.action)}" ignores changeMode and always edits directly. Use a tracked-capable action instead.`
                    : undefined;

              if (refusal) {
                receipt = { status: 'failed', error: { code: 'CHANGE_MODE_REQUIRED', message: refusal } };
                console.error(`${label}: rejected, ${refusal}`);
                messages.push({ role: 'tool', tool_call_id: call.id, content: JSON.stringify(receipt) });
                continue;
              }
            }

            dispatched = true;
            receipt = await dispatch(doc, call.function.name, args);
            const parsed = parseReceipt(receipt);
            console.log(`${label}: ${parsed.status ?? 'ok'}`);

            if (parsed.status != null && parsed.status !== 'ok') {
              failures.push(`${label} reported ${parsed.status}`);
            } else if (parsed.verificationPassed === false) {
              console.warn('  verification did not pass');
              failures.push(`${label} failed verification`);
            } else if (call.function.name !== 'superdoc_inspect' && changedTheDocument(parsed, args)) {
              mutations += 1;
            }
          } catch (error) {
            const message = errorMessage(error);
            const code =
              error instanceof Error && 'code' in error && typeof error.code === 'string' ? error.code : undefined;
            receipt = { status: 'failed', error: { code, message } };
            console.error(`${label}: ${code ?? message}`);

            if (dispatched) failures.push(`${label} threw ${code ?? message}`);
          }

          messages.push({ role: 'tool', tool_call_id: call.id, content: JSON.stringify(receipt) });
        }
      }

      if (!completed) {
        throw new Error(`Agent stopped after ${MAX_TURNS} turns without completing. Nothing was saved.`);
      }
      if (failures.length > 0) {
        throw new Error(`Agent finished with unresolved failures: ${failures.join('; ')}. Nothing was saved.`);
      }
      if (mutations === 0) {
        throw new Error('Agent completed without applying any change. Nothing was saved.');
      }

      if (resolve(output) === resolve(input)) {
        throw new Error(`Output path is the same file as the input (${input}). Nothing was saved.`);
      }
      await doc.save({ out: output });
      console.log(`Saved: ${output}`);
    } finally {
      await doc
        .close({ discard: true })
        .catch((error: unknown) => console.warn(`close failed: ${errorMessage(error)}`));
    }
  } finally {
    await client.dispose().catch((error: unknown) => console.warn(`dispose failed: ${errorMessage(error)}`));
  }
}

function parseToolDefinition(value: unknown): ToolDefinition {
  const definition = field(value, 'function');
  const name = field(definition, 'name');
  const description = field(definition, 'description');
  const parameters = toRecord(field(definition, 'parameters'));
  if (field(value, 'type') !== 'function' || typeof name !== 'string') {
    throw new Error('The toolkit returned a tool that is not a function definition.');
  }
  return {
    type: 'function',
    function: {
      name,
      ...(typeof description === 'string' ? { description } : {}),
      ...(parameters ? { parameters } : {}),
    },
  };
}

function parseAssistantMessage(value: unknown): AssistantMessage {
  const message = toRecord(value);
  if (!message) throw new Error('The model reply is not a message object.');
  const content = typeof message.content === 'string' ? message.content : null;
  const toolCalls = Array.isArray(message.tool_calls) ? message.tool_calls.map(parseToolCall) : [];
  return toolCalls.length > 0 ? { role: 'assistant', content, tool_calls: toolCalls } : { role: 'assistant', content };
}

function parseToolCall(value: unknown): ToolCall {
  const id = field(value, 'id');
  const name = field(field(value, 'function'), 'name');
  const args = field(field(value, 'function'), 'arguments');
  if (typeof id !== 'string' || typeof name !== 'string' || typeof args !== 'string') {
    throw new Error('The model reply contains a malformed tool call.');
  }
  return { id, type: 'function', function: { name, arguments: args } };
}

function parseReceipt(value: unknown): Receipt {
  const status = field(value, 'status');
  const verificationPassed = field(value, 'verificationPassed');
  const revisionBefore = field(field(value, 'preSnapshot'), 'revision');
  const revisionAfter = field(field(value, 'postSnapshot'), 'revision');
  return {
    status: typeof status === 'string' ? status : undefined,
    verificationPassed: typeof verificationPassed === 'boolean' ? verificationPassed : undefined,
    revisionBefore: typeof revisionBefore === 'string' ? revisionBefore : undefined,
    revisionAfter: typeof revisionAfter === 'string' ? revisionAfter : undefined,
  };
}

function changedTheDocument(receipt: Receipt, args: Record<string, unknown>): boolean {
  if (receipt.revisionBefore !== undefined && receipt.revisionAfter !== undefined) {
    return receipt.revisionBefore !== receipt.revisionAfter;
  }
  return args.dryRun !== true;
}

function toRecord(value: unknown): Record<string, unknown> | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined;
  return Object.fromEntries(Object.entries(value));
}

function field(value: unknown, key: string): unknown {
  return toRecord(value)?.[key];
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
