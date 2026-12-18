import { createRouter } from "@real-router/core";
import { getLifecycleApi, getPluginApi } from "@real-router/core/api";
import { afterAll, afterEach, beforeAll, vi } from "vitest";

import {
  handedPromiseCells,
  linesLogger,
} from "../../../core/tests/helpers/handedPromiseCells";
import { startServerRouter } from "../../src/ssr/functions/startServerRouter";
import { destroyServerPlatforms, serverPlatform } from "./helpers";

import type {
  PolicyEnv,
  PolicyOutcome,
} from "../../../core/tests/helpers/handedPromiseCells";
import type { ServerRouterSetup } from "../../src/ssr/functions/startServerRouter";
import type { PlatformRef } from "@angular/core";
import type { PluginFactory } from "@real-router/core";

/**
 * A bootstrap function that does not await `startServerRouter()` drops the
 * promise it hands out, and the promise keeps `start()`'s policy (class D′
 * #3195), driven through core's harness `handedPromiseCells`: a rejection
 * core expects leaves nothing, one it does not leaves one line of the base
 * router's logger, and neither is left unhandled; an awaiting caller gets
 * the rejection.
 */

const NET_LINE = "error [angular] Unexpected startServerRouter error";

interface Env extends PolicyEnv {
  readonly platformRef: PlatformRef;
  readonly setup: ServerRouterSetup;
  /** The request's client: aborting it closes the request. */
  readonly client: AbortController;
}

/** A render of `url` whose base router logs to the env's lines. */
function createEnv(url: string, plugins: readonly PluginFactory[] = []): Env {
  const lines: string[] = [];
  const client = new AbortController();
  const baseRouter = createRouter(
    [
      { name: "home", path: "/" },
      { name: "admin", path: "/admin" },
    ],
    { logger: linesLogger(lines) },
  );

  return {
    lines,
    client,
    setup: { baseRouter, plugins },
    platformRef: serverPlatform(
      new Request(`http://localhost${url}`, { signal: client.signal }),
    ),
  };
}

/** A guard of `admin` that refuses, or never answers. */
const guardOfAdmin =
  (answer: boolean | undefined): PluginFactory =>
  (router) => {
    getLifecycleApi(router).addActivateGuard(
      "admin",
      () => () => answer ?? new Promise<boolean>(() => {}),
    );

    return {};
  };

const failingInterceptor: PluginFactory = (router) => {
  getPluginApi(router).addInterceptor("start", () => {
    throw new Error("start interceptor failed");
  });

  return {};
};

const OUTCOMES: readonly PolicyOutcome<Env>[] = [
  {
    name: "a canActivate guard refuses",
    arrange: () => createEnv("/admin", [guardOfAdmin(false)]),
    rejection: "CANNOT_ACTIVATE",
  },
  {
    name: "the request closed before the call",
    arrange: () => {
      const env = createEnv("/");

      env.client.abort();

      return env;
    },
    rejection: "CANCELLED",
  },
  {
    name: "the request closes while the router starts",
    arrange: () => createEnv("/admin", [guardOfAdmin(undefined)]),
    after: (env) => {
      env.client.abort();
    },
    rejection: "CANCELLED",
  },
  {
    name: "a start interceptor throws",
    arrange: () => createEnv("/", [failingInterceptor]),
    rejection: "Error: start interceptor failed",
    line: `${NET_LINE} — Error: start interceptor failed`,
  },
  {
    name: "a plugin factory throws",
    arrange: () =>
      createEnv("/", [
        () => {
          throw new Error("plugin factory failed");
        },
      ]),
    rejection: "Error: plugin factory failed",
    line: `${NET_LINE} — Error: plugin factory failed`,
  },
];

/* eslint-disable vitest/require-top-level-describe -- the census reads the battery's call at the top level, so its hooks stand there too */
beforeAll(() => {
  vi.stubGlobal("ngServerMode", true);
});

afterEach(() => {
  destroyServerPlatforms();
});

afterAll(() => {
  vi.unstubAllGlobals();
});
/* eslint-enable vitest/require-top-level-describe */

handedPromiseCells<Env>({
  place: "startServerRouter()",
  call: (env) => startServerRouter({ platformRef: env.platformRef }, env.setup),
  outcomes: OUTCOMES,
});
