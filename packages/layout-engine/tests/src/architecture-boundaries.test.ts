import { describe, it, expect } from 'vite-plus/test';
import fs from 'node:fs';
import path from 'node:path';

const LAYOUT_ENGINE_ROOT = path.resolve(__dirname, '../../');
const REMOVED_EDITOR_PACKAGE = '@superdoc/super-editor';

function collectRuntimeSources(dir: string): string[] {
  const files: string[] = [];
  function walk(d: string) {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.name === 'test-utils' || entry.name === '__test-utils__' || entry.name === 'node_modules') continue;
      const full = path.join(d, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (
        entry.name.endsWith('.ts') &&
        !entry.name.endsWith('.test.ts') &&
        !entry.name.endsWith('.spec.ts') &&
        !entry.name.endsWith('.d.ts')
      ) {
        files.push(full);
      }
    }
  }
  walk(dir);
  return files;
}

function preprocessSource(raw: string): string {
  let src = raw.replace(/\/\*[\s\S]*?\*\//g, '');
  src = src.replace(/\/\/.*$/gm, '');
  src = src.replace(/((?:import|export)\s+[\s\S]*?from\s+['"][^'"]+['"])/g, (match) => match.replace(/\n/g, ' '));
  return src;
}

function findImportViolations(srcDir: string, forbiddenPkg: string): { file: string; line: string }[] {
  const files = collectRuntimeSources(srcDir);
  const violations: { file: string; line: string }[] = [];

  const escaped = forbiddenPkg.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(`['"]${escaped}(?:[/'"]|$)`);
  const dynamicPattern = new RegExp(`import\\s*\\(\\s*['"]${escaped}(?:[/'"]|$)`);

  for (const file of files) {
    const raw = fs.readFileSync(file, 'utf-8');
    const processed = preprocessSource(raw);
    const lines = processed.split('\n');
    for (const ln of lines) {
      if (pattern.test(ln) || dynamicPattern.test(ln)) {
        violations.push({ file: path.relative(LAYOUT_ENGINE_ROOT, file), line: ln.trim() });
      }
    }
  }
  return violations;
}

function findRelativeImportViolations(srcDir: string, pathPattern: RegExp): { file: string; line: string }[] {
  const files = collectRuntimeSources(srcDir);
  const violations: { file: string; line: string }[] = [];
  for (const file of files) {
    const raw = fs.readFileSync(file, 'utf-8');
    const processed = preprocessSource(raw);
    const lines = processed.split('\n');
    for (const ln of lines) {
      if (pathPattern.test(ln)) {
        violations.push({ file: path.relative(LAYOUT_ENGINE_ROOT, file), line: ln.trim() });
      }
    }
  }
  return violations;
}

function expectNoViolations(violations: { file: string; line: string }[]) {
  if (violations.length > 0) {
    const details = violations.map((v) => `  ${v.file}: ${v.line}`).join('\n');
    expect.fail(`Found ${violations.length} forbidden import(s):\n${details}`);
  }
}

describe('architecture boundaries', () => {
  it('sanity check: architecture guard source roots exist', () => {
    expect(fs.existsSync(LAYOUT_ENGINE_ROOT)).toBe(true);
  });

  describe('Guard A: style-engine does not leak into layout runtime packages', () => {
    it('painter-dom runtime src does not import @superdoc/style-engine', () => {
      const srcDir = path.join(LAYOUT_ENGINE_ROOT, 'painters/dom/src');
      expectNoViolations(findImportViolations(srcDir, '@superdoc/style-engine'));
    });

    it('painter-dom runtime src does not import relative style-engine paths', () => {
      const srcDir = path.join(LAYOUT_ENGINE_ROOT, 'painters/dom/src');
      expectNoViolations(findRelativeImportViolations(srcDir, /from\s+['"].*style-engine\//));
    });

    it('layout-bridge runtime src does not import @superdoc/style-engine', () => {
      const srcDir = path.join(LAYOUT_ENGINE_ROOT, 'layout-bridge/src');
      expectNoViolations(findImportViolations(srcDir, '@superdoc/style-engine'));
    });

    it('layout-bridge runtime src does not import relative style-engine paths', () => {
      const srcDir = path.join(LAYOUT_ENGINE_ROOT, 'layout-bridge/src');
      expectNoViolations(findRelativeImportViolations(srcDir, /from\s+['"].*style-engine\//));
    });

    it('layout-engine runtime src does not import @superdoc/style-engine', () => {
      const srcDir = path.join(LAYOUT_ENGINE_ROOT, 'layout-engine/src');
      expectNoViolations(findImportViolations(srcDir, '@superdoc/style-engine'));
    });

    it('layout-engine runtime src does not import relative style-engine paths', () => {
      const srcDir = path.join(LAYOUT_ENGINE_ROOT, 'layout-engine/src');
      expectNoViolations(findRelativeImportViolations(srcDir, /from\s+['"].*style-engine\//));
    });
  });

  describe('Guard D: painter-dom is a dumb final renderer with no upstream dependencies', () => {
    it('painter-dom runtime src does not import @superdoc/super-editor', () => {
      const srcDir = path.join(LAYOUT_ENGINE_ROOT, 'painters/dom/src');
      expectNoViolations(findImportViolations(srcDir, REMOVED_EDITOR_PACKAGE));
    });

    it('painter-dom runtime src does not import @superdoc/layout-bridge', () => {
      const srcDir = path.join(LAYOUT_ENGINE_ROOT, 'painters/dom/src');
      expectNoViolations(findImportViolations(srcDir, '@superdoc/layout-bridge'));
    });

    it('painter-dom runtime src does not import @superdoc/layout-resolved (test-only utility)', () => {
      const srcDir = path.join(LAYOUT_ENGINE_ROOT, 'painters/dom/src');
      const files = collectRuntimeSources(srcDir).filter((f) => !f.endsWith('_test-utils.ts'));
      const violations: { file: string; line: string }[] = [];
      const pattern = new RegExp(`['"]@superdoc/layout-resolved(?:[/'"]|$)`);
      for (const file of files) {
        const raw = fs.readFileSync(file, 'utf-8');
        const processed = preprocessSource(raw);
        const lines = processed.split('\n');
        for (const ln of lines) {
          if (pattern.test(ln)) {
            violations.push({ file: path.relative(LAYOUT_ENGINE_ROOT, file), line: ln.trim() });
          }
        }
      }
      expectNoViolations(violations);
    });

    it('painter-dom runtime src does not import removed editor adapter paths', () => {
      const srcDir = path.join(LAYOUT_ENGINE_ROOT, 'painters/dom/src');
      expectNoViolations(findRelativeImportViolations(srcDir, /from\s+['"].*super-editor\/.*layout-adapter/));
    });

    it('painter-dom runtime src does not import relative layout-bridge paths', () => {
      const srcDir = path.join(LAYOUT_ENGINE_ROOT, 'painters/dom/src');
      expectNoViolations(findRelativeImportViolations(srcDir, /from\s+['"].*layout-bridge\//));
    });
  });

  describe('Guard E: painter-dom render path does not measure DOM at paint time (SD-2957)', () => {
    const ALLOWED_INTERACTION_FILES = new Set(['painters/dom/src/ruler/ruler-renderer.ts']);
    const ALLOWED_MEASUREMENT_RECEIVERS = new Set(['this.mount', 'mount', 'scrollCont']);
    const FORBIDDEN_PATTERN = /([\w.]+)\.(clientHeight|clientWidth|offsetHeight|offsetWidth|getBoundingClientRect)\b/g;

    it('production source under painters/dom/src does not read DOM measurements off rendered content', () => {
      const srcDir = path.join(LAYOUT_ENGINE_ROOT, 'painters/dom/src');
      const files = collectRuntimeSources(srcDir).filter((f) => !f.endsWith('_test-utils.ts'));
      const violations: { file: string; line: string; receiver: string; api: string }[] = [];

      for (const file of files) {
        const relPath = path.relative(LAYOUT_ENGINE_ROOT, file);
        if (ALLOWED_INTERACTION_FILES.has(relPath)) continue;
        const raw = fs.readFileSync(file, 'utf-8');
        const processed = preprocessSource(raw);
        const lines = processed.split('\n');
        lines.forEach((ln, idx) => {
          let match: RegExpExecArray | null;
          FORBIDDEN_PATTERN.lastIndex = 0;
          while ((match = FORBIDDEN_PATTERN.exec(ln)) !== null) {
            const receiver = match[1];
            const api = match[2];
            if (ALLOWED_MEASUREMENT_RECEIVERS.has(receiver)) continue;
            violations.push({
              file: `${relPath}:${idx + 1}`,
              line: ln.trim(),
              receiver,
              api,
            });
          }
        });
      }

      if (violations.length > 0) {
        const details = violations.map((v) => `  ${v.file} → ${v.receiver}.${v.api}\n    ${v.line}`).join('\n');
        expect.fail(
          `Found ${violations.length} paint-time DOM measurement(s) on rendered content. The painter must consume\n` +
            `pre-resolved sizes/offsets from ResolvedLayout, not measure the DOM at paint time. If a use is\n` +
            `legitimate scroll/viewport plumbing or interactive UI, exempt it via ALLOWED_INTERACTION_FILES\n` +
            `or ALLOWED_MEASUREMENT_RECEIVERS with a comment explaining why.\n\n${details}`,
        );
      }
    });
  });

  describe('Guard G: prep-001 layout boundary does not depend on v2 runtime packages', () => {
    const FORBIDDEN_V2_PACKAGES = [
      '@superdoc/editor-core',
      '@superdoc/headless',
      '@superdoc/v2-host',
      '@superdoc/v2-layout-adapter',
      '@superdoc/document-api-v2-adapter',
    ];
    const PREP_001_RUNTIME_DIRS = [
      'contracts/src',
      'dom-contract/src',
      'layout-bridge/src',
      'layout-resolved/src',
      'painters/dom/src',
    ];

    for (const dir of PREP_001_RUNTIME_DIRS) {
      for (const pkg of FORBIDDEN_V2_PACKAGES) {
        it(`${dir} does not import ${pkg}`, () => {
          const srcDir = path.join(LAYOUT_ENGINE_ROOT, dir);
          expectNoViolations(findImportViolations(srcDir, pkg));
        });
      }
    }
  });

  describe('Guard F: painter-dom render path does not coalesce resolved fields with the legacy fragment back-pointer (SD-2957)', () => {
    const ALLOWED_FRAGMENT_FALLBACKS = ['block.width ?? fragment.width', 'block.height ?? fragment.height'];
    const FORBIDDEN_PATTERN = /\?\?\s*\(?fragment(?:\s+as\s+\w+)?\)?\.[a-zA-Z_$][\w$]*/g;

    it('production source under painters/dom/src does not fall back to fragment.X after a resolved read', () => {
      const srcDir = path.join(LAYOUT_ENGINE_ROOT, 'painters/dom/src');
      const files = collectRuntimeSources(srcDir).filter((f) => !f.endsWith('_test-utils.ts'));
      const violations: { file: string; line: string }[] = [];

      for (const file of files) {
        const relPath = path.relative(LAYOUT_ENGINE_ROOT, file);
        const raw = fs.readFileSync(file, 'utf-8');
        const processed = preprocessSource(raw);
        const lines = processed.split('\n');
        lines.forEach((ln, idx) => {
          FORBIDDEN_PATTERN.lastIndex = 0;
          if (!FORBIDDEN_PATTERN.test(ln)) return;
          if (ALLOWED_FRAGMENT_FALLBACKS.some((allowed) => ln.includes(allowed))) return;
          violations.push({ file: `${relPath}:${idx + 1}`, line: ln.trim() });
        });
      }

      if (violations.length > 0) {
        const details = violations.map((v) => `  ${v.file}\n    ${v.line}`).join('\n');
        expect.fail(
          `Found ${violations.length} dead 'resolvedX ?? fragment.Y' coalescing(s). The resolve stage is the\n` +
            `unique source of truth for every field the painter reads — the producer copies fragment fields\n` +
            `onto resolved items when present, so the fragment fallback is dead. Replace 'resolvedX ?? fragment.Y'\n` +
            `with just 'resolvedX', or with 'resolvedX ?? <numeric default>' when the value is consumed as a\n` +
            `number. If the LHS reads from a different stage (e.g. ImageBlock.width vs fragment.width), add the\n` +
            `line substring to ALLOWED_FRAGMENT_FALLBACKS with a comment explaining why.\n\n${details}`,
        );
      }
    });
  });

  describe('Guard H: layout runtime packages do not import concrete adapters (SD-3222)', () => {
    const LAYOUT_RUNTIME_DIRS = [
      'layout-engine/src',
      'layout-bridge/src',
      'painters/dom/src',
      'contracts/src',
      'dom-contract/src',
      'layout-resolved/src',
    ];

    for (const dir of LAYOUT_RUNTIME_DIRS) {
      it(`${dir} does not import @superdoc/super-editor`, () => {
        const srcDir = path.join(LAYOUT_ENGINE_ROOT, dir);
        expectNoViolations(findImportViolations(srcDir, REMOVED_EDITOR_PACKAGE));
      });

      it(`${dir} does not import @core/layout-adapter`, () => {
        const srcDir = path.join(LAYOUT_ENGINE_ROOT, dir);
        expectNoViolations(findImportViolations(srcDir, '@core/layout-adapter'));
      });

      it(`${dir} does not import the relative v1 super-editor layout-adapter path`, () => {
        const srcDir = path.join(LAYOUT_ENGINE_ROOT, dir);
        expectNoViolations(findRelativeImportViolations(srcDir, /from\s+['"].*super-editor\/.*layout-adapter/));
      });
    }
  });
});
