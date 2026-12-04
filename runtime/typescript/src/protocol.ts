/** JSON-RPC 2.0 message shapes and the Dryv protocol constants. Named batches are not supported. */
import type { RpcErrorObject } from "./errors.ts";

export const PROTOCOL_VERSION = "1";

/** Method names the protocol reserves. Contract methods cannot start with `rpc.`. */
export const METHOD_INITIALIZE = "rpc.initialize";
export const METHOD_CANCEL = "rpc.cancel";

export type RpcId = string | number;
export type RpcParams = Record<string, unknown>;

export interface RpcRequest {
  jsonrpc: "2.0";
  id: RpcId;
  method: string;
  params?: RpcParams;
}

export interface RpcNotificationMessage {
  jsonrpc: "2.0";
  method: string;
  params?: RpcParams;
}

export interface RpcSuccess {
  jsonrpc: "2.0";
  id: RpcId | null;
  result: unknown;
}

export interface RpcFailure {
  jsonrpc: "2.0";
  id: RpcId | null;
  error: RpcErrorObject;
}

export type RpcMessage = RpcRequest | RpcNotificationMessage | RpcSuccess | RpcFailure;

export interface PeerInfo {
  name: string;
  version: string;
}

/** What the client sends in `rpc.initialize`. `token` is the local auth token, when the server needs one. */
export interface InitializeParams {
  protocolVersion: string;
  clientInfo: PeerInfo;
  capabilities: Record<string, unknown>;
  token?: string;
}

export interface InitializeResult {
  protocolVersion: string;
  serverInfo: PeerInfo;
  capabilities: Record<string, unknown>;
}

/** Params of every server notification generated from an emitted Event. */
export interface NotificationParams<T = unknown> {
  /** The id of the request that caused the notification, when there was one. */
  requestId?: RpcId;
  payload: T;
}

/** Params of `rpc.cancel`. */
export interface CancelParams {
  id: RpcId;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isResponse(message: Record<string, unknown>): message is Record<string, unknown> & (RpcSuccess | RpcFailure) {
  return !("method" in message) && ("result" in message || "error" in message);
}
