/**
 * A hook field takes a FACTORY, `(router, getDependency) => hook`, and an async
 * function written in its place answers a thenable instead of the hook (#3113,
 * class #3109). The plugin refuses that answer at the factory's call, in the
 * form core's `runChecks` takes: a `TypeError`, logged as the factory's own
 * throw is, and the thenable consumed with its rejection's reason dropped.
 */

import { runInNewContext } from "node:vm";

import { createRouter } from "@real-router/core";
import { afterEach, describe, expect, it } from "vitest";

import { lifecyclePluginFactory } from "../../src";
import {
  flush,
  hookFailure,
  PLUGIN_CONTEXT,
  recordingLogger,
} from "../helpers";

import type { LifecycleHookFactory } from "../../src";
import type { Router } from "@real-router/core";

const boom = new Error("factory body failed");

// Its promise is another realm's, so `instanceof Promise` answers false.
const rejectInAnotherRealm = runInNewContext(
  "(reason) => Promise.reject(reason)",
) as (reason: unknown) => PromiseLike<never>;

/**
 * Runs `action` and lets it settle with Node's process-level fault listeners
 * — vitest's among them — swapped for a recorder.
 */
async function watchProcess(
  action: () => Promise<void>,
): Promise<{ unhandled: unknown[]; uncaught: unknown[] }> {
  const seen = { unhandled: [] as unknown[], uncaught: [] as unknown[] };
  const previousUnhandled = process.listeners("unhandledRejection");
  const previousUncaught = process.listeners("uncaughtException");
  const onUnhandled = (reason: unknown): void => {
    seen.unhandled.push(reason);
  };
  const onUncaught = (error: unknown): void => {
    seen.uncaught.push(error);
  };

  process.removeAllListeners("unhandledRejection");
  process.removeAllListeners("uncaughtException");
  process.on("unhandledRejection", onUnhandled);
  process.on("uncaughtException", onUncaught);

  try {
    await action();
  } finally {
    // Waited for even when `action` throws, so no rejection outlives the cell.
    await new Promise((resolve) => setTimeout(resolve, 20));
    process.off("unhandledRejection", onUnhandled);
    process.off("uncaughtException", onUncaught);

    for (const listener of previousUnhandled) {
      process.on("unhandledRejection", listener);
    }

    for (const listener of previousUncaught) {
      process.on("uncaughtException", listener);
    }
  }

  return seen;
}

let router: Router | undefined;

/** Navigates into `a`, whose `onEnter` is `factory`, `entries` times. */
async function enterWith(
  factory: unknown,
  entries = 1,
): Promise<{
  log: ReturnType<typeof recordingLogger>;
  seen: { unhandled: unknown[]; uncaught: unknown[] };
}> {
  const log = recordingLogger();

  router = createRouter(
    [
      { name: "home", path: "/" },
      { name: "a", path: "/a", onEnter: factory as LifecycleHookFactory },
    ],
    { defaultRoute: "home", logger: log.logger },
  );
  router.usePlugin(lifecyclePluginFactory());
  await router.start("/");

  const seen = await watchProcess(async () => {
    for (let entry = 0; entry < entries; entry++) {
      await router!.navigate("a");
      await router!.navigate("home");
    }

    await flush();
  });

  return { log, seen };
}

const thenableWith = (
  settle: (resolve: unknown, reject: (reason: unknown) => void) => void,
): PromiseLike<never> =>
  // eslint-disable-next-line unicorn/no-thenable -- a thenable that is not a Promise is the answer under test
  ({ then: settle }) as unknown as PromiseLike<never>;

const REJECTING: { shape: string; factory: () => unknown }[] = [
  {
    shape: "an async function that throws",
    factory: async () => {
      throw boom;
    },
  },
  {
    shape: "a function answering a rejected promise of another realm",
    factory: () => rejectInAnotherRealm(boom),
  },
  {
    shape: "a function answering an object whose `then` rejects",
    factory: () =>
      thenableWith((_resolve, reject) => {
        reject(boom);
      }),
  },
];

const REFUSED = new TypeError(
  `[@real-router/lifecycle-plugin] Async hook factories are not supported: the onEnter factory of route "a" returned a thenable. A hook factory returns its hook synchronously; an async hook is the function it returns.`,
);

describe("an async function written in place of a hook factory (#3113)", () => {
  afterEach(() => {
    router?.dispose();
    router = undefined;
  });

  it.each(REJECTING)(
    "$shape leaves no rejection unhandled",
    async ({ factory }) => {
      const { seen } = await enterWith(factory);

      expect(seen).toStrictEqual({ unhandled: [], uncaught: [] });
    },
  );

  it.each([
    ...REJECTING,
    {
      shape: "an async function that resolves a hook",
      factory: async () => () => {},
    },
  ])(
    "$shape is refused at the factory's call, as an async factory",
    async ({ factory }) => {
      const { log } = await enterWith(factory);

      expect(log.callback.mock.calls).toStrictEqual([
        ["error", PLUGIN_CONTEXT, hookFailure("onEnter", "a"), REFUSED],
      ]);
    },
  );

  it("the refusal is not cached: the next entry calls the factory again", async () => {
    let calls = 0;
    const { log } = await enterWith(async () => {
      calls += 1;

      throw boom;
    }, 2);

    expect(calls).toBe(2);
    expect(log.errors()).toStrictEqual([REFUSED, REFUSED]);
  });

  it("a factory's answer whose `then` throws on its read is logged with that error", async () => {
    const { log, seen } = await enterWith(() => ({
      // eslint-disable-next-line unicorn/no-thenable -- a `then` that throws on its read is the answer under test
      get then(): never {
        throw boom;
      },
    }));

    expect(log.errors()).toStrictEqual([boom]);
    expect(seen).toStrictEqual({ unhandled: [], uncaught: [] });
  });

  it("CONTROL — a factory that answers a hook compiles, and the hook runs", async () => {
    let ran = 0;
    const { log, seen } = await enterWith(() => () => {
      ran += 1;
    });

    expect(ran).toBe(1);
    expect(log.callback).not.toHaveBeenCalled();
    expect(seen).toStrictEqual({ unhandled: [], uncaught: [] });
  });

  it("a hook the factory answers is not read: a function with a callable `then` of its own compiles, and runs", async () => {
    let ran = 0;
    let reads = 0;
    const hook = (): void => {
      ran += 1;
    };

    // eslint-disable-next-line unicorn/no-thenable -- a function's own `then` is the slot under test
    Object.defineProperty(hook, "then", {
      get() {
        reads += 1;

        return () => {};
      },
    });

    const { log, seen } = await enterWith(() => hook);

    expect({ ran, reads }).toStrictEqual({ ran: 1, reads: 0 });
    expect(log.callback).not.toHaveBeenCalled();
    expect(seen).toStrictEqual({ unhandled: [], uncaught: [] });
  });
});
