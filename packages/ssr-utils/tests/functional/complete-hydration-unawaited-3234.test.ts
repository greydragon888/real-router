// @vitest-environment jsdom
import { browserPluginFactory } from "@real-router/browser-plugin";
import { createRouter, errorCodes, RouterError } from "@real-router/core";
import {
  getLifecycleApi,
  getPluginApi,
  getRoutesApi,
} from "@real-router/core/api";
import { validationPlugin } from "@real-router/validation-plugin";
import { afterEach, describe, expect, it, vi } from "vitest";

import { hydrateRouter, serializeRouterState } from "@real-router/ssr-utils";

import type { PluginFactory, Route, Router } from "@real-router/core";
import type { Options } from "@real-router/core/types";

/**
 * An adapter drops the promise `router.completeHydration()` hands it — it
 * takes the step after its first render and does not await it — and the
 * promise keeps the policy of class D′ (#3195) with one departure (#3234):
 *
 * - a step that ends with nothing to move leaves nothing behind;
 * - an error of the step's navigation the router does not expect is the one
 *   line core writes for it, and nothing is left unhandled;
 * - a refusal or a cancel the router expects is one line of the step's own
 *   while the router stays on a state the address does not show, and none once
 *   the application has left it;
 * - an error of the step's own, thrown before core's navigation by a check or
 *   by the URL plugin, is the step's one error line (#3267);
 * - an awaiting caller gets the refusal and the failure, written once.
 */

const STAYS =
  "warn [ssr-utils] completeHydration: the router stays on the page the server rendered";
const UNEXPECTED = "error [router] Unexpected navigation error";
const OWN = "error [ssr-utils] Unexpected completeHydration error";
/** What core hands on in place of a failure it cannot read (#3244). */
const CARRIER =
  "[router] a navigation failed with a value that is not an Error or cannot be read — see `cause`";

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
  { name: "products", path: "/products?page" },
];

/** The payload a server that rendered `/products` ships. */
async function payload(): Promise<string> {
  const server = createRouter(ROUTES);
  const state = await server.start("/products");

  server.dispose();

  return serializeRouterState(state);
}

const routers: Router[] = [];

/**
 * A client opened at `opened` and hydrated from the server's `/products`, so
 * its step has an address to move to.
 */
async function hydratedAt(
  opened: string,
  options?: Partial<Options>,
  plugins: readonly PluginFactory[] = [],
): Promise<Env> {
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

  routers.push(router);
  history.replaceState(null, "", opened);
  router.usePlugin(browserPluginFactory(), ...plugins);
  await hydrateRouter(router, await payload());

  return { router, lines };
}

/** The step, as an adapter takes it; a router without one rejects. */
const step = (router: Router): Promise<void> =>
  router.completeHydration?.() ?? Promise.reject(new Error("no step"));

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

/** A guard that never answers. */
const never = (): Promise<boolean> => new Promise<boolean>(() => undefined);

/** Leaves for `home` once a navigation fails, as an application redirects. */
function leavesOnFailure(router: Router): void {
  router.usePlugin(() => ({
    onTransitionError: () => {
      queueMicrotask(() => {
        void router.navigate("home").catch(() => undefined);
      });
    },
  }));
}

interface Outcome {
  readonly name: string;
  /** The address the browser opened; `/products?page=2` when absent. */
  readonly opened?: string;
  readonly options?: Partial<Options>;
  /** What the application does after hydration, before the step is taken. */
  readonly arrange?: (router: Router) => Promise<void> | void;
  /** What happens right after the step is taken. */
  readonly after?: (router: Router) => void;
  /** What an awaiting caller gets. */
  readonly settled: string;
  /** What a dropped step leaves in the router's logger. */
  readonly lines?: readonly string[];
}

const OUTCOMES: readonly Outcome[] = [
  {
    name: "the application navigates elsewhere first",
    arrange: async (router) => {
      await router.navigate("home");
    },
    settled: "resolved",
  },
  {
    name: "the router stops while the step waits for a navigation",
    arrange: (router) => {
      getLifecycleApi(router).addActivateGuard("home", () => never);
      void router.navigate("home").catch(() => undefined);
    },
    after: (router) => {
      setTimeout(() => {
        router.stop();
      }, 5);
    },
    settled: "resolved",
  },
  {
    name: "a leave listener rejects at the step (an unexpected error)",
    arrange: (router) => {
      router.subscribeLeave(() => Promise.reject(new Error("leave failed")));
    },
    settled: "Error: leave failed",
    lines: [`${UNEXPECTED} — Error: leave failed`],
  },
  {
    name: "a leave listener rejects with a cancel's code on an error core did not build",
    arrange: (router) => {
      router.subscribeLeave(() =>
        Promise.reject(
          Object.assign(new Error("leave cancelled"), {
            code: errorCodes.TRANSITION_CANCELLED,
          }),
        ),
      );
    },
    settled: "Error: leave cancelled",
    lines: [`${UNEXPECTED} — Error: leave cancelled`],
  },
  {
    name: "a canActivate guard throws an Error whose code cannot be read",
    arrange: (router) => {
      getLifecycleApi(router).addActivateGuard("products", () => () => {
        throw Object.defineProperty(new Error("session expired"), "code", {
          get: (): never => {
            throw new Error("the code getter");
          },
        });
      });
    },
    settled: "Error: session expired",
    lines: [`${UNEXPECTED} — Error: session expired`],
  },
  {
    name: "a canActivate guard throws a RouterError whose code cannot be read",
    arrange: (router) => {
      getLifecycleApi(router).addActivateGuard("products", () => () => {
        throw Object.defineProperty(new RouterError("APP"), "code", {
          get: (): never => {
            throw new Error("the code getter");
          },
        });
      });
    },
    settled: `Error: ${CARRIER}`,
    lines: [`${UNEXPECTED} — Error: ${CARRIER}`],
  },
  {
    name: "a canActivate guard refuses the step",
    arrange: (router) => {
      getLifecycleApi(router).addActivateGuard("products", () => () => false);
    },
    settled: "CANNOT_ACTIVATE",
    lines: [`${STAYS} — CANNOT_ACTIVATE`],
  },
  {
    name: "a canActivate guard throws a cancel's code on an error core did not build, and the application leaves for another route",
    arrange: (router) => {
      getLifecycleApi(router).addActivateGuard("products", () => () => {
        throw Object.assign(new Error("call cancelled"), {
          code: errorCodes.TRANSITION_CANCELLED,
        });
      });
      leavesOnFailure(router);
    },
    settled: "Error: call cancelled",
    lines: [`${UNEXPECTED} — Error: call cancelled`],
  },
  {
    name: "a canActivate guard cancels the step quietly",
    arrange: (router) => {
      getLifecycleApi(router).addActivateGuard("products", () => () => {
        throw new RouterError(errorCodes.TRANSITION_CANCELLED);
      });
    },
    settled: "CANCELLED",
    lines: [`${STAYS} — CANCELLED`],
  },
  {
    name: "no route matches the address",
    opened: "/nowhere",
    options: { allowNotFound: false },
    settled: "ROUTE_NOT_FOUND",
    lines: [`${STAYS} — ROUTE_NOT_FOUND`],
  },
  {
    name: "a check at navigateToState:entry throws (an error of the step's own)",
    arrange: (router) => {
      getPluginApi(router).addCheck("navigateToState:entry", () => {
        throw new Error("check refused");
      });
    },
    settled: "Error: check refused",
    lines: [`${OWN} — Error: check refused`],
  },
  {
    name: "a check at areStatesEqual:entry throws as the step reads the router's state",
    arrange: (router) => {
      getPluginApi(router).addCheck("areStatesEqual:entry", (state) => {
        if (state === router.getState()) {
          throw new Error("check refused");
        }
      });
    },
    settled: "Error: check refused",
    lines: [`${OWN} — Error: check refused`],
  },
  {
    name: "a check at areStatesEqual:entry throws as the step marks its commit",
    arrange: (router) => {
      getPluginApi(router).addCheck("areStatesEqual:entry", (state) => {
        if (state !== router.getState()) {
          throw new Error("check refused");
        }
      });
    },
    settled: "Error: check refused",
    lines: [`${OWN} — Error: check refused`],
  },
  {
    name: "the URL plugin's getLocation() throws",
    arrange: (router) => {
      Object.defineProperty(router, "getLocation", {
        configurable: true,
        value: () => {
          throw new Error("getLocation refused");
        },
      });
    },
    settled: "Error: getLocation refused",
    lines: [`${OWN} — Error: getLocation refused`],
  },
  {
    name: "a check at matchPath:entry throws as the step reads the address",
    arrange: (router) => {
      getPluginApi(router).addCheck("matchPath:entry", () => {
        throw new Error("check refused");
      });
    },
    settled: "Error: check refused",
    lines: [`${UNEXPECTED} — Error: check refused`],
  },
  {
    name: "the address's route refuses it from decodeParams",
    opened: "/refusing/1",
    arrange: (router) => {
      getRoutesApi(router).add({
        name: "refusing",
        path: "/refusing/:id",
        decodeParams: () => {
          throw new Error("decode refused");
        },
      });
    },
    settled: "Error: decode refused",
    lines: [`${UNEXPECTED} — Error: decode refused`],
  },
  {
    name: "the address's route refuses it from encodeParams",
    opened: "/refusing/1",
    arrange: (router) => {
      getRoutesApi(router).add({
        name: "refusing",
        path: "/refusing/:id",
        encodeParams: () => {
          throw new Error("encode refused");
        },
      });
    },
    settled: "Error: encode refused",
    lines: [`${UNEXPECTED} — Error: encode refused`],
  },
  {
    name: "the address could not be read, and another plugin holds the namespace: nothing to mark, so no line of it",
    opened: "/refusing/1",
    arrange: (router) => {
      getPluginApi(router).claimContextNamespace("hydration");
      getRoutesApi(router).add({
        name: "refusing",
        path: "/refusing/:id",
        decodeParams: () => {
          throw new Error("decode refused");
        },
      });
    },
    settled: "Error: decode refused",
    lines: [`${UNEXPECTED} — Error: decode refused`],
  },
  {
    name: "a check throws undefined",
    arrange: (router) => {
      getPluginApi(router).addCheck("navigateToState:entry", () => {
        // eslint-disable-next-line @typescript-eslint/only-throw-error -- the value under test
        throw undefined;
      });
    },
    settled: "undefined",
    lines: [OWN],
  },
];

/** Disposes the routers a cell made and puts the address back. */
function cleanUp(): void {
  for (const router of routers.splice(0)) {
    router.dispose();
  }

  history.replaceState(null, "", "/");
}

describe("an unawaited completeHydration() leaves behind what its outcome calls for (#3234)", () => {
  afterEach(cleanUp);

  it.each(OUTCOMES)(
    "$name",
    async ({ opened, options, arrange, after, settled, lines = [] }) => {
      const arranged = async (): Promise<Env> => {
        const env = await hydratedAt(opened ?? "/products?page=2", options);

        await arrange?.(env.router);

        return env;
      };
      const taken = (router: Router): Promise<void> => {
        const promise = step(router);

        after?.(router);

        return promise;
      };

      const dropped = await leftBehind(await arranged(), (router) => {
        void taken(router);
      });
      // The witness that the arrangement reaches the outcome: the same step,
      // awaited, settles with it.
      const { router } = await arranged();
      const awaited = await taken(router).then(
        () => "resolved",
        (error: unknown) => describeValue(error),
      );

      expect(dropped).toStrictEqual({ unhandled: [], lines });
      expect(awaited).toBe(settled);
    },
  );
});

describe("a caller that holds the promise (#3234)", () => {
  afterEach(cleanUp);

  it("an awaiting caller gets the refusal and the failure, each written once", async () => {
    const refusing = await hydratedAt("/products?page=2");
    const failing = await hydratedAt("/products?page=2");
    const outcomes: string[] = [];

    getLifecycleApi(refusing.router).addActivateGuard(
      "products",
      () => () => false,
    );
    failing.router.subscribeLeave(() =>
      Promise.reject(new Error("leave failed")),
    );

    for (const env of [refusing, failing]) {
      try {
        await step(env.router);
        outcomes.push("resolved");
      } catch (error: unknown) {
        outcomes.push(describeValue(error));
      }
    }

    expect(outcomes).toStrictEqual(["CANNOT_ACTIVATE", "Error: leave failed"]);
    expect([refusing.lines, failing.lines]).toStrictEqual([
      [`${STAYS} — CANNOT_ACTIVATE`],
      [`${UNEXPECTED} — Error: leave failed`],
    ]);
  });

  it("an awaiting caller gets the refusal when the application has left for another route, and no line says the router stays", async () => {
    const { router, lines } = await hydratedAt("/products?page=2");

    getLifecycleApi(router).addActivateGuard("products", () => () => false);
    leavesOnFailure(router);

    await expect(step(router)).rejects.toMatchObject({
      code: errorCodes.CANNOT_ACTIVATE,
    });

    expect(router.getState()?.name).toBe("home");
    expect(lines).toStrictEqual([]);
  });

  it.each<{
    answer: string;
    act: (router: Router) => unknown;
    lines: readonly string[];
  }>([
    {
      answer: "commits the server's page once more",
      act: (router) =>
        router.navigate("products", {}, undefined, { reload: true }),
      lines: [`${STAYS} — CANNOT_ACTIVATE`],
    },
    {
      answer: "starts a redirect that waits for a guard",
      act: (router) => {
        getLifecycleApi(router).addActivateGuard("home", () => never);

        return router.navigate("home");
      },
      lines: [`${STAYS} — CANNOT_ACTIVATE`],
    },
    {
      answer: "moves to the server's route with another query",
      act: (router) => router.navigate("products", {}, { page: "7" }),
      lines: [],
    },
    { answer: "stops the router", act: (router) => router.stop(), lines: [] },
  ])(
    "gets the refusal under validation-plugin when the application $answer",
    async ({ act, lines: expected }) => {
      const { router, lines } = await hydratedAt(
        "/products?page=2",
        undefined,
        [validationPlugin()],
      );

      getLifecycleApi(router).addActivateGuard(
        "products",
        () => (toState) => toState.path !== "/products?page=2",
      );
      router.usePlugin(() => ({
        onTransitionError: () => {
          queueMicrotask(() => {
            act(router);
          });
        },
      }));

      await expect(step(router)).rejects.toMatchObject({
        code: errorCodes.CANNOT_ACTIVATE,
      });

      expect(lines).toStrictEqual(expected);
    },
  );

  it("a stop ends the step without a failure under validation-plugin", async () => {
    const { router, lines } = await hydratedAt("/products?page=2", undefined, [
      validationPlugin(),
    ]);
    const settled = step(router);

    router.stop();

    await expect(settled).resolves.toBeUndefined();

    expect(lines).toStrictEqual([]);
  });

  it("a handler attached after the step failed still gets the rejection", async () => {
    const env = await hydratedAt("/products?page=2");
    let promise: Promise<void> | undefined;

    getLifecycleApi(env.router).addActivateGuard("products", () => () => false);

    const left = await leftBehind(env, (router) => {
      promise = step(router);
    });
    const late = await promise?.then(
      () => "resolved",
      (error: unknown) => describeValue(error),
    );

    expect({ left, late }).toStrictEqual({
      left: { unhandled: [], lines: [`${STAYS} — CANNOT_ACTIVATE`] },
      late: "CANNOT_ACTIVATE",
    });
  });
});
