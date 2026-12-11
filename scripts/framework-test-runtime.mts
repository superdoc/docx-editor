import { createHash } from 'node:crypto';
import { appendFileSync, readFileSync } from 'node:fs';
import type { Plugin } from 'vite';

type Binding = { file: string; sha256: string };

export function frameworkTestRuntime(): Plugin[] {
  const manifest = process.env.NEXT_FRAMEWORK_TEST_BINDINGS;
  if (!manifest) return [];
  const bindings = JSON.parse(readFileSync(manifest, 'utf8')) as Record<string, Binding>;
  const files = new Map(Object.entries(bindings).map(([request, binding]) => [binding.file, { request, ...binding }]));
  return [
    {
      name: 'framework-contract-runtime',
      enforce: 'pre',
      resolveId(request, importer) {
        const contractCase = importer && /\/src\/[^/?]+\.test\.[jt]sx?(?:\?.*)?$/.test(importer);
        if (contractCase || request === '@superdoc/document-api') return bindings[request]?.file;
      },
      load(file) {
        const binding = files.get(file);
        if (!binding) return;
        const contents = readFileSync(file);
        const sha256 = createHash('sha256').update(contents).digest('hex');
        if (sha256 !== binding.sha256) throw new Error(`The selected framework runtime changed: ${file}`);
        const trace = process.env.NEXT_FRAMEWORK_TEST_LOADS;
        if (trace) appendFileSync(trace, `${JSON.stringify(binding)}\n`);
        return contents.toString('utf8');
      },
    },
  ];
}
