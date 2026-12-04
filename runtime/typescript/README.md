# @dryvcode/jsonrpc-runtime

The small shared runtime for Dryv-generated TypeScript JSON-RPC clients. Packs such as `unit/clients/ts-jsonrpc-client` generate typed methods on top of it. It ships TypeScript source (like the generated packages) and uses only `node:` modules, so it runs on Node 20+ and Bun.

```ts
import { RpcClient } from "@dryvcode/jsonrpc-runtime";

const client = RpcClient.stdio({ command: "dryvd", args: ["--stdio"], token });   // or: await RpcClient.socket("/run/user/1000/dryvd.sock")
await client.initialize();
const result = await client.call("files.get", { id }, { signal, timeoutMs: 5000 });
client.subscribe("files.FileChanged", ({ payload, requestId }) => {});
```

## Protocol as implemented

Until the protocol specification lands in Dryv's docs, this is the behaviour this runtime implements (see `docs/rpc-pack-open-questions.md` for the choices that are the owner's to confirm).

- **Framing.** One JSON object per line, UTF-8, terminated by `\n` (a trailing `\r` is tolerated, empty lines are ignored). A message never contains a raw newline. Default line limit 16 MiB. Same on stdio and sockets. Batches (arrays) are not supported.
- **Messages.** JSON-RPC 2.0. Params are always a named object (or absent).
- **Transports.** `StdioTransport` runs the daemon as a child process (closing stdin asks it to exit; it is killed after 2 s). `SocketTransport` connects to a Unix domain socket path or a Windows named pipe path (`\\.\pipe\name`). A `Transport` is just `send(line)`, `onLine`, `onClose`, `close`.
- **Handshake.** The first call is `rpc.initialize` with `{ protocolVersion: "1", clientInfo, capabilities, token? }`. The result is `{ protocolVersion, serverInfo, capabilities }`; a different `protocolVersion` closes the connection with `RpcErrorCode.ProtocolMismatch`. Contract methods cannot start with `rpc.`, so these names never collide with them.
- **Errors.** `error: { code, message, data? }`. A declared Dryv Failure uses code `1000` and `data: { failure: "<failure code>", payload? }`. Standard JSON-RPC codes are used for protocol errors. `RpcError` carries `code`, `message`, `data`, `failure`, `payload`, and `is(failureCode)`. Local errors use `-32001` (connection closed), `-32002` (timeout), `-32003` (protocol mismatch) and `-32800` (cancelled).
- **Notifications.** Server notifications have `params: { requestId?, payload }`, where `requestId` is the request that caused them. `subscribe(method, handler)` returns an unsubscribe function; `subscribeAll` sees every method.
- **Cancellation.** Aborting a call's `signal` (or its `timeoutMs`) rejects it locally and sends the notification `rpc.cancel` with `{ id }`. A late reply is ignored.
- **Server to client requests.** Not supported: the client answers `-32601`.

## Testing helpers

`@dryvcode/jsonrpc-runtime/testing` has `MockServer` (the protocol engine over handlers), `serveStdio` and `serveSocket`, for testing generated clients without a real daemon.

## Develop

```bash
bun install
bunx tsc -p tsconfig.json
bun test tests
```
