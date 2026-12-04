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
| 11 | Rust service traits | Methods are written as `fn x(&self, ..) -> impl Future<Output = RpcResult<T>> + Send`, so implementors use plain `async fn` and the dispatcher is generic over the implementing type (`Dispatcher<S>`), not dynamic. | Use `async-trait` and `dyn`. |
| 12 | Rust declared Failures | One `DeclaredFailure` enum for the whole contract (like `axum-backend`), converted with `Into<RpcError>`; service methods return `RpcResult<T>`, so they may also return protocol errors. Failure `message` is the Failure description, else its code. | Per-Operation failure enums. |
| 13 | Rust client ergonomics | `op(params)` plus `op_with(params, CallOptions)`; `Client::spawn` and `connect` perform the handshake. | A builder, or lazy handshake. |
| 14 | Windows named pipes (Rust) | `runtime/rust/src/transport.rs` has `cfg(windows)` code for the client and listener; it was not compiled here (Linux). Unix sockets and stdio are tested. | Build and test on Windows. |
| 15 | Fixture daemon naming | The runtime crate ships a `dryv-fixture-daemon` binary (the fixture contract) used by client tests. | Move it to a test-only crate. |
| 16 | Transcripts and messages | Transcripts compare error `message` only where it is exact in the spec; `"*"` matches any message (declared Failure and invalid-params messages are for people). | None. |
| 17 | Rust model template | The serde model/enum/index templates are shared with `axum-backend` through `shared/assets.json`. Records and composites fall back to `serde_json::Value`, as in the other Rust packs. | A richer model pack. |
