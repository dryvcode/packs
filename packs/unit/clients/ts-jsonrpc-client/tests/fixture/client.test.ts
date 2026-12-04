import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Server } from "node:net";

import { RpcClient, RpcError, RpcErrorCode, type Transport } from "@dryvcode/jsonrpc-runtime";
import { MockServer } from "@dryvcode/jsonrpc-runtime/testing";

import { DaemonClient, getUserProfileMethod, isUserNotFound, userCreated, userNotFoundPayload, type UserProfile } from "./out/src/index.ts";
import { getUserProfile } from "@fixture/rpc-client/operations/core/get-user-profile";
import { userNotFoundCode } from "@fixture/rpc-client/failures/user-not-found";
import { TOKEN, listen, options } from "./mock-daemon.ts";

const cleanups: (() => void | Promise<void>)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();
});

async function viaSocket(): Promise<DaemonClient> {
  const dir = mkdtempSync(join(tmpdir(), "dryv-rpc-fixture-"));
  const server: Server = await listen(join(dir, "daemon.sock"));
  const client = await DaemonClient.socket(join(dir, "daemon.sock"), { token: TOKEN });
  cleanups.push(async () => {
    await client.close();
    server.close();
    rmSync(dir, { recursive: true, force: true });
  });
  return client;
}

// A transport that records every line the client sends and feeds them to an in-process server.
function recording(): { transport: Transport; sent: string[] } {
  const sent: string[] = [];
  let onLine: (line: string) => void = () => {};
  const server = new MockServer(options, (line) => onLine(line.trimEnd()));
  const transport: Transport = {
    send(line) {
      sent.push(line.trimEnd());
      void server.handleLine(line.trimEnd());
    },
    onLine(handler) {
      onLine = handler;
    },
    onClose() {},
    close() {},
  };
  return { transport, sent };
}

test("transcript: the wire carries the contract's method names and named params", async () => {
  const { transport, sent } = recording();
  const rpc = new RpcClient(transport, { token: TOKEN, clientInfo: { name: "fixture", version: "1" } });
  await rpc.initialize();
  const client = new DaemonClient(rpc);
  await client.getUserProfile({ id: "u1" });
  await client.touchUser({ id: "u1", reason: "test" });
  await client.ping();
  expect(sent).toEqual([
    `{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocol_version":"1","client":{"name":"fixture","version":"1"},"token":"${TOKEN}"}}`,
    '{"jsonrpc":"2.0","method":"initialized"}',
    '{"jsonrpc":"2.0","id":2,"method":"users.get","params":{"id":"u1"}}',
    '{"jsonrpc":"2.0","id":3,"method":"users.touch","params":{"id":"u1","reason":"test"}}',
    '{"jsonrpc":"2.0","id":4,"method":"system.ping"}',
  ]);
  expect(getUserProfileMethod.method).toBe("users.get");
  expect(userCreated.name).toBe("UserCreated");
});

test("a typed call returns the typed result over a local socket", async () => {
  const client = await viaSocket();
  const user: UserProfile = await client.getUserProfile({ id: "u1" });
  expect(user.displayName).toBe("Ada");
  expect(await getUserProfile(client.rpc, { id: "u1" })).toEqual(user);
});

test("a declared failure is a typed RpcError", async () => {
  const client = await viaSocket();
  const error = await client.getUserProfile({ id: "nope" }).catch((e: unknown) => e);
  expect(error).toBeInstanceOf(RpcError);
  expect(isUserNotFound(error)).toBe(true);
  expect((error as RpcError).failure).toBe(userNotFoundCode);
  expect((error as RpcError).code).toBe(RpcErrorCode.Failure);
  expect((error as RpcError).payload).toBe("nope");
  expect(userNotFoundPayload(error)).toBe("nope");
  expect(userNotFoundPayload(new Error("x"))).toBeUndefined();
  expect(isUserNotFound(new Error("other"))).toBe(false);
});

test("an emitted Event reaches typed subscribers as an event notification", async () => {
  const client = await viaSocket();
  const seen: string[] = [];
  const off = client.onUserCreated((payload) => seen.push(`${payload.id}:${payload.displayName}`));
  await client.touchUser({ id: "u9", reason: "r" });
  await new Promise((resolve) => setTimeout(resolve, 20));
  off();
  await client.touchUser({ id: "u10", reason: "r" });
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(seen).toEqual(["u9:Ada"]);
});

test("a no-params, no-result operation resolves", async () => {
  const client = await viaSocket();
  await expect(client.ping()).resolves.toBeNull();
});

test("calls can be cancelled and unknown methods fail", async () => {
  const client = await viaSocket();
  const controller = new AbortController();
  controller.abort();
  await expect(client.ping({ signal: controller.signal })).rejects.toMatchObject({ code: RpcErrorCode.Cancelled });
  await expect(client.rpc.call("nope.nope", {})).rejects.toMatchObject({ code: RpcErrorCode.MethodNotFound });
});

test("the generated client works over a stdio child process", async () => {
  const client = await DaemonClient.stdio({
    command: process.execPath,
    args: [join(import.meta.dir, "mock-daemon.ts")],
    token: TOKEN,
  });
  cleanups.push(() => client.close());
  expect((await client.getUserProfile({ id: "u1" })).id).toBe("u1");
});
