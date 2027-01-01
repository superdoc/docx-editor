import { buildStableSchemaArtifacts } from './lib/contract-output-artifacts.js';
import { runArtifactGenerate, runScript } from './lib/generation-utils.js';

runScript('generate stable schemas', () => runArtifactGenerate('stable schemas', buildStableSchemaArtifacts));
