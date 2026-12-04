import { describe, it, expect } from 'vite-plus/test';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

const SUPERDOC_PKG = resolve(import.meta.dirname, '..', '..', '..', 'packages', 'superdoc');
const SUPERDOC_SRC = resolve(SUPERDOC_PKG, 'src');
const superdocClassSrc = readFileSync(resolve(SUPERDOC_SRC, 'core', 'SuperDoc.ts'), 'utf-8');

describe('SuperDoc API contract', () => {
  describe('package exports', () => {
    it('exports SuperDoc class from main entry point', () => {
      const indexSrc = readFileSync(resolve(SUPERDOC_SRC, 'public', 'index.ts'), 'utf-8');
      expect(indexSrc).toMatch(/export\s*\{[^}]*SuperDoc[^}]*\}/s);
    });

    it('exports style.css via package.json exports field', () => {
      const pkg = JSON.parse(readFileSync(resolve(SUPERDOC_PKG, 'package.json'), 'utf-8'));
      expect(pkg.exports['./style.css']).toBeDefined();
    });

    it('has style.css in dist', () => {
      const cssPath = resolve(SUPERDOC_PKG, 'dist', 'style.css');
      if (!existsSync(cssPath)) {
        return;
      }
      const css = readFileSync(cssPath, 'utf-8');
      expect(css.length).toBeGreaterThan(0);
    });
  });

  describe('SuperDoc class methods', () => {
    it('extends EventEmitter (provides on/off/emit)', () => {
      expect(superdocClassSrc).toMatch(/class\s+SuperDoc\s+extends\s+EventEmitter/);
    });

    it('has export() method', () => {
      expect(superdocClassSrc).toMatch(/async\s+export\s*\(/);
    });

    it('has destroy() method', () => {
      expect(superdocClassSrc).toMatch(/destroy\s*\(\s*\)/);
    });

    it('declares the editor-update event', () => {
      expect(superdocClassSrc).toMatch(/'editor-update':\s*\[EditorUpdateEvent\]/);
    });
  });

  describe('constructor config', () => {
    it('accepts selector option', () => {
      expect(superdocClassSrc).toMatch(/config\.selector/);
    });

    it('accepts document option', () => {
      expect(superdocClassSrc).toMatch(/config\.document/);
    });

    it('accepts documentMode option', () => {
      expect(superdocClassSrc).toMatch(/config\.documentMode/);
    });

    it('accepts onReady callback', () => {
      expect(superdocClassSrc).toMatch(/config\.onReady/);
    });

    it('accepts onEditorUpdate callback', () => {
      expect(superdocClassSrc).toMatch(/#onConfig\('editor-update',\s*this\.config\.onEditorUpdate\)/);
    });

    it('accepts onException callback', () => {
      expect(superdocClassSrc).toMatch(/config\.onException/);
    });
  });
});
