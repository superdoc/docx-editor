import { buildStableSchemaArtifacts, getStableSchemaRoot } from './lib/contract-output-artifacts.js';
import { runArtifactCheck, runScript } from './lib/generation-utils.js';

runScript('stable schema check', () =>
  runArtifactCheck('stable schema', buildStableSchemaArtifacts, [getStableSchemaRoot()]),
);
