# TypeScript-side JSDoc hygiene

In `.ts` source under `packages/superdoc/src/`, do not use type-bearing JSDoc tags. TypeScript ignores them, so
they drift from the real signature without a build error. JSDoc in `.ts` is for prose: descriptions,
`@deprecated`, `@example`, `@throws`, `@see`, and `@typeParam`.

There is no baseline or grandfathering: fix the tag.

## How to fix violations

- `@param {Type} name description` and `@returns {Type} description`: drop the `{Type}` brace and keep the
  prose. The signature carries the type.
- Inline `/** @type {Foo} */ value`: it is a no-op in `.ts`. Use `value as Foo` if a cast was intended;
  otherwise delete it.
- `@typedef`, `@callback`, `@enum`: write `type X = ...`, `interface X { ... }`, a function type, or `enum X`.
  Export the type if it is part of the public surface.
- `@template T`: put the generic in the signature (`function identity<T>(value: T): T`) and document it with
  `@typeParam T - description` if needed.
- `@implements`, `@extends`, `@augments`: use `implements` or `extends` in the declaration.

## Scope

The scanner skips `*.d.ts`, `*.test.ts`, `*.spec.ts`, and `dev/`, `__mocks__/`, and `__fixtures__/`
directories. `.js` files use JSDoc as their type system under `// @ts-check`; `check-jsdoc.cjs` covers them.

Run it locally with `node packages/superdoc/scripts/check-jsdoc-hygiene-ts.mts`.
