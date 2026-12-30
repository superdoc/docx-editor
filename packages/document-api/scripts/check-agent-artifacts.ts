import { buildAgentArtifacts, getAgentArtifactRoot } from './lib/contract-output-artifacts.js';
import { runArtifactCheck, runScript } from './lib/generation-utils.js';

runScript('agent artifacts check', () =>
  runArtifactCheck('agent artifacts', buildAgentArtifacts, [getAgentArtifactRoot()]),
);
