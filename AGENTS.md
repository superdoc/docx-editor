# SuperDoc

Each `@ts-expect-error` in `tests/consumer-typecheck/src/` pins a misuse the published types reject.
Removing or weakening one loosens the public contract: the PR must name the misuse it now allows and why, and
review treats an unexplained removal as a regression.

Every edit must work in real-time collaboration. Never refuse, skip, or allowlist an operation because the
session is collaborative. Preserve the [Yjs contract](apps/docs/content/docs/editor/collaboration/yjs-reference.mdx). Flag incompatible reads or edit effects as breaking.

## Code Review Rules

Report only issues this PR introduces or exposes that have a concrete failure mode or material impact:
correctness, data loss, security or privacy, state or concurrency, contract violations, and developer-facing
regressions in setup, build, test, release, recovery, or safe API usage.
