checkout_root() {
  top="$(unset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE GIT_COMMON_DIR; git -C "$1" rev-parse --show-toplevel)" && [ -n "$top" ] && cd "$top" && pwd -P
}
same_repository() {
  ours="$(git rev-parse --path-format=absolute --git-common-dir)" && [ -n "$ours" ] && ours="$(cd "$ours" && pwd -P)" &&
    theirs="$(unset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE GIT_COMMON_DIR; git -C "$hooks_package" rev-parse --path-format=absolute --git-common-dir)" &&
    [ -n "$theirs" ] && theirs="$(cd "$theirs" && pwd -P)" && [ "$ours" = "$theirs" ]
}
hooks_dir="$(cd "$(dirname "$0")" && pwd -P)" || exit 1
hooks_package="$(dirname "$hooks_dir")"
committing_top="$(git rev-parse --show-toplevel)" || exit 1
[ -n "$committing_top" ] || exit 1
committing_root="$(cd "$committing_top" && pwd -P)" || exit 1
hooks_root="$(checkout_root "$hooks_package")" || exit 1
if [ "$hooks_root" != "$committing_root" ]; then
  own_hooks=".vite-hooks"
  [ -d "$committing_root/superdoc/public/.vite-hooks" ] && own_hooks="superdoc/public/.vite-hooks"
  own_hook="$committing_root/$own_hooks/$(basename "$0")"
  if [ -f "$own_hook" ] && [ "$(checkout_root "$committing_root/$own_hooks")" = "$committing_root" ] && same_repository; then
    exec sh -e "$own_hook" "$@"
  fi
  case "$(git config --show-scope --get core.hooksPath | cut -f1)" in
    worktree) set_hooks_path="git config --worktree core.hooksPath $own_hooks/_" ;;
    local | global | system) set_hooks_path="git config core.hooksPath $own_hooks/_" ;;
    *) set_hooks_path="drop the -c core.hooksPath override, or point it at $own_hooks/_" ;;
  esac
  echo "$(basename "$0"): core.hooksPath runs hooks from $hooks_root, not this checkout ($committing_root), and hands off only to a worktree of the same repository with its own $own_hooks/$(basename "$0")." >&2
  own_dir_root=""
  [ -d "$committing_root/$own_hooks" ] && own_dir_root="$(checkout_root "$committing_root/$own_hooks" 2>/dev/null)"
  if [ -n "$own_dir_root" ] && [ "$own_dir_root" != "$committing_root" ]; then
    echo "Fix it by replacing $committing_root/$own_hooks, which resolves to $own_dir_root, with this checkout's own hooks directory." >&2
  else
    echo "Fix it with: $set_hooks_path" >&2
  fi
  exit 1
fi
