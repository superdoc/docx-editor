import { buildAgentArtifacts } from './lib/contract-output-artifacts.js';
import { runArtifactGenerate, runScript } from './lib/generation-utils.js';

runScript('generate agent artifacts', () => runArtifactGenerate('agent artifacts', buildAgentArtifacts));
