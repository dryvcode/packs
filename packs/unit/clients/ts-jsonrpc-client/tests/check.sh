#!/usr/bin/env bash
# Typecheck the generated client strictly, run its transcript and end-to-end tests against a
# mock daemon over stdio and a local socket, and prove regeneration is deterministic.
set -euo pipefail

RUNTIME="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../../../../runtime/typescript" && pwd)"

bun install --silent
bun -e 'const p = JSON.parse(await Bun.file("out/package.json").text()); if (p.name !== "@fixture/rpc-client") throw new Error("package_name was not applied"); if (p.private !== true) throw new Error("package_private was not applied"); if (!p.dependencies["@dryvcode/jsonrpc-runtime"]) throw new Error("runtime dependency is missing")'
bun -e 'const s = await Bun.file("out/src/client.ts").text(); if (!s.includes("class DaemonClient")) throw new Error("client_class was not applied"); if (/from "\.\.?\//.test(s)) throw new Error("parent-relative import")'

# The runtime is a separate package in this repository; link it where generated code imports it.
mkdir -p node_modules/@fixture node_modules/@dryvcode
ln -sfn "../../out" node_modules/@fixture/rpc-client
ln -sfn "$RUNTIME" node_modules/@dryvcode/jsonrpc-runtime

bunx tsc -p tsconfig.json
bun test client.test.ts

# Regeneration with nothing changed must produce no change at all.
if [ -n "${DRYV_PACK_TEST_CLI:-}" ]; then
  # shellcheck disable=SC2086
  ${DRYV_PACK_TEST_CLI} generate --check --yes --api "${DRYV_PACK_TEST_API:-http://127.0.0.1:8750}"
fi
