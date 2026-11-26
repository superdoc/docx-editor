# Interface strings

English for every built-in surface lives in one place:
`shared/common/ui-strings/<area>.ts`, composed by
`shared/common/ui-strings/index.ts`. Translations live in
`src/core/i18n/messages/<language>/<area>.ts`.

The public bundle ships only the English areas the public UI renders, listed in
`src/core/i18n/messages/public-ui-english.ts`. The document engine imports its
areas from their own files. Import single area files at runtime, never the
`@superdoc/common/ui-strings` index: it holds every area and would add the
engine's English to the public bundle. The public `t()` accepts only
`PublicUiStringKey` for the same reason.

## Add a string

1. Add the English to its area file in `shared/common/ui-strings/`.
2. Add the key to every bundled language in the same PR, keeping each
   `{placeholder}`. `src/core/i18n/messages/messages.test.ts` fails on a
   missing or extra key, a changed placeholder, or one English phrase
   translated two ways.
3. For a new area, also compose it in `shared/common/ui-strings/index.ts`,
   in `src/core/i18n/messages/public-ui-english.ts` when the public UI renders it, and in every
   language folder and its `index.ts`. The same test names any area a folder
   or index misses. Give the area a heading in `AREA_TITLES` in
   `apps/docs/scripts/generate-interface-strings-reference.ts`.
4. Run `pnpm run generate:interface-strings` in `apps/docs` and commit
   `apps/docs/generated/interface-strings.md`, the docs page that lists every
   key. The docs content tests fail when it differs from a fresh run.

The build writes the same English to `dist/locales/en.json`, published as
`superdoc/locales/en.json` for translation tools
(`scripts/english-catalog.ts`). It is generated, never edited by hand.

Recorded output covers every string: `src/core/i18n/messages/__snapshots__/inventory/`
records each key in English and every bundled language, and so do the
per-surface recordings next to the locale tests. Read each changed
recording before you accept it; a change you did not intend is a bug.

Run the catalog tests from `packages/superdoc` with
`pnpm exec vp test run src/core/i18n`. That folder holds no surface
recordings. To record a new language everywhere, run each recorder with `-u`:
the files that `git grep -l bundled-locales` lists, from `packages/superdoc`
for the public ones and from `superdoc/v2/v2-host` and
`superdoc/v2/v2-browser-shell` for the engine ones, each package with its own
`pnpm exec vp test run <files> -u`. Set `TZ=UTC`, as CI does: some comment
recordings show local times. A new language adds its own lines and leaves
every existing translation unchanged; a tag longer than every registered tag
also re-aligns the labels on existing lines. The runs
need an engine prepared for the current commit: after a commit, rebase or
pull, run `pnpm run prepare:engine` from the Orbit root first.

## Write a count

A string that shows a number of things uses ICU plural syntax, never a second
key for one:

```ts
moreReplies: '{count, plural, one {# more reply} other {# more replies}}',
```

`#` is the count, formatted for the language. `=0` or `=1` forms match an exact
number. Inside a form, other `{placeholders}` work. Only `plural` is supported:
no `select`, `selectordinal`, or number skeletons. Write every form the
language uses for whole numbers, as `Intl.PluralRules` reports them
(`one`/`other` in English and Portuguese, `one`/`few`/`many` in Russian, `one`/
`two`/`other` in Hebrew). `src/core/i18n/messages/messages.test.ts` rejects
malformed syntax, a missing form, a form the language lacks, and changed
argument names; `messages/__snapshots__/plurals.txt` records each plural at
several counts. The formatter is `@superdoc/common/helpers/format-ui-message`,
shared by the public UI, the engine and `@superdoc/contracts`.

## No interface English outside the catalog

Two checks fail on text a surface renders without the catalog:

- The pseudo-locale check renders every built-in surface with a test-only
  pack that rewrites each catalog string (`Save` becomes `⟦Šàṽé··⟧`) and fails
  on any readable text, accessible name, `title`, `placeholder` or `alt`
  that is not rewritten. Text under `lang=""` (the `documentText` helper) is
  skipped. `src/core/i18n/pseudo-locale.test.ts` covers the public UI and
  `superdoc/v2/v2-browser-shell/src/vue/engine-ui-i18n.test.ts` the engine UI.
  The same tests fail when a component that binds `uiLang.surface` is not
  rendered by them, so a new surface must be added to its pseudo-locale check,
  with its loading, empty and error states. Open the state that shows the text
  and assert it exists before checking. An engine surface that needs its own
  interaction fixture is checked in its test file and listed in
  `PSEUDO_CHECKED_IN_OWN_TEST`.
  Text that is the same in every language (font names, numbering samples,
  key names) goes in `ALLOWED_TEXT` in `src/test-support/pseudo-locale.ts`
  with its reason.
- The template tests next to the `lang` checks reject literal text and
  literal `title`, `placeholder`, `alt` and `aria-*` text in built-in Vue
  templates.

## Change or remove a key

Keys are public API: integrators set them in `translations`. Within a major
version, keys are add-only.

- To rename a key, add the new key and map the old name to it in
  `DEPRECATED_KEY_ALIASES` (`src/core/i18n/messages/deprecated-keys.ts`). The
  translator reads a `translations` value under the old name as the new key
  and logs a warning. The alias stays until the next major.
- Remove a key or an alias only in a major version.
- A catalog PR includes the inventory recording diff, and review reads it.

## Errors and numbers

Built-in UI never shows a raw error, failure `message`, or server response.
Map known error codes to catalog keys and show a translated generic message
for everything else. Keep the original detail in `console`, events, or
`onException`. Format numbers the UI shows with `formatNumber` on the i18n
object (`createMeasurementFormatter` in the engine), never `toFixed()` or
`toLocaleString()` without the interface locale. Editable values keep the
format their parser reads.

## Add a language

1. Create `src/core/i18n/messages/<tag>/` with one file per English area.
   Copy the pt-BR files: each one type-imports its English area and ends with
   `satisfies Partial<Record<keyof typeof english, string>>`. A translator
   working in a translation tool starts from `superdoc/locales/en.json`
   instead; the docs page `/editor/interface-strings` lists each key with its
   placeholders.
2. Write `index.ts` to compose the areas into one object named after the tag
   in camelCase (`ptBR`, `es`) that `satisfies LocaleMessages`.
3. Add one entry to `BUNDLED_PACKS` in `src/core/i18n/messages/index.ts`
   that imports the folder lazily, so each language stays its own chunk.
   The CDN build is one IIFE file that inlines every language, so each pack
   grows `dist-cdn/superdoc.min.js` by about 37 KB (11 KB gzip). The budget
   lives in `scripts/audit-cdn-separation.cjs`.
4. Take every term from Microsoft Word in that language (commands, dialogs,
   built-in style names as Word displays them) or Microsoft's terminology. Do
   not invent terms. Record them on a Wordbox exploration VM with the Office
   language pack and that display language, and list them in the folder's
   `GLOSSARY.md` (English, Word's term, where Word shows it). Name the Word
   variant you followed, such as Spanish (Spain) for `es`. A native speaker
   reviews the pack before it merges.
5. Add the language to the two hand-written lists: the `locale` comment in
   `src/core/types/index.ts`, and the supported-languages table and
   `translations` sentence in `apps/docs/content/docs/editor/localization.mdx`.
   `src/core/i18n/messages/bundled-language-lists.test.ts` fails until both
   match `BUNDLED_PACKS`. Then run `pnpm run generate:config-reference` in
   `apps/docs` and commit its output: it reads the languages from
   `BUNDLED_PACKS` and the `locale` comment, and the docs content tests fail
   when the committed reference differs from a fresh run.
6. Add the language's row to `INTERFACE_LANGUAGES` in
   `superdoc/tests/behavior/tests/surfaces/sd-8644-pt-br-interface.spec.ts`,
   with the strings Word shows. The file is already selected by the browser
   config, so it needs no config amendment. Register its five new tests in
   `test-infra/suites/superdoc/behavior-additional.cases.json` and the
   `surfaces-package-1` cell of `behavior-additional.contract.json`, with the
   ids that `playwright test <that spec> --project=chromium --list --reporter=json`
   prints, and run the spec with `boat-test`. `test-infra/proof-registration.test.mjs`
   fails when a bundled language has no registered row.

`messages.test.ts` fails when a bundled language has no `GLOSSARY.md` or a
table row lacks one of its three cells.

The catalog tests and the string and surface recordings run for every
language in `BUNDLED_PACKS` without edits (`src/test-support/bundled-locales.ts`).
Read and accept the new recordings, and the locale-resolution recordings in
`src/core/i18n/__snapshots__/create-i18n/` that list the bundled languages.

## Languages an app supplies

A `translations` entry for a language with no bundled pack, such as `fr`,
joins locale matching in `create-i18n.ts`. Its missing strings fall back to
what that tag resolves to among the bundled packs alone (pack plus its
`translations` entry, then English), and each missing key logs one warning
the first time it is looked up. Bundled packs are matched before app entries
for the same language. Do not add per-language behavior that assumes
`i18n.locale` is a bundled tag: it can be any tag the app supplied.

## `lang` on translated text

Bind `lang` only through `useUiLang()` in public Vue components and
`v2UiLang()` in the engine shell. `src/composables/use-ui-lang.test.ts` and
`superdoc/v2/v2-browser-shell/src/vue/ui-lang-bindings.test.ts` reject any other `lang`.

- `surface` goes on the root of each panel, dialog, or menu.
- `documentText` goes on text that is not interface text: document content,
  other people's names and comments. Never put it on an input, textarea,
  select, or contenteditable element; the viewer types there in their own
  language.

## Document content

Never translate document content. Text drawn for layout, such as a content
control's placeholder, shows what the document stores. Text SuperDoc inserts
into the document is a separate decision per feature, made from what Word
does: watermark presets insert the active language's text, as Word does.
Built-in style names keep their stored English `w:name`; only the displayed
name is translated, in `src/core/i18n/style-display-name.ts`.
