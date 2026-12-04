// Cross end-to-end: the generated TypeScript client against the generated Rust server, over stdio
// and over a local socket, plus the shared conformance transcripts against the server process.
import { afterEach, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { RpcError, RpcErrorCode } from "@dryvcode/jsonrpc-runtime";
import { DaemonClient, isUserNotFound } from "./ts-client/src/index.ts";

const SERVER = process.env.DRYV_FIXTURE_DAEMON ?? join(import.meta.dir, "server/target/debug/fixture-daemon");
const TRANSCRIPTS = process.env.DRYV_TRANSCRIPTS ?? "";
const TOKEN = "fixture-token";

const cleanups: (() => void | Promise<void>)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();
});

async function exercise(client: DaemonClient): Promise<void> {
  const user = await client.getUserProfile({ id: "u1" });
  expect(user.displayName).toBe("Ada");
  expect(user.externalCustomerId).toBe("c1");

  const error = await client.getUserProfile({ id: "nope" }).catch((e: unknown) => e);
  expect(error).toBeInstanceOf(RpcError);
  expect(isUserNotFound(error)).toBe(true);
  expect((error as RpcError).code).toBe(RpcErrorCode.Failure);
  expect((error as RpcError).payload).toBe("nope");

  const seen: string[] = [];
  const off = client.onUserCreated((payload) => seen.push(payload.id));
  await client.touchUser({ id: "u9", reason: "e2e" });
  await new Promise((resolve) => setTimeout(resolve, 50));
  off();
  expect(seen).toEqual(["u9"]);

  await expect(client.ping()).resolves.toBeNull();
  await expect(client.rpc.call("agent.run", {})).rejects.toMatchObject({ code: RpcErrorCode.NotAvailable });
}

test("generated TypeScript client against the generated Rust server over stdio", async () => {
  expect(existsSync(SERVER)).toBe(true);
  const client = await DaemonClient.stdio({ command: SERVER, token: TOKEN });
  cleanups.push(() => client.close());
  await exercise(client);
});

test("generated TypeScript client against the generated Rust server over a local socket", async () => {
  const dir = mkdtempSync(join(tmpdir(), "dryv-e2e-"));
  const path = join(dir, "daemon.sock");
  const server = Bun.spawn([SERVER, "--socket", path], { stdout: "ignore", stderr: "inherit" });
  cleanups.push(() => {
    server.kill();
    rmSync(dir, { recursive: true, force: true });
  });
  for (let i = 0; i < 100 && !existsSync(path); i++) await new Promise((resolve) => setTimeout(resolve, 50));
  const client = await DaemonClient.socket(path, { token: TOKEN });
  cleanups.push(() => client.close());
  await exercise(client);
});

test("a wrong token is unauthorized", async () => {
  const client = DaemonClientRaw();
  await expect(client.initialize()).rejects.toMatchObject({ code: RpcErrorCode.Unauthorized });
});

function DaemonClientRaw() {
  const { RpcClient } = require("@dryvcode/jsonrpc-runtime") as typeof import("@dryvcode/jsonrpc-runtime");
  const client = RpcClient.stdio({ command: SERVER, token: "wrong" });
  cleanups.push(() => client.close());
  return client;
}

// The shared transcripts, run against the real server process over stdio.
async function runTranscript(file: string): Promise<void> {
  const transcript = JSON.parse(readFileSync(join(TRANSCRIPTS, file), "utf8")) as { steps: ({ send: unknown } | { recv: unknown })[] };
  const child = Bun.spawn([SERVER], { stdin: "pipe", stdout: "pipe", stderr: "inherit" });
  const reader = child.stdout.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  const nextLine = async (): Promise<string> => {
    while (!buffer.includes("\n")) {
      const { value, done } = await reader.read();
      if (done) throw new Error("server closed early");
      buffer += decoder.decode(value);
    }
    const index = buffer.indexOf("\n");
    const line = buffer.slice(0, index);
    buffer = buffer.slice(index + 1);
    return line;
  };
  try {
    for (const [index, step] of transcript.steps.entries()) {
      if ("send" in step) {
        child.stdin.write(`${typeof step.send === "string" ? step.send : JSON.stringify(step.send)}\n`);
        child.stdin.flush();
      } else {
        const got = JSON.parse(await nextLine()) as { error?: { message?: string } };
        const expected = step.recv as { error?: { message?: string } };
        if (expected.error?.message === "*" && got.error) got.error.message = "*";
        expect(got, `${file} step ${index}`).toEqual(expected);
      }
    }
  } finally {
    child.kill();
  }
}

for (const file of TRANSCRIPTS === "" ? [] : readdirSync(TRANSCRIPTS).filter((name) => name.endsWith(".json"))) {
  test(`shared transcript ${file} against the Rust server process`, () => runTranscript(file));
}
