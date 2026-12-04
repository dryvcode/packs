/**
 * A small in-process JSON-RPC server that follows the same protocol, for tests of generated
 * clients. It is not a daemon: it answers from the handlers you give it.
 */
import { createServer, type Server } from "node:net";

import { RpcError, RpcErrorCode } from "./errors.ts";
import { LineDecoder, encodeMessage, parseLine } from "./framing.ts";
import { METHOD_CANCEL, METHOD_INITIALIZE, PROTOCOL_VERSION, isRecord, type RpcId, type RpcParams } from "./protocol.ts";

export interface HandlerContext {
  requestId: RpcId;
  /** Aborted when the client sends `rpc.cancel` for this request. */
  signal: AbortSignal;
  /** Sends a notification to the client. */
  notify(method: string, payload: unknown): void;
}

export type MockHandler = (params: RpcParams, context: HandlerContext) => unknown | Promise<unknown>;

export interface MockServerOptions {
  handlers: Record<string, MockHandler>;
  /** When set, `rpc.initialize` must carry this token. */
  token?: string;
  serverInfo?: { name: string; version: string };
  protocolVersion?: string;
}

/** The protocol engine: feed it lines, it calls `write` with lines to send. */
export class MockServer {
  private readonly aborts = new Map<RpcId, AbortController>();
  private readonly decoder = new LineDecoder();

  constructor(
    private readonly options: MockServerOptions,
    private readonly write: (line: string) => void,
  ) {}

  push(chunk: Uint8Array | string): void {
    for (const line of this.decoder.push(chunk)) void this.handleLine(line);
  }

  async handleLine(line: string): Promise<void> {
    const message = parseLine(line);
    if (!message) {
      this.respondError(null, new RpcError(RpcErrorCode.ParseError, "parse error"));
      return;
    }
    const method = message.method;
    if (typeof method !== "string") return;
    const params = isRecord(message.params) ? message.params : {};
    const hasId = "id" in message && message.id !== undefined && message.id !== null;
    const id = message.id as RpcId;
    if (method === METHOD_CANCEL) {
      const target = params.id as RpcId;
      this.aborts.get(target)?.abort();
      return;
    }
    if (!hasId) return;
    if (method === METHOD_INITIALIZE) {
      if (this.options.token !== undefined && params.token !== this.options.token) {
        this.respondError(id, new RpcError(RpcErrorCode.InvalidRequest, "invalid token"));
        return;
      }
      this.respond(id, {
        protocolVersion: this.options.protocolVersion ?? PROTOCOL_VERSION,
        serverInfo: this.options.serverInfo ?? { name: "mock-daemon", version: "0.0.0" },
        capabilities: {},
      });
      return;
    }
    const handler = this.options.handlers[method];
    if (!handler) {
      this.respondError(id, new RpcError(RpcErrorCode.MethodNotFound, `method not found: ${method}`));
      return;
    }
    const controller = new AbortController();
    this.aborts.set(id, controller);
    try {
      const result = await handler(params, {
        requestId: id,
        signal: controller.signal,
        notify: (name, payload) =>
          this.write(encodeMessage({ jsonrpc: "2.0", method: name, params: { requestId: id, payload } })),
      });
      if (!controller.signal.aborted) this.respond(id, result === undefined ? null : result);
    } catch (error) {
      if (!controller.signal.aborted) {
        this.respondError(
          id,
          error instanceof RpcError ? error : new RpcError(RpcErrorCode.InternalError, String(error)),
        );
      }
    } finally {
      this.aborts.delete(id);
    }
  }

  private respond(id: RpcId, result: unknown): void {
    this.write(encodeMessage({ jsonrpc: "2.0", id, result }));
  }

  private respondError(id: RpcId | null, error: RpcError): void {
    this.write(encodeMessage({ jsonrpc: "2.0", id, error: error.toObject() }));
  }
}

/** Serves one client on stdin and stdout. Use it as the entry point of a mock daemon script. */
export function serveStdio(options: MockServerOptions): void {
  const server = new MockServer(options, (line) => process.stdout.write(line));
  process.stdin.on("data", (chunk: Buffer) => server.push(chunk));
  process.stdin.on("end", () => process.exit(0));
}

/** Listens on a Unix socket or Windows named pipe path. Close the returned server when done. */
export function serveSocket(path: string, options: MockServerOptions): Promise<Server> {
  return new Promise((resolve, reject) => {
    const listener = createServer((socket) => {
      const server = new MockServer(options, (line) => socket.write(line));
      socket.on("data", (chunk) => server.push(chunk));
      socket.on("error", () => {});
    });
    listener.once("error", reject);
    listener.listen(path, () => resolve(listener));
  });
}
