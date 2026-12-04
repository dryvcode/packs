# JSON-RPC packs: choices made while the owner was away

Each question was answered with the most conservative option (the easiest to loosen later). The planning chat or the owner may overturn any of them. The protocol specification (`docs/reference/rpc-protocol.md` in Dryv) had not landed when this was built; the runtime README (`runtime/typescript/README.md`) describes what is implemented.

| #  | Question | Choice made | If you disagree |
| -- | -------- | ----------- | --------------- |
| 1  | Where the runtime lives | `runtime/typescript` at the repository root, package `@dryvcode/jsonrpc-runtime` (not under `packs/`, so it is never taken for a pack). Rust and Python runtimes would sit beside it. | Move the folder; update `check.sh` and the generated `package.json` dependency. |
| 2  | Runtime distribution | Not published. The pack writes a version range dependency and runs no install action. The fixture links the runtime from this repository. | Publish to npm and add the install action back. |
| 3  | Protocol method names | `rpc.initialize` and `rpc.cancel`. The facet forbids contract methods starting with `rpc.`, which keeps these collision free. The plan only said "initialize" and "a cancel notification". | Rename the two constants in `protocol.ts`. |
| 4  | Failure to error mapping | Every declared Failure is code `1000` with `data: { failure: <Failure.code>, payload? }`. The plan asked for "stable codes outside the reserved range" but Failures only have string codes. | Derive a numeric code per Failure, or allocate a range. |
| 5  | Event notification method | `<event group>.<event name as written>`, mirroring the default Operation rule. Events have no `rpc` facet. | Add a facet or rule for event method names. |
| 6  | Notification params | `{ requestId?, payload }`, because JSON-RPC params must be an object and an Event payload may be a primitive. | Flatten object payloads into params. |
| 7  | Event payload typing | Typed from the Event itself (`event.payload`), as the Operation emission projection is not available yet (dryv had no projection commit when this was built). The client exposes a subscription for every Event emitted by an `rpc` Operation. Events are generated for all Events in the contract, not only emitted ones. | When `Operation.emissions` is projected, use it for per-Operation payloads. |
| 8  | Failure payload typing | `unknown`. The failure payload is a `TypeContext`; mapping it needs a decision on how references to properties are typed. | Add a type macro for `failure.payload`. |
| 9  | Handshake token | Sent as `token` in `rpc.initialize`; no auth beyond that. | Per the contracts design. |
| 10 | Method wire params | Keys are the Operation input field names as written (not camel-cased), so the type and the wire agree. | Add a mapping layer. |
| 11 | Input field `optional` | The IR currently rejects `optional` on Operation input fields, so every named input field is required in the generated type. | Revisit when the IR allows optional input fields. |
| 12 | Cancellation and timeouts | Abort signal and `timeoutMs` per call; both send `rpc.cancel`. | None expected. |
| 13 | Batching and server requests | Not supported. | Add if the daemon needs them. |
| 14 | Shared fixture | Three `rpc` Operations (`users.get`, `users.touch`, `system.ping`) were added to `shared/fixtures/dryv.ir.yaml`, because pack-local IR files are forbidden. Other packs select by `facet: http`, so they are unaffected (checked with `ts-api-client`). | Move them to a separate fixture file. |
| 15 | Test harness | `scripts/test-pack.ts` exports `DRYV_PACK_TEST_CLI` and `DRYV_PACK_TEST_API` to `check.sh`, so a check can re-run `generate --check`. | None. |
| 16 | Trust | `test-pack.ts` runs `<cli> trust --yes` on a throwaway copy of the fixture, as for every pack. This was done with the starter CLI and an isolated `DRYV_HOME`; the real trust store was not touched. | None. |
