import { createRouter } from "@real-router/core";
import { getLifecycleApi, getPluginApi } from "@real-router/core/api";
import { describe, expect, it, vi } from "vitest";

import { hydrateRouter } from "@real-router/ssr-utils";

import {
  describeValue,
  handedPromiseCells,
  leftBehind,
  linesLogger,
} from "../../../core/tests/helpers/handedPromiseCells";

import type {
  Left,
  PolicyEnv,
  PolicyOutcome,
} from "../../../core/tests/helpers/handedPromiseCells";
import type { Route, Router, State } from "@real-router/core";
import type { Options } from "@real-router/core/types";
import type { HydrateRouterOptions } from "@real-router/ssr-utils";

/**
 * An application drops the promise `hydrateRouter()` hands it — the client
 * entry calls it without `await` — and the promise keeps `start()`'s policy
 * (#3198, class D′ #3195), driven through core's harness `handedPromiseCells`:
 *
 * - an outcome of the start it runs leaves behind what an unawaited
 *   `router.start()` leaves: nothing for an expected refusal or cancel, its
 *   own line in place of `start()`'s for an unexpected error, and no
 *   unhandled rejection for either;
 * - a failure an unawaited `router.start()` has no row for — the
 *   deserializer's, or a refusal `start()` throws rather than rejects — is
 *   logged once by the router's logger when dropped, not when handled, and
 *   is never unhandled;
 * - an awaiting caller still gets the rejection;
 * - a value that is not a router of this build of core is refused
 *   synchronously: the net reports to that router's logger, and a programmer
 *   error is not an outcome a `.catch()` written for hydration should take.
 */

const NET_LINE = "error [ssr-utils] Unexpected hydrateRouter error";
const START_LINE = "error [router.start] Unexpected start error";

interface Env extends PolicyEnv {
  readonly router: Router;
  /** The serialized state the call hydrates from. */
  readonly payload: string;
  readonly options: HydrateRouterOptions | undefined;
}

const ROUTES: Route[] = [
  { name: "home", path: "/" },
  { name: "admin", path: "/admin" },
  {
    name: "item",
    path: "/item/:id",
    decodeParams: () => {
      throw new Error("decodeParams refused");
    },
  },
];

/** The serialized state a server hands the client for `path`. */
const stateAt = (path: unknown): string => JSON.stringify({ path });

function createEnv(
  payload: string,
  hydration?: HydrateRouterOptions,
  options?: Partial<Options>,
): Env {
  const lines: string[] = [];
  const router = createRouter(ROUTES, {
    ...options,
    logger: linesLogger(lines),
  });

  return { router, lines, payload, options: hydration };
}

/**
 * What `call` throws synchronously, or `undefined`. A promise it returns is
 * dropped: the caller asks about the synchronous channel alone.
 */
function syncThrowOf(call: () => unknown): unknown {
  try {
    call();
  } catch (error: unknown) {
    return error;
  }

  return undefined;
}

/** A deserializer that answers a promise of what `JSON.parse` gives. */
const asyncDeserialize = async (json: string): Promise<unknown> =>
  JSON.parse(json) as unknown;

/** An outcome of the start the call runs, and how a cell reaches it. */
interface StartOutcome {
  readonly name: string;
  readonly path: unknown;
  readonly options?: Partial<Options>;
  readonly arrange?: (router: Router) => void | Promise<void>;
  /** Runs right after the call, within the same task. */
  readonly after?: (router: Router) => void;
  /** What the start rejects with, as a cell prints it. */
  readonly rejection: string;
  /** An unexpected error, which start()'s net logs; it logs no expected one. */
  readonly logged?: true;
}

const START_OUTCOMES: readonly StartOutcome[] = [
  {
    name: "a canActivate guard refuses",
    path: "/admin",
    arrange: (router) => {
      getLifecycleApi(router).addActivateGuard("admin", () => () => false);
    },
    rejection: "CANNOT_ACTIVATE",
  },
  {
    name: "a canActivate guard refuses asynchronously",
    path: "/admin",
    arrange: (router) => {
      getLifecycleApi(router).addActivateGuard(
        "admin",
        () => () => Promise.resolve(false),
      );
    },
    rejection: "CANNOT_ACTIVATE",
  },
  {
    name: "a canActivate guard throws",
    path: "/admin",
    arrange: (router) => {
      getLifecycleApi(router).addActivateGuard("admin", () => () => {
        throw new Error("guard failed");
      });
    },
    rejection: "Error: guard failed",
    logged: true,
  },
  {
    name: "the router has started already",
    path: "/admin",
    arrange: async (router) => {
      await router.start("/");
    },
    rejection: "ALREADY_STARTED",
  },
  {
    name: "stop() cancels the start while a guard holds it",
    path: "/admin",
    arrange: (router) => {
      getLifecycleApi(router).addActivateGuard(
        "admin",
        () => () => new Promise<boolean>(() => {}),
      );
    },
    after: (router) => {
      router.stop();
    },
    rejection: "CANCELLED",
  },
  {
    name: "the path matches no route, and the router allows no not-found state",
    path: "/nowhere",
    options: { allowNotFound: false },
    rejection: "ROUTE_NOT_FOUND",
  },
  {
    name: "a start interceptor throws before next()",
    path: "/",
    arrange: (router) => {
      getPluginApi(router).addInterceptor("start", () => {
        throw new Error("start interceptor failed");
      });
    },
    rejection: "Error: start interceptor failed",
    logged: true,
  },
  {
    name: "a start interceptor fails after next()",
    path: "/",
    arrange: (router) => {
      getPluginApi(router).addInterceptor("start", async (next, path) => {
        await next(path);

        throw new Error("start interceptor failed");
      });
    },
    rejection: "Error: start interceptor failed",
    logged: true,
  },
  {
    name: "a route codec refuses the URL",
    path: "/item/1",
    rejection: "Error: decodeParams refused",
    logged: true,
  },
  {
    name: "the path is not a string",
    path: 42,
    rejection: "TypeError: [router.start] path must be a string, got number",
    logged: true,
  },
];

/** The router of `outcome`, arranged. */
async function arrangedRouter(
  outcome: StartOutcome,
  hydration?: HydrateRouterOptions,
): Promise<Env> {
  const env = createEnv(stateAt(outcome.path), hydration, outcome.options);

  await outcome.arrange?.(env.router);

  return env;
}

/** A start outcome as the harness drives it: through `hydrateRouter()`. */
const hydrating = (outcome: StartOutcome): PolicyOutcome<Env> => ({
  name: outcome.name,
  arrange: () => arrangedRouter(outcome),
  after:
    outcome.after === undefined
      ? undefined
      : (env) => {
          outcome.after?.(env.router);
        },
  rejection: outcome.rejection,
  line: outcome.logged ? `${NET_LINE} — ${outcome.rejection}` : undefined,
});

/** A failure of hydrateRouter()'s own, which its net logs. */
const ownFailure = (
  name: string,
  arrange: () => Env,
  rejection: string,
): PolicyOutcome<Env> => ({
  name,
  arrange,
  rejection,
  line: `${NET_LINE} — ${rejection}`,
});

/** `createEnv` for `/`, then `arrange` on its router. */
const atRoot =
  (arrange: (router: Router) => void, hydration?: HydrateRouterOptions) =>
  (): Env => {
    const env = createEnv(stateAt("/"), hydration);

    arrange(env.router);

    return env;
  };

/**
 * A failure an unawaited `router.start()` has no row for, or one the start
 * meets after an async deserializer.
 */
const OWN_FAILURES: readonly PolicyOutcome<Env>[] = [
  ownFailure(
    "the deserializer throws",
    () =>
      createEnv(stateAt("/"), {
        deserialize: () => {
          throw new Error("parse failed");
        },
      }),
    "Error: parse failed",
  ),
  ownFailure(
    "an async deserializer rejects",
    () =>
      createEnv(stateAt("/"), {
        deserialize: async (): Promise<unknown> => {
          throw new Error("parse failed");
        },
      }),
    "Error: parse failed",
  ),
  ownFailure(
    "the deserializer answers null",
    () => createEnv(stateAt("/"), { deserialize: () => null }),
    describeValue(
      syncThrowOf(() => (JSON.parse("null") as { path: string }).path),
    ),
  ),
  ownFailure(
    "the payload is not JSON",
    () => createEnv("{not json"),
    describeValue(syncThrowOf(() => JSON.parse("{not json"))),
  ),
  // `router.start()` refuses synchronously here; the call hands that refusal
  // on as a rejection.
  ownFailure(
    "a check at start:entry refuses",
    atRoot((router) => {
      getPluginApi(router).addCheck("start:entry", () => {
        throw new Error("check refused");
      });
    }),
    "Error: check refused",
  ),
  // `router.start()` of a disposed router throws synchronously too.
  ownFailure(
    "the router is disposed",
    atRoot((router) => {
      router.dispose();
    }),
    "DISPOSED",
  ),
  ownFailure(
    "the start fails after an async deserializer",
    atRoot(
      (router) => {
        getPluginApi(router).addInterceptor("start", async (next, path) => {
          await next(path);

          throw new Error("start interceptor failed");
        });
      },
      { deserialize: asyncDeserialize },
    ),
    "Error: start interceptor failed",
  ),
];

handedPromiseCells<Env>({
  place: "hydrateRouter()",
  call: (env) => hydrateRouter(env.router, env.payload, env.options),
  outcomes: [
    ...START_OUTCOMES.map((outcome) => hydrating(outcome)),
    ...OWN_FAILURES,
    {
      name: "a guard refuses after an async deserializer",
      arrange: () =>
        arrangedRouter(START_OUTCOMES[0], { deserialize: asyncDeserialize }),
      rejection: "CANNOT_ACTIVATE",
    },
  ],
});

describe("an unawaited hydrateRouter() leaves behind what start() does (#3198)", () => {
  it.each(START_OUTCOMES)(
    "CONTROL — $name: an unawaited router.start() leaves start()'s line or nothing",
    async (outcome) => {
      const env = await arrangedRouter(outcome);
      const left = await leftBehind(env, () => {
        const promise = env.router.start(outcome.path as string);

        outcome.after?.(env.router);
        void promise;
      });

      expect(left).toStrictEqual({
        unhandled: [],
        lines: outcome.logged ? [`${START_LINE} — ${outcome.rejection}`] : [],
      });
    },
  );
});

describe("a failure of hydrateRouter()'s own takes start()'s policy (#3198)", () => {
  it.each(OWN_FAILURES)(
    "$name: handled, it is not logged, and the handler gets it",
    async ({ arrange, rejection }) => {
      const env = await arrange();
      const caught: string[] = [];
      const left = await leftBehind(env, () => {
        hydrateRouter(env.router, env.payload, env.options).catch(
          (error: unknown) => {
            caught.push(describeValue(error));
          },
        );
      });

      expect(left).toStrictEqual({ unhandled: [], lines: [] });
      expect(caught).toStrictEqual([rejection]);
    },
  );
});

describe("a caller that holds the promise (#3198)", () => {
  it("an awaiting caller gets the refusal and the failure, and nothing is logged", async () => {
    const refusing = createEnv(stateAt("/admin"));
    const failing = createEnv(stateAt("/"), {
      deserialize: () => {
        throw new Error("parse failed");
      },
    });
    const outcomes: string[] = [];

    getLifecycleApi(refusing.router).addActivateGuard(
      "admin",
      () => () => false,
    );

    const left = await leftBehind(failing, () => {
      void (async () => {
        for (const env of [refusing, failing]) {
          try {
            await hydrateRouter(env.router, env.payload, env.options);
            outcomes.push("resolved");
          } catch (error: unknown) {
            outcomes.push(describeValue(error));
          }
        }
      })();
    });

    expect(outcomes).toStrictEqual(["CANNOT_ACTIVATE", "Error: parse failed"]);
    expect([left, refusing.lines]).toStrictEqual([
      { unhandled: [], lines: [] },
      [],
    ]);
  });

  it("a handler attached after the report still gets the rejection, which is logged once, as for start()", async () => {
    const run = async (
      call: (router: Router) => Promise<State>,
    ): Promise<Left & { readonly caught: readonly string[] }> => {
      const env = createEnv(stateAt("/"));
      const caught: string[] = [];

      getPluginApi(env.router).addInterceptor("start", () => {
        throw new Error("start interceptor failed");
      });

      const left = await leftBehind(env, () => {
        const promise = call(env.router);

        setTimeout(() => {
          promise.catch((error: unknown) => {
            caught.push(describeValue(error));
          });
        }, 5);
      });

      return { ...left, caught };
    };

    await expect(run((router) => router.start("/"))).resolves.toStrictEqual({
      unhandled: [],
      lines: [`${START_LINE} — Error: start interceptor failed`],
      caught: ["Error: start interceptor failed"],
    });
    await expect(
      run((router) => hydrateRouter(router, stateAt("/"))),
    ).resolves.toStrictEqual({
      unhandled: [],
      lines: [`${NET_LINE} — Error: start interceptor failed`],
      caught: ["Error: start interceptor failed"],
    });
  });
});

describe("a value that is not a router of this core is refused synchronously (#3198)", () => {
  it.each([
    [
      "a Proxy over a router",
      (router: Router): unknown => new Proxy(router, {}),
      /^TypeError: \[real-router\] This is not the router itself but a stand-in/,
    ],
    [
      "an object that is not a router",
      (): unknown => ({}),
      /^TypeError: \[real-router\] Invalid router instance/,
    ],
  ] as const)(
    "%s: thrown before the deserializer runs, and nothing is left behind",
    async (_, candidateOf, refusal) => {
      const env = createEnv(stateAt("/"));
      const deserialize = vi.fn((json: string): unknown => JSON.parse(json));
      let thrown: unknown;

      const left = await leftBehind(env, () => {
        thrown = syncThrowOf(() =>
          hydrateRouter(candidateOf(env.router) as Router, stateAt("/"), {
            deserialize,
          }),
        );
      });

      expect(describeValue(thrown)).toMatch(refusal);
      expect(deserialize).not.toHaveBeenCalled();
      expect(left).toStrictEqual({ unhandled: [], lines: [] });
    },
  );

  it("CONTROL: the router itself is not refused, and its deserializer runs", async () => {
    const env = createEnv(stateAt("/"));
    const deserialize = vi.fn((json: string): unknown => JSON.parse(json));

    await expect(
      hydrateRouter(env.router, stateAt("/"), { deserialize }),
    ).resolves.toMatchObject({ name: "home" });
    expect(deserialize).toHaveBeenCalledTimes(1);
  });
});
