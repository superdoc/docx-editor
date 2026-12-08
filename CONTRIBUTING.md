# Contributing to SuperDoc

Community contributions start with an issue. Pull requests are limited to
repository collaborators.

We’ve found that reviewing and integrating external PRs often takes more time
than implementing a fix from a clear report. Even a small change can affect
other editor behavior that requires broader context to verify. We want to
explain this upfront so you don’t spend time on a PR we can’t accept.

## Ways to contribute

Report suspected security vulnerabilities privately to security@superdoc.dev or
through [GitHub Security Advisories](https://github.com/superdoc/docx-editor/security/advisories/new),
as described in our [security policy](SECURITY.md). Do not include vulnerability
details in public issues.

Bug reports, feature requests, documentation feedback, and technical
investigations are welcome. Search [open issues](https://github.com/superdoc/docx-editor/issues)
first, then [open an issue](https://github.com/superdoc/docx-editor/issues/new/choose)
with what you’re trying to do, what happened, and what you expected.

For bugs, include your SuperDoc version and a small reproduction if possible.
For rendering differences, include a sample `.docx` and screenshots showing
SuperDoc and Microsoft Word. Use synthetic or redacted documents without
confidential information.

Already investigated or written a fix? Include your findings, test results, or
a link to the patch in the issue. That context helps us understand the problem
and develop a solution. You don’t need to write code to contribute.

## Working on the code

The instructions below cover local development and PRs for repository
collaborators. You can also use them to reproduce a problem locally.

Documentation lives in `apps/docs/` and ships to
[docs.superdoc.dev](https://docs.superdoc.dev). Run `pnpm run dev:docs` to
preview it. Runnable examples live in `examples/`.

## Choose a branch

Open contributions against `main` for the current V2 editor. Target `v1` only
for fixes that must also ship in the maintained V1 editor. If you are unsure,
use `main` or ask in the issue before starting implementation.

Maintainers squash-merge contributions to `main`; that reviewed merge is the
approval signal used to synchronize eligible source, test, and documentation
changes into SuperDoc's canonical source history.

## Contributor License Agreement

Before we can merge your first pull request, you need to agree to the SuperDoc
[Contributor License Agreement](CLA.md) (CLA). It applies to every contribution
to a SuperDoc repository, including code, documentation, and examples. You keep
ownership of your work. The CLA gives SuperDoc the rights it needs to include,
maintain, and distribute your contribution under the project's open source and
commercial licenses. You sign once for all future contributions from the same
GitHub account.

An automated CLA assistant comments on your first pull request with a link to
the agreement and an acceptance phrase. Review the agreement, then reply to the
pull request with that phrase. To arrange another way to sign, email
[legal@superdoc.dev](mailto:legal@superdoc.dev).

If your employer may own work you create, make sure you have permission to
contribute or ask your employer to sign a Corporate CLA with us. Contact
[legal@superdoc.dev](mailto:legal@superdoc.dev) to arrange it. See Section 4 of
the [CLA](CLA.md).

## Prerequisites

- [Node.js](https://nodejs.org/) 22, pinned in `.nvmrc`
- [pnpm](https://pnpm.io/) 11, pinned in `package.json#packageManager`
  (`corepack enable` picks it up)

## Set up locally

Fork the repository on GitHub, clone your fork, run `pnpm install`, and use `pnpm dev` for a live
editor to try your changes in.

## Where to make changes

| What you want to change | Where to look |
|---|---|
| Visual rendering | `packages/layout-engine/painters/dom/` |
| Style resolution (fonts, colors, borders) | `packages/layout-engine/style-engine/` |
| Editing behavior (keyboard, commands) | v2 document runtime commands and adapters |
| DOCX import and export | v2 document runtime import/export code |
| Main entry point | `packages/superdoc/` |
| React wrapper | `packages/react/` |

Design note worth knowing before you touch import: the importer stores raw OOXML
properties and the style engine resolves them at render time. Resolving styles
during import bakes them into node attributes and loses the original document
intent on export.

### Built-in UI

The built-in UI is written in Vue and lives in three places:

- `shared/common/components/`: shared parts, which take plain props and emit events, in one folder per role:
  `dialogs/`, `popovers/`, `pickers/`, `overlays/`, `menu/`, `comments/`, `editor/` for on-page controls such as the
  ruler and the table and image handles, and `ui/` for form parts and layouts.
- `packages/superdoc/src/components/`: features of the `superdoc` package (comments, the PDF viewer, the whiteboard,
  and the password, watermark and find-and-replace windows), plus `surfaces/`, which mounts dialogs and popovers.
- `packages/superdoc/src/internal/toolbar/built-in/`: the built-in toolbar.

A shared component's name says its role, and its folder in `shared/common/components/` matches its name: `*Dialog`
in `dialogs/`, `*Popover` in `popovers/`, `*Picker` in `pickers/`, `*Overlay` in `overlays/` or `editor/`, and `Form*`
parts in `ui/`. A part that only one feature uses sits next to that feature and keeps its role suffix, such as
`CommentsLayer/CommentDialog.vue`, `surfaces/SurfaceDialog.vue`, or the toolbar's `ToolbarLinkPopover.vue`.

## Add a language

Each language is a set of message files, one per area. English, the source for every language, lives in
`shared/common/ui-strings/<area>.ts`. A translation lives in
`packages/superdoc/src/core/i18n/messages/<language>/<area>.ts`. To add a language:

1. Copy the `pt-BR` folder and name it after the language tag, such as `fr` or `es-MX`.
2. Translate each value with the terms Microsoft Word uses in that language. Keep `{placeholders}` such as `{name}`
   unchanged. For a `{count, plural, ...}` value, write a form for every plural category the language uses for whole
   numbers, such as `one`, `few`, and `many` in Russian. List the Word terms you used, and where Word shows them, in
   the folder's `GLOSSARY.md`.
3. Register the folder in `packages/superdoc/src/core/i18n/messages/index.ts`. Add the tag to the supported languages
   table and the `translations` key list in
   [`apps/docs/content/docs/editor/localization/index.mdx`](apps/docs/content/docs/editor/localization/index.mdx),
   and to the `locale` JSDoc in `packages/superdoc/src/core/types/index.ts`.
4. Run the package tests. They check that the message files cover every English area, that translation keys and
   placeholders match, that plural messages use the language's forms, and that the bundled language lists match the
   registered folders. The string inventory records every key in each language for review.

## Test your change

Unit tests sit next to the source they cover. One exception: tests for
`shared/common/components/` live under `packages/superdoc/src/components/`,
because `shared/common` runs its tests with Bun, which cannot mount Vue
components. Most sit in the matching role folder. Tests for `ui/` parts sit at
the root (`shared-ui.test.ts`, `form-text-input-trim.test.ts`, `icons.test.ts`),
`CommentMentionInput` is tested in `CommentsLayer/`, and `ColorPicker` is tested
with the toolbar in `packages/superdoc/src/internal/toolbar/built-in/`. Run the
built-in UI tests with `pnpm test:superdoc src/components/ src/internal/toolbar/built-in/`.
Test placement, fixture rules, and DOCX fixture privacy are documented in
[`tests/README.md`](tests/README.md).
Read the fixture privacy section before committing a `.docx`: fixtures are
synthetic by default, and `pnpm check:docx-privacy` will fail on a document it
cannot verify.

For rendering changes, run the unit suites and then compare the affected `.docx`
side by side in Microsoft Word and SuperDoc. There is no pixel-diff gate.

Full local CI (`pnpm ci:local`) is a separate, slower step and needs
[Bun](https://bun.sh/) 1.3.13 on your PATH for the checks that parse TypeScript
directly.

## Open a pull request

Keep the PR focused on one fix or feature. Use
[Conventional Commits](https://www.conventionalcommits.org/) for the commit
message, since the release version is derived from it:

| Prefix | Release |
|---|---|
| `fix:` | patch |
| `feat:` | minor |
| `feat!:` or `BREAKING CHANGE:` | major |
| `chore:`, `docs:`, `refactor:`, `test:` | none |

A local Git hook checks the message format before the commit lands.

### Peer dependency changes

Peer dependencies are a compatibility contract with applications that install a published SuperDoc package. Any authored change to that contract requires manual review. CI compares the effective packed ranges, including `catalog:` and `workspace:` resolutions, with the pull request base and leaves a review comment when they differ.

Use a `feat:` title for a backward-compatible expansion such as widening a tested range, adding an optional peer, or making a required peer optional. Use a breaking `!` title for a change that removes accepted versions, adds a required peer, makes an optional peer required, or removes or replaces a peer contract. The protected check fails when the configured release planner would produce less than the required release impact. Next prereleases may carry an intentional breaking peer contract only with that `!` marker and an explicit candidate record, while Stable promotion still requires a major-capable release. Stable preflight replays every peer change since the source recorded by the previous Stable release, including changes made only through workspace catalogs.

The existing exact `superdoc` dependency and peer in `@superdoc/react` are a release-managed exception: the version stamper moves both pins only as part of the coordinated React and SuperDoc release train after protected PR checks. Changing the pin form, optionality, or compatibility policy is still an authored contract change and follows the rules above.

Read the [package compatibility policy](https://docs.superdoc.dev/resources/package-compatibility) before changing `peerDependencies`, `peerDependenciesMeta`, or a catalog entry used by a peer.

Before you open the PR:

- [ ] `pnpm test` passes
- [ ] `pnpm run format:check` and `pnpm run lint` pass
- [ ] Tests added or updated
- [ ] The description says what changed and why, and links the issue
- [ ] Screenshots for visual changes
- [ ] If you grew the public API surface, you added a fixture under
      `tests/consumer-typecheck/src/` asserting both the parameter and return
      shapes, and `pnpm check:public` passes

CI runs on your PR and a maintainer will review it.

## Community and conduct

- [Discord](https://discord.com/invite/b9UuaZRyaB) for questions and discussion
- [Docs](https://docs.superdoc.dev) for the API reference and guides

This project follows our [Code of Conduct](CODE_OF_CONDUCT.md). Report
unacceptable behavior to [conduct@superdoc.dev](mailto:conduct@superdoc.dev).
