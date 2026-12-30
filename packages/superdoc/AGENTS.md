# SuperDoc for coding agents

This package is SuperDoc v2. Most SuperDoc code in training data and old
examples targets v1, and much of it does not work here. Check before you write.

## Sources of truth

- `dist/migration/v1-to-v2.json` in this package lists every v1 import, option,
  and editor internal that changed, with its v2 replacement. It matches this
  installed version.
- Documentation index: https://docs.superdoc.dev/llms.txt. Every page has a
  Markdown version at `https://docs.superdoc.dev/md/<page>.md`.
- Upgrading from v1: https://docs.superdoc.dev/md/editor/migrate-from-v1/overview.md
  and https://docs.superdoc.dev/md/editor/migrate-from-v1/removed-apis.md

## v1 code that does not work in v2

- Subpaths such as `superdoc/super-editor`, `superdoc/converter`,
  `superdoc/types`, and `superdoc/headless-toolbar` were removed.
- There is no ProseMirror editor to reach. `editor.commands`, `editor.state`,
  and `editor.view` are `null`, and ProseMirror types are not exported.
- `editorExtensions`, `onTransaction`, and `modules.collaboration` are v1
  options that v2 does not run.
- There is no `editorVersion` or `v2` option. The installed version decides.
- `@superdoc-dev/react` is the v1 React wrapper. Use `@superdoc/react`.

## v2 entry points

- `new SuperDoc({ selector, document, documentMode, user, ui, onReady })` from
  `superdoc`, with `import 'superdoc/style.css'`.
  https://docs.superdoc.dev/md/editor/configuration.md
- Read and change content through the Document API at
  `superdoc.activeEditor?.doc`. Await its calls in the browser, where reads
  such as `doc.extract()` return Promises.
  https://docs.superdoc.dev/md/document-api/mental-model.md
- Save with `await superdoc.export()`.
- Custom toolbars and panels: `superdoc.ui`, or `createSuperDocUI` from
  `superdoc/ui`, with bindings in `superdoc/ui/react` and `superdoc/ui/vue`.
  https://docs.superdoc.dev/md/editor/custom-ui/overview.md
- Extensions: pass `defineSuperDocExtension(...)` results in `extensions`.
- Headless Node.js editing: `@superdoc/sdk`, a separate package.
