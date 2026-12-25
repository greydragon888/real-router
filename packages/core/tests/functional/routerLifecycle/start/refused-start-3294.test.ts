import { describe, expect, it, vi } from "vitest";

import {
  createRouter,
  errorCodes,
  events,
  RouterError,
  UNKNOWN_ROUTE,
} from "@real-router/core";
import {
  getLifecycleApi,
  getPluginApi,
  getRoutesApi,
} from "@real-router/core/api";

import type { Route, Router, State } from "@real-router/core";

/**
 * What a `start()` leaves behind when its first navigation does not commit
 * (#3294): a router that runs and shows no page. Only `stop()` and `dispose()`
 * stop it.
 *
 * `heard` is what a plugin is told, in order; the name of a page stands for
 * its commit.
 */

const DECODER_FAILURE = new Error("the decoder failed");
const GUARD_FAILURE = new Error("the guard failed");
const CHUNK_FAILURE = new Error("the chunk did not load");

const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

const ROUTES: Route[] = [
  { name: "home", path: "/" },
  { name: "login", path: "/login" },
  { name: "about", path: "/about" },
  { name: "admin", path: "/admin" },
  {
    name: "item",
    path: "/item/:id",
    decodeParams: () => {
      throw DECODER_FAILURE;
    },
  },
];

interface Rig {
  readonly router: Router;
  readonly heard: string[];
  readonly errors: unknown[];
}

function rig(
  options: { allowNotFound?: boolean; defaultRoute?: string } = {},
): Rig {
  const heard: string[] = [];
  const errors: unknown[] = [];
  const router = createRouter(ROUTES, {
    allowNotFound: false,
    logger: { level: "none" },
    ...options,
  });

  router.usePlugin(() => ({
    onStart: () => {
      heard.push("start");
    },
    onStop: () => {
      heard.push("stop");
    },
    onTransitionError: (_toState, _fromState, error) => {
      heard.push("error");
      errors.push(error);
    },
    onTransitionSuccess: (toState) => {
      heard.push(toState.name);
    },
  }));

  return { router, heard, errors };
}

function guard(
  router: Router,
  name: string,
  answer: (router: Router) => boolean | Promise<boolean>,
): void {
  getLifecycleApi(router).addActivateGuard(
    name,
    (own) => () => answer(own as Router),
  );
}

/** What a call settled with: the page's name, or the rejection. */
async function outcome(run: () => Promise<State>): Promise<unknown> {
  try {
    const state = await run();

    return state.name;
  } catch (error: unknown) {
    return (error as { code?: unknown }).code ?? error;
  }
}

/** The code of what `run` throws at once, `undefined` when it does not. */
function thrownBy(run: () => unknown): unknown {
  try {
    run();

    return undefined;
  } catch (error: unknown) {
    return (error as { code?: unknown }).code;
  }
}

/** A guard that waits until something cancels its navigation. */
const waits = (): Promise<boolean> => new Promise(() => undefined);

/** A guard that waits for `open()`, and then lets in. */
function gate(): { answer: () => Promise<boolean>; open: () => void } {
  let open!: () => void;
  const opened = new Promise<boolean>((resolve) => {
    open = () => {
      resolve(true);
    };
  });

  return { answer: () => opened, open };
}

/** A navigation nobody waits for. */
function go(router: Router, name: string): void {
  void router.navigate(name).catch(() => undefined);
}

interface Failure {
  readonly path: string;
  /** What `start()` rejects with: a code, or the very value thrown. */
  readonly rejects: unknown;
  readonly prepare: (router: Router) => void;
}

/** Fails the first start alone, before the start reaches its address. */
function failsOnce(router: Router, fail: () => unknown): void {
  let failed = false;

  getPluginApi(router).addInterceptor("start", (next, path) => {
    if (failed) {
      return next(path);
    }

    failed = true;

    return fail() as Promise<State>;
  });
}

const FAILURES: Record<string, Failure> = {
  "a guard refuses": {
    path: "/admin",
    rejects: errorCodes.CANNOT_ACTIVATE,
    prepare: (router) => {
      guard(router, "admin", () => false);
    },
  },
  "a guard refuses later": {
    path: "/admin",
    rejects: errorCodes.CANNOT_ACTIVATE,
    prepare: (router) => {
      guard(router, "admin", async () => {
        await sleep(1);

        return false;
      });
    },
  },
  "a guard throws": {
    path: "/admin",
    rejects: GUARD_FAILURE,
    prepare: (router) => {
      guard(router, "admin", () => {
        throw GUARD_FAILURE;
      });
    },
  },
  "no route matches": {
    path: "/nowhere",
    rejects: errorCodes.ROUTE_NOT_FOUND,
    prepare: () => undefined,
  },
  "a codec throws on the address": {
    path: "/item/1",
    rejects: DECODER_FAILURE,
    prepare: () => undefined,
  },
  "a start interceptor throws": {
    path: "/",
    rejects: CHUNK_FAILURE,
    prepare: (router) => {
      failsOnce(router, () => {
        throw CHUNK_FAILURE;
      });
    },
  },
  "a start interceptor rejects": {
    path: "/",
    rejects: CHUNK_FAILURE,
    prepare: (router) => {
      failsOnce(router, async () => {
        await sleep(1);

        throw CHUNK_FAILURE;
      });
    },
  },
};

const failures = Object.entries(FAILURES);

/** The failures that come before a navigation of the start's own. */
const unopened = failures.filter(([label]) => !label.startsWith("a guard"));

const refusals = failures.filter(
  ([, { rejects }]) => typeof rejects === "string",
);

/** When an application's handler gets to run, once the observer returned. */
const LATER: readonly (readonly [string, (run: () => void) => void])[] = [
  ["a microtask", queueMicrotask],
  [
    "a task",
    (run) => {
      setTimeout(run, 0);
    },
  ],
];

const PAGES = ["/about", "/admin"] as const;
const ADDRESSES = ["/admin", "/nowhere"] as const;
const POLARITIES = [true, false] as const;
const ENDS = ["stop", "dispose"] as const;

/** What opens another page after a refusal. */
const OPENERS: readonly (readonly [
  string,
  (router: Router) => Promise<State>,
])[] = [
  ["a new start()", (router) => router.start("/login")],
  ["a navigation", (router) => router.navigate("login")],
];

/** The doors a navigation is made through, `navigate` aside. */
const DOORS: readonly (readonly [
  string,
  (router: Router) => Promise<State>,
])[] = [
  [
    "PluginApi.navigateToState",
    (router) => {
      const api = getPluginApi(router);

      return api.navigateToState(api.makeState("login"));
    },
  ],
  [
    "PluginApi.readPath().navigate",
    (router) => getPluginApi(router).readPath("/login").navigate(),
  ],
  ["navigateToDefault", (router) => router.navigateToDefault()],
];

/** When a navigation is made over an address nobody was told of yet. */
const NOW: readonly (readonly [
  string,
  (router: Router, run: () => void) => Promise<State>,
])[] = [
  [
    "on the line after start()",
    (router, run) => {
      const started = router.start("/nowhere");

      run();

      return started;
    },
  ],
  [
    "deferred out of onStart",
    (router, run) => {
      router.usePlugin(() => ({
        onStart: () => {
          queueMicrotask(run);
        },
      }));

      return router.start("/nowhere");
    },
  ],
];

describe("the tables of #3294", () => {
  it("hold their rows", () => {
    expect(failures).toHaveLength(7);
    expect(refusals).toHaveLength(3);
    expect(unopened).toHaveLength(4);
    expect(LATER).toHaveLength(2);
    expect(PAGES).toHaveLength(2);
    expect(ADDRESSES).toHaveLength(2);
    expect(POLARITIES).toHaveLength(2);
    expect(ENDS).toHaveLength(2);
    expect(OPENERS).toHaveLength(2);
    expect(DOORS).toHaveLength(3);
    expect(NOW).toHaveLength(2);
  });
});

describe("a start() whose first navigation fails leaves the router started (#3294)", () => {
  describe.each(failures)("%s", (_label, { path, rejects, prepare }) => {
    it("the router runs and shows no page, and the failure is told once", async () => {
      const { router, heard, errors } = rig();

      prepare(router);

      let rejection: unknown;

      await router.start(path).catch((error: unknown) => {
        rejection = error;
      });

      expect((rejection as { code?: unknown }).code ?? rejection).toBe(rejects);
      expect(errors).toStrictEqual([rejection]);
      expect(errors[0]).toBe(rejection);
      expect(heard).toStrictEqual(["start", "error"]);
      expect(router.isActive()).toBe(true);
      expect(router.getState()).toBeUndefined();

      router.dispose();
    });

    it("a navigation from the rejection opens its page", async () => {
      const { router, heard } = rig();

      prepare(router);

      await expect(outcome(() => router.start(path))).resolves.toBe(rejects);
      await expect(outcome(() => router.navigate("login"))).resolves.toBe(
        "login",
      );

      expect(heard).toStrictEqual(["start", "error", "login"]);

      router.dispose();
    });

    it("a start() from the rejection starts the router anew", async () => {
      const { router, heard } = rig();

      prepare(router);

      await expect(outcome(() => router.start(path))).resolves.toBe(rejects);
      await expect(outcome(() => router.start("/login"))).resolves.toBe(
        "login",
      );

      expect(heard).toStrictEqual(["start", "error", "stop", "start", "login"]);
      expect(router.getState()?.name).toBe("login");

      router.dispose();
    });

    it("stop() stops it", async () => {
      const { router, heard } = rig();

      prepare(router);

      await expect(outcome(() => router.start(path))).resolves.toBe(rejects);

      router.stop();

      expect(router.isActive()).toBe(false);
      expect(heard).toStrictEqual(["start", "error", "stop"]);
      await expect(outcome(() => router.navigate("login"))).resolves.toBe(
        errorCodes.ROUTER_NOT_STARTED,
      );

      router.dispose();
    });
  });

  it.each(unopened)(
    "%s: an observer attached right after start() hears it",
    async (_label, { path, prepare }) => {
      const { router, heard } = rig();
      const late: unknown[] = [];

      prepare(router);

      const started = outcome(() => router.start(path));

      getPluginApi(router).addEventListener(
        events.TRANSITION_ERROR,
        (_toState, _fromState, error) => {
          late.push(error);
        },
      );
      await started;

      expect(late).toHaveLength(1);
      expect(heard).toStrictEqual(["start", "error"]);

      router.dispose();
    },
  );

  it.each(unopened)(
    "%s, and an interceptor opens another page: start() resolves with it",
    async (_label, { path, rejects, prepare }) => {
      const { router, heard } = rig();

      prepare(router);
      getPluginApi(router).addInterceptor("start", async (next, address) => {
        try {
          return await next(address);
        } catch {
          return next("/about");
        }
      });

      await expect(outcome(() => router.start(path))).resolves.toBe("about");
      // The router's own refusal is told, as a guard's is. What another
      // interceptor threw is not one.
      expect(heard).toStrictEqual(
        rejects === CHUNK_FAILURE
          ? ["start", "about"]
          : ["start", "error", "about"],
      );

      router.dispose();
    },
  );

  it("an interceptor navigates after a refusal: each failure is told once", async () => {
    const { router, errors } = rig();

    guard(router, "login", () => {
      throw GUARD_FAILURE;
    });
    getPluginApi(router).addInterceptor("start", async (next, address) => {
      try {
        return await next(address);
      } catch {
        return router.navigate("login");
      }
    });

    await expect(outcome(() => router.start("/nowhere"))).resolves.toBe(
      GUARD_FAILURE,
    );
    expect(errors).toMatchObject([
      { code: errorCodes.ROUTE_NOT_FOUND },
      GUARD_FAILURE,
    ]);

    router.dispose();
  });

  it("an interceptor fails over the page another one opened after a refusal: the caller alone hears it", async () => {
    const { router, heard } = rig();
    const api = getPluginApi(router);

    api.addInterceptor("start", async (next, address) => {
      try {
        return await next(address);
      } catch {
        return router.navigate("home");
      }
    });
    api.addInterceptor("start", async (next, address) => {
      await next(address);

      throw CHUNK_FAILURE;
    });

    await expect(outcome(() => router.start("/nowhere"))).resolves.toBe(
      CHUNK_FAILURE,
    );
    expect(heard).toStrictEqual(["start", "error", "home"]);

    router.dispose();
  });

  it.each(failures)(
    "%s, and onTransitionError stops the router: CANCELLED",
    async (_label, { path, prepare }) => {
      const { router } = rig();

      prepare(router);
      router.usePlugin((own) => ({
        onTransitionError: () => {
          (own as Router).stop();
        },
      }));

      await expect(outcome(() => router.start(path))).resolves.toBe(
        errorCodes.TRANSITION_CANCELLED,
      );
      expect(router.isActive()).toBe(false);

      router.dispose();
    },
  );

  describe("an interceptor that waits no longer", () => {
    /** Calls `next()` once `ready`, and settles as `giveUp()` does before that. */
    const waitsFor = (
      router: Router,
      ready: Promise<unknown>,
      giveUp: () => State,
    ): { late: () => Promise<unknown> } => {
      let late: Promise<unknown> | undefined;

      getPluginApi(router).addInterceptor("start", (next, path) => {
        const page = ready.then(() => next(path));

        late ??= outcome(() => page);

        return Promise.race([page, sleep(1).then(giveUp)]);
      });

      return { late: () => late! };
    };

    it("and fails: its late next() is CANCELLED, and moves the router nowhere", async () => {
      const { router, heard } = rig();
      const { answer, open } = gate();
      const { late } = waitsFor(router, answer(), () => {
        throw CHUNK_FAILURE;
      });

      await expect(outcome(() => router.start("/about"))).resolves.toBe(
        CHUNK_FAILURE,
      );

      await router.navigate("login");
      open();

      await expect(late()).resolves.toBe(errorCodes.TRANSITION_CANCELLED);
      expect(router.getState()?.name).toBe("login");
      expect(heard).toStrictEqual(["start", "error", "login"]);

      router.dispose();
    });

    it("and fails: its late next() does not keep a new start() out", async () => {
      const { router } = rig();
      const { answer, open } = gate();
      const { late } = waitsFor(router, answer(), () => {
        throw CHUNK_FAILURE;
      });

      await outcome(() => router.start("/nowhere"));
      open();
      await late();

      await expect(outcome(() => router.start("/login"))).resolves.toBe(
        "login",
      );

      router.dispose();
    });

    it("and answers with nothing: the router runs, and its late next() opens the page", async () => {
      const { router, heard } = rig();
      const { answer, open } = gate();
      const { late } = waitsFor(
        router,
        answer(),
        () => undefined as unknown as State,
      );

      await router.start("/about");

      expect(heard).toStrictEqual(["start"]);

      open();

      await expect(late()).resolves.toBe("about");
      expect(heard).toStrictEqual(["start", "about"]);

      router.dispose();
    });

    it("and answers with nothing: a navigation opens a page", async () => {
      const { router, heard } = rig();

      waitsFor(router, waits(), () => undefined as unknown as State);
      await router.start("/about");

      await expect(outcome(() => router.navigate("login"))).resolves.toBe(
        "login",
      );
      expect(heard).toStrictEqual(["start", "login"]);

      router.dispose();
    });
  });

  it("an interceptor tries an address no route matches after a refusal: each failure is told once", async () => {
    const { router, heard, errors } = rig();

    guard(router, "admin", () => false);
    getPluginApi(router).addInterceptor("start", (next, address) =>
      next(address).catch(() => next("/nowhere")),
    );

    await expect(outcome(() => router.start("/admin"))).resolves.toBe(
      errorCodes.ROUTE_NOT_FOUND,
    );
    expect(errors).toMatchObject([
      { code: errorCodes.CANNOT_ACTIVATE },
      { code: errorCodes.ROUTE_NOT_FOUND },
    ]);
    expect(heard).toStrictEqual(["start", "error", "error"]);

    router.dispose();
  });

  it.each(unopened)(
    "%s, and a stop() follows at once: CANCELLED, and nobody is told of a failure",
    async (_label, { path, prepare }) => {
      const { router, errors } = rig();

      prepare(router);

      const started = outcome(() => router.start(path));

      router.stop();

      await expect(started).resolves.toBe(errorCodes.TRANSITION_CANCELLED);
      expect(errors).toStrictEqual([]);
      expect(router.isActive()).toBe(false);

      router.dispose();
    },
  );

  it("navigateToNotFound() needs a path: there is no page to take it from", async () => {
    const { router, heard } = rig();

    guard(router, "admin", () => false);
    await outcome(() => router.start("/admin"));

    expect(() => router.navigateToNotFound()).toThrow(
      "[router.navigateToNotFound] cannot derive the path while the router shows no page — pass an explicit path",
    );
    expect(thrownBy(() => router.navigateToNotFound())).toBe(
      errorCodes.ROUTER_NOT_STARTED,
    );

    expect(router.navigateToNotFound("/admin").path).toBe("/admin");
    expect(heard).toStrictEqual(["start", "error", UNKNOWN_ROUTE]);

    router.dispose();
  });

  it("start() without a path rejects over a started router", async () => {
    const { router, heard } = rig();

    await expect(router.start(undefined as unknown as string)).rejects.toThrow(
      "path must be a string",
    );

    expect(heard).toStrictEqual(["start", "error"]);
    await expect(outcome(() => router.navigate("login"))).resolves.toBe(
      "login",
    );

    router.dispose();
  });

  it("an interceptor that never calls next() rejects over a started router", async () => {
    const { router, heard } = rig();

    failsOnce(router, () => undefined);

    await expect(router.start("/")).rejects.toThrow("without calling next()");

    expect(heard).toStrictEqual(["start", "error"]);
    await expect(outcome(() => router.navigate("login"))).resolves.toBe(
      "login",
    );

    router.dispose();
  });
});

describe("the redirect of a refused first page lands whenever it starts (#3294)", () => {
  it("from inside the guard: start() resolves with the page", async () => {
    const { router, heard } = rig();

    guard(router, "admin", (own) => {
      go(own, "login");

      return false;
    });

    const state = await router.start("/admin");

    expect(state).toBe(router.getState());
    expect(state.name).toBe("login");
    expect(heard).toStrictEqual(["start", "login"]);

    router.dispose();
  });

  it.each(LATER)(
    "from the guard, %s later: start() rejects with the refusal",
    async (_label, later) => {
      const { router, heard } = rig();

      guard(router, "admin", (own) => {
        later(() => {
          go(own, "login");
        });

        return false;
      });

      await expect(outcome(() => router.start("/admin"))).resolves.toBe(
        errorCodes.CANNOT_ACTIVATE,
      );

      await sleep(5);

      expect(router.getState()?.name).toBe("login");
      expect(heard).toStrictEqual(["start", "error", "login"]);

      router.dispose();
    },
  );

  it.each(LATER)(
    "from onTransitionError, %s later: start() rejects with the refusal",
    async (_label, later) => {
      const { router, heard } = rig();

      guard(router, "admin", () => false);
      router.usePlugin((own) => ({
        onTransitionError: () => {
          later(() => {
            go(own as Router, "login");
          });
        },
      }));

      await expect(outcome(() => router.start("/admin"))).resolves.toBe(
        errorCodes.CANNOT_ACTIVATE,
      );

      await sleep(5);

      expect(router.getState()?.name).toBe("login");
      expect(heard).toStrictEqual(["start", "error", "login"]);

      router.dispose();
    },
  );
});

describe("a second start() (#3294)", () => {
  describe.each(refusals)(
    "deferred out of onTransitionError, when %s",
    (_label, failure) => {
      it.each(LATER)(
        "%s later: starts anew, and each start gets its own answer",
        async (_when, later) => {
          const { router, heard } = rig();
          let second: Promise<unknown> | undefined;

          failure.prepare(router);
          router.usePlugin((own) => ({
            onTransitionError: () => {
              later(() => {
                second ??= outcome(() => own.start("/login"));
              });
            },
          }));

          const first = await outcome(() => router.start(failure.path));

          await sleep(5);

          expect(first).toBe(failure.rejects);
          await expect(second).resolves.toBe("login");
          expect(heard).toStrictEqual([
            "start",
            "error",
            "stop",
            "start",
            "login",
          ]);

          router.dispose();
        },
      );
    },
  );

  it.each(failures)(
    "at once from onTransitionError, when %s: REENTRANT_NAVIGATION",
    async (_label, { path, prepare }) => {
      const { router, heard } = rig();
      const thrown: unknown[] = [];

      prepare(router);
      router.usePlugin((own) => ({
        onTransitionError: () => {
          thrown.push(thrownBy(() => own.start("/login")));
        },
      }));

      await router.start(path).catch(() => undefined);

      expect(thrown).toStrictEqual([errorCodes.REENTRANT_NAVIGATION]);
      expect(heard).toStrictEqual(["start", "error"]);

      router.dispose();
    },
  );

  it("from onStart: ALREADY_STARTED, when the first start fails before its address too", async () => {
    const { router, heard } = rig();
    let second: Promise<unknown> | undefined;

    failsOnce(router, () => {
      throw CHUNK_FAILURE;
    });
    router.usePlugin((own) => ({
      onStart: () => {
        second ??= outcome(() => own.start("/login"));
      },
    }));

    await expect(outcome(() => router.start("/"))).resolves.toBe(CHUNK_FAILURE);
    await expect(second).resolves.toBe(errorCodes.ROUTER_ALREADY_STARTED);
    expect(heard).toStrictEqual(["start", "error"]);

    router.dispose();
  });

  it("from onTransitionStart, with no page yet: ALREADY_STARTED", async () => {
    const { router, heard } = rig();
    let second: Promise<unknown> | undefined;

    router.usePlugin((own) => ({
      onTransitionStart: () => {
        second = outcome(() => own.start("/login"));
      },
    }));

    await expect(outcome(() => router.start("/about"))).resolves.toBe("about");
    await expect(second).resolves.toBe(errorCodes.ROUTER_ALREADY_STARTED);
    expect(heard).toStrictEqual(["start", "about"]);

    router.dispose();
  });

  it("after an interceptor answered an address no route matches with nothing: the router starts anew", async () => {
    const { router, heard } = rig();
    let failed = false;

    getPluginApi(router).addInterceptor("start", (next, path) =>
      next(path).catch(() => {
        failed = true;

        return undefined as unknown as State;
      }),
    );

    await router.start("/nowhere");

    expect(failed).toBe(true);
    expect(router.getState()).toBeUndefined();

    await expect(outcome(() => router.start("/login"))).resolves.toBe("login");
    expect(heard).toStrictEqual(["start", "error", "stop", "start", "login"]);

    router.dispose();
  });

  it("while the first one waits for a guard: ALREADY_STARTED", async () => {
    const { router, heard } = rig();
    const { answer, open } = gate();

    guard(router, "admin", answer);

    const first = outcome(() => router.start("/admin"));

    await expect(outcome(() => router.start("/login"))).resolves.toBe(
      errorCodes.ROUTER_ALREADY_STARTED,
    );

    open();

    await expect(first).resolves.toBe("admin");
    expect(heard).toStrictEqual(["start", "admin"]);

    router.dispose();
  });

  it("while a navigation runs after the refusal: ALREADY_STARTED", async () => {
    const { router, heard } = rig();
    const { answer, open } = gate();

    guard(router, "admin", () => false);
    guard(router, "about", answer);

    await expect(outcome(() => router.start("/admin"))).resolves.toBe(
      errorCodes.CANNOT_ACTIVATE,
    );

    const navigation = outcome(() => router.navigate("about"));

    await expect(outcome(() => router.start("/login"))).resolves.toBe(
      errorCodes.ROUTER_ALREADY_STARTED,
    );

    open();

    await expect(navigation).resolves.toBe("about");
    expect(heard).toStrictEqual(["start", "error", "about"]);

    router.dispose();
  });

  it("the first one's end leaves the second alone while an interceptor holds it", async () => {
    const { router, heard } = rig();
    let second: Promise<unknown> | undefined;
    let calls = 0;

    getPluginApi(router).addInterceptor("start", async (next, path) => {
      calls += 1;

      if (calls === 2) {
        await sleep(5);
      }

      return next(path);
    });
    guard(router, "admin", () => false);
    router.usePlugin((own) => ({
      onTransitionError: () => {
        queueMicrotask(() => {
          second = outcome(() => own.start("/login"));
        });
      },
    }));

    await expect(outcome(() => router.start("/admin"))).resolves.toBe(
      errorCodes.CANNOT_ACTIVATE,
    );
    await expect(second).resolves.toBe("login");
    expect(heard).toStrictEqual(["start", "error", "stop", "start", "login"]);

    router.dispose();
  });

  it("while the first one's interceptor waits: ALREADY_STARTED, and the first opens its page", async () => {
    const { router, heard } = rig();
    const { answer, open } = gate();

    getPluginApi(router).addInterceptor("start", async (next, path) => {
      await answer();

      return next(path);
    });

    const first = outcome(() => router.start("/about"));

    await expect(outcome(() => router.start("/login"))).resolves.toBe(
      errorCodes.ROUTER_ALREADY_STARTED,
    );

    open();

    await expect(first).resolves.toBe("about");
    expect(heard).toStrictEqual(["start", "about"]);

    router.dispose();
  });

  it("while the first one's interceptor waits to try another address: the second starts anew", async () => {
    const { router, heard } = rig();
    const pause = gate();

    getPluginApi(router).addInterceptor("start", (next, path) =>
      next(path).catch(async () => {
        await pause.answer();

        return next("/about");
      }),
    );

    const first = outcome(() => router.start("/nowhere"));

    await sleep(1);

    await expect(outcome(() => router.start("/login"))).resolves.toBe("login");

    pause.open();

    await expect(first).resolves.toBe(errorCodes.TRANSITION_CANCELLED);
    expect(heard).toStrictEqual(["start", "error", "stop", "start", "login"]);

    router.dispose();
  });

  it("on the line after the first: ALREADY_STARTED, when no route matches", async () => {
    const { router, heard } = rig();
    const first = outcome(() => router.start("/nowhere"));

    await expect(outcome(() => router.start("/login"))).resolves.toBe(
      errorCodes.ROUTER_ALREADY_STARTED,
    );
    await expect(first).resolves.toBe(errorCodes.ROUTE_NOT_FOUND);
    expect(heard).toStrictEqual(["start", "error"]);

    router.dispose();
  });

  it("a navigation made over the second does not hold the first, which a stop() ended", async () => {
    const { router } = rig();

    guard(router, "admin", waits);
    guard(router, "about", waits);

    const first = outcome(() => router.start("/admin"));

    router.stop();

    const second = outcome(() => router.start("/nowhere"));

    go(router, "about");

    await expect(Promise.race([first, sleep(20)])).resolves.toBe(
      errorCodes.TRANSITION_CANCELLED,
    );

    // The second one follows it, until a stop() ends that one too.
    router.stop();

    await expect(second).resolves.toBe(errorCodes.TRANSITION_CANCELLED);

    router.dispose();
  });

  it.each(ADDRESSES)(
    "a guard the second waits for does not hold the first at %s, which a stop() ended",
    async (path) => {
      const { router } = rig();

      guard(router, "admin", waits);
      guard(router, "login", waits);

      const first = outcome(() => router.start(path));

      router.stop();

      const second = outcome(() => router.start("/login"));

      await expect(Promise.race([first, sleep(20)])).resolves.toBe(
        errorCodes.TRANSITION_CANCELLED,
      );

      router.stop();

      await expect(second).resolves.toBe(errorCodes.TRANSITION_CANCELLED);

      router.dispose();
    },
  );

  it("refused after a guard of the first cancelled quietly: the first stays CANCELLED", async () => {
    const { router, heard } = rig();
    let second: Promise<unknown> | undefined;

    guard(router, "admin", () => {
      throw new RouterError(errorCodes.TRANSITION_CANCELLED);
    });
    guard(router, "login", () => false);
    router.usePlugin((own) => ({
      onTransitionCancel: () => {
        queueMicrotask(() => {
          second ??= outcome(() => own.start("/login"));
        });
      },
    }));

    await expect(outcome(() => router.start("/admin"))).resolves.toBe(
      errorCodes.TRANSITION_CANCELLED,
    );
    await expect(second).resolves.toBe(errorCodes.CANNOT_ACTIVATE);
    expect(heard).toStrictEqual(["start", "stop", "start", "error"]);

    router.dispose();
  });

  it("stopped as well: the first one, whose interceptor fails later, is CANCELLED too", async () => {
    const { router, heard } = rig();
    const { answer, open } = gate();

    getPluginApi(router).addInterceptor("start", async () => {
      await answer();

      throw CHUNK_FAILURE;
    });

    const first = outcome(() => router.start("/about"));

    router.stop();

    const second = outcome(() => router.start("/login"));

    router.stop();
    open();

    await expect(first).resolves.toBe(errorCodes.TRANSITION_CANCELLED);
    await expect(second).resolves.toBe(errorCodes.TRANSITION_CANCELLED);
    expect(router.isActive()).toBe(false);
    expect(heard).toStrictEqual([]);

    router.dispose();
  });

  it.each(PAGES)(
    "after a stop() at once: the first at %s is CANCELLED, the second opens its page",
    async (path) => {
      const { router, heard } = rig();

      guard(router, "admin", waits);

      const first = outcome(() => router.start(path));

      router.stop();

      const second = outcome(() => router.start("/login"));

      await expect(first).resolves.toBe(errorCodes.TRANSITION_CANCELLED);
      await expect(second).resolves.toBe("login");
      expect(router.getState()?.name).toBe("login");
      expect(heard.slice(-3)).toStrictEqual(["stop", "start", "login"]);

      router.dispose();
    },
  );

  describe("a start that has lost the router moves nothing", () => {
    it("its interceptor calls next() after a stop(): CANCELLED, and the address is not read", async () => {
      const { router } = rig();
      const pause = gate();
      const decodeParams = vi.fn<NonNullable<Route["decodeParams"]>>(
        (channels) => channels,
      );
      let answer: unknown;

      getRoutesApi(router).add({ name: "read", path: "/read", decodeParams });
      getPluginApi(router).addInterceptor("start", async (next, path) => {
        await pause.answer();

        const page = next(path);

        answer = await outcome(() => page);

        return page;
      });

      const started = outcome(() => router.start("/read"));

      router.stop();
      pause.open();

      await expect(started).resolves.toBe(errorCodes.TRANSITION_CANCELLED);
      expect(answer).toBe(errorCodes.TRANSITION_CANCELLED);
      expect(decodeParams).not.toHaveBeenCalled();

      router.dispose();
    });

    it("its interceptor's fallback after next() rejected is CANCELLED", async () => {
      const { router, heard } = rig();
      let second: Promise<unknown> | undefined;

      guard(router, "admin", () => false);
      getPluginApi(router).addInterceptor("start", (next, path) =>
        next(path).catch(() => next("/")),
      );
      router.usePlugin((own) => ({
        onTransitionError: () => {
          queueMicrotask(() => {
            second ??= outcome(() => own.start("/login"));
          });
        },
      }));

      await expect(outcome(() => router.start("/admin"))).resolves.toBe(
        errorCodes.TRANSITION_CANCELLED,
      );
      await expect(second).resolves.toBe("login");
      expect(router.getState()?.name).toBe("login");
      expect(heard).toStrictEqual(["start", "error", "stop", "start", "login"]);

      router.dispose();
    });

    it.each(ADDRESSES)(
      "its interceptor calls next() at %s after a stop() and a new start(): CANCELLED, and nobody is told",
      async (path) => {
        const { router, heard } = rig();
        const { answer, open } = gate();
        let calls = 0;

        getPluginApi(router).addInterceptor("start", async (next, address) => {
          calls += 1;

          if (calls === 1) {
            await answer();
          }

          return next(address);
        });

        const first = outcome(() => router.start(path));

        router.stop();

        await expect(outcome(() => router.start("/login"))).resolves.toBe(
          "login",
        );

        open();

        await expect(first).resolves.toBe(errorCodes.TRANSITION_CANCELLED);
        expect(router.getState()?.name).toBe("login");
        expect(heard).toStrictEqual(["start", "login"]);

        router.dispose();
      },
    );

    it("its interceptor calls next() while the interceptor of the new start waits: the launch stays the new one's", async () => {
      const { router, heard } = rig();
      const gates = [gate(), gate()];
      let calls = 0;

      getPluginApi(router).addInterceptor("start", async (next, path) => {
        const mine = gates[calls];

        calls += 1;
        await mine.answer();

        return next(path);
      });

      const first = outcome(() => router.start("/about"));

      router.stop();

      const second = outcome(() => router.start("/login"));

      gates[0].open();

      await expect(first).resolves.toBe(errorCodes.TRANSITION_CANCELLED);
      expect(heard).toStrictEqual([]);

      gates[1].open();

      await expect(second).resolves.toBe("login");
      expect(heard).toStrictEqual(["start", "login"]);

      router.dispose();
    });

    it("its interceptor answers while the interceptor of the new start waits: the launch stays the new one's", async () => {
      const { router, heard } = rig();
      const gates = [gate(), gate()];
      let calls = 0;

      guard(router, "admin", () => false);
      getPluginApi(router).addInterceptor("start", async (next, path) => {
        const mine = gates[calls];

        calls += 1;

        if (path === "/admin") {
          await outcome(() => next(path));
          await mine.answer();

          return undefined as unknown as State;
        }

        await mine.answer();

        return next(path);
      });

      const first = router.start("/admin");

      await sleep(1);

      const second = outcome(() => router.start("/login"));

      gates[0].open();
      await first;

      expect(heard).toStrictEqual(["start", "error", "stop"]);

      gates[1].open();

      await expect(second).resolves.toBe("login");
      expect(heard).toStrictEqual(["start", "error", "stop", "start", "login"]);

      router.dispose();
    });

    it.each(ADDRESSES)(
      "its interceptor does not get the page of the start that followed: %s",
      async (address) => {
        const { router } = rig();
        const got: Record<string, unknown> = {};

        guard(router, "admin", waits);
        getPluginApi(router).addInterceptor("start", async (next, path) => {
          const opened = next(path);

          got[String(path)] = await outcome(() => opened);

          return opened;
        });

        const first = outcome(() => router.start(address));

        router.stop();

        const second = outcome(() => router.start("/login"));

        await expect(first).resolves.toBe(errorCodes.TRANSITION_CANCELLED);
        await expect(second).resolves.toBe("login");
        expect(got).toStrictEqual({
          [address]: errorCodes.TRANSITION_CANCELLED,
          "/login": "login",
        });
        expect(router.getState()?.name).toBe("login");

        router.dispose();
      },
    );

    it.each(OPENERS)(
      "the not-found page of a removed route does not replace the page %s opened",
      async (_label, openLogin) => {
        const { router } = rig({ allowNotFound: true });
        const { answer, open } = gate();
        let second: Promise<unknown> | undefined;

        guard(router, "admin", answer);
        router.usePlugin((own) => ({
          onTransitionError: () => {
            queueMicrotask(() => {
              second ??= outcome(() => openLogin(own as Router));
            });
          },
        }));

        const first = outcome(() => router.start("/admin"));

        await sleep(0);
        getRoutesApi(router).remove("admin");
        open();

        await expect(first).resolves.toBe(errorCodes.ROUTE_NOT_FOUND);
        await expect(second).resolves.toBe("login");
        expect(router.getState()?.name).toBe("login");

        router.dispose();
      },
    );
  });

  it("one refused as well shows no page, and the not-found page of the first one's removed route stays away", async () => {
    const { router } = rig({ allowNotFound: true });
    const { answer, open } = gate();
    let second: Promise<unknown> | undefined;

    guard(router, "admin", answer);
    guard(router, "login", () => false);
    router.usePlugin((own) => ({
      onTransitionError: () => {
        queueMicrotask(() => {
          second ??= outcome(() => own.start("/login"));
        });
      },
    }));

    const first = outcome(() => router.start("/admin"));

    await sleep(0);
    getRoutesApi(router).remove("admin");
    open();

    await expect(first).resolves.toBe(errorCodes.ROUTE_NOT_FOUND);
    await expect(second).resolves.toBe(errorCodes.CANNOT_ACTIVATE);
    expect(router.getState()).toBeUndefined();

    router.dispose();
  });

  it("one an onStop listener makes in its place wins", async () => {
    const { router, heard } = rig();
    let restarted: Promise<unknown> | undefined;

    guard(router, "admin", () => false);
    router.usePlugin((own) => ({
      onStop: () => {
        restarted ??= outcome(() => own.start("/about"));
      },
    }));

    await router.start("/admin").catch(() => undefined);

    await expect(outcome(() => router.start("/login"))).resolves.toBe(
      errorCodes.ROUTER_ALREADY_STARTED,
    );
    await expect(restarted).resolves.toBe("about");
    expect(router.getState()?.name).toBe("about");
    expect(heard).toStrictEqual(["start", "error", "stop", "start", "about"]);

    router.dispose();
  });
});

describe("a superseded start() settles as the navigation that superseded it (#3294)", () => {
  const later = async (answer: boolean): Promise<boolean> => {
    await sleep(2);

    return answer;
  };

  interface Superseding {
    readonly prepare: (router: Router) => void;
    readonly answers: unknown;
    readonly heard: string[];
  }

  const redirects: Record<string, Superseding> = {
    "commits at once": {
      prepare: () => undefined,
      answers: "login",
      heard: ["start", "login"],
    },
    "commits later": {
      prepare: (router) => {
        guard(router, "login", () => later(true));
      },
      answers: "login",
      heard: ["start", "login"],
    },
    "is refused at once": {
      prepare: (router) => {
        guard(router, "login", () => false);
      },
      answers: errorCodes.CANNOT_ACTIVATE,
      heard: ["start", "error"],
    },
    "is refused later": {
      prepare: (router) => {
        guard(router, "login", () => later(false));
      },
      answers: errorCodes.CANNOT_ACTIVATE,
      heard: ["start", "error"],
    },
    "fails at once": {
      prepare: (router) => {
        guard(router, "login", () => {
          throw GUARD_FAILURE;
        });
      },
      answers: GUARD_FAILURE,
      heard: ["start", "error"],
    },
    "is redirected at once, and that one commits": {
      prepare: (router) => {
        guard(router, "login", (own) => {
          go(own, "about");

          return false;
        });
      },
      answers: "about",
      heard: ["start", "about"],
    },
    "is redirected at once, and that one is refused": {
      prepare: (router) => {
        guard(router, "login", (own) => {
          go(own, "about");

          return false;
        });
        guard(router, "about", () => false);
      },
      answers: errorCodes.CANNOT_ACTIVATE,
      heard: ["start", "error"],
    },
    "is redirected later, and that one commits later": {
      prepare: (router) => {
        guard(router, "login", async (own) => {
          await sleep(1);
          go(own, "about");

          return false;
        });
        guard(router, "about", () => later(true));
      },
      answers: "about",
      heard: ["start", "about"],
    },
    "cancels itself quietly": {
      prepare: (router) => {
        guard(router, "login", () => {
          throw new RouterError(errorCodes.TRANSITION_CANCELLED);
        });
      },
      answers: errorCodes.TRANSITION_CANCELLED,
      heard: ["start"],
    },
  };

  const rows = Object.entries(redirects);

  interface Fallback {
    readonly page: string;
    readonly prepare: (router: Router) => void;
  }

  const fallbacks = Object.entries<Fallback>({
    "opens at once": { page: "about", prepare: () => undefined },
    "waits for a guard": {
      page: "about",
      prepare: (router) => {
        guard(router, "about", () => later(true));
      },
    },
    "is redirected": {
      page: "login",
      prepare: (router) => {
        guard(router, "about", (own) => {
          go(own, "login");

          return false;
        });
        guard(router, "login", () => later(true));
      },
    },
  });

  it("the tables of superseding navigations hold their rows", () => {
    expect(rows).toHaveLength(9);
    expect(fallbacks).toHaveLength(3);
  });

  describe.each(rows)(
    "the superseding navigation %s",
    (_label, { prepare, answers, heard: expected }) => {
      it("a redirect inside the guard", async () => {
        const { router, heard } = rig();

        prepare(router);
        guard(router, "admin", (own) => {
          go(own, "login");

          return false;
        });

        await expect(outcome(() => router.start("/admin"))).resolves.toBe(
          answers,
        );
        expect(router.isActive()).toBe(true);
        expect(heard).toStrictEqual(expected);

        router.dispose();
      });

      it("a click while the guard waits", async () => {
        const { router, heard } = rig();

        prepare(router);
        guard(router, "admin", waits);

        const started = outcome(() => router.start("/admin"));

        await sleep(0);
        go(router, "login");

        await expect(started).resolves.toBe(answers);
        expect(heard).toStrictEqual(expected);

        router.dispose();
      });
    },
  );

  it.each(DOORS)(
    "a navigation made with %s is followed",
    async (_label, open) => {
      const { router } = rig({ defaultRoute: "login" });

      guard(router, "admin", waits);
      guard(router, "login", () => later(false));

      const started = outcome(() => router.start("/admin"));

      await sleep(0);

      await expect(outcome(() => open(router))).resolves.toBe(
        errorCodes.CANNOT_ACTIVATE,
      );
      await expect(started).resolves.toBe(errorCodes.CANNOT_ACTIVATE);

      router.dispose();
    },
  );

  it("the page a click opened at once answers, not the navigation that follows it", async () => {
    const { router } = rig();

    guard(router, "admin", waits);
    guard(router, "about", () => later(true));

    const started = outcome(() => router.start("/admin"));

    await sleep(0);
    go(router, "login");
    go(router, "about");

    await expect(started).resolves.toBe("login");

    router.dispose();
  });

  it("of two pages opened at once the first answers", async () => {
    const { router, heard } = rig();

    guard(router, "admin", waits);

    const started = outcome(() => router.start("/admin"));

    go(router, "login");
    go(router, "about");

    await expect(started).resolves.toBe("login");
    expect(heard).toStrictEqual(["start", "login", "about"]);

    router.dispose();
  });

  it("the not-found page a guard shows answers, not the page that follows it", async () => {
    const { router, heard } = rig();

    guard(router, "admin", (own) => {
      own.navigateToNotFound("/admin");

      return false;
    });

    const started = outcome(() => router.start("/admin"));

    go(router, "login");

    await expect(started).resolves.toBe(UNKNOWN_ROUTE);
    expect(heard).toStrictEqual(["start", UNKNOWN_ROUTE, "login"]);

    router.dispose();
  });

  it("a navigation refused before this start() is not its answer", async () => {
    const { router } = rig();

    guard(router, "admin", () => false);
    guard(router, "about", () => later(false));

    await outcome(() => router.start("/admin"));

    await expect(outcome(() => router.navigate("about"))).resolves.toBe(
      errorCodes.CANNOT_ACTIVATE,
    );

    guard(router, "admin", waits);

    const started = outcome(() => router.start("/admin"));

    await sleep(0);
    go(router, "login");

    await expect(started).resolves.toBe("login");

    router.dispose();
  });

  it("a navigation refused after a stop() is not followed: the interceptor gets CANCELLED too", async () => {
    const { router } = rig();
    let got: unknown;

    guard(router, "admin", waits);
    getPluginApi(router).addInterceptor("start", async (next, path) => {
      const opened = next(path);

      got = await outcome(() => opened);

      return opened;
    });

    const started = outcome(() => router.start("/admin"));

    await sleep(0);
    router.stop();
    go(router, "login");

    await expect(started).resolves.toBe(errorCodes.TRANSITION_CANCELLED);
    expect(got).toBe(errorCodes.TRANSITION_CANCELLED);

    router.dispose();
  });

  it("a superseding navigation its own signal ends leaves CANCELLED, over a started router", async () => {
    const { router, heard } = rig();
    const controller = new AbortController();

    guard(router, "admin", waits);
    guard(router, "login", waits);

    const started = outcome(() => router.start("/admin"));

    await sleep(0);

    const superseding = outcome(() =>
      router.navigate("login", {}, undefined, { signal: controller.signal }),
    );

    controller.abort();

    await expect(superseding).resolves.toBe(errorCodes.TRANSITION_CANCELLED);
    await expect(started).resolves.toBe(errorCodes.TRANSITION_CANCELLED);
    expect(router.isActive()).toBe(true);
    expect(heard).toStrictEqual(["start"]);

    router.dispose();
  });

  it("a not-found page the guard shows resolves the start with it", async () => {
    const { router, heard } = rig();

    guard(router, "admin", (own) => {
      own.navigateToNotFound("/admin");

      return false;
    });

    const state = await router.start("/admin");

    expect(state).toBe(router.getState());
    expect(state.path).toBe("/admin");
    expect(heard).toStrictEqual(["start", state.name]);

    router.dispose();
  });

  describe("over an address that shows no page, before anyone is told", () => {
    it.each(NOW)(
      "a navigation %s opens its page: start() resolves with it, and nobody hears of the address",
      async (_when, start) => {
        const { router, heard } = rig();

        await expect(
          outcome(() =>
            start(router, () => {
              go(router, "login");
            }),
          ),
        ).resolves.toBe("login");
        expect(heard).toStrictEqual(["start", "login"]);

        router.dispose();
      },
    );

    it.each(NOW)(
      "a navigation %s waits for a guard: start() settles as it does",
      async (_when, start) => {
        const { router, heard } = rig();

        guard(router, "login", async () => {
          await sleep(1);

          return false;
        });

        await expect(
          outcome(() =>
            start(router, () => {
              go(router, "login");
            }),
          ),
        ).resolves.toBe(errorCodes.CANNOT_ACTIVATE);
        expect(heard).toStrictEqual(["start", "error"]);

        router.dispose();
      },
    );

    it("a navigation refused at once supersedes nothing: each failure is told once", async () => {
      const { router, errors } = rig();

      guard(router, "admin", () => false);

      const started = outcome(() => router.start("/nowhere"));

      go(router, "admin");

      await expect(started).resolves.toBe(errorCodes.ROUTE_NOT_FOUND);
      expect(errors).toMatchObject([
        { code: errorCodes.CANNOT_ACTIVATE },
        { code: errorCodes.ROUTE_NOT_FOUND },
      ]);

      router.dispose();
    });

    it("a dispose() on the line after start(): ROUTER_DISPOSED, and nobody hears of the address", async () => {
      const { router, errors } = rig();
      const started = outcome(() => router.start("/nowhere"));

      router.dispose();

      await expect(started).resolves.toBe(errorCodes.ROUTER_DISPOSED);
      expect(errors).toStrictEqual([]);
    });
  });

  it("a navigation core refuses before it starts supersedes nothing", async () => {
    const { router } = rig();
    const { answer, open } = gate();

    guard(router, "admin", answer);

    const started = outcome(() => router.start("/admin"));

    await expect(outcome(() => router.navigate("nowhere"))).resolves.toBe(
      errorCodes.ROUTE_NOT_FOUND,
    );

    open();

    await expect(started).resolves.toBe("admin");

    router.dispose();
  });

  it("one core refuses before it starts does not answer for the one that supersedes", async () => {
    const { router } = rig();

    guard(router, "admin", waits);
    guard(router, "login", () => later(true));

    const started = outcome(() => router.start("/admin"));

    go(router, "nowhere");
    go(router, "login");

    await expect(started).resolves.toBe("login");

    router.dispose();
  });

  it("the end of an earlier start does not keep it from following", async () => {
    const { router } = rig();
    const pause = gate();
    const { answer, open } = gate();

    guard(router, "admin", () => false);
    guard(router, "about", waits);
    guard(router, "login", answer);
    getPluginApi(router).addInterceptor("start", async (next, path) => {
      try {
        return await next(path);
      } catch (error: unknown) {
        await pause.answer();

        throw error;
      }
    });

    const first = outcome(() => router.start("/admin"));

    await sleep(1);

    const second = outcome(() => router.start("/about"));

    await sleep(1);
    pause.open();

    await expect(first).resolves.toBe(errorCodes.CANNOT_ACTIVATE);

    go(router, "login");
    await sleep(1);
    open();

    await expect(second).resolves.toBe("login");

    router.dispose();
  });

  it.each(fallbacks)(
    "an interceptor that waits no longer opens another page, which %s: start() resolves with it",
    async (_label, { page, prepare }) => {
      const { router, heard } = rig();

      guard(router, "admin", waits);
      prepare(router);
      getPluginApi(router).addInterceptor("start", (next, path) =>
        Promise.race([next(path), sleep(1).then(() => next("/about"))]),
      );

      await expect(outcome(() => router.start("/admin"))).resolves.toBe(page);
      expect(heard).toStrictEqual(["start", page]);

      router.dispose();
    },
  );

  it("an interceptor tries an address no route matches over the page another one opened: start() resolves with that page", async () => {
    const { router, heard } = rig();

    guard(router, "admin", () => false);
    getPluginApi(router).addInterceptor("start", (next, path) =>
      next(path).catch(() => next("/nowhere")),
    );
    router.usePlugin((own) => ({
      onTransitionError: () => {
        queueMicrotask(() => {
          go(own as Router, "login");
        });
      },
    }));

    await expect(outcome(() => router.start("/admin"))).resolves.toBe("login");
    expect(heard).toStrictEqual(["start", "error", "login"]);

    router.dispose();
  });

  it("a start() made as its page is refused follows as well", async () => {
    const { router } = rig();
    let second: Promise<unknown> | undefined;

    guard(router, "admin", () => false);
    guard(router, "about", async (own) => {
      await sleep(1);
      go(own, "login");

      return false;
    });
    guard(router, "login", async () => {
      await sleep(1);

      return true;
    });
    router.usePlugin((own) => ({
      onTransitionError: () => {
        queueMicrotask(() => {
          second ??= outcome(() => own.start("/about"));
        });
      },
    }));

    await expect(outcome(() => router.start("/admin"))).resolves.toBe(
      errorCodes.CANNOT_ACTIVATE,
    );
    await expect(second).resolves.toBe("login");

    router.dispose();
  });

  it("a second start() while it follows: ALREADY_STARTED", async () => {
    const { router } = rig();
    const { answer, open } = gate();

    guard(router, "login", answer);
    guard(router, "admin", (own) => {
      go(own, "login");

      return false;
    });

    const started = outcome(() => router.start("/admin"));

    await sleep(0);

    await expect(outcome(() => router.start("/about"))).resolves.toBe(
      errorCodes.ROUTER_ALREADY_STARTED,
    );

    open();

    await expect(started).resolves.toBe("login");

    router.dispose();
  });

  it.each(ENDS)("%s() while it follows: CANCELLED", async (end) => {
    const { router } = rig();

    guard(router, "login", waits);
    guard(router, "admin", (own) => {
      go(own, "login");

      return false;
    });

    const started = outcome(() => router.start("/admin"));

    await sleep(0);
    router[end]();

    await expect(started).resolves.toBe(errorCodes.TRANSITION_CANCELLED);
    expect(router.isActive()).toBe(false);

    router.dispose();
  });

  it("a guard of the start that cancels quietly: CANCELLED, over a started router", async () => {
    const { router, heard } = rig();

    guard(router, "admin", () => {
      throw new RouterError(errorCodes.TRANSITION_CANCELLED);
    });

    await expect(outcome(() => router.start("/admin"))).resolves.toBe(
      errorCodes.TRANSITION_CANCELLED,
    );
    expect(heard).toStrictEqual(["start"]);
    await expect(outcome(() => router.navigate("login"))).resolves.toBe(
      "login",
    );

    router.dispose();
  });

  it("a navigation after the start settled is no part of it", async () => {
    const { router } = rig();

    guard(router, "admin", () => false);
    guard(router, "login", () => later(false));

    await expect(outcome(() => router.start("/admin"))).resolves.toBe(
      errorCodes.CANNOT_ACTIVATE,
    );
    await expect(outcome(() => router.navigate("login"))).resolves.toBe(
      errorCodes.CANNOT_ACTIVATE,
    );
    await expect(outcome(() => router.start("/about"))).resolves.toBe("about");

    router.dispose();
  });
});

describe("the address is read once the router runs (#3294)", () => {
  it("a route an onStart hook adds is matched", async () => {
    const { router, heard } = rig();

    router.usePlugin((own) => ({
      onStart: () => {
        getRoutesApi(own).add([{ name: "late", path: "/late" }]);
      },
    }));

    await expect(outcome(() => router.start("/late"))).resolves.toBe("late");
    expect(heard).toStrictEqual(["start", "late"]);

    router.dispose();
  });

  it.each(failures)(
    "a stop() from onStart rejects with CANCELLED, when %s",
    async (_label, { path, prepare }) => {
      const { router, heard } = rig();

      prepare(router);
      router.usePlugin((own) => ({
        onStart: () => {
          own.stop();
        },
      }));

      await expect(outcome(() => router.start(path))).resolves.toBe(
        errorCodes.TRANSITION_CANCELLED,
      );
      expect(router.isActive()).toBe(false);
      expect(heard).toStrictEqual(["start", "stop"]);

      router.dispose();
    },
  );

  it.each(ENDS)("a %s() from onStart: the address is not read", async (end) => {
    const { router } = rig();
    let reads = 0;

    getRoutesApi(router).add([
      {
        name: "entry",
        path: "/entry/:id",
        decodeParams: (channels) => {
          reads++;

          return channels;
        },
      },
    ]);
    router.usePlugin((own) => ({
      onStart: () => {
        own[end]();
      },
    }));

    await outcome(() => router.start("/entry/1"));

    expect(reads).toBe(0);

    router.dispose();
  });

  describe.each(POLARITIES)("allowNotFound: %s", (allowNotFound) => {
    it.each(ADDRESSES)(
      "a dispose() from onStart, at %s: ROUTER_DISPOSED",
      async (path) => {
        const { router, heard } = rig({ allowNotFound });

        router.usePlugin((own) => ({
          onStart: () => {
            own.dispose();
          },
        }));

        await expect(outcome(() => router.start(path))).resolves.toBe(
          errorCodes.ROUTER_DISPOSED,
        );
        expect(heard).toStrictEqual(["start", "stop"]);
      },
    );

    it("a dispose() while an interceptor waits: ROUTER_DISPOSED", async () => {
      const { router, heard } = rig({ allowNotFound });
      const { answer, open } = gate();

      getPluginApi(router).addInterceptor("start", async (next, path) => {
        await answer();

        return next(path);
      });

      const started = router.start("/login");

      router.dispose();
      open();

      await expect(started).rejects.toMatchObject({
        code: errorCodes.ROUTER_DISPOSED,
        message:
          "[router.start] the router was disposed during the start — dispose() is terminal",
      });
      expect(heard).toStrictEqual([]);
    });
  });
});
