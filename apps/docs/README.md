# SuperDoc documentation

This application serves `docs.superdoc.dev`. It is not published as a package.

Documentation published before it is served by a frozen archive at
`docs-v1.superdoc.dev`. Read `V1-ARCHIVE.md` before changing anything under
`config/v1-*`: those files decide where every previously published URL resolves.

`typecheck` also compiles the included Rust examples with the SDK's pinned Rust
toolchain. This checks the examples against workspace types; running them against
the published crate and its native runtime is separate verification.

Generated reference pages, schemas, and models are not committed. Development, build, content-test, and typecheck commands regenerate them before use.

Read `DESIGN.md` before changing the visual system and `V1-ARCHIVE.md` before touching route dispositions.
