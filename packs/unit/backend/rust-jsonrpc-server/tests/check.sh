#!/usr/bin/env bash
# Clippy with -D warnings, cargo test (including the shared transcripts against the generated
# dispatcher), and a cross end-to-end test: the generated TypeScript client against the generated
# Rust server over stdio and a local socket.
set -euo pipefail

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../../../.." && pwd)"
export DRYV_TRANSCRIPTS="$REPO/runtime/transcripts"

# The runtimes are separate packages in this repository; link them where generated code expects them.
mkdir -p runtime node_modules/@fixture node_modules/@dryvcode
ln -sfn "$REPO/runtime/rust" runtime/rust
ln -sfn "$REPO/runtime/typescript" node_modules/@dryvcode/jsonrpc-runtime
ln -sfn "../../ts-client" node_modules/@fixture/rpc-client

# The hand-written daemon implementing the generated service trait.
mkdir -p server/src/bin/fixture-daemon server/tests
cp bin/main.rs server/src/bin/fixture-daemon/main.rs
cp service.rs server/src/bin/fixture-daemon/service.rs
cp transcripts.rs server/tests/transcripts.rs

cargo clippy --manifest-path server/Cargo.toml --all-targets -- -D warnings
cargo test --manifest-path server/Cargo.toml
cargo build --manifest-path server/Cargo.toml --bin fixture-daemon

bun install --silent
bunx tsc -p tsconfig.json
DRYV_FIXTURE_DAEMON="$PWD/server/target/debug/fixture-daemon" bun test e2e.test.ts

if [ -n "${DRYV_PACK_TEST_CLI:-}" ]; then
  # shellcheck disable=SC2086
  ${DRYV_PACK_TEST_CLI} generate --check --yes --api "${DRYV_PACK_TEST_API:-http://127.0.0.1:8750}"
fi
