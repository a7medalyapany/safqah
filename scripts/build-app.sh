#!/usr/bin/env bash
# Build the desktop app with the settings this dependency graph needs.
#
# Usage:
#   ./scripts/build-app.sh                 # debug binary, no installer bundle
#   ./scripts/build-app.sh --release       # release binary (still no bundle)
#   ./scripts/build-app.sh --release --bundles appimage,deb
#
# Why a wrapper exists:
#   * src-tauri/rust-toolchain.toml pins rustc 1.99.0 (1.100.x ICEs on
#     webkit2gtk 2.0.2 — see docs/debugging-notes.md).
#   * safqah_lib needs a bigger compiler stack than the 8 MiB default.
#   * a dev build must not let Cargo add `-C strip=debuginfo`, which trips a
#     separate 1.100.x ICE. Setting a non-zero debug level keeps it out.
set -euo pipefail

cd "$(dirname "$0")/.."

export RUST_MIN_STACK="${RUST_MIN_STACK:-67108864}"
export CARGO_PROFILE_DEV_DEBUG="${CARGO_PROFILE_DEV_DEBUG:-1}"

# Default to the build we test with: a runnable binary, no installer.
if [ "$#" -eq 0 ]; then
  set -- --debug --no-bundle
fi

exec npm run tauri build -- "$@"
