import { RpcError, RpcErrorCode, type RpcErrorObject } from "./errors.ts";
import { encodeMessage, parseLine } from "./framing.ts";
import {
  METHOD_CANCEL,
  METHOD_INITIALIZE,
  PROTOCOL_VERSION,
  isRecord,
  isResponse,
  type CancelParams,
  type InitializeParams,
  type InitializeResult,
  type NotificationParams,
  type PeerInfo,
  type RpcId,
  type RpcParams,
} from "./protocol.ts";
import { SocketTransport } from "./socket.ts";
import { StdioTransport, type StdioOptions } from "./stdio.ts";
import type { Transport } from "./transport.ts";

/** A typed method token. Generated code exports one per Operation. */
export interface RpcMethod<Params, Result> {
  readonly method: string;
  /** Type-only brand; never set at runtime. */
  readonly types?: { params: Params; result: Result };
}

/** A typed notification token. Generated code exports one per Event. */
export interface RpcNotification<Payload> {
  readonly method: string;
  readonly types?: { payload: Payload };
}

export function defineMethod<Params, Result>(method: string): RpcMethod<Params, Result> {
  return { method };
}

export function defineNotification<Payload>(method: string): RpcNotification<Payload> {
  return { method };
}

export interface CallOptions {
  /** Aborting sends `rpc.cancel` and rejects the call with `RpcErrorCode.Cancelled`. */
  signal?: AbortSignal;
  /** Rejects with `RpcErrorCode.Timeout` and sends `rpc.cancel` after this many milliseconds. */
  timeoutMs?: number;
}

export interface ClientOptions {
  clientInfo?: PeerInfo;
  /** The local auth token the daemon expects in the handshake. */
  token?: string;
  capabilities?: Record<string, unknown>;
}

/** What a notification handler receives. */
export interface NotificationEvent<Payload> {
  payload: Payload;
  requestId?: RpcId;
}

interface Pending {
  resolve: (value: unknown) => void;
  reject: (error: RpcError) => void;
  cleanup: () => void;
}

type Handler = (params: NotificationParams) => void;

/** JSON-RPC client over any line transport. Create with `RpcClient.stdio` or `RpcClient.socket`, then `initialize()`. */
export class RpcClient {
  private nextId = 1;
  private readonly pending = new Map<RpcId, Pending>();
  private readonly handlers = new Map<string, Set<Handler>>();
  private readonly anyHandlers = new Set<(method: string, params: NotificationParams) => void>();
  private closedError: RpcError | undefined;
  private readonly closeListeners = new Set<(error?: Error) => void>();
  private serverResult: InitializeResult | undefined;

  constructor(
    private readonly transport: Transport,
    private readonly options: ClientOptions = {},
  ) {
    transport.onLine((line) => this.receive(line));
    transport.onClose((error) => this.handleClose(error));
  }

  static stdio(options: StdioOptions & ClientOptions): RpcClient {
    const { clientInfo, token, capabilities, ...stdio } = options;
    return new RpcClient(new StdioTransport(stdio), {
      ...(clientInfo === undefined ? {} : { clientInfo }),
      ...(token === undefined ? {} : { token }),
      ...(capabilities === undefined ? {} : { capabilities }),
    });
  }

  static async socket(path: string, options: ClientOptions = {}): Promise<RpcClient> {
    return new RpcClient(await SocketTransport.connect(path), options);
  }

  /** The handshake result, after `initialize()`. */
  get server(): InitializeResult | undefined {
    return this.serverResult;
  }

  /** Performs the `rpc.initialize` handshake. Call once, before any other call. */
  async initialize(): Promise<InitializeResult> {
    const params: InitializeParams = {
      protocolVersion: PROTOCOL_VERSION,
      clientInfo: this.options.clientInfo ?? { name: "dryv-jsonrpc-client", version: "0.1.0" },
      capabilities: this.options.capabilities ?? {},
      ...(this.options.token === undefined ? {} : { token: this.options.token }),
    };
    const result = (await this.request(METHOD_INITIALIZE, params as unknown as RpcParams)) as InitializeResult;
    if (!isRecord(result) || result.protocolVersion !== PROTOCOL_VERSION) {
      await this.close();
      throw new RpcError(
        RpcErrorCode.ProtocolMismatch,
        `server speaks protocol ${String(isRecord(result) ? result.protocolVersion : undefined)}, client speaks ${PROTOCOL_VERSION}`,
      );
    }
    this.serverResult = result;
    return result;
  }

  /** Calls a method. Params are always a named object. */
  call<Params, Result>(
    method: RpcMethod<Params, Result> | string,
    params?: Params,
    options: CallOptions = {},
  ): Promise<Result> {
    const name = typeof method === "string" ? method : method.method;
    return this.request(name, params as unknown as RpcParams | undefined, options) as Promise<Result>;
  }

  /** Sends a notification (no response). */
  notify(method: string, params?: RpcParams): void {
    this.send({ jsonrpc: "2.0", method, ...(params === undefined ? {} : { params }) });
  }

  /** Subscribes to one server notification. Returns an unsubscribe function. */
  subscribe<Payload>(
    notification: RpcNotification<Payload> | string,
    handler: (event: NotificationEvent<Payload>) => void,
  ): () => void {
    const name = typeof notification === "string" ? notification : notification.method;
    const wrapped: Handler = (params) =>
      handler({
        payload: params.payload as Payload,
        ...(params.requestId === undefined ? {} : { requestId: params.requestId }),
      });
    let set = this.handlers.get(name);
    if (!set) this.handlers.set(name, (set = new Set()));
    set.add(wrapped);
    return () => {
      set.delete(wrapped);
    };
  }

  /** Subscribes to every notification, including ones this client has no token for. */
  subscribeAll(handler: (method: string, params: NotificationParams) => void): () => void {
    this.anyHandlers.add(handler);
    return () => {
      this.anyHandlers.delete(handler);
    };
  }

  /** Called once when the connection closes. */
  onClose(listener: (error?: Error) => void): () => void {
    this.closeListeners.add(listener);
    return () => {
      this.closeListeners.delete(listener);
    };
  }

  async close(): Promise<void> {
    await this.transport.close();
  }

  private request(method: string, params: RpcParams | undefined, options: CallOptions = {}): Promise<unknown> {
    if (this.closedError) return Promise.reject(this.closedError);
    const { signal, timeoutMs } = options;
    if (signal?.aborted) {
      return Promise.reject(new RpcError(RpcErrorCode.Cancelled, `${method} was cancelled`));
    }
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const abort = (): void => this.cancel(id, new RpcError(RpcErrorCode.Cancelled, `${method} was cancelled`));
      const cleanup = (): void => {
        if (timer !== undefined) clearTimeout(timer);
        signal?.removeEventListener("abort", abort);
      };
      this.pending.set(id, { resolve, reject, cleanup });
      signal?.addEventListener("abort", abort, { once: true });
      if (timeoutMs !== undefined) {
        timer = setTimeout(
          () => this.cancel(id, new RpcError(RpcErrorCode.Timeout, `${method} timed out after ${timeoutMs} ms`)),
          timeoutMs,
        );
      }
      try {
        this.send({ jsonrpc: "2.0", id, method, ...(params === undefined ? {} : { params }) });
      } catch (error) {
        this.pending.delete(id);
        cleanup();
        reject(new RpcError(RpcErrorCode.ConnectionClosed, error instanceof Error ? error.message : String(error)));
      }
    });
  }

  private cancel(id: RpcId, reason: RpcError): void {
    const entry = this.pending.get(id);
    if (!entry) return;
    this.pending.delete(id);
    entry.cleanup();
    entry.reject(reason);
    try {
      const params: CancelParams = { id };
      this.notify(METHOD_CANCEL, params as unknown as RpcParams);
    } catch {
      // The connection is already gone; nothing to cancel on the other side.
    }
  }

  private send(message: unknown): void {
    this.transport.send(encodeMessage(message));
  }

  private receive(line: string): void {
    const message = parseLine(line);
    if (!message) return;
    if (isResponse(message)) {
      const id = message.id;
      if (id === null || id === undefined) return;
      const entry = this.pending.get(id);
      if (!entry) return; // late reply to a cancelled or timed-out call
      this.pending.delete(id);
      entry.cleanup();
      if ("error" in message && isRecord(message.error)) {
        entry.reject(RpcError.fromObject(message.error as unknown as RpcErrorObject));
      } else {
        entry.resolve((message as { result: unknown }).result);
      }
      return;
    }
    const method = message.method;
    if (typeof method !== "string") return;
    if ("id" in message && message.id !== undefined) {
      // The server asked us something. Clients expose no methods.
      this.send({
        jsonrpc: "2.0",
        id: message.id,
        error: { code: RpcErrorCode.MethodNotFound, message: `client has no method ${method}` },
      });
      return;
    }
    const params = (isRecord(message.params) ? message.params : { payload: undefined }) as unknown as NotificationParams;
    for (const handler of this.handlers.get(method) ?? []) handler(params);
    for (const handler of this.anyHandlers) handler(method, params);
  }

  private handleClose(error?: Error): void {
    this.closedError = new RpcError(
      RpcErrorCode.ConnectionClosed,
      error ? `connection closed: ${error.message}` : "connection closed",
    );
    for (const [id, entry] of [...this.pending]) {
      this.pending.delete(id);
      entry.cleanup();
      entry.reject(this.closedError);
    }
    for (const listener of this.closeListeners) listener(error);
  }
}
