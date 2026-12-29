#!/usr/bin/env sh
# gfc (git-flow-cli) installer
# Usage: curl -fsSL https://cntrs.github.io/git-flow-cli/install.sh | sh

set -eu

REPO="CNTRS/git-flow-cli"
BIN_NAME="gfc"
INSTALL_DIR="${GFC_INSTALL_DIR:-$HOME/.local/bin}"
VERSION="${GFC_VERSION:-latest}"

log() {
  printf "\033[1;32m==>\033[0m %s\n" "$1"
}

err() {
  printf "\033[1;31merror:\033[0m %s\n" "$1" >&2
  exit 1
}

need_cmd() {
  if ! command -v "$1" >/dev/null 2>&1; then
    err "Required command '$1' was not found in PATH."
  fi
}

detect_os() {
  os_raw="$(uname -s)"
  case "$os_raw" in
    Linux) echo "linux" ;;
    # macOS and Windows native binaries will be enabled in upcoming releases:
    # Darwin) echo "darwin" ;;
    # MINGW*|MSYS*|CYGWIN*) echo "win32" ;;
    Darwin|MINGW*|MSYS*|CYGWIN*)
      err "Prebuilt binaries are currently only available for Linux. macOS and Windows support is coming soon."
      ;;
    *)
      err "Unsupported operating system: ${os_raw} (currently Linux only; macOS and Windows coming soon)."
      ;;
  esac
}

detect_arch() {
  arch_raw="$(uname -m)"
  case "$arch_raw" in
    x86_64|amd64) echo "x64" ;;
    arm64|aarch64) echo "arm64" ;;
    *)
      err "Unsupported CPU architecture: ${arch_raw}"
      ;;
  esac
}

verify_sha256() {
  file_path="$1"
  expected_name="$2"
  checksums_path="$3"

  expected_hash="$(awk -v target="$expected_name" '$2 == target || $2 == ("*" target) { print $1; exit }' "$checksums_path")"
  if [ -z "$expected_hash" ]; then
    err "Checksum entry for '${expected_name}' not found in checksums.txt."
  fi

  if command -v sha256sum >/dev/null 2>&1; then
    actual_hash="$(sha256sum "$file_path" | awk '{ print $1 }')"
  elif command -v shasum >/dev/null 2>&1; then
    actual_hash="$(shasum -a 256 "$file_path" | awk '{ print $1 }')"
  else
    err "Neither 'sha256sum' nor 'shasum' is available to verify binary integrity."
  fi

  if [ "$actual_hash" != "$expected_hash" ]; then
    err "SHA-256 checksum mismatch for ${expected_name} (expected ${expected_hash}, got ${actual_hash})."
  fi
}

main() {
  need_cmd curl
  need_cmd uname
  need_cmd awk

  os="$(detect_os)"
  arch="$(detect_arch)"
  asset="${BIN_NAME}-${os}-${arch}"

  if [ "$VERSION" = "latest" ]; then
    base_url="https://github.com/${REPO}/releases/latest/download"
  else
    tag="${VERSION#v}"
    base_url="https://github.com/${REPO}/releases/download/v${tag}"
  fi

  tmp_dir="$(mktemp -d)"
  trap 'rm -rf "$tmp_dir"' EXIT INT TERM

  bin_tmp="${tmp_dir}/${asset}"
  sum_tmp="${tmp_dir}/checksums.txt"

  log "Downloading ${asset} (${VERSION}) from ${REPO}..."
  if ! curl -fsSL "${base_url}/${asset}" -o "$bin_tmp"; then
    err "Could not download '${asset}' from ${base_url}. Prebuilt release binaries may not be published yet — check https://github.com/${REPO}/releases."
  fi

  if curl -fsSL "${base_url}/checksums.txt" -o "$sum_tmp" 2>/dev/null; then
    log "Verifying SHA-256 checksum..."
    verify_sha256 "$bin_tmp" "$asset" "$sum_tmp"
  fi

  mkdir -p "$INSTALL_DIR"
  chmod +x "$bin_tmp"
  mv "$bin_tmp" "${INSTALL_DIR}/${BIN_NAME}"

  log "Installed ${BIN_NAME} to ${INSTALL_DIR}/${BIN_NAME}"

  case ":${PATH}:" in
    *":${INSTALL_DIR}:"*) ;;
    *)
      printf "\n\033[1;33mnote:\033[0m Add '%s' to your PATH:\n" "$INSTALL_DIR"
      printf "  export PATH=\"%s:\$PATH\"\n" "$INSTALL_DIR"
      ;;
  esac
}

main "$@"
