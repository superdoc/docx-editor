import {
  createAgentToolkit,
  getActionDispositions,
  getPreset,
  getToolCatalog,
  type ActionDisposition,
  type ActionName,
  type AgentToolkit,
  type CreateAgentToolkitInput,
  type PresetDispatchOptions,
} from '../../../packages/sdk/langs/node/dist/index.js';

const input = {
  provider: 'openai',
  preset: 'core',
  enforceChangeMode: 'tracked',
  allowDirectActions: ['add_comments', '*'],
} satisfies CreateAgentToolkitInput;

const toolkit: Promise<AgentToolkit> = createAgentToolkit(input);

// @ts-expect-error — 'direct' is not an enforceable mode.
const rejected = { provider: 'openai', preset: 'core', enforceChangeMode: 'direct' } satisfies CreateAgentToolkitInput;

const dispositions: Record<ActionName, ActionDisposition> = getActionDispositions();
const directActions: ActionName[] = (Object.keys(dispositions) as ActionName[]).filter(
  (name) => dispositions[name] === 'direct',
);
const disposition: 'tracked' | 'direct' = dispositions.replace_text;

const catalog = await getToolCatalog('core');
const published: Record<string, 'tracked' | 'direct'> | undefined = catalog.dispositions;

const dispatchOptions: PresetDispatchOptions = { allowExecuteCode: true, enforceChangeMode: 'tracked' };
declare const handle: Parameters<ReturnType<typeof getPreset>['dispatch']>[0];
const dispatched: Promise<unknown> = getPreset('core').dispatch(
  handle,
  'superdoc_inspect',
  {},
  { allowExecuteCode: true },
);

// @ts-expect-error — the code-execution opt-in is a boolean, not a string.
const stringOptIn: PresetDispatchOptions = { allowExecuteCode: 'true' };

void toolkit;
void dispatchOptions;
void dispatched;
void stringOptIn;
void rejected;
void directActions;
void disposition;
void published;
