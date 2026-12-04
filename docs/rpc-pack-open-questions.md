# JSON-RPC packs: choices made while the owner was away

Each question was answered with the most conservative option (the easiest to loosen later). The protocol itself is specified in dryv `docs/reference/rpc-protocol.md`; the runtimes follow it and are not listed here.

| #  | Question | Choice made | If you disagree |
| -- | -------- | ----------- | --------------- |
| 1  | Where runtimes live | `runtime/typescript` and `runtime/rust` at the repository root (never under `packs/`, so never taken for a pack). Python would sit beside them. Shared conformance transcripts: `runtime/transcripts`. | Move the folders; update `check.sh` files and generated dependencies. |
| 2  | Runtime distribution | Not published. Packs write a version-range dependency and run no install action. Fixtures link or path-depend on the runtimes in this repository. | Publish to npm / crates.io and add the install action back. |
| 3  | Failure payload typing | Typed from the Failure payload: primitive, or a reference to an Enum, Record, Composite or Schema. A reference to a plain primitive property resolves to no symbol and falls back to `unknown` (TypeScript) or `serde_json::Value` (Rust). | A type macro that resolves property primitives. |
| 4  | Event payload typing | From `operation.emissions[].payload`. Events are generated once per Event emitted by an `rpc` Operation (not for every Event in the contract). | None. |
| 5  | Method params keys | Operation input field names as written (not case-converted), so the types and the wire agree. | Add a mapping layer. |
| 6  | Input field `optional` | The IR currently rejects `optional` on Operation input fields, so every named input field is required in generated types. | Revisit when the IR allows it. |
| 7  | Client constructors | The generated client class has `stdio()` and `socket()` constructors that perform the handshake. | Make them lazy. |
| 8  | Shared fixture | Three `rpc` Operations (`users.get`, `users.touch`, `system.ping`) in `shared/fixtures/dryv.ir.yaml`; other packs select by `facet: http` and are unaffected. | A separate fixture file. |
| 9  | Test harness | `scripts/test-pack.ts` exports `DRYV_PACK_TEST_CLI` and `DRYV_PACK_TEST_API` to `check.sh`, so a check can re-run `generate --check`. | None. |
| 10 | Trust | `test-pack.ts` runs `<cli> trust --yes` on a throwaway copy of the fixture, with the starter CLI and an isolated `DRYV_HOME`/`DRYV_STATE_HOME`; the real trust store is not touched. | None. |
