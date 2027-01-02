import { describe, expect, it } from "vitest";

import { createRouter, errorCodes, RouterError } from "@real-router/core";
import { getLifecycleApi, getPluginApi } from "@real-router/core/api";

import { labelOf } from "../../helpers";

import type { Route, Router, State } from "@real-router/core";

/**
 * A guard that waits on work another navigation started — a request
 * deduplicated across navigations, or that navigation's own promise — receives
 * that navigation's END when it is cancelled: what core aborted its signal
 * with, or what its promise rejected with. That is not THIS navigation's quiet
 * cancel (#933): the navigation still running fails visibly, `CANNOT_ACTIVATE`
 * or `CANNOT_DEACTIVATE` with a `TRANSITION_ERROR`, instead of leaving through
 * `TRANSITION_CANCEL`.
 *
 * The CONTROLS hold #933 itself: a guard's own `RouterError(TRANSITION_CANCELLED)`
 * is still a quiet cancel, and so is the end of its OWN navigation. An
 * `AbortError` on the navigation still running is a failure like any other
 * rejection, whoever minted it: the guard, someone else's request, a caller
 * that aborted its `opts.signal` without a reason.
 *
 * A value the APPLICATION handed in is never another navigation's end,
 * whichever navigation ended with it — the reason a caller aborted its
 * `opts.signal` with, one cancel a guard throws on every navigation — so a
 * `RouterError(TRANSITION_CANCELLED)` among them is a quiet cancel wherever it
 * comes back.
 */

type Cell =
  | "request rejects with the superseded navigation's signal reason"
  | "the same reason, thrown synchronously"
  | "the superseded navigation's own promise"
  | "a canDeactivate guard on the request";

type Control =
  | "a request of its own, nothing cancels it"
  | "the request rejects a plain Error"
  | "its own RouterError(TRANSITION_CANCELLED), rejected"
  | "its own RouterError(TRANSITION_CANCELLED), thrown"
  | "the RouterError(TRANSITION_CANCELLED) the superseded navigation's caller aborted it with (the caller's own)";

type Abort =
  | "its own AbortError"
  | "a fresh AbortError from the request (no identity)"
  | "the AbortError the superseded navigation's caller aborted it with, giving no reason";

const CELLS: readonly Cell[] = [
  "request rejects with the superseded navigation's signal reason",
  "the same reason, thrown synchronously",
  "the superseded navigation's own promise",
  "a canDeactivate guard on the request",
];

const CONTROLS: readonly Control[] = [
  "a request of its own, nothing cancels it",
  "the request rejects a plain Error",
  "its own RouterError(TRANSITION_CANCELLED), rejected",
  "its own RouterError(TRANSITION_CANCELLED), thrown",
  "the RouterError(TRANSITION_CANCELLED) the superseded navigation's caller aborted it with (the caller's own)",
];

const ABORTS: readonly Abort[] = [
  "its own AbortError",
  "a fresh AbortError from the request (no identity)",
  "the AbortError the superseded navigation's caller aborted it with, giving no reason",
];

const tick = (ms = 0): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

interface Run {
  readonly first: unknown;
  readonly second: unknown;
  /** What `p`'s caller was rejected with. */
  readonly failure: unknown;
  readonly state: string | undefined;
  readonly log: string[];
}

/**
 * `p0` starts a request bound to its signal; `p` supersedes it and waits on
 * whatever `wait` hands its guard. The request settles the way `settleOnAbort`
 * says once `p0`'s signal aborts. Its timer is a fallback the abort always
 * beats, so it outlasts a stall of the test process under load.
 */
async function supersede(options: {
  readonly settleOnAbort: (signal: AbortSignal) => unknown;
  readonly wait: (shared: {
    readonly request: Promise<boolean>;
    readonly first: Promise<State>;
    readonly rejection: () => unknown;
    readonly signal: AbortSignal | undefined;
  }) => boolean | Promise<boolean>;
  readonly phase?: "canActivate" | "canDeactivate";
  readonly callerAborts?: boolean;
  /** What the caller aborts `p0`'s `opts.signal` with: nothing gives the platform's `AbortError`. */
  readonly callerReason?: unknown;
}): Promise<Run> {
  let request: Promise<boolean> | undefined;
  let rejection: unknown;
  let first: Promise<State> | undefined;

  const requestGuard = (): ((
    toState: State,
    fromState: State | undefined,
    signal?: AbortSignal,
  ) => Promise<boolean>) => {
    return (_toState, _fromState, signal) => {
      request = new Promise<boolean>((resolve, reject) => {
        const timer = setTimeout(() => {
          resolve(true);
        }, 1000);

        signal?.addEventListener(
          "abort",
          () => {
            clearTimeout(timer);
            rejection = options.settleOnAbort(signal);
            reject(rejection);
          },
          { once: true },
        );
      });
      request.catch(() => {});

      return request;
    };
  };

  const waiting = (): ((
    toState: State,
    fromState: State | undefined,
    signal?: AbortSignal,
  ) => boolean | Promise<boolean>) => {
    // Only `p` waits: leaving `x` for `p0` is how `p0` gets to start the request.
    return (toState, _fromState, signal) =>
      toState.name !== "p" ||
      options.wait({
        request: request!,

        first: first!,
        rejection: () => rejection,
        signal,
      });
  };

  const routes: Route[] =
    options.phase === "canDeactivate"
      ? [
          { name: "home", path: "/" },
          { name: "p0", path: "/p0", canActivate: requestGuard },
          { name: "p", path: "/p" },
          { name: "x", path: "/x", canDeactivate: waiting },
        ]
      : [
          { name: "home", path: "/" },
          { name: "p0", path: "/p0", canActivate: requestGuard },
          { name: "p", path: "/p", canActivate: waiting },
        ];
  const router: Router = createRouter(routes, { defaultRoute: "home" });
  const log: string[] = [];

  await router.start(options.phase === "canDeactivate" ? "/x" : "/");

  router.usePlugin(() => ({
    onTransitionStart: (toState: State) => log.push(`START:${toState.name}`),
    onTransitionSuccess: (toState: State) =>
      log.push(`SUCCESS:${toState.name}`),
    onTransitionCancel: (toState: State) => log.push(`CANCEL:${toState.name}`),
    onTransitionError: (
      toState: State | undefined,
      _fromState: State | undefined,
      error: unknown,
    ) => log.push(`ERROR:${toState?.name}:${labelOf(error)}`),
  }));

  const controller = new AbortController();

  first = router.navigate(
    "p0",
    {},
    undefined,
    options.callerAborts ? { signal: controller.signal } : {},
  );

  const firstOutcome = first.then(() => "resolved").catch(labelOf);

  await tick();

  if (options.callerAborts) {
    controller.abort(options.callerReason);
    await firstOutcome;
  }

  let failure: unknown;
  const second = await router
    .navigate("p")
    .then(() => "resolved")
    .catch((error: unknown) => {
      failure = error;

      return labelOf(error);
    });

  await tick(40);

  const run: Run = {
    first: await firstOutcome,
    second,
    failure,
    state: router.getState()?.name,
    log,
  };

  router.dispose();

  return run;
}

const reasonOf = (signal: AbortSignal): unknown => signal.reason;

function runCell(cell: Cell): Promise<Run> {
  switch (cell) {
    case "request rejects with the superseded navigation's signal reason": {
      return supersede({
        settleOnAbort: reasonOf,
        wait: ({ request }) => request.then(() => true),
      });
    }
    case "the same reason, thrown synchronously": {
      return supersede({
        settleOnAbort: reasonOf,
        wait: ({ rejection }) => {
          throw rejection();
        },
      });
    }
    case "the superseded navigation's own promise": {
      return supersede({
        settleOnAbort: reasonOf,
        wait: ({ first }) => first.then(() => true),
      });
    }
    case "a canDeactivate guard on the request": {
      return supersede({
        settleOnAbort: reasonOf,
        phase: "canDeactivate",
        wait: ({ request }) => request.then(() => true),
      });
    }
  }
}

describe("a guard waiting on another navigation's work fails when that navigation is cancelled", () => {
  it("the cell tables hold each cell once", () => {
    expect(CELLS).toHaveLength(new Set(CELLS).size);
    expect(CONTROLS).toHaveLength(new Set(CONTROLS).size);
    expect(ABORTS).toHaveLength(new Set(ABORTS).size);
    expect(CELLS.length + CONTROLS.length + ABORTS.length).toBe(12);
  });

  it.each(CELLS)(
    "%s: TRANSITION_ERROR, not TRANSITION_CANCEL",
    async (cell) => {
      const run = await runCell(cell);
      const code =
        cell === "a canDeactivate guard on the request"
          ? errorCodes.CANNOT_DEACTIVATE
          : errorCodes.CANNOT_ACTIVATE;
      const stayedOn =
        cell === "a canDeactivate guard on the request" ? "x" : "home";

      expect(run.first).toBe(errorCodes.TRANSITION_CANCELLED);
      expect(run.second).toBe(code);
      expect(run.log).toStrictEqual([
        "START:p0",
        "CANCEL:p0",
        "START:p",
        `ERROR:p:${code}`,
      ]);
      expect(run.state).toBe(stayedOn);
    },
  );
});

describe("controls — a guard's own cancellation is still a quiet cancel (#933)", () => {
  const quietly = ["START:p0", "CANCEL:p0", "START:p", "CANCEL:p"];

  it.each(CONTROLS)("%s", async (control) => {
    let run: Run;

    switch (control) {
      case "a request of its own, nothing cancels it": {
        run = await supersede({
          settleOnAbort: reasonOf,
          wait: () =>
            new Promise<boolean>((resolve) =>
              setTimeout(() => {
                resolve(true);
              }, 5),
            ),
        });

        expect(run.second).toBe("resolved");
        expect(run.log.at(-1)).toBe("SUCCESS:p");

        return;
      }
      case "the request rejects a plain Error": {
        const boom = new Error("boom");

        run = await supersede({
          settleOnAbort: () => boom,
          wait: ({ request }) => request.then(() => true),
        });

        expect(run.failure).toBe(boom);
        expect(run.log.at(-1)).toBe("ERROR:p:Error");

        return;
      }
      case "its own RouterError(TRANSITION_CANCELLED), rejected": {
        run = await supersede({
          settleOnAbort: reasonOf,
          wait: () =>
            Promise.reject(new RouterError(errorCodes.TRANSITION_CANCELLED)),
        });

        break;
      }
      case "its own RouterError(TRANSITION_CANCELLED), thrown": {
        run = await supersede({
          settleOnAbort: reasonOf,
          wait: () => {
            throw new RouterError(errorCodes.TRANSITION_CANCELLED);
          },
        });

        break;
      }
      case "the RouterError(TRANSITION_CANCELLED) the superseded navigation's caller aborted it with (the caller's own)": {
        run = await supersede({
          settleOnAbort: reasonOf,
          callerAborts: true,
          callerReason: new RouterError(errorCodes.TRANSITION_CANCELLED),
          wait: ({ request }) => request.then(() => true),
        });

        break;
      }
    }

    expect(run.second).toBe(errorCodes.TRANSITION_CANCELLED);
    expect(run.log).toStrictEqual(quietly);
    expect(run.state).toBe("home");
  });

  it("its own navigation's end: a request bound to its own signal, superseded while the guard waits", async () => {
    const router = createRouter([
      { name: "home", path: "/" },
      { name: "q", path: "/q" },
      {
        name: "p",
        path: "/p",
        canActivate: () => (_toState, _fromState, signal) =>
          new Promise<boolean>((_resolve, reject) => {
            signal?.addEventListener(
              "abort",
              () => {
                reject(signal.reason as Error);
              },
              { once: true },
            );
          }),
      },
    ]);
    const log: string[] = [];

    await router.start("/");

    router.usePlugin(() => ({
      onTransitionStart: (toState: State) => log.push(`START:${toState.name}`),
      onTransitionSuccess: (toState: State) =>
        log.push(`SUCCESS:${toState.name}`),
      onTransitionCancel: (toState: State) =>
        log.push(`CANCEL:${toState.name}`),
      onTransitionError: (toState: State | undefined) =>
        log.push(`ERROR:${toState?.name}`),
    }));

    const own = router
      .navigate("p")
      .then(() => "resolved")
      .catch(labelOf);

    await tick();

    const next = await router
      .navigate("q")
      .then(() => "resolved")
      .catch(labelOf);

    await expect(own).resolves.toBe(errorCodes.TRANSITION_CANCELLED);
    expect(next).toBe("resolved");
    expect(log).toStrictEqual(["START:p", "CANCEL:p", "START:q", "SUCCESS:q"]);

    router.dispose();
  });
});

describe("an AbortError on the navigation still running is a failure, whoever minted it", () => {
  it.each(ABORTS)(
    "%s: a failure of the navigation still running, TRANSITION_ERROR",
    async (abort) => {
      let run: Run;

      switch (abort) {
        case "its own AbortError": {
          run = await supersede({
            settleOnAbort: reasonOf,
            wait: () =>
              Promise.reject(new DOMException("aborted", "AbortError")),
          });

          break;
        }
        case "a fresh AbortError from the request (no identity)": {
          run = await supersede({
            settleOnAbort: () => new DOMException("aborted", "AbortError"),
            wait: ({ request }) => request.then(() => true),
          });

          break;
        }
        case "the AbortError the superseded navigation's caller aborted it with, giving no reason": {
          run = await supersede({
            settleOnAbort: reasonOf,
            callerAborts: true,
            wait: ({ request }) => request.then(() => true),
          });

          break;
        }
      }

      expect(run.first).toBe(errorCodes.TRANSITION_CANCELLED);
      expect(run.second).toBe("AbortError");
      expect(run.log).toStrictEqual([
        "START:p0",
        "CANCEL:p0",
        "START:p",
        "ERROR:p:AbortError",
      ]);
      expect(run.state).toBe("home");
    },
  );
});

describe("the promise of a navigation that failed on the synchronous arc", () => {
  it("a redirect target's guard waiting on the redirecting navigation's promise fails", async () => {
    let first: Promise<State> | undefined;
    const router = createRouter([
      { name: "home", path: "/" },
      {
        name: "p0",
        path: "/p0",
        canActivate: (r) => () => {
          void r.navigate("p").catch(() => {});

          return false;
        },
      },
      {
        name: "p",
        path: "/p",
        // Asks after a microtask: `first` is assigned once `navigate("p0")`
        // returns, which is after this guard was called.
        canActivate: () => async () => {
          await Promise.resolve();

          return first!.then(() => true);
        },
      },
    ]);
    const log: string[] = [];

    await router.start("/");

    router.usePlugin(() => ({
      onTransitionStart: (toState: State) => log.push(`START:${toState.name}`),
      onTransitionSuccess: (toState: State) =>
        log.push(`SUCCESS:${toState.name}`),
      onTransitionCancel: (toState: State) =>
        log.push(`CANCEL:${toState.name}`),
      onTransitionError: (
        toState: State | undefined,
        _fromState: State | undefined,
        error: unknown,
      ) => log.push(`ERROR:${toState?.name}:${labelOf(error)}`),
    }));

    first = router.navigate("p0");

    await expect(first).rejects.toMatchObject({
      code: errorCodes.TRANSITION_CANCELLED,
    });

    await tick();

    expect(log).toStrictEqual([
      "START:p0",
      "CANCEL:p0",
      "START:p",
      `ERROR:p:${errorCodes.CANNOT_ACTIVATE}`,
    ]);
    expect(router.getState()?.name).toBe("home");

    router.dispose();
  });
});

describe("a navigation refused before it starts has an end too", () => {
  /** A navigation the router refuses with no start, and the code it refuses with. */
  const REFUSED: readonly (readonly [
    label: string,
    code: string,
    ask: (router: Router) => Promise<State>,
  ])[] = [
    [
      "the state already current, from a plugin",
      errorCodes.SAME_STATES,
      (r) => getPluginApi(r).navigateToState(r.getState()!),
    ],
    [
      "a route the tree lacks",
      errorCodes.ROUTE_NOT_FOUND,
      (r) => r.navigate("gone"),
    ],
    [
      "a default the router lacks",
      errorCodes.ROUTE_NOT_FOUND,
      (r) => r.navigateToDefault(),
    ],
  ];

  /** The application code a navigation from `home` to `p` waits on. */
  const WAITING: readonly (readonly [
    label: string,
    code: string,
    install: (router: Router, wait: () => Promise<boolean>) => void,
  ])[] = [
    [
      "canActivate",
      errorCodes.CANNOT_ACTIVATE,
      (r, wait) => {
        getLifecycleApi(r).addActivateGuard("p", () => wait);
      },
    ],
    [
      "canDeactivate",
      errorCodes.CANNOT_DEACTIVATE,
      (r, wait) => {
        getLifecycleApi(r).addDeactivateGuard("home", () => wait);
      },
    ],
    [
      "a leave listener",
      errorCodes.CANNOT_DEACTIVATE,
      (r, wait) => {
        // The dispatch that calls it refuses a navigation; a later task does not.
        r.subscribeLeave(async () => {
          await tick();
          await wait();
        });
      },
    ],
  ];

  it("the tables register their cells", () => {
    expect(REFUSED).toHaveLength(3);
    expect(WAITING).toHaveLength(3);
  });

  describe.each(WAITING)("%s waits on it", (_waiting, refusal, install) => {
    it.each(REFUSED)(
      "%s: the navigation still running is refused on a copy",
      async (_refused, code, ask) => {
        const router = createRouter([
          { name: "home", path: "/" },
          { name: "p", path: "/p" },
        ]);
        const log: string[] = [];
        let end: unknown;

        await router.start("/");
        install(router, () =>
          ask(router).then(
            () => true,
            (error: unknown) => {
              end = error;

              throw error;
            },
          ),
        );
        router.usePlugin(() => ({
          onTransitionStart: (toState: State) =>
            log.push(`START:${toState.name}`),
          onTransitionCancel: (toState: State) =>
            log.push(`CANCEL:${toState.name}`),
          onTransitionError: (
            _toState: State | undefined,
            _fromState: State | undefined,
            error: unknown,
          ) => log.push(`ERROR:${labelOf(error)}`),
        }));

        const failure: unknown = await router
          .navigate("p")
          .catch((error: unknown) => error);

        expect(end).toMatchObject({ code });
        expect(failure).toMatchObject({ code: refusal });
        expect(failure).not.toBe(end);
        expect(log).toStrictEqual([
          "START:p",
          `ERROR:${code}`,
          `ERROR:${refusal}`,
        ]);
        expect(router.getState()?.name).toBe("home");

        router.dispose();
      },
    );

    // The application's own call for the page shown ends the navigation (#3513).
    it("the state already current: the navigation still running is cancelled", async () => {
      const router = createRouter([
        { name: "home", path: "/" },
        { name: "p", path: "/p" },
      ]);
      const log: string[] = [];

      await router.start("/");
      install(router, () => router.navigate("home").then(() => true));
      router.usePlugin(() => ({
        onTransitionStart: (toState: State) =>
          log.push(`START:${toState.name}`),
        onTransitionCancel: (toState: State) =>
          log.push(`CANCEL:${toState.name}`),
        onTransitionError: (
          _toState: State | undefined,
          _fromState: State | undefined,
          error: unknown,
        ) => log.push(`ERROR:${labelOf(error)}`),
      }));

      await expect(router.navigate("p")).rejects.toMatchObject({
        code: errorCodes.TRANSITION_CANCELLED,
      });
      expect(log).toStrictEqual([
        "START:p",
        `ERROR:${errorCodes.SAME_STATES}`,
        "CANCEL:p",
      ]);
      expect(router.getState()?.name).toBe("home");

      router.dispose();
    });
  });
});

describe("a start() that failed has an end too", () => {
  /** A router whose `start()` rejects, and the code it rejects with. */
  const STARTS: readonly (readonly [
    label: string,
    code: string,
    boot: () => Promise<State>,
  ])[] = [
    [
      "on a path no route matches",
      errorCodes.ROUTE_NOT_FOUND,
      () =>
        createRouter([{ name: "x", path: "/x" }], {
          allowNotFound: false,
        }).start("/nope"),
    ],
    [
      "stopped while its guard was asked",
      errorCodes.TRANSITION_CANCELLED,
      () => {
        const child = createRouter([
          {
            name: "x",
            path: "/x",
            canActivate: () => () => new Promise<boolean>(() => {}),
          },
        ]);
        const booted = child.start("/x");

        child.stop();

        return booted;
      },
    ],
    [
      "disposed while its interceptor waited",
      errorCodes.ROUTER_DISPOSED,
      () => {
        const child = createRouter([{ name: "x", path: "/x" }]);

        getPluginApi(child).addInterceptor("start", async (next, path) => {
          await Promise.resolve();

          return next(path);
        });

        const booted = child.start("/x");

        child.dispose();

        return booted;
      },
    ],
    [
      "replaced by a new start() before its interceptor tried another page",
      errorCodes.TRANSITION_CANCELLED,
      () => {
        const child = createRouter([
          { name: "home", path: "/" },
          { name: "x", path: "/x", canActivate: () => () => false },
        ]);

        getPluginApi(child).addInterceptor("start", (next, path) =>
          next(path).catch(async () => {
            await child.start("/");

            return next("/");
          }),
        );

        return child.start("/x");
      },
    ],
  ];

  it("the table registers its cells", () => {
    expect(STARTS).toHaveLength(4);
  });

  it.each(STARTS)(
    "%s: a navigation whose guard waits on it is refused on a copy",
    async (_label, code, boot) => {
      const booted = boot();
      const end: unknown = await booted.catch((error: unknown) => error);
      const log: string[] = [];
      const router = createRouter([
        { name: "home", path: "/" },
        {
          name: "p",
          path: "/p",
          canActivate: () => () => booted.then(() => true),
        },
      ]);

      await router.start("/");
      router.usePlugin(() => ({
        onTransitionCancel: (toState: State) =>
          log.push(`CANCEL:${toState.name}`),
        onTransitionError: (
          _toState: State | undefined,
          _fromState: State | undefined,
          error: unknown,
        ) => log.push(`ERROR:${labelOf(error)}`),
      }));

      const failure: unknown = await router
        .navigate("p")
        .catch((error: unknown) => error);

      expect(end).toMatchObject({ code });
      expect(failure).toMatchObject({ code: errorCodes.CANNOT_ACTIVATE });
      expect(failure).not.toBe(end);
      expect(log).toStrictEqual([`ERROR:${errorCodes.CANNOT_ACTIVATE}`]);

      router.dispose();
    },
  );
});

describe("a call refused because its router is not running, or is already, is no navigation's end", () => {
  const child = (): Router => createRouter([{ name: "x", path: "/x" }]);

  /** A call its router refuses before any navigation, and the code it refuses with. */
  const REFUSING: readonly (readonly [
    label: string,
    code: string,
    build: () => Promise<() => Promise<State>>,
  ])[] = [
    [
      "navigate() on a router never started",
      errorCodes.ROUTER_NOT_STARTED,
      async () => {
        const router = child();

        return () => router.navigate("x");
      },
    ],
    [
      "navigate() while start() has not reached its navigation",
      errorCodes.ROUTER_NOT_STARTED,
      async () => {
        const router = child();

        getPluginApi(router).addInterceptor(
          "start",
          () => new Promise<State>(() => {}),
        );
        void router.start("/x");

        return () => router.navigate("x");
      },
    ],
    [
      "start() on a started router",
      errorCodes.ROUTER_ALREADY_STARTED,
      async () => {
        const router = child();

        await router.start("/x");

        return () => router.start("/x");
      },
    ],
  ];

  it("the table registers its cells", () => {
    expect(REFUSING).toHaveLength(3);
  });

  it.each(REFUSING)(
    "%s: a guard that passes the refusal on fails with that object, each time",
    async (_label, code, build) => {
      const ask = await build();
      const refusal: unknown = await ask().catch((error: unknown) => error);
      const router = createRouter([
        { name: "home", path: "/" },
        {
          name: "p",
          path: "/p",
          canActivate: () => () => ask().then(() => true),
        },
      ]);

      await router.start("/");

      expect(refusal).toMatchObject({ code });
      await expect(router.navigate("p")).rejects.toBe(refusal);
      await expect(router.navigate("p")).rejects.toBe(refusal);

      router.dispose();
    },
  );
});

describe("a value the application handed in stays its own, whichever navigation ended with it", () => {
  /** Two navigations to `p`, whose guard `raise` decides; the log of both. */
  async function twice(
    raise: () => boolean | Promise<boolean>,
    before?: (router: Router) => Promise<void>,
  ): Promise<{ codes: unknown[]; log: string[] }> {
    const router = createRouter([
      { name: "home", path: "/" },
      {
        name: "slow",
        path: "/slow",
        canActivate: () => () => new Promise<boolean>(() => {}),
      },
      { name: "p", path: "/p", canActivate: () => raise },
    ]);
    const log: string[] = [];

    await router.start("/");
    await before?.(router);

    router.usePlugin(() => ({
      onTransitionCancel: (toState: State) =>
        log.push(`CANCEL:${toState.name}`),
      onTransitionError: (
        toState: State | undefined,
        _fromState: State | undefined,
        error: unknown,
      ) => log.push(`ERROR:${toState?.name}:${labelOf(error)}`),
    }));

    const codes = [
      await router.navigate("p").catch(labelOf),
      await router.navigate("p").catch(labelOf),
    ];

    router.dispose();

    return { codes, log };
  }

  const quietTwice = {
    codes: [errorCodes.TRANSITION_CANCELLED, errorCodes.TRANSITION_CANCELLED],
    log: ["CANCEL:p", "CANCEL:p"],
  };

  it("one RouterError(TRANSITION_CANCELLED) a guard throws on every navigation", async () => {
    const cancel = new RouterError(errorCodes.TRANSITION_CANCELLED);

    await expect(
      twice(() => {
        throw cancel;
      }),
    ).resolves.toStrictEqual(quietTwice);
  });

  it("one RouterError(TRANSITION_CANCELLED) a guard rejects with on every navigation", async () => {
    const cancel = new RouterError(errorCodes.TRANSITION_CANCELLED);

    await expect(twice(() => Promise.reject(cancel))).resolves.toStrictEqual(
      quietTwice,
    );
  });

  /**
   * Two navigations to `p` whose guard asks a session signal, after the
   * application passed that signal to a navigation to `slow` and aborted it
   * with `reason` — nothing gives the platform's `AbortError`.
   */
  function afterSessionAbort(
    reason?: unknown,
  ): Promise<{ codes: unknown[]; log: string[] }> {
    const session = new AbortController();

    return twice(
      () => {
        session.signal.throwIfAborted();

        return true;
      },
      async (router) => {
        const slow = router
          .navigate("slow", {}, undefined, { signal: session.signal })
          .catch(labelOf);

        await tick();
        session.abort(reason);

        await expect(slow).resolves.toBe(errorCodes.TRANSITION_CANCELLED);
      },
    );
  }

  it("the RouterError(TRANSITION_CANCELLED) a signal the application passed to an earlier navigation was aborted with", async () => {
    await expect(
      afterSessionAbort(new RouterError(errorCodes.TRANSITION_CANCELLED)),
    ).resolves.toStrictEqual(quietTwice);
  });

  it("the AbortError of such a signal aborted without a reason fails every navigation it comes back to", async () => {
    await expect(afterSessionAbort()).resolves.toStrictEqual({
      codes: ["AbortError", "AbortError"],
      log: ["ERROR:p:AbortError", "ERROR:p:AbortError"],
    });
  });
});
