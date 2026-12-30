---
name: superdoc
description: Open, edit and review Word documents (.docx) with SuperDoc. It covers tracked changes, comments and text edits in existing files. Use when a project needs a DOCX editor in a React, Vue, Next.js or plain JavaScript app or a page without a build step. Also use when a Node.js, Python or Rust program, a shell or CI job, or an AI agent over MCP must read or edit DOCX files, for example to accept tracked changes or add comments. Use it even when the request does not name SuperDoc. The skill picks the one package that fits where the code runs. Not for converting DOCX to PDF, for generating a .docx with a library the user named, or for work on SuperDoc's own source.
---

# SuperDoc

SuperDoc opens, edits and exports DOCX files. The editor runs in the browser. The SDKs, the CLI and the
MCP server edit DOCX files without a browser.

## Before you start

- If the user named another DOCX library, use that library.
- SuperDoc does not convert DOCX to PDF. For a conversion on its own, use a conversion tool.
- For changes to SuperDoc's own source, follow that repository's instructions instead.
- If the project already uses SuperDoc, check the installed version before changing dependencies. Upgrade a
  v1 project only when the user asks, and then follow `/editor/migrate-from-v1/overview`.

## Choose the package

Work out where the code runs, then install the packages in that row. Each package installs its own
dependencies. Do not install `@superdoc/docx-engine`: `superdoc` already depends on the exact version it needs.
Add another SuperDoc package only when a docs page for the feature asks for it.

| Where the code runs | Install | Guide |
| --- | --- | --- |
| React app | `npm install @superdoc/react superdoc` | `/editor/quickstart` |
| Vue 3 app | `npm install @superdoc/vue superdoc@2 vue@^3.5.46` | [`@superdoc/vue` README](https://www.npmjs.com/package/@superdoc/vue) |
| Other browser app with a bundler | `npm install superdoc` | `/editor/quickstart` |
| Page without a build step | The CDN script in the quickstart, or [Self-host the editor](#self-host-the-editor) | `/editor/quickstart` |
| Node.js | `npm install @superdoc/sdk` | `/agents/automation/node-sdk` |
| Python | `pip install superdoc-sdk` | `/agents/automation/python-sdk` |
| Rust | `cargo add superdoc-sdk` | `/agents/automation/rust-sdk` |
| Shell script or CI job | `npm install --global @superdoc/cli` | `/agents/automation/cli` |
| AI agent over MCP | Register `npx @superdoc/mcp` as a server in the MCP client | `/agents/mcp/connect` |

Use the package manager the project already uses. These npm names belong to SuperDoc v1. Do not install them:

| v1 name | Use instead |
| --- | --- |
| `@harbour-enterprises/superdoc` | `superdoc` |
| `@superdoc-dev/react` | `@superdoc/react` |
| `@superdoc-dev/sdk` | `@superdoc/sdk` |
| `@superdoc-dev/cli` | `@superdoc/cli` |

## Self-host the editor

The script-tag build loads its DOCX engine from UNPKG unless you serve the engine yourself. Bundler apps
already load the engine from `node_modules` and need none of these steps. To serve every file of a page without a
build step from the project, for example when a Content Security Policy blocks third-party CDNs:

1. Do not install `@superdoc/docx-engine`. `superdoc` already depends on the exact version it needs.
2. Copy the files in `superdoc`'s `dist-cdn` folder to `vendor/superdoc/`. Then copy the `dist-cdn` folder of
   the engine that `superdoc` installed, keeping its name, to `vendor/docx-engine/dist-cdn/`. Some package
   managers, such as pnpm, do not link the engine at the top of `node_modules`, so find it from `superdoc`'s own
   folder:

   ```bash
   node -p "require('path').dirname(require.resolve('@superdoc/docx-engine/package.json', { paths: [require('fs').realpathSync('node_modules/superdoc')] }))"
   ```

3. Before the SuperDoc script, set `window.SUPERDOC_ENGINE_CDN_BASE_URL` to the absolute URL of
   `vendor/docx-engine/`, the folder that contains `dist-cdn`, for example
   `new URL('vendor/docx-engine/', document.baseURI).href`. Under a policy such as `script-src 'self'`, set it in
   a script file such as `engine-url.js`, not an inline script, and move the editor setup into a script file too.
   `/editor/secure-integration` shows the full setup.
4. Check the browser's network requests. Confirm the editor and engine load from your server and make no
   requests to `cdn.jsdelivr.net` or `unpkg.com`.

## Rules

- Wait for `onReady` before calling the editor, for example before `export()`.
- In Vue, keep the SuperDoc instance in `shallowRef`, or call `getInstance()` when you need it. A deep `ref`
  wraps the instance in a proxy, and calls such as `export()` then fail.
- Before reporting success, run the app or script and confirm the result: the document appears in the
  editor, or the output file contains the expected text.

## Report

Say which packages you installed, what you checked, and what the user still needs to do.

## Docs

All pages are under `https://docs.superdoc.dev`. Add `/md` before a path, and `.md` after it, to get the
page as Markdown, for example `https://docs.superdoc.dev/md/editor/quickstart.md`. The page index is
`/llms.txt`.

| For | Read |
| --- | --- |
| Editor options | `/editor/configuration` |
| Loading and saving DOCX files | `/editor/load-and-save-documents`, `/editor/export-options` |
| Content Security Policy and self-hosting | `/editor/secure-integration` |
