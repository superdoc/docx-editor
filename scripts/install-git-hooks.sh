#!/usr/bin/env sh
[ -z "$CI" ] && command -v vp >/dev/null 2>&1 || exit 0
previous="$(git config --local core.hooksPath 2>/dev/null)"
case "$previous" in
  /*/.vite-hooks/_)
    # Defer migration until Vite+ can install dispatchers in every worktree.
    if [ "$VP_GIT_HOOKS" = 0 ] || [ "$VITE_GIT_HOOKS" = 0 ] || [ "$HUSKY" = 0 ] ||
      [ "$(git config --local --bool vp.hooks.disabled)" = true ]; then
      exit 0
    fi
    prefix="$(git rev-parse --show-prefix)"
    worktrees="$(git worktree list --porcelain | sed -n 's/^worktree //p')"
    git config --local core.hooksPath "${prefix}.vite-hooks/_"
    failed=""
    while IFS= read -r worktree; do
      if [ -f "$worktree/${prefix}.vite-hooks/pre-commit" ]; then
        # Vite+ can skip an unsafe path and still exit successfully.
        (cd "$worktree/$prefix" && vp config --no-agent &&
          test -x .vite-hooks/_/pre-commit && test -x .vite-hooks/_/commit-msg &&
          test -f .vite-hooks/_/h) || failed="$worktree"
      fi
    done <<EOF
$worktrees
EOF
    if [ -n "$failed" ]; then
      git config --local core.hooksPath "$previous"
      echo "Could not install the git hooks in $failed, so core.hooksPath stays $previous. Fix that worktree and run prepare again." >&2
      exit 1
    fi
    ;;
esac
vp config --no-agent
