// A mock daemon for the generated client's tests: stdio entry point and socket server factory.
import { RpcError, RpcErrorCode } from "@dryvcode/jsonrpc-runtime";
import { serveSocket, serveStdio, type MockHandler, type MockServerOptions } from "@dryvcode/jsonrpc-runtime/testing";

export const TOKEN = "fixture-token";

const profile = { id: "u1", externalCustomerId: "c1", displayName: "Ada", createdAt: "2026-01-01T00:00:00Z", status: "active" };

export const handlers: Record<string, MockHandler> = {
  "users.get": (params) => {
    if (params.id !== "u1") {
      throw new RpcError(RpcErrorCode.Failure, "user not found", { failure: "user_not_found", payload: params.id });
    }
    return profile;
  },
  "users.touch": (params, context) => {
    context.notify("core.UserCreated", { ...profile, id: params.id });
    return null;
  },
  "system.ping": () => null,
};

export const options: MockServerOptions = { handlers, token: TOKEN };

export function listen(path: string) {
  return serveSocket(path, options);
}

if (import.meta.main) serveStdio(options);
