import { createHash } from 'node:crypto';
import { readFileSync, mkdirSync, writeFileSync, renameSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { hashSourceInputClosure, hashEngineTree } from './engine-prepared-input.mts';
import { runBuildCommand } from './build-resources.mts';
import { createSuperDocArtifactStore } from './superdoc-artifact-store.mts';
import { isRecord } from './lib/object-guards.mts';

const PUBLIC_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function readCompilerPackage(file: string): { typescript: unknown; tsc: string } {
  const manifest: unknown = JSON.parse(readFileSync(file, 'utf8'));
  const fields: Record<string, unknown> = isRecord(manifest) ? manifest : {};
  const bin: Record<string, unknown> = isRecord(fields.bin) ? fields.bin : {};
  if (typeof bin.tsc !== 'string') throw new TypeError(`${file} does not declare a tsc bin`);
  return { typescript: fields.version, tsc: bin.tsc };
}

export async function prepareDocumentApi({
  publicRoot = PUBLIC_ROOT,
  compilerRoot = publicRoot,
}: { publicRoot?: string; compilerRoot?: string } = {}): Promise<void> {
  const root = path.join(publicRoot, 'packages/document-api');
  const lease = createSuperDocArtifactStore({ root: path.join(root, '.cache/compiler-lock'), lockTimeoutMs: 120000 });
  const release = await lease.acquireExclusiveLock();
  try {
    const inputs = [
      'packages/document-api/src',
      'packages/document-api/tsconfig.json',
      'tsconfig.json',
      'tsconfig.base.json',
      'pnpm-lock.yaml',
      'packages/document-api/package.json',
      'scripts/prepare-document-api.mts',
      'scripts/engine-prepared-input.mts',
    ];
    const input = hashSourceInputClosure({ root: publicRoot, inputPaths: inputs }).digest;
    const require = createRequire(path.join(compilerRoot, 'package.json'));
    const compilerPackage = require.resolve('typescript/package.json');
    const { typescript, tsc } = readCompilerPackage(compilerPackage);
    const compiler = path.resolve(path.dirname(compilerPackage), tsc);
    const key = createHash('sha256')
      .update(JSON.stringify({ input, typescript, node: process.version }))
      .digest('hex');
    const receipt = path.join(root, '.cache/compiled-receipt.json');
    try {
      const sealed: unknown = JSON.parse(readFileSync(receipt, 'utf8'));
      if (isRecord(sealed) && sealed.key === key && hashEngineTree(path.join(root, 'dist')).digest === sealed.output) {
        console.log('[document-api] reusing verified compiled output');
        return;
      }
    } catch {}
    console.log('[document-api] compiling shared runtime and types');
    await runBuildCommand(process.execPath, [compiler, '-b', '--clean', 'packages/document-api'], { cwd: publicRoot });
    await runBuildCommand(process.execPath, [compiler, '-b', 'packages/document-api'], { cwd: publicRoot });
    const finalInput = hashSourceInputClosure({ root: publicRoot, inputPaths: inputs }).digest;
    if (input !== finalInput) throw new Error('Document API inputs changed during compilation');
    mkdirSync(path.dirname(receipt), { recursive: true });
    const temporary = `${receipt}.${process.pid}.tmp`;
    try {
      writeFileSync(temporary, JSON.stringify({ key, output: hashEngineTree(path.join(root, 'dist')).digest }));
      renameSync(temporary, receipt);
    } finally {
      rmSync(temporary, { force: true });
    }
  } finally {
    await release();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  prepareDocumentApi().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
