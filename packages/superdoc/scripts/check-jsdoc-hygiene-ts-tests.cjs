#!/usr/bin/env node
/**
 * Tests for `check-jsdoc-hygiene-ts.cjs`.
 *
 * Protects the scanner against two failure modes:
 *
 *   1. Silent false-positives — flagging legitimate documentation
 *      tags (@deprecated, @example, @typeParam, etc.).
 *   2. Silent false-negatives — the "scanner returns nothing for
 *      everything" failure mode, where AST field-name drift or a
 *      logic bug makes the gate look like it's working when it
 *      isn't.
 *
 * Each fixture is an in-memory TypeScript source snippet plus the
 * expected list of (tag, class) pairs the scanner should emit.
 *
 * Wired into check:public:superdoc as the `jsdoc-hygiene-ts-test`
 * stage, which runs immediately before `jsdoc-hygiene-ts` so AST
 * drift surfaces here, not as a silent zero-result downstream.
 *
 * File is intentionally named `*-tests.cjs` (not `*.test.cjs`) so
 * vitest doesn't pick it up via the `*.test.*` glob — this is a
 * standalone Node runner, not a vitest suite.
 *
 * Run manually with:
 *   node packages/superdoc/scripts/check-jsdoc-hygiene-ts-tests.cjs
 */

const { findViolations } = require('./check-jsdoc-hygiene-ts.cjs');

const FIXTURES = [
  {
    name: 'negative-control: prose-only JSDoc + TS types',
    src: `
/**
 * Does the thing.
 * @param name The thing to do.
 * @returns The result of doing it.
 */
export function doThing(name: string): boolean {
  return true;
}
`,
    expected: [],
  },

  // (@deprecated) with one type-bearing tag (@param {string}). Must
  {
    name: 'mixed-tag block: only the typed @param is flagged',
    src: `
/**
 * Mounts the thing.
 * @deprecated Use newThing instead.
 * @param {string} foo The input.
 * @returns The result.
 */
export function mount(foo: string): string {
  return foo;
}
`,
    expected: [{ tag: 'param', class: 'declaration-doc-type' }],
  },

  {
    name: 'typed @param flagged',
    src: `
/** @param {Element} el */
export function render(el: HTMLElement): void {}
`,
    expected: [{ tag: 'param', class: 'declaration-doc-type' }],
  },

  {
    name: 'typed @returns flagged',
    src: `
/** @returns {boolean} */
export function ready(): boolean { return true; }
`,
    expected: [{ tag: 'returns', class: 'declaration-doc-type' }],
  },

  {
    name: 'prose-only @param not flagged',
    src: `
/** @param el The element. */
export function render(el: HTMLElement): void {}
`,
    expected: [],
  },

  {
    name: 'inline @type cast flagged',
    src: `
export function pick(): unknown {
  const v = {} as unknown;
  /** @type {Element} */
  const e = document.body;
  return e;
}
`,
    expected: [{ tag: 'type', class: 'inline-fake-cast' }],
  },

  {
    name: '@typedef always flagged',
    src: `
/**
 * @typedef {Object} Options
 * @property {string} name
 */
export const x = 1;
`,
    expected: [{ tag: 'typedef', class: 'typedef-style' }],
  },

  {
    name: '@callback always flagged',
    src: `
/**
 * @callback Listener
 * @param {string} event
 * @returns {void}
 */
export const x = 1;
`,
    expected: [{ tag: 'callback', class: 'typedef-style' }],
  },

  {
    name: '@template always flagged in .ts',
    src: `
/**
 * @template T
 */
export function identity<T>(value: T): T { return value; }
`,
    expected: [{ tag: 'template', class: 'declaration-doc-type' }],
  },

  {
    name: '@typeParam not flagged (TSDoc-canonical)',
    src: `
/**
 * @typeParam T - The type of the value being returned.
 */
export function identity<T>(value: T): T { return value; }
`,
    expected: [],
  },

  // ─── @deprecated alone ───────────────────────────────────────────
  {
    name: '@deprecated not flagged',
    src: `
/** @deprecated Use newThing instead. */
export function oldThing(): void {}
`,
    expected: [],
  },

  {
    name: 'doc-only tags not flagged',
    src: `
/**
 * Does the thing.
 *
 * @see {@link OtherThing}
 * @example
 * doThing();
 * @throws when X is invalid.
 */
export function doThing(): void {}
`,
    expected: [],
  },

  {
    name: 'typed @this flagged',
    src: `
/** @this {Foo} */
export function a(): void {}
`,
    expected: [{ tag: 'this', class: 'declaration-doc-type' }],
  },
];

function run() {
  let passed = 0;
  let failed = 0;
  for (const fx of FIXTURES) {
    const got = findViolations('fixture.ts', fx.src).map((v) => ({ tag: v.tag, class: v.class }));
    const gotKey = JSON.stringify(got);
    const expKey = JSON.stringify(fx.expected);
    if (gotKey === expKey) {
      passed++;
      console.log(`  PASS  ${fx.name}`);
    } else {
      failed++;
      console.log(`  FAIL  ${fx.name}`);
      console.log(`        expected: ${expKey}`);
      console.log(`        got:      ${gotKey}`);
    }
  }
  console.log('');
  console.log(`${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

run();
