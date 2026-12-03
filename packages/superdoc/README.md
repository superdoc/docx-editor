# superdoc

Browser DOCX editor for reviewing, filling, and editing Word documents. Edits
write back to OOXML without an HTML conversion step. Use the built-in UI or
build your own. For headless or agent workflows, use
[`@superdoc/sdk`](https://www.npmjs.com/package/@superdoc/sdk).

[Live demo](https://www.superdoc.dev) · [Documentation](https://docs.superdoc.dev) · [GitHub](https://github.com/superdoc/docx-editor)

Upgrading from v1 or using a coding agent? Start with [`AGENTS.md`](./AGENTS.md)
in this package. It lists the v1 APIs that v2 removed and their replacements.

## Install

```bash
npm install superdoc
```

The imports below need a bundler such as Vite or webpack.

## Quick start

```html
<div id="toolbar"></div>
<div id="editor" style="height: 100vh"></div>
```

```js
import { SuperDoc } from 'superdoc';
import 'superdoc/style.css';

const superdoc = new SuperDoc({
  selector: '#editor',
  document: '/sample.docx', // URL, File, or Blob; omit for a blank document
  documentMode: 'editing', // 'editing' | 'suggesting' | 'viewing'
  user: { name: 'Ada Lovelace', email: 'ada@superdoc.dev' },
  ui: { toolbar: { container: '#toolbar' } },
  onReady: ({ superdoc }) => {
    console.log('Document ready');
  },
});
```

## Related packages

- [`@superdoc/react`](https://www.npmjs.com/package/@superdoc/react) and [`@superdoc/vue`](https://www.npmjs.com/package/@superdoc/vue): framework wrappers for this editor.
- [`@superdoc/sdk`](https://www.npmjs.com/package/@superdoc/sdk): Node.js SDK for headless editing and agent toolkits. Python and Rust SDKs are listed in the [documentation](https://docs.superdoc.dev).
- [`@superdoc/mcp`](https://www.npmjs.com/package/@superdoc/mcp): MCP server for AI agents.

## Documentation

- [Editor quick start](https://docs.superdoc.dev/editor/quickstart)
- [Configuration](https://docs.superdoc.dev/editor/configuration)
- [Document modes](https://docs.superdoc.dev/editor/document-modes)
- [Export options](https://docs.superdoc.dev/editor/export-options)
- [Package compatibility](https://docs.superdoc.dev/resources/package-compatibility): peer dependency policy and version inspection.
- [`llms.txt`](https://docs.superdoc.dev/llms.txt): machine-readable index of the documentation for coding agents.

## License

AGPL-3.0. [Commercial licenses](https://www.superdoc.dev/#pricing) are
available for proprietary deployments.
