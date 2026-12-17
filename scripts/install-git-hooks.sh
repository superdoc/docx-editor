#!/usr/bin/env sh
[ -z "$CI" ] && command -v vp >/dev/null 2>&1 || exit 0
previous="$(git config --local core.hooksPath 2>/dev/null)"
case "$previous" in
  /*/.vite-hooks/_)
    prefix="$(git rev-parse --show-prefix)"
    worktrees="$(git worktree list --porcelain | sed -n 's/^worktree //p')"
    git config --local core.hooksPath "${prefix}.vite-hooks/_"
    failed=""
    while IFS= read -r worktree; do
      if [ -f "$worktree/${prefix}.vite-hooks/pre-commit" ]; then
        (cd "$worktree/$prefix" && vp config --no-agent) || failed="$worktree"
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
