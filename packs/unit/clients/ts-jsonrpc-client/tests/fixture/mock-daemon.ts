// A mock daemon for the generated client's tests: stdio entry point and socket server factory.
import { FIXTURE_TOKEN, fixtureOptions, serveSocket, serveStdio } from "@dryvcode/jsonrpc-runtime/testing";

export const TOKEN = FIXTURE_TOKEN;
export const options = fixtureOptions;

export function listen(path: string) {
  return serveSocket(path, fixtureOptions);
}

if (import.meta.main) serveStdio(fixtureOptions);
