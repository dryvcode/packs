import { RpcError, RpcErrorCode } from "../src/index.ts";
import { serveStdio } from "../src/testing.ts";

serveStdio({
  token: "secret",
  handlers: {
    "math.add": (params) => ({ sum: Number(params.a) + Number(params.b) }),
    "math.fail": () => {
      throw new RpcError(RpcErrorCode.Failure, "not found", { failure: "user_not_found" });
    },
  },
});
