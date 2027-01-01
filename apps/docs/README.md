# SuperDoc documentation

This application serves `docs.superdoc.dev`. It is not published as a package.

Documentation published before it is served by a frozen archive at
`docs-v1.superdoc.dev`. Read `V1-ARCHIVE.md` before changing anything under
`config/v1-*`: those files decide where every previously published URL resolves.

`typecheck` also compiles the included Rust examples with the SDK's pinned Rust
toolchain. This checks the examples against workspace types; running them against
the published crate and its native runtime is separate verification.

`generated/` is committed, and `check:generated` fails, naming each file, when `generate:reference` changes one or stops writing one; `theme-token-index.json` there comes from outside this app. The Document API reference pages, schemas, and model are not committed; development, build, test, and typecheck commands regenerate them. `pnpm --filter @superdoc/docs verify` runs every check that needs no build, and `verify:site` builds the site and checks it.

Read `DESIGN.md` before changing the visual system and `V1-ARCHIVE.md` before touching route dispositions.
