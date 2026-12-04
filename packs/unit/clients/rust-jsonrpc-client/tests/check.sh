#!/usr/bin/env bash
# Clippy with -D warnings and cargo test: the generated client against a scripted daemon that records
# the wire lines, and against the runtime's fixture daemon over stdio and a local socket.
set -euo pipefail

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../../../.." && pwd)"

mkdir -p runtime
ln -sfn "$REPO/runtime/rust" runtime/rust
mkdir -p client/tests
cp client.rs client/tests/client.rs

# The fixture daemon is a binary of the runtime crate; build it in a private target directory.
cargo build --manifest-path runtime/rust/Cargo.toml --bin dryv-fixture-daemon --target-dir "$PWD/runtime-target"
export DRYV_FIXTURE_DAEMON="$PWD/runtime-target/debug/dryv-fixture-daemon"

cargo clippy --manifest-path client/Cargo.toml --all-targets -- -D warnings
cargo test --manifest-path client/Cargo.toml

if [ -n "${DRYV_PACK_TEST_CLI:-}" ]; then
  # shellcheck disable=SC2086
  ${DRYV_PACK_TEST_CLI} generate --check --yes --api "${DRYV_PACK_TEST_API:-http://127.0.0.1:8750}"
fi
