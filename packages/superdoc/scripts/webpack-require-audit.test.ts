import { describe, expect, it } from 'vite-plus/test';
import { findUnanalyzableRequires } from './webpack-require-audit.ts';

const browserifyLoader = [
  'function u(r, e) {',
  '  var t = "function" == typeof require && require;',
  '  if (!e && t) return t(r, !0);',
  '}',
].join('\n');

describe('findUnanalyzableRequires', () => {
  it('reports the require alias in a browserify loader such as prebuilt JSZip', () => {
    expect(findUnanalyzableRequires(browserifyLoader)).toEqual(['line 2: require used as a value']);
  });

  it('reports require() calls with more than one argument', () => {
    expect(findUnanalyzableRequires('require(name, true);')).toEqual(['line 1: require() with 2 arguments']);
  });

  it('accepts the lazy and eager requires Rollup writes for external dependencies', () => {
    const source = [
      'const vue = require("vue");',
      'const load = () => Promise.resolve().then(() => require("fflate"));',
      'if (typeof require === "function") module.require("x");',
      'const options = { require: true };',
    ].join('\n');

    expect(findUnanalyzableRequires(source)).toEqual([]);
  });

  it('ignores a require binding that a function declares for itself', () => {
    const source = [
      '(function (require, module) { var t = require; t(1, 2); })();',
      'function wrap() { var require = load(); return require; }',
    ].join('\n');

    expect(findUnanalyzableRequires(source)).toEqual([]);
  });

  it('accepts the require members webpack supports and members named require', () => {
    const source = [
      'const worker = require.resolve("pdfjs-dist/build/pdf.worker.mjs");',
      'if (typeof require.resolve === "function") require.resolve("./worker.cjs");',
      'delete require.cache[key];',
      'if (require.main === module) run();',
      'const o = { require() { return 1; } };',
      'class Loader { require = 1; get require() { return 1; } }',
    ].join('\n');

    expect(findUnanalyzableRequires(source)).toEqual([]);
  });

  it('reports require.resolve unless it is called directly with one argument', () => {
    const source = [
      'const resolve = require.resolve;',
      'module.exports = resolve("./worker.cjs");',
      'require.resolve("./a.cjs", { paths: [] });',
    ].join('\n');

    expect(findUnanalyzableRequires(source)).toEqual([
      'line 1: require used as a value',
      'line 3: require used as a value',
    ]);
  });
});
