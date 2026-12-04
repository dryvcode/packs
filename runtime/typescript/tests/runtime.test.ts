import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  LineDecoder,
  RpcClient,
  RpcError,
  RpcErrorCode,
  defineMethod,
  defineNotification,
  encodeMessage,
} from "../src/index.ts";
import { MockServer, serveSocket, type MockHandler } from "../src/testing.ts";

const handlers: Record<string, MockHandler> = {
  "math.add": (params) => ({ sum: Number(params.a) + Number(params.b) }),
  "math.fail": () => {
    throw new RpcError(RpcErrorCode.Failure, "not found", { failure: "user_not_found", payload: "u1" });
  },
  "math.slow": (_params, context) =>
    new Promise((resolve) => {
      context.signal.addEventListener("abort", () => resolve(null));
      setTimeout(() => resolve({ done: true }), 5000).unref();
    }),
  "math.touch": (_params, context) => {
    context.notify("math.touched", { id: "u1" });
    return null;
  },
};

describe("framing", () => {
  test("a message is one line", () => {
    expect(encodeMessage({ a: "x\ny" })).toBe('{"a":"x\\ny"}\n');
  });
  test("lines split across chunks and CRLF are reassembled", () => {
    const decoder = new LineDecoder();
    expect(decoder.push('{"a":1}\r\n{"b"')).toEqual(['{"a":1}']);
    expect(decoder.push(":2}\n\n")).toEqual(['{"b":2}']);
  });
  test("multi-byte characters split across chunks survive", () => {
    const decoder = new LineDecoder();
    const bytes = new TextEncoder().encode('{"t":"é"}\n');
    expect(decoder.push(bytes.slice(0, 7))).toEqual([]);
    expect(decoder.push(bytes.slice(7))).toEqual(['{"t":"é"}']);
  });
  test("an oversized line fails", () => {
    expect(() => new LineDecoder(8).push("x".repeat(20))).toThrow();
  });
});

describe("transcript against the mock server", () => {
  async function transcript(sends: string[]): Promise<string[]> {
    const out: string[] = [];
    const server = new MockServer({ handlers, token: "t" }, (line) => out.push(line.trimEnd()));
    for (const line of sends) await server.handleLine(line);
    return out;
  }

  test("initialize, call, error, unknown method", async () => {
    const out = await transcript([
      '{"jsonrpc":"2.0","id":1,"method":"rpc.initialize","params":{"protocolVersion":"1","clientInfo":{"name":"t","version":"1"},"capabilities":{},"token":"t"}}',
      '{"jsonrpc":"2.0","id":2,"method":"math.add","params":{"a":1,"b":2}}',
      '{"jsonrpc":"2.0","id":3,"method":"math.fail","params":{}}',
      '{"jsonrpc":"2.0","id":4,"method":"nope"}',
      "not json",
    ]);
    expect(out).toEqual([
      '{"jsonrpc":"2.0","id":1,"result":{"protocolVersion":"1","serverInfo":{"name":"mock-daemon","version":"0.0.0"},"capabilities":{}}}',
      '{"jsonrpc":"2.0","id":2,"result":{"sum":3}}',
      '{"jsonrpc":"2.0","id":3,"error":{"code":1000,"message":"not found","data":{"failure":"user_not_found","payload":"u1"}}}',
      '{"jsonrpc":"2.0","id":4,"error":{"code":-32601,"message":"method not found: nope"}}',
      '{"jsonrpc":"2.0","id":null,"error":{"code":-32700,"message":"parse error"}}',
    ]);
  });

  test("a wrong token is rejected", async () => {
    const out = await transcript([
      '{"jsonrpc":"2.0","id":1,"method":"rpc.initialize","params":{"protocolVersion":"1","token":"bad"}}',
    ]);
    expect(out[0]).toContain('"code":-32600');
  });
});

describe("client over a local socket", () => {
  const cleanups: (() => void)[] = [];
  afterEach(() => {
    for (const cleanup of cleanups.splice(0)) cleanup();
  });

  async function connect(token?: string): Promise<RpcClient> {
    const dir = mkdtempSync(join(tmpdir(), "dryv-rpc-"));
    const path = join(dir, "d.sock");
    const server = await serveSocket(path, { handlers, token: "secret" });
    const client = await RpcClient.socket(path, { token });
    cleanups.push(() => {
      void client.close();
      server.close();
      rmSync(dir, { recursive: true, force: true });
    });
    return client;
  }

  test("handshake and typed call", async () => {
    const client = await connect("secret");
    const info = await client.initialize();
    expect(info.serverInfo.name).toBe("mock-daemon");
    const add = defineMethod<{ a: number; b: number }, { sum: number }>("math.add");
    expect(await client.call(add, { a: 2, b: 3 })).toEqual({ sum: 5 });
  });

  test("a bad token rejects the handshake", async () => {
    const client = await connect("wrong");
    await expect(client.initialize()).rejects.toMatchObject({ code: RpcErrorCode.InvalidRequest });
  });

  test("failures become RpcError with failure code and payload", async () => {
    const client = await connect("secret");
    await client.initialize();
    const error = await client.call("math.fail", {}).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(RpcError);
    expect((error as RpcError).is("user_not_found")).toBe(true);
    expect((error as RpcError).payload).toBe("u1");
  });

  test("concurrent calls correlate by id", async () => {
    const client = await connect("secret");
    await client.initialize();
    const results = await Promise.all([1, 2, 3, 4].map((n) => client.call<unknown, { sum: number }>("math.add", { a: n, b: n })));
    expect(results.map((r) => r.sum)).toEqual([2, 4, 6, 8]);
  });

  test("notifications reach subscribers, and unsubscribe stops them", async () => {
    const client = await connect("secret");
    await client.initialize();
    const touched = defineNotification<{ id: string }>("math.touched");
    const seen: string[] = [];
    const off = client.subscribe(touched, (event) => seen.push(`${event.payload.id}@${event.requestId}`));
    await client.call("math.touch", {});
    await new Promise((r) => setTimeout(r, 20));
    off();
    await client.call("math.touch", {});
    await new Promise((r) => setTimeout(r, 20));
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatch(/^u1@\d+$/);
  });

  test("aborting a call cancels it on both sides", async () => {
    const client = await connect("secret");
    await client.initialize();
    const controller = new AbortController();
    const pending = client.call("math.slow", {}, { signal: controller.signal });
    setTimeout(() => controller.abort(), 10);
    await expect(pending).rejects.toMatchObject({ code: RpcErrorCode.Cancelled });
  });

  test("a timeout rejects", async () => {
    const client = await connect("secret");
    await client.initialize();
    await expect(client.call("math.slow", {}, { timeoutMs: 20 })).rejects.toMatchObject({ code: RpcErrorCode.Timeout });
  });

  test("closing rejects pending calls and later calls", async () => {
    const client = await connect("secret");
    await client.initialize();
    const pending = client.call("math.slow", {});
    await client.close();
    await expect(pending).rejects.toMatchObject({ code: RpcErrorCode.ConnectionClosed });
    await expect(client.call("math.add", {})).rejects.toBeInstanceOf(RpcError);
  });
});

describe("client over stdio", () => {
  test("spawns a daemon, talks to it and shuts it down", async () => {
    const client = RpcClient.stdio({
      command: process.execPath,
      args: [join(import.meta.dir, "mock-daemon.ts")],
      token: "secret",
    });
    const info = await client.initialize();
    expect(info.protocolVersion).toBe("1");
    expect(await client.call("math.add", { a: 1, b: 1 })).toEqual({ sum: 2 });
    const closed = new Promise<void>((resolve) => client.onClose(() => resolve()));
    await client.close();
    await closed;
  });

  test("a missing executable rejects calls", async () => {
    const client = RpcClient.stdio({ command: "/nonexistent/dryv-daemon" });
    await expect(client.initialize()).rejects.toMatchObject({ code: RpcErrorCode.ConnectionClosed });
  });
});
