# Interface strings

English for every built-in surface lives in `shared/common/ui-strings/<area>.ts`. Translations live in
`messages/<language>/<area>.ts`. The types and tests in `messages/` enforce the rest of the layout.

- Import single area files at runtime, never the `@superdoc/common/ui-strings` index: it holds every area and
  would add the engine's English to the public bundle.
- A count uses ICU plural syntax in one key, never a second key. Only `plural` is supported: no `select`,
  `selectordinal`, or number skeletons. Write every form `Intl.PluralRules` reports for the language.
- Keys are public API: integrators set them in `translations`. Within a major version, keys are add-only. To
  rename one, add the new key and map the old name to it in `DEPRECATED_KEY_ALIASES`. Remove a key or an alias
  only in a major version.
- Read every changed string and surface recording before you accept it; a change you did not intend is a bug.
  A catalog PR includes the inventory recording diff.
- To record a new language everywhere, run each recorder that `git grep -l bundled-locales` lists with
  `pnpm exec vp test run <files> -u` from its own package, with `TZ=UTC` as in CI: some comment recordings show
  local times. The engine's recorders need an engine prepared for the current commit (`prepare:engine`).
- Add a new surface to its pseudo-locale check (`pseudo-locale.test.ts` for the public UI) with its loading,
  empty and error states. Open the state that shows the text and assert it exists before checking.
- Built-in UI never shows a raw error, failure `message`, or server response. Map known error codes to catalog
  keys, show a translated generic message otherwise, and keep the detail in `console`, events, or `onException`.
- Format numbers the UI shows with `formatNumber` on the i18n object (`createMeasurementFormatter` in the
  engine), never `toFixed()` or `toLocaleString()` without the interface locale. Editable values keep the
  format their parser reads.
- Do not assume `i18n.locale` is a bundled tag: an app can supply any tag through `translations`.
- Never put `documentText` `lang` on an input, textarea, select, or contenteditable element; the viewer types
  there in their own language.
- Never translate document content. Text SuperDoc inserts follows what Word does, per feature: watermark
  presets insert the active language's text. Built-in style names keep their stored English `w:name`; only the
  displayed name is translated.

## Add a language

Copy the `messages/pt-BR` folder and add it to `BUNDLED_PACKS`; the tests then fail until every other language
list matches. Take every term from Microsoft Word in that language (commands, dialogs, built-in style names as
Word displays them) or Microsoft's terminology; do not invent terms. Read them in Word with that Office language
pack and display language, list them in the folder's `GLOSSARY.md` (English, Word's term, where Word shows it),
and name the Word variant you followed, such as Spanish (Spain) for `es`. A native speaker reviews the pack
before it merges.
