import { createRouter, RouterError } from "@real-router/core";
import { getLifecycleApi, getPluginApi } from "@real-router/core/api";
import { describe, expect, it, vi } from "vitest";

import { hydrateRouter } from "@real-router/ssr-utils";

import type { Route, Router, State } from "@real-router/core";
import type { Options } from "@real-router/core/types";

/**
 * An application drops the promise `hydrateRouter()` hands it — the client
 * entry calls it without `await` — and the promise keeps `start()`'s policy
 * (#3198, class D′ #3195):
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
 * - a value that is not a router of this copy of core is refused
 *   synchronously: the net reports to that router's logger, and a programmer
 *   error is not an outcome a `.catch()` written for hydration should take.
 */

const NET_LINE = "error [ssr-utils] Unexpected hydrateRouter error";
const START_LINE = "error [router.start] Unexpected start error";

interface Env {
  readonly router: Router;
  readonly lines: string[];
}

/** A rejection or a logged detail, as a cell prints it. */
function describeValue(value: unknown): string {
  if (value instanceof RouterError) {
    return value.code;
  }

  return value instanceof Error
    ? `${value.name}: ${value.message}`
    : String(value);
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

function createEnv(options?: Partial<Options>): Env {
  const lines: string[] = [];
  const router = createRouter(ROUTES, {
    ...options,
    logger: {
      level: "none",
      callbackIgnoresLevel: true,
      callback: (level, context, message, detail?: unknown) => {
        lines.push(
          detail === undefined
            ? `${level} [${context}] ${message}`
            : `${level} [${context}] ${message} — ${describeValue(detail)}`,
        );
      },
    },
  });

  return { router, lines };
}

/** The serialized state a server hands the client for `path`. */
const stateAt = (path: unknown): string => JSON.stringify({ path });

interface Left {
  readonly unhandled: readonly string[];
  readonly lines: readonly string[];
}

/**
 * Runs `act` and reports what is left 20 ms later: the rejections the platform
 * saw unhandled — vitest's listener is detached meanwhile, so one is a value
 * here rather than a failed run — and the lines the router's logger and the
 * console wrote.
 */
async function leftBehind(
  env: Env,
  act: (router: Router) => void,
): Promise<Left> {
  const unhandled: string[] = [];
  const printed: string[] = [];
  const previous = process.listeners("unhandledRejection");
  const consoles = (["error", "warn"] as const).map((method) =>
    vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
      printed.push(
        `console.${method} ${args.map((arg) => describeValue(arg)).join(" ")}`,
      );
    }),
  );
  const onUnhandled = (reason: unknown): void => {
    unhandled.push(describeValue(reason));
  };

  process.removeAllListeners("unhandledRejection");
  process.on("unhandledRejection", onUnhandled);

  try {
    act(env.router);
    await new Promise((resolve) => setTimeout(resolve, 20));
  } finally {
    process.off("unhandledRejection", onUnhandled);

    for (const listener of previous) {
      process.on("unhandledRejection", listener);
    }

    for (const spy of consoles) {
      spy.mockRestore();
    }
  }

  return { unhandled, lines: [...env.lines, ...printed] };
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

/** An outcome of the start the call runs, and how a cell reaches it. */
const OUTCOMES: readonly {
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
}[] = [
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
    rejection: "CANNOT_ACTIVATE",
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

describe("an unawaited hydrateRouter() leaves behind what start() does (#3198)", () => {
  it.each(OUTCOMES)(
    "$name",
    async ({ path, options, arrange, after, rejection, logged = false }) => {
      const arranged = async (): Promise<Env> => {
        const env = createEnv(options);

        await arrange?.(env.router);

        return env;
      };
      const hydrating = (router: Router): Promise<State> =>
        hydrateRouter(router, stateAt(path));
      /** The call, then what the row does right after it. */
      const act = (
        router: Router,
        call: (router: Router) => Promise<State>,
      ): Promise<State> => {
        const promise = call(router);

        after?.(router);

        return promise;
      };
      const dropped = async (
        call: (router: Router) => Promise<State>,
      ): Promise<Left> =>
        leftBehind(await arranged(), (router) => {
          void act(router, call);
        });

      const control = await dropped((router) => router.start(path as string));
      const handed = await dropped(hydrating);
      // The witness that the arrangement reaches the outcome: the same act,
      // awaited, rejects with it.
      const { router } = await arranged();
      const awaited = await act(router, hydrating).then(
        () => "resolved",
        (error: unknown) => describeValue(error),
      );

      expect(control).toStrictEqual({
        unhandled: [],
        lines: logged ? [`${START_LINE} — ${rejection}`] : [],
      });
      expect(handed).toStrictEqual({
        unhandled: [],
        lines: logged ? [`${NET_LINE} — ${rejection}`] : [],
      });
      expect(awaited).toBe(rejection);
    },
  );

  it("the window sees a rejection nobody handles and a console line written in it", async () => {
    const left = await leftBehind(createEnv(), () => {
      void Promise.reject(new Error("dropped"));
      console.error("a console line");
    });

    expect(left).toStrictEqual({
      unhandled: ["Error: dropped"],
      lines: ["console.error a console line"],
    });
  });
});

/**
 * A failure an unawaited `router.start()` has no row for, or one the start
 * meets after an async deserializer, and the call that meets it.
 */
const OWN_FAILURES: readonly {
  readonly name: string;
  readonly arrange?: (router: Router) => void;
  readonly call: (router: Router) => Promise<State>;
  readonly rejection: string;
}[] = [
  {
    name: "the deserializer throws",
    call: (router) =>
      hydrateRouter(router, stateAt("/"), {
        deserialize: () => {
          throw new Error("parse failed");
        },
      }),
    rejection: "Error: parse failed",
  },
  {
    name: "an async deserializer rejects",
    call: (router) =>
      hydrateRouter(router, stateAt("/"), {
        deserialize: async (): Promise<unknown> => {
          throw new Error("parse failed");
        },
      }),
    rejection: "Error: parse failed",
  },
  {
    name: "the deserializer answers null",
    call: (router) =>
      hydrateRouter(router, stateAt("/"), { deserialize: () => null }),
    rejection: describeValue(
      syncThrowOf(() => (JSON.parse("null") as { path: string }).path),
    ),
  },
  {
    name: "the payload is not JSON",
    call: (router) => hydrateRouter(router, "{not json"),
    rejection: describeValue(syncThrowOf(() => JSON.parse("{not json"))),
  },
  {
    // `router.start()` refuses synchronously here; the call hands that
    // refusal on as a rejection.
    name: "a check at start:entry refuses",
    arrange: (router) => {
      getPluginApi(router).addCheck("start:entry", () => {
        throw new Error("check refused");
      });
    },
    call: (router) => hydrateRouter(router, stateAt("/")),
    rejection: "Error: check refused",
  },
  {
    // `router.start()` of a disposed router throws synchronously too.
    name: "the router is disposed",
    arrange: (router) => {
      router.dispose();
    },
    call: (router) => hydrateRouter(router, stateAt("/")),
    rejection: "DISPOSED",
  },
  {
    name: "the start fails after an async deserializer",
    arrange: (router) => {
      getPluginApi(router).addInterceptor("start", async (next, path) => {
        await next(path);

        throw new Error("start interceptor failed");
      });
    },
    call: (router) =>
      hydrateRouter(router, stateAt("/"), {
        deserialize: async (json: string): Promise<unknown> =>
          JSON.parse(json) as unknown,
      }),
    rejection: "Error: start interceptor failed",
  },
];

describe("a failure of hydrateRouter()'s own takes start()'s policy (#3198)", () => {
  it.each(OWN_FAILURES)(
    "$name: dropped, it is logged once and is not unhandled",
    async ({ arrange, call, rejection }) => {
      const env = createEnv();

      arrange?.(env.router);

      const left = await leftBehind(env, (router) => {
        void call(router);
      });

      expect(left).toStrictEqual({
        unhandled: [],
        lines: [`${NET_LINE} — ${rejection}`],
      });
    },
  );

  it.each(OWN_FAILURES)(
    "$name: handled, it is not logged, and the handler gets it",
    async ({ arrange, call, rejection }) => {
      const env = createEnv();
      const caught: string[] = [];

      arrange?.(env.router);

      const left = await leftBehind(env, (router) => {
        call(router).catch((error: unknown) => {
          caught.push(describeValue(error));
        });
      });

      expect(left).toStrictEqual({ unhandled: [], lines: [] });
      expect(caught).toStrictEqual([rejection]);
    },
  );

  it("a guard's refusal after an async deserializer leaves nothing behind", async () => {
    const refusing = (): Env => {
      const env = createEnv();

      getLifecycleApi(env.router).addActivateGuard("admin", () => () => false);

      return env;
    };
    const call = (router: Router): Promise<State> =>
      hydrateRouter(router, stateAt("/admin"), {
        deserialize: async (json: string): Promise<unknown> =>
          JSON.parse(json) as unknown,
      });

    const left = await leftBehind(refusing(), (router) => {
      void call(router);
    });
    // The witness that the call reaches the refusal: awaited, it rejects.
    const awaited = await call(refusing().router).then(
      () => "resolved",
      (error: unknown) => describeValue(error),
    );

    expect(left).toStrictEqual({ unhandled: [], lines: [] });
    expect(awaited).toBe("CANNOT_ACTIVATE");
  });
});

describe("a caller that holds the promise (#3198)", () => {
  it("an awaiting caller gets the refusal and the failure, and nothing is logged", async () => {
    const refusing = createEnv();
    const failing = createEnv();
    const outcomes: string[] = [];

    getLifecycleApi(refusing.router).addActivateGuard(
      "admin",
      () => () => false,
    );

    const left = await leftBehind(failing, () => {
      void (async () => {
        for (const call of [
          () => hydrateRouter(refusing.router, stateAt("/admin")),
          () =>
            hydrateRouter(failing.router, stateAt("/"), {
              deserialize: () => {
                throw new Error("parse failed");
              },
            }),
        ]) {
          try {
            await call();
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
      const env = createEnv();
      const caught: string[] = [];

      getPluginApi(env.router).addInterceptor("start", () => {
        throw new Error("start interceptor failed");
      });

      const left = await leftBehind(env, (router) => {
        const promise = call(router);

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
      /^TypeError: \[real-router\] This IS a router, but not one this copy/,
    ],
    [
      "an object that is not a router",
      (): unknown => ({}),
      /^TypeError: \[real-router\] Invalid router instance/,
    ],
  ] as const)(
    "%s: thrown before the deserializer runs, and nothing is left behind",
    async (_, candidateOf, refusal) => {
      const env = createEnv();
      const deserialize = vi.fn((json: string): unknown => JSON.parse(json));
      let thrown: unknown;

      const left = await leftBehind(env, (router) => {
        thrown = syncThrowOf(() =>
          hydrateRouter(candidateOf(router) as Router, stateAt("/"), {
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
    const env = createEnv();
    const deserialize = vi.fn((json: string): unknown => JSON.parse(json));

    await expect(
      hydrateRouter(env.router, stateAt("/"), { deserialize }),
    ).resolves.toMatchObject({ name: "home" });
    expect(deserialize).toHaveBeenCalledTimes(1);
  });
});
