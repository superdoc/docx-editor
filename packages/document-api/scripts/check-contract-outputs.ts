import {
  buildStableSchemaArtifacts,
  buildAgentArtifacts,
  getAgentArtifactRoot,
  getStableSchemaRoot,
} from './lib/contract-output-artifacts.js';
import { checkGeneratedFiles, formatGeneratedCheckIssues, runScript } from './lib/generation-utils.js';

runScript('contract output artifacts check', async () => {
  const files = [...buildStableSchemaArtifacts(), ...buildAgentArtifacts()];

  const issues = await checkGeneratedFiles(files, {
    inMemoryRoots: [getStableSchemaRoot(), getAgentArtifactRoot()],
  });

  if (issues.length > 0) {
    console.error('contract output artifacts check failed');
    console.error(formatGeneratedCheckIssues(issues));
    process.exitCode = 1;
    return;
  }

  console.log(`contract output artifacts check passed (${files.length} generated files)`);
});
