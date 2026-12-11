#!/usr/bin/env bash
# Build the desktop app with the settings this dependency graph needs.
#
# Usage:
#   ./scripts/build-app.sh                 # debug binary, no installer bundle
#   ./scripts/build-app.sh --no-bundle     # release binary (release is tauri's default)
#   ./scripts/build-app.sh --bundles appimage,deb
#
# Why a wrapper exists:
#   * src-tauri/rust-toolchain.toml pins rustc 1.99.0 (1.100.x ICEs on
#     webkit2gtk 2.0.2 — see docs/debugging-notes.md).
#   * safqah_lib needs a bigger compiler stack than the 8 MiB default.
#   * Cargo must not add `-C strip=debuginfo`: rustc 1.99 ICEs on it when
#     compiling webkit2gtk/gtk in release (and 1.100.x ICEs in dev too).
#     A non-zero dev debug level and an explicit `strip = "none"` for release
#     keep the flag out of the command line.
set -euo pipefail

cd "$(dirname "$0")/.."

export RUST_MIN_STACK="${RUST_MIN_STACK:-67108864}"
export CARGO_PROFILE_DEV_DEBUG="${CARGO_PROFILE_DEV_DEBUG:-1}"
export CARGO_PROFILE_RELEASE_STRIP="${CARGO_PROFILE_RELEASE_STRIP:-none}"

# Default to the build we test with: a runnable binary, no installer.
if [ "$#" -eq 0 ]; then
  set -- --debug --no-bundle
fi

exec npm run tauri build -- "$@"
