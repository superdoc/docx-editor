import { rm } from 'node:fs/promises';
import { buildStableSchemaArtifacts, buildAgentArtifacts } from './lib/contract-output-artifacts.js';
import { resolveWorkspacePath, runScript, writeGeneratedFiles } from './lib/generation-utils.js';

const DEPRECATED_OUTPUT_DIRS = ['packages/document-api/generated/manifests'];

runScript('generate contract outputs', async () => {
  await Promise.all(
    DEPRECATED_OUTPUT_DIRS.map((dir) => rm(resolveWorkspacePath(dir), { recursive: true, force: true })),
  );

  const files = [...buildStableSchemaArtifacts(), ...buildAgentArtifacts()];

  await writeGeneratedFiles(files);
  console.log(`generated contract outputs (${files.length} files)`);
});
