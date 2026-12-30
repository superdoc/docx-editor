# @superdoc/vue

Vue 3 wrapper for the [`superdoc`](https://www.npmjs.com/package/superdoc)
browser DOCX editor. `SuperDocEditor` creates the editor, rebuilds it when key
props change, and destroys it on unmount. Use props and events for common tasks
or a template ref for the core `SuperDoc` instance.

[Live demo](https://www.superdoc.dev) · [Documentation](https://docs.superdoc.dev) · [GitHub](https://github.com/superdoc/docx-editor)

## Install

```sh
npm install @superdoc/vue superdoc@2 vue@^3.5.46
```

`superdoc` is a peer dependency. Upgrade your app's `vue` together with it ([why](https://docs.superdoc.dev/resources/package-compatibility#why-superdoc-uses-vue)).

## Quick start

```vue
<script setup lang="ts">
import { ref } from 'vue';
import { SuperDocEditor, type DocumentMode } from '@superdoc/vue';
import '@superdoc/vue/style.css';

const file = ref<File | null>(null);
const mode = ref<DocumentMode>('editing');
</script>

<template>
  <SuperDocEditor v-model:document-mode="mode" :document="file">
    <template #loading>Opening document...</template>
    <template #error>Could not open this document.</template>
  </SuperDocEditor>
</template>
```

## Server-side rendering

The component renders its containers on the server and loads SuperDoc after mounting in the browser. Nuxt
hydration and navigation teardown have not been tested yet, so some apps may still need `ssr: false`.

## Requirements

- Vue `^3.5.11`
- `superdoc` `>=2.0.0-0 <3`

## Related packages

- [`superdoc`](https://www.npmjs.com/package/superdoc): the editor this package wraps.
- [`@superdoc/react`](https://www.npmjs.com/package/@superdoc/react): the same editor for React.
- [`@superdoc/fonts`](https://www.npmjs.com/package/@superdoc/fonts): optional metric-compatible font substitutes.
- [`@superdoc/sdk`](https://www.npmjs.com/package/@superdoc/sdk): Node.js SDK for headless editing and agent toolkits.

## Documentation

- [Editor quick start](https://docs.superdoc.dev/editor/quickstart)
- [Configuration](https://docs.superdoc.dev/editor/configuration)
- [Document modes](https://docs.superdoc.dev/editor/document-modes)
- [Lifecycle and events](https://docs.superdoc.dev/editor/lifecycle-and-events)
- [Custom UI](https://docs.superdoc.dev/editor/custom-ui/overview)
- [Package compatibility](https://docs.superdoc.dev/resources/package-compatibility): peer dependency policy and version inspection.
- [`llms.txt`](https://docs.superdoc.dev/llms.txt): machine-readable index of the documentation for coding agents.

## License

AGPL-3.0. [Commercial licenses](https://www.superdoc.dev/#pricing) are
available for proprietary deployments.
