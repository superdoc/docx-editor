# Localization

Show SuperDoc's built-in UI in the reader's language, switch languages without losing edits, and replace one built-in label per language.

## Run it

Requires Node 22.12 or newer and pnpm 11.

```bash
pnpm install
pnpm dev
```

The editor starts in the first language from your browser settings that SuperDoc supports, and in English otherwise. Choose **Português (Brasil)** under **Language** to see the toolbar in Brazilian Portuguese. The search button reads **Find in contract** in English and **Buscar no contrato** in Portuguese, because `translations` takes precedence over the language pack.

SuperDoc reads `locale` once, when the editor is created. To change the language, the example exports the current DOCX, destroys the editor, and opens the exported file in a new editor with the chosen `locale`.

## Verify it

```bash
pnpm typecheck
pnpm build
pnpm browsers
pnpm test
```

The browser tests start once with an English browser and once with a `pt-PT` browser. They check the starting language, switch from English to Portuguese, confirm that an edit survives the switch, and confirm that each language shows its `translations` label.

Inside this monorepo the example is tested against the current workspace build. A standalone copy installs the `superdoc` version range declared in `package.json`, which needs a release that includes `locale` and `translations`.

See [Localization](https://docs.superdoc.dev/editor/localization) for the guide.
