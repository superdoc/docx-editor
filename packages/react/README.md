# @superdoc/react

React wrapper for the [`superdoc`](https://www.npmjs.com/package/superdoc)
browser DOCX editor. `SuperDocEditor` creates the editor, rebuilds it when key
props change, and destroys it on unmount.

[Live demo](https://www.superdoc.dev) · [Documentation](https://docs.superdoc.dev/editor/frameworks/react) · [GitHub](https://github.com/superdoc/docx-editor)

## Install

```bash
npm install @superdoc/react superdoc react react-dom
```

`superdoc` is a peer dependency. React 16.8 or later is required.

## Quick start

```tsx
import { SuperDocEditor } from '@superdoc/react';
import '@superdoc/react/style.css';

export function Editor() {
  return (
    <SuperDocEditor
      document="/sample.docx" // URL, File, or Blob; omit for a blank document
      documentMode="editing" // 'editing' | 'suggesting' | 'viewing'
      user={{ name: 'Jordan Lee', email: 'jordan@example.com' }}
      onReady={({ superdoc }) => console.log('Document ready')}
    />
  );
}
```

Every `superdoc` configuration option is also a prop, except `selector`: the
component creates its own container.

## Related packages

- [`superdoc`](https://www.npmjs.com/package/superdoc): the editor this package wraps.
- [`@superdoc/vue`](https://www.npmjs.com/package/@superdoc/vue): the same editor for Vue 3.
- [`@superdoc/fonts`](https://www.npmjs.com/package/@superdoc/fonts): optional metric-compatible font substitutes.
- [`@superdoc/sdk`](https://www.npmjs.com/package/@superdoc/sdk): Node.js SDK for headless editing and agent toolkits.

## Documentation

- [React guide](https://docs.superdoc.dev/editor/frameworks/react)
- [Configuration](https://docs.superdoc.dev/editor/configuration)
- [Document modes](https://docs.superdoc.dev/editor/document-modes)
- [Lifecycle and events](https://docs.superdoc.dev/editor/lifecycle-and-events)
- [Package compatibility](https://docs.superdoc.dev/resources/package-compatibility): peer dependency policy and version inspection.
- [`llms.txt`](https://docs.superdoc.dev/llms.txt): machine-readable index of the documentation for coding agents.

## License

AGPL-3.0. [Commercial licenses](https://www.superdoc.dev/#pricing) are
available for proprietary deployments.
