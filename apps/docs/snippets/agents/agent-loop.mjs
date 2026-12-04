import { resolve } from 'node:path';
import { createSuperDocClient, createAgentToolkit, getActionDispositions } from '@superdoc/sdk';

const MAX_TURNS = 16;

const ADVERTISED_TOOLS = new Set(['superdoc_inspect', 'superdoc_perform_action']);

const MUTATING_TOOLS = new Set(['superdoc_perform_action']);

const TRACKED_CAPABLE_ACTIONS = new Set(
  Object.entries(getActionDispositions())
    .filter(([, disposition]) => disposition === 'tracked')
    .map(([action]) => action),
);

/**
 * @typedef {{ id: string, type: 'function', function: { name: string, arguments: string } }} ToolCall
 * @typedef {{ role?: string, content?: string | null, tool_calls?: ToolCall[] }} AssistantMessage
 * @typedef {(input: { messages: unknown[], tools: unknown[] }) => Promise<AssistantMessage>} CallModel
 */

/**
 * @param {unknown} value
 * @returns {{
 *   status?: string,
 *   verificationPassed?: boolean,
 *   preSnapshot?: { revision?: string },
 *   postSnapshot?: { revision?: string },
 * }}
 */
function asReceipt(value) {
  return typeof value === 'object' && value !== null ? value : {};
}

/**
 * @param {ReturnType<typeof asReceipt>} receipt
 * @param {Record<string, unknown>} args
 */
function changedTheDocument(receipt, args) {
  const before = receipt.preSnapshot?.revision;
  const after = receipt.postSnapshot?.revision;
  if (before != null && after != null) return before !== after;
  return args.dryRun !== true;
}

/**
 * @param {{
 *   input: string,
 *   output: string,
 *   instruction: string,
 *   callModel: CallModel,
 *   author: { name: string, email?: string },
 * }} options
 */
export async function runAgent({ input, output, instruction, callModel, author }) {
  const client = createSuperDocClient({ user: author });

  try {
    await client.connect();
    const doc = await client.open({ doc: input });

    try {
      const { tools, systemPrompt, dispatch } = await createAgentToolkit({
        provider: 'openai',
        preset: 'core',
      });

      /** @type {unknown[]} */
      const messages = [
        { role: 'system', content: systemPrompt },
        {
          role: 'user',
          content: `${instruction}\n\nMake every edit a tracked change so a reviewer can accept or reject it.`,
        },
      ];

      const failures = [];
      let completed = false;
      let mutations = 0;

      for (let turn = 0; turn < MAX_TURNS; turn += 1) {
        const reply = await callModel({ messages, tools });
        messages.push(reply);

        if (!reply.tool_calls?.length) {
          console.log(reply.content ?? '(no final message)');
          completed = true;
          break;
        }

        for (const call of reply.tool_calls) {
          let receipt;
          let label = call.function.name;
          let dispatched = false;

          try {
            const args = JSON.parse(call.function.arguments);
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
                  : !TRACKED_CAPABLE_ACTIONS.has(args.action)
                    ? `The action "${args.action}" ignores changeMode and always edits directly. Use a tracked-capable action instead.`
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
            const parsed = asReceipt(receipt);
            const { status, verificationPassed } = parsed;
            console.log(`${label}: ${status ?? 'ok'}`);

            if (status != null && status !== 'ok') {
              failures.push(`${label} reported ${status}`);
            } else if (verificationPassed === false) {
              console.warn('  verification did not pass');
              failures.push(`${label} failed verification`);
            } else if (call.function.name !== 'superdoc_inspect' && changedTheDocument(parsed, args)) {
              mutations += 1;
            }
          } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            const code = error instanceof Error && 'code' in error && typeof error.code === 'string' ? error.code : undefined;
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
      await doc.close({ discard: true }).catch((error) => console.warn(`close failed: ${error.message}`));
    }
  } finally {
    await client.dispose().catch((error) => console.warn(`dispose failed: ${error.message}`));
  }
}
