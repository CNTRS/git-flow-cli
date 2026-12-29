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
    Darwin) echo "darwin" ;;
    MINGW*|MSYS*|CYGWIN*)
      err "Native Windows installer is not supported via shell script. Download gfc-win32-x64.zip from https://github.com/${REPO}/releases (if you use WSL, run this script inside your WSL Linux shell)."
      ;;
    *)
      err "Unsupported operating system: ${os_raw}"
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

detect_libc() {
  if [ -n "${GFC_LIBC:-}" ]; then
    case "$GFC_LIBC" in
      gnu|glibc) echo ""; return ;;
      musl) echo "-musl"; return ;;
      *)
        err "Invalid GFC_LIBC value '${GFC_LIBC}'. Expected 'gnu' or 'musl'."
        ;;
    esac
  fi

  for musl_loader in /lib/ld-musl-*.so.1; do
    if [ -e "$musl_loader" ]; then
      echo "-musl"
      return
    fi
  done

  if command -v ldd >/dev/null 2>&1; then
    if ldd --version 2>&1 | grep -qi musl; then
      echo "-musl"
      return
    fi
  fi

  echo ""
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
  need_cmd tar

  os="$(detect_os)"
  arch="$(detect_arch)"
  libc_suffix=""
  if [ "$os" = "linux" ]; then
    libc_suffix="$(detect_libc)"
  fi

  asset="${BIN_NAME}-${os}-${arch}${libc_suffix}"
  archive="${asset}.tar.gz"

  if [ -n "${GFC_RELEASE_BASE_URL:-}" ]; then
    base_url="${GFC_RELEASE_BASE_URL%/}"
  elif [ "$VERSION" = "latest" ]; then
    base_url="https://github.com/${REPO}/releases/latest/download"
  else
    tag="${VERSION#v}"
    base_url="https://github.com/${REPO}/releases/download/v${tag}"
  fi

  tmp_dir="$(mktemp -d)"
  target_tmp=""
  cleanup() {
    rm -rf "$tmp_dir"
    if [ -n "$target_tmp" ] && [ -e "$target_tmp" ]; then
      rm -f "$target_tmp"
    fi
  }
  trap cleanup EXIT INT TERM

  archive_tmp="${tmp_dir}/${archive}"
  sum_tmp="${tmp_dir}/checksums.txt"
  extract_dir="${tmp_dir}/extract"

  log "Downloading ${archive} (${VERSION}) from ${base_url}..."
  if ! curl -fsSL "${base_url}/${archive}" -o "$archive_tmp"; then
    err "Could not download '${archive}' from ${base_url}. Check https://github.com/${REPO}/releases."
  fi

  log "Downloading checksums.txt..."
  if ! curl -fsSL "${base_url}/checksums.txt" -o "$sum_tmp"; then
    err "Could not download 'checksums.txt' from ${base_url}. Refusing to install without SHA-256 verification."
  fi

  log "Verifying SHA-256 checksum..."
  verify_sha256 "$archive_tmp" "$archive" "$sum_tmp"

  mkdir -p "$extract_dir"
  tar -xzf "$archive_tmp" -C "$extract_dir"

  extracted_bin="${extract_dir}/${BIN_NAME}"
  if [ ! -f "$extracted_bin" ]; then
    err "Archive '${archive}' did not contain expected binary '${BIN_NAME}'."
  fi

  mkdir -p "$INSTALL_DIR"
  target_tmp="${INSTALL_DIR}/.${BIN_NAME}.tmp.$$"
  cp "$extracted_bin" "$target_tmp"
  chmod 755 "$target_tmp"

  if [ "$os" = "darwin" ] && command -v xattr >/dev/null 2>&1; then
    xattr -d com.apple.quarantine "$target_tmp" 2>/dev/null || true
  fi

  mv -f "$target_tmp" "${INSTALL_DIR}/${BIN_NAME}"
  target_tmp=""

  installed_version="$("${INSTALL_DIR}/${BIN_NAME}" --version)"
  log "Installed ${BIN_NAME} ${installed_version} to ${INSTALL_DIR}/${BIN_NAME}"

  case ":${PATH}:" in
    *":${INSTALL_DIR}:"*) ;;
    *)
      printf "\n\033[1;33mnote:\033[0m Add '%s' to your PATH:\n" "$INSTALL_DIR"
      printf "  export PATH=\"%s:\$PATH\"\n" "$INSTALL_DIR"
      ;;
  esac
}

main "$@"
