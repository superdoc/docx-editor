#!/usr/bin/env bash
set -euo pipefail

apt_timeout="${APT_COMMAND_TIMEOUT:-10m}"
apt_mirror_file="${APT_MIRROR_FILE:-/etc/apt/apt-mirrors.txt}"
apt_ubuntu_sources_file="${APT_UBUNTU_SOURCES_FILE:-/etc/apt/sources.list.d/ubuntu.sources}"
export DEBIAN_FRONTEND="${DEBIAN_FRONTEND:-noninteractive}"

apt_opts=(
  -o Acquire::Retries=3
  # Bound stalled mirror connections so apt can reach the configured fallbacks.
  -o Acquire::http::Timeout=30
  -o Acquire::https::Timeout=30
  -o Dpkg::Use-Pty=0
)

canvas_packages=(
  build-essential
  libcairo2-dev
  libpango1.0-dev
  libjpeg-dev
  libgif-dev
  librsvg2-dev
  libpixman-1-dev
)

if [ -n "${APT_ARCHIVE_CACHE_DIR:-}" ]; then
  mkdir -p "${APT_ARCHIVE_CACHE_DIR}"
  apt_opts+=(-o "Dir::Cache::Archives=${APT_ARCHIVE_CACHE_DIR}")
fi

run_apt() {
  local label="$1"
  shift

  echo "::group::${label}"
  echo "Running ${label} with ${apt_timeout} timeout"

  set +e
  timeout "${apt_timeout}" sudo apt-get "${apt_opts[@]}" "$@"
  local status=$?
  set -e

  echo "::endgroup::"

  if [ "${status}" -eq 0 ]; then
    return 0
  fi

  if [ "${status}" -eq 124 ]; then
    echo "::error::${label} timed out after ${apt_timeout}"
  else
    echo "::error::${label} failed with status ${status}"
  fi

  date -u '+utc=%Y-%m-%dT%H:%M:%SZ' || true
  ps -ef | grep -E '[a]pt|[d]pkg' || true
  if command -v fuser >/dev/null 2>&1; then
    sudo fuser -v /var/lib/dpkg/lock /var/lib/dpkg/lock-frontend /var/cache/apt/archives/lock || true
  fi
  df -h || true
  exit "${status}"
}

stabilize_github_apt_mirrors() {
  if [ "${GITHUB_ACTIONS:-}" != "true" ] || [ ! -f "${apt_mirror_file}" ]; then
    return 0
  fi
  local has_canonical=false
  if grep -Eq '^[[:space:]]*https?://(archive|security)\.ubuntu\.com/ubuntu/?([[:space:]]|$)' "${apt_mirror_file}"; then
    has_canonical=true
  fi
  if ! grep -Eq '(azure\.archive|[[:alnum:]-]+\.ec2\.archive)\.ubuntu\.com' "${apt_mirror_file}" && [ "${has_canonical}" != true ]; then
    return 0
  fi
  if ! grep -Eq '^[[:space:]]*https?://((archive|security)\.ubuntu\.com|mirrors\.edge\.kernel\.org)/ubuntu/?([[:space:]]|$)' "${apt_mirror_file}"; then
    echo "::warning::Cloud apt mirrors are configured without a known Ubuntu fallback; leaving them unchanged."
    return 0
  fi

  local filtered_mirrors
  filtered_mirrors="$(mktemp)"
  # A responding but slow mirror does not trigger apt's connection timeout.
  # Prefer the canonical archives and retain kernel.org as a lower-priority fallback.
  awk -v canonical="${has_canonical}" '
    function with_priority(line, priority) {
      if (match(line, /[[:space:]]priority:[^[:space:]]+/)) {
        return substr(line, 1, RSTART) "priority:" priority substr(line, RSTART + RLENGTH)
      }
      return line (index(line, "\t") ? " " : "\t") "priority:" priority
    }
    {
      uri = $1
      if (uri ~ /^https?:\/\/azure\.archive\.ubuntu\.com\/ubuntu\/?$/) next
      if (canonical == "true" && uri ~ /^https?:\/\/([[:alnum:]-]+\.)?ec2\.archive\.ubuntu\.com\/ubuntu\/?$/) next
      line = $0
      if (uri ~ /^https?:\/\/((archive|security)\.ubuntu\.com|mirrors\.edge\.kernel\.org)\/ubuntu\/?$/) {
        sub(/http:\/\//, "https://", line)
        line = with_priority(line, canonical == "true" && uri ~ /\/\/mirrors\.edge\.kernel\.org\// ? 2 : 1)
      } else if (uri ~ /^https?:\/\/[[:alnum:]-]+\.ec2\.archive\.ubuntu\.com\/ubuntu\/?$/) {
        line = with_priority(line, 3)
      }
      print line
    }
  ' "${apt_mirror_file}" > "${filtered_mirrors}"
  sudo cp "${filtered_mirrors}" "${apt_mirror_file}"
  rm -f "${filtered_mirrors}"
  echo "::notice::Using HTTPS Ubuntu fallbacks with canonical archives preferred over kernel.org."
}

select_active_ubuntu_mirror_file() {
  if [ -n "${APT_MIRROR_FILE:-}" ] || [ ! -f "${apt_ubuntu_sources_file}" ]; then
    return 0
  fi

  local source_line
  while IFS= read -r source_line; do
    if [[ "${source_line}" =~ ^[[:space:]]*URIs:[[:space:]]*mirror\+file:(/[^[:space:]]+) ]]; then
      apt_mirror_file="${BASH_REMATCH[1]}"
      return 0
    fi
  done < "${apt_ubuntu_sources_file}"
}

if [ "${1:-}" = "--prepare-mirrors" ]; then
  select_active_ubuntu_mirror_file
  stabilize_github_apt_mirrors
  exit 0
fi

missing_packages=()
for package in "${canvas_packages[@]}"; do
  if ! dpkg-query --show --showformat='${db:Status-Status}' "$package" 2>/dev/null | grep -qx installed; then
    missing_packages+=("$package")
  fi
done

if ((${#missing_packages[@]} == 0)); then
  echo "Canvas system dependencies are already installed."
  exit 0
fi

select_active_ubuntu_mirror_file
stabilize_github_apt_mirrors
if [ "${GITHUB_ACTIONS:-}" = "true" ] && [ -f "${apt_ubuntu_sources_file}" ]; then
  # Canvas packages come from Ubuntu; unrelated runner repositories can have
  # inconsistent indexes and must not block this dependency installation.
  apt_opts+=(
    -o "Dir::Etc::sourcelist=${apt_ubuntu_sources_file}"
    -o Dir::Etc::sourceparts=-
  )
  echo "::notice::Using configured Ubuntu sources for canvas system dependencies."
fi
run_apt "apt-get update" update
run_apt "apt-get install canvas system dependencies" install -y --no-install-recommends \
  "${missing_packages[@]}"
