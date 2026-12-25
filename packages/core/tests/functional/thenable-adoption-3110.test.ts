import vm from "node:vm";

import { describe, expect, it, vi } from "vitest";

import {
  createRouter,
  errorCodes,
  RouterError,
  UNKNOWN_ROUTE,
} from "@real-router/core";
import {
  getLifecycleApi,
  getPluginApi,
  getRoutesApi,
} from "@real-router/core/api";
import { adoptThenable } from "@real-router/core/utils";

import { captureSyncThrow } from "../helpers";
import {
  drifting,
  lateRejecting,
  nullProto,
  ownCall,
  settle,
  throwingThen,
  unreadable,
  watchProcess,
} from "../helpers/thenables";

import type { Route, Router } from "@real-router/core";
import type { LogCallback } from "@real-router/core/types";

/**
 * What application code returns to core may be a thenable, and core takes it by
 * one rule: one read of `then`, a promise of its own around the function read,
 * and the rejection reported where the same place reports a synchronous throw
 * (#3110, class #3109).
 */

const ROUTES: Route[] = [
  { name: "home", path: "/home" },
  { name: "admin", path: "/admin" },
];

type Logged = readonly unknown[];

function routerWithLog(callback?: LogCallback): {
  router: Router;
  logged: Logged[];
} {
  const logged: Logged[] = [];
  const router = createRouter(ROUTES, {
    logger: {
      level: "none",
      callbackIgnoresLevel: true,
      callback:
        callback ??
        ((level, context, message, ...args) => {
          logged.push([level, context, message, ...args]);
        }),
    },
  });

  return { router, logged };
}

describe("the fault watch the cells below rely on", () => {
  it("CONTROL — it sees a rejection left unhandled and a throw from a timer", async () => {
    const rejection = new Error("left unhandled");
    const thrown = new Error("thrown from a timer");

    const seen = await watchProcess(async () => {
      void Promise.reject(rejection);
      setTimeout(() => {
        throw thrown;
      }, 1);
    });

    expect(seen).toStrictEqual({ unhandled: [rejection], uncaught: [thrown] });
  });
});

/**
 * The calls that ask a guard synchronously and answer for its throw (G1, G2,
 * G4). `ask` registers `guard` where the call consults it and answers what the
 * call answered.
 */
const SYNC_CONSULTATIONS: readonly {
  place: string;
  call: string;
  guarded: string;
  ask: (router: Router, guard: () => unknown) => unknown;
}[] = [
  {
    place: "G1",
    call: "canNavigateTo",
    guarded: "admin",
    ask: (router, guard) => {
      getLifecycleApi(router).addActivateGuard("admin", () => guard as never);

      return router.canNavigateTo("admin");
    },
  },
  {
    place: "G2",
    call: "canNavigateTo",
    guarded: "home",
    ask: (router, guard) => {
      getLifecycleApi(router).addDeactivateGuard("home", () => guard as never);

      return router.canNavigateTo("admin");
    },
  },
  {
    place: "G4",
    call: "replace",
    guarded: "landing",
    ask: (router, guard) => {
      getRoutesApi(router).replace([
        { name: "landing", path: "/home", canActivate: () => guard as never },
        { name: "admin", path: "/admin" },
      ]);

      return router.getState()?.name;
    },
  },
];

/**
 * `navigateToNotFound` asks synchronously too (G3), and fails with what a guard
 * throws: the answer is the committed name, the refusal's code, or the throw.
 */
const askForNotFound = (router: Router, guard: () => unknown): unknown => {
  getLifecycleApi(router).addDeactivateGuard("home", () => guard as never);

  try {
    return router.navigateToNotFound("/nowhere").name;
  } catch (error: unknown) {
    return error instanceof RouterError ? error.code : error;
  }
};

async function consult(
  ask: (router: Router, guard: () => unknown) => unknown,
  guard: () => unknown,
): Promise<{
  answer: unknown;
  logged: Logged[];
  unhandled: unknown[];
  uncaught: unknown[];
}> {
  const { router, logged } = routerWithLog();
  let answer: unknown;

  await router.start("/home");
  logged.length = 0;

  const faults = await watchProcess(async () => {
    answer = ask(router, guard);
  });
  const result = { answer, logged: [...logged], ...faults };

  router.dispose();

  return result;
}

describe("a guard asked synchronously: its rejection is logged as its throw (#3110)", () => {
  it.each(SYNC_CONSULTATIONS)(
    "$place — $call",
    async ({ call, guarded, ask }) => {
      const failure = new Error("guard failure");

      const thrown = await consult(ask, () => {
        throw failure;
      });
      const rejected = await consult(ask, () => Promise.reject(failure));
      const unread = await consult(ask, () => unreadable(failure));

      // CONTROL: the throw is logged, so the comparison is not between two silences.
      expect(thrown).toMatchObject({
        logged: [
          [
            "warn",
            `router.${call}`,
            `Guard for "${guarded}" threw — treated as navigation-blocking (returned false)`,
            failure,
          ],
        ],
        unhandled: [],
        uncaught: [],
      });
      expect(rejected).toStrictEqual(thrown);
      expect(unread).toStrictEqual(thrown);
    },
  );

  it("CONTROL — the table holds the consultations that answer for a throw: G1, G2 and G4", () => {
    expect(SYNC_CONSULTATIONS).toHaveLength(3);
    expect(SYNC_CONSULTATIONS.map(({ place }) => place)).toStrictEqual([
      "G1",
      "G2",
      "G4",
    ]);
  });

  it("G3 — navigateToNotFound fails with a throw, and logs a rejection it cannot wait for as the guard's", async () => {
    const failure = new Error("guard failure");

    const thrown = await consult(askForNotFound, () => {
      throw failure;
    });
    const rejected = await consult(askForNotFound, () =>
      Promise.reject(failure),
    );
    const unread = await consult(askForNotFound, () => unreadable(failure));

    expect(thrown).toStrictEqual({
      answer: failure,
      logged: [
        [
          "error",
          "router.navigateToNotFound",
          "Unexpected navigation error",
          failure,
        ],
      ],
      unhandled: [],
      uncaught: [],
    });
    expect(unread).toStrictEqual(thrown);
    expect(rejected).toStrictEqual({
      answer: errorCodes.CANNOT_DEACTIVATE,
      logged: [
        [
          "warn",
          "router.navigateToNotFound",
          'Guard for "home" threw — treated as navigation-blocking (returned false)',
          failure,
        ],
      ],
      unhandled: [],
      uncaught: [],
    });
  });

  it("CONTROL — G4 lands on UNKNOWN_ROUTE when refused and on `landing` when allowed", async () => {
    const refused = await consult(SYNC_CONSULTATIONS[2].ask, () => false);
    const allowed = await consult(SYNC_CONSULTATIONS[2].ask, () => true);

    expect([refused.answer, allowed.answer]).toStrictEqual([
      UNKNOWN_ROUTE,
      "landing",
    ]);
  });

  it("a `then` that drifts is read once: the log names the guard's own error", async () => {
    const failure = new Error("guard failure");

    const consulted = await consult(SYNC_CONSULTATIONS[0].ask, () =>
      drifting(failure),
    );

    expect(consulted).toStrictEqual({
      answer: false,
      logged: [
        [
          "warn",
          "router.canNavigateTo",
          `Guard for "admin" threw — treated as navigation-blocking (returned false)`,
          failure,
        ],
      ],
      unhandled: [],
      uncaught: [],
    });
  });
});

/** Thenables a `then.call(…)` cannot run (X8). */
const UNCALLABLE_BY_CALL = [
  { form: "a `then` with a `call` of its own", make: ownCall },
  { form: "a `then` with a null prototype", make: nullProto },
];

/** Thenables HEAD's `start` path judged on one read and ran on another (X7). */
const INTERCEPTOR_ANSWERS = [
  { form: "a thenable outside Promises/A+", make: lateRejecting },
  { form: "a drifting rejection", make: drifting },
  { form: "a thenable whose `then` throws", make: throwingThen },
];

/** What a leave listener returns that is no thenable, each by its own arm. */
const LEAVE_NON_THENABLES = [
  { returned: "`null`", value: null },
  { returned: "a number", value: 5 },
  { returned: "an object without `then`", value: {} },
];

describe("each place takes a thenable by one read of `then` (#3110)", () => {
  it("CONTROL — the tables hold two hook forms, three interceptor answers and three leave answers", () => {
    expect(UNCALLABLE_BY_CALL).toHaveLength(2);
    expect(INTERCEPTOR_ANSWERS).toHaveLength(3);
    expect(LEAVE_NON_THENABLES).toHaveLength(3);
  });

  it.each(UNCALLABLE_BY_CALL)(
    "a plugin hook returning $form: its rejection reaches the listener log",
    async ({ make }) => {
      const failure = new Error("hook failure");
      const { router, logged } = routerWithLog();

      router.usePlugin(() => ({
        onStart: () => make(failure),
      }));

      const faults = await watchProcess(async () => {
        await router.start("/home");
      });

      expect({ logged, ...faults }).toStrictEqual({
        logged: [["error", "router", "Error in listener for $start:", failure]],
        unhandled: [],
        uncaught: [],
      });

      router.dispose();
    },
  );

  it("the log callback returning a drifting rejection: it is reported as its rejection", async () => {
    const failure = new Error("callback failure");
    const reported = vi.spyOn(console, "error").mockImplementation(() => {});
    const { router } = routerWithLog(() => drifting(failure));

    await router.start("/home");
    router.subscribe(() => {
      throw new Error("listener failure");
    });

    const faults = await watchProcess(async () => {
      await router.navigate("admin");
    });

    expect({ reported: reported.mock.calls, ...faults }).toStrictEqual({
      reported: [["[router] Error in async callback:", failure]],
      unhandled: [],
      uncaught: [],
    });

    reported.mockRestore();
    router.dispose();
  });

  it("a leave listener returning a drifting rejection: the navigation rejects with it", async () => {
    const failure = new Error("leave failure");
    const { router } = routerWithLog();
    let outcome: unknown = "pending";

    await router.start("/home");
    router.subscribeLeave(() => drifting(failure));

    const faults = await watchProcess(async () => {
      router.navigate("admin").then(
        () => {
          outcome = "resolved";
        },
        (error: unknown) => {
          outcome = error;
        },
      );
    });

    expect({ outcome, ...faults }).toStrictEqual({
      outcome: failure,
      unhandled: [],
      uncaught: [],
    });

    router.dispose();
  });

  it.each(LEAVE_NON_THENABLES)(
    "a leave listener returning $returned: the navigation does not wait and does not fail",
    async ({ value }) => {
      const { router } = routerWithLog();

      await router.start("/home");
      router.subscribeLeave(() => value as never);

      const navigation = router.navigate("admin");

      // Read before the first await: a navigation that waits is still on `home`.
      expect(router.getState()?.name).toBe("admin");
      await expect(navigation).resolves.toMatchObject({ name: "admin" });

      router.dispose();
    },
  );

  it("CONTROL — a leave listener returning a promise: the navigation waits for it", async () => {
    const { router } = routerWithLog();

    await router.start("/home");
    router.subscribeLeave(() => Promise.resolve());

    const navigation = router.navigate("admin");

    expect(router.getState()?.name).toBe("home");
    await expect(navigation).resolves.toMatchObject({ name: "admin" });

    router.dispose();
  });

  it("a guard in the walk answering a promise without a callable `then`: refused", async () => {
    const { router } = routerWithLog();
    let answer: unknown = Promise.resolve(true);

    getLifecycleApi(router).addActivateGuard(
      "admin",
      () => () => answer as never,
    );
    await router.start("/home");

    // CONTROL: the same promise with its `then` intact allows.
    await expect(router.navigate("admin")).resolves.toMatchObject({
      name: "admin",
    });

    await router.navigate("home");

    // eslint-disable-next-line unicorn/no-thenable -- a promise whose own `then` is not callable is the subject
    answer = Object.assign(Promise.resolve(true), { then: undefined });

    await expect(router.navigate("admin")).rejects.toMatchObject({
      code: errorCodes.CANNOT_ACTIVATE,
    });

    router.dispose();
  });

  it.each(INTERCEPTOR_ANSWERS)(
    "a `start` interceptor returning $form: start rejects with it, and the router starts again",
    async ({ make }) => {
      const failure = new Error("interceptor failure");
      const { router } = routerWithLog();
      const remove = getPluginApi(router).addInterceptor(
        "start",
        () => make(failure) as never,
      );
      let outcome: unknown = "pending";

      const faults = await watchProcess(async () => {
        const threw = captureSyncThrow(() => {
          router.start("/home").then(
            () => {
              outcome = "resolved";
            },
            (error: unknown) => {
              outcome = error;
            },
          );
        });

        if (threw !== undefined) {
          outcome = { threw };
        }
      });

      expect({ outcome, ...faults }).toStrictEqual({
        outcome: failure,
        unhandled: [],
        uncaught: [],
      });

      remove();

      await expect(router.start("/home")).resolves.toMatchObject({
        name: "home",
      });

      router.dispose();
    },
  );

  it("an async plugin factory: refused, and its rejection consumed", async () => {
    const { router } = routerWithLog();
    let refusal: unknown;

    const faults = await watchProcess(async () => {
      try {
        router.usePlugin((async () => {
          throw new Error("factory failure");
        }) as never);
      } catch (error: unknown) {
        refusal = error;
      }
    });

    expect({ refusal, ...faults }).toStrictEqual({
      refusal: expect.any(TypeError),
      unhandled: [],
      uncaught: [],
    });

    router.dispose();
  });
});

/**
 * The places that take an answer from application code, other than G1–G4,
 * each driven to where it takes `answer`, with what it then reports.
 */
const READ_THROW_PLACES: readonly {
  place: string;
  drive: (answer: () => unknown) => Promise<unknown>;
}[] = [
  {
    place: "a plugin hook",
    drive: async (answer) => {
      const { router, logged } = routerWithLog();

      router.usePlugin(() => ({ onStart: answer }));
      await router.start("/home");
      router.dispose();

      return logged;
    },
  },
  {
    place: "the log callback",
    drive: async (answer) => {
      const reported = vi.spyOn(console, "error").mockImplementation(() => {});
      const { router } = routerWithLog(answer);

      await router.start("/home");
      router.subscribe(() => {
        throw new Error("listener failure");
      });
      await router.navigate("admin");
      router.dispose();

      const calls = [...reported.mock.calls];

      reported.mockRestore();

      return calls;
    },
  },
  {
    place: "a leave listener",
    drive: async (answer) => {
      const { router } = routerWithLog();

      await router.start("/home");
      router.subscribeLeave(answer as never);

      const outcome = await router
        .navigate("admin")
        .catch((error: unknown) => error);

      router.dispose();

      return outcome;
    },
  },
  {
    place: "a `start` interceptor",
    drive: async (answer) => {
      const { router } = routerWithLog();

      getPluginApi(router).addInterceptor("start", answer as never);

      const outcome = await router
        .start("/home")
        .catch((error: unknown) => error);

      router.dispose();

      return outcome;
    },
  },
  {
    place: "a plugin factory",
    drive: async (answer) => {
      const { router } = routerWithLog();
      const outcome = captureSyncThrow(() => router.usePlugin(answer as never));

      router.dispose();

      return outcome;
    },
  },
  {
    place: "a plugin's teardown",
    drive: async (answer) => {
      const { router, logged } = routerWithLog();

      router.usePlugin(() => ({ teardown: answer }))();
      router.dispose();

      return logged;
    },
  },
  {
    place: "a check",
    drive: async (answer) => {
      const { router } = routerWithLog();

      getPluginApi(router).addCheck("buildPath:params", answer);

      const outcome = captureSyncThrow(() => router.buildPath("admin"));

      router.dispose();

      return outcome;
    },
  },
  {
    place: "a guard in the walk",
    drive: async (answer) => {
      const { router } = routerWithLog();

      getLifecycleApi(router).addActivateGuard("admin", () => answer as never);
      await router.start("/home");

      const outcome = await router
        .navigate("admin")
        .catch((error: unknown) => error);

      router.dispose();

      return outcome;
    },
  },
];

async function outcomeOf(
  drive: (answer: () => unknown) => Promise<unknown>,
  answer: () => unknown,
): Promise<{ outcome: unknown; unhandled: unknown[]; uncaught: unknown[] }> {
  let outcome: unknown;

  const faults = await watchProcess(async () => {
    outcome = await drive(answer);
  });

  return { outcome, ...faults };
}

describe("a read of `then` that throws is reported as a throw is (#3110)", () => {
  it("CONTROL — the table holds the eight places beside G1–G4", () => {
    expect(READ_THROW_PLACES).toHaveLength(8);
  });

  it.each(READ_THROW_PLACES)("$place", async ({ drive }) => {
    const failure = new Error("place failure");

    const thrown = await outcomeOf(drive, () => {
      throw failure;
    });
    const unread = await outcomeOf(drive, () => unreadable(failure));
    const quiet = await outcomeOf(drive, () => undefined);

    // CONTROL: the throw is reported, so the comparison is not between two silences.
    expect(thrown).not.toStrictEqual(quiet);
    expect(thrown).toMatchObject({ unhandled: [], uncaught: [] });
    expect(unread).toStrictEqual(thrown);
  });
});

/** Values that are not thenables, each by a different arm of the test. */
const NOT_THENABLE: readonly [string, unknown][] = [
  ["undefined", undefined],
  ["null", null],
  ["a number", 5],
  ["a string", "then"],
  ["a symbol", Symbol("then")],
  ["a plain object", {}],
  // eslint-disable-next-line unicorn/no-thenable -- a `then` that is not callable is the subject
  ["an object whose `then` is not callable", { then: 1 }],
];

describe("adoptThenable, as `@real-router/core/utils` publishes it (#3110)", () => {
  it("CONTROL — the table holds seven values that are not thenables", () => {
    expect(NOT_THENABLE).toHaveLength(7);
  });

  it.each(NOT_THENABLE)("%s answers undefined", (_label, value) => {
    expect(adoptThenable(value)).toBeUndefined();
  });

  it("a primitive is never read: a `then` planted on `Number.prototype` is not consulted", () => {
    let reads = 0;

    // eslint-disable-next-line unicorn/no-thenable -- the planted slot is the subject, removed below
    Object.defineProperty(Number.prototype, "then", {
      configurable: true,
      get() {
        reads += 1;

        return () => undefined;
      },
    });

    let answer: unknown;

    try {
      answer = adoptThenable(5);
    } finally {
      delete (Number.prototype as unknown as Record<string, unknown>).then;
    }

    expect({ answer, reads }).toStrictEqual({ answer: undefined, reads: 0 });
  });

  it("a function with a callable `then` is adopted", async () => {
    const thenable = Object.assign(() => undefined, {
      // eslint-disable-next-line unicorn/no-thenable -- a function carrying `then` is the subject
      then(resolve: (value: unknown) => void) {
        resolve("from a function");
      },
    });

    await expect(adoptThenable(thenable)).resolves.toBe("from a function");
  });

  it("`then` is read once, and the function read is the function called", async () => {
    let reads = 0;
    const thenable = new Proxy(
      {},
      {
        get(_target, key) {
          if (key !== "then") {
            return;
          }

          reads += 1;

          return (resolve: (value: unknown) => void) => {
            resolve(reads === 1 ? "first" : "later");
          };
        },
      },
    );

    await expect(adoptThenable(thenable)).resolves.toBe("first");
    expect(reads).toBe(1);
  });

  it("a read of `then` that throws throws out of the call", () => {
    const failure = new Error("then getter");
    const thenable = {
      // eslint-disable-next-line unicorn/no-thenable -- the throwing `then` slot is the subject
      get then(): never {
        throw failure;
      },
    };

    expect(() => adoptThenable(thenable)).toThrow(failure);
  });

  it("`then` runs before the call returns, and its own `call` is never read", async () => {
    let ran = false;
    let callReads = 0;
    const then = (resolve: (value: unknown) => void): void => {
      ran = true;
      resolve("called");
    };

    Object.defineProperty(then, "call", {
      get() {
        callReads += 1;

        return;
      },
    });

    // eslint-disable-next-line unicorn/no-thenable -- the `then` slot is the subject
    const adopted = adoptThenable({ then });

    expect({ ran, callReads }).toStrictEqual({ ran: true, callReads: 0 });
    await expect(adopted).resolves.toBe("called");
  });

  it("a throw from `then` rejects the promise, unless `then` called `resolve` or `reject` first", async () => {
    const failure = new Error("then call");
    let release: (value: unknown) => void = () => {};
    const inner = new Promise((resolve) => {
      release = resolve;
    });

    await expect(
      adoptThenable({
        // eslint-disable-next-line unicorn/no-thenable -- the `then` slot is the subject
        then() {
          throw failure;
        },
      }),
    ).rejects.toBe(failure);
    await expect(
      adoptThenable({
        // eslint-disable-next-line unicorn/no-thenable -- the `then` slot is the subject
        then(resolve: (value: unknown) => void) {
          resolve("settled");

          throw failure;
        },
      }),
    ).resolves.toBe("settled");

    // Resolved with a promise still pending: the throw is ignored, and the
    // adopted promise follows that inner one.
    let state = "pending";
    const following = adoptThenable({
      // eslint-disable-next-line unicorn/no-thenable -- the `then` slot is the subject
      then(resolve: (value: unknown) => void) {
        resolve(inner);

        throw failure;
      },
    });

    following?.then(
      () => {
        state = "fulfilled";
      },
      () => {
        state = "rejected";
      },
    );
    await settle();

    expect(state).toBe("pending");

    release("late");

    await expect(following).resolves.toBe("late");
  });

  it("a promise from another realm is adopted", async () => {
    const foreign: unknown = vm.runInNewContext("Promise.resolve('foreign')");

    expect(foreign).not.toBeInstanceOf(Promise);
    await expect(adoptThenable(foreign)).resolves.toBe("foreign");
  });

  it("a global `Promise` replaced after core loads does not construct the promise", () => {
    const Platform = Promise;

    class Replaced<T> extends Platform<T> {}

    let adopted: unknown;

    globalThis.Promise = Replaced;

    try {
      adopted = adoptThenable(Platform.resolve(1));
    } finally {
      globalThis.Promise = Platform;
    }

    expect(Object.getPrototypeOf(adopted)).toBe(Platform.prototype);
  });

  it("a global `Promise` replaced before core loads does not construct the promise either", async () => {
    const Platform = Promise;

    class Replaced<T> extends Platform<T> {}

    const fresh = await (async () => {
      vi.resetModules();
      globalThis.Promise = Replaced;

      try {
        return await import("@real-router/core/utils");
      } finally {
        globalThis.Promise = Platform;
      }
    })();

    // CONTROL: the module was evaluated again, under the replaced global.
    expect(fresh.adoptThenable).not.toBe(adoptThenable);
    expect(
      Object.getPrototypeOf(fresh.adoptThenable(Platform.resolve(1))),
    ).toBe(Platform.prototype);
  });
});
