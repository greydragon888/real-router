/**
 * What application code hands this package is adopted by core's rule,
 * `adoptThenable` (#3113, class #3109): one read of `then`, and a thenable is
 * consumed on every path.
 *
 * - `rscActionPluginFactory(getResult)`: an async `getResult` answers a
 *   thenable, and `start()` rejects with the plugin's `TypeError` — the
 *   thenable consumed, its rejection's reason dropped.
 * - A loader entry takes a FACTORY. An async function written in its place is
 *   refused by `usePlugin` at the factory's call, through `shared/ssr`, which
 *   `ssr-data-plugin` shares; that package holds the full table, and this file
 *   the cells that carry this package's prefix.
 */

import { runInNewContext } from "node:vm";

import { createRouter } from "@real-router/core";
import { afterEach, describe, expect, it } from "vitest";

import {
  rscActionPluginFactory,
  rscServerPluginFactory,
} from "@real-router/rsc-server-plugin";

import type { Router } from "@real-router/core";
import type {
  RscActionResult,
  RscLoaderFactoryMap,
} from "@real-router/rsc-server-plugin";

const boom = new Error("async body failed");

// Its promise is another realm's, so `instanceof Promise` answers false.
const rejectInAnotherRealm = runInNewContext(
  "(reason) => Promise.reject(reason)",
) as (reason: unknown) => PromiseLike<never>;

const wait = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Runs `action` and lets it settle with Node's process-level fault listeners
 * — vitest's among them — swapped for a recorder.
 */
async function watchProcess(
  action: () => Promise<void> | void,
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
    await wait(20);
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

const thenableWith = (
  settle: (resolve: unknown, reject: (reason: unknown) => void) => void,
): PromiseLike<never> =>
  // eslint-disable-next-line unicorn/no-thenable -- a thenable that is not a Promise is the value under test
  ({ then: settle }) as unknown as PromiseLike<never>;

const REJECTING: { shape: string; answer: () => unknown }[] = [
  {
    shape: "an async function that throws",
    answer: async () => {
      throw boom;
    },
  },
  {
    shape: "a function answering a rejected promise of another realm",
    answer: () => rejectInAnotherRealm(boom),
  },
  {
    shape: "a function answering an object whose `then` rejects",
    answer: () =>
      thenableWith((_resolve, reject) => {
        reject(boom);
      }),
  },
  {
    shape:
      "a function answering an array whose `then` follows a rejected promise",
    answer: () => {
      const rejected = Promise.reject(boom);

      return Object.assign([], {
        // eslint-disable-next-line unicorn/no-thenable -- an array that is a thenable is the value under test
        then: (
          resolve: (value: unknown) => void,
          reject: (reason: unknown) => void,
        ) => rejected.then(resolve, reject),
      });
    },
  },
];

describe("an async getResult (#3113)", () => {
  let router: Router;

  afterEach(() => {
    router.dispose();
  });

  async function startWith(getResult: () => unknown): Promise<unknown> {
    router = createRouter([{ name: "home", path: "/" }]);
    router.usePlugin(
      rscActionPluginFactory(getResult as () => RscActionResult | undefined),
    );

    return router.start("/").then(
      () => "resolved",
      (error: unknown) => error,
    );
  }

  it.each(REJECTING)(
    "$shape leaves no rejection unhandled",
    async ({ answer }) => {
      const seen = await watchProcess(async () => {
        await startWith(answer);
      });

      expect(seen).toStrictEqual({ unhandled: [], uncaught: [] });
    },
  );

  it.each([
    ...REJECTING,
    {
      shape: "a function with a callable `then`",
      answer: () =>
        Object.assign(() => {}, {
          // eslint-disable-next-line unicorn/no-thenable -- a callable thenable is the value under test
          then: (resolve: (value: unknown) => void) => {
            resolve({ returnValue: { ok: true, data: 1 } });
          },
        }),
    },
  ])("$shape is refused as a thenable", async ({ answer }) => {
    let outcome: unknown;

    const seen = await watchProcess(async () => {
      outcome = await startWith(answer);
    });

    expect(seen).toStrictEqual({ unhandled: [], uncaught: [] });
    expect(outcome).toStrictEqual(
      new TypeError(
        "[@real-router/rsc-server-plugin] getResult must return an RscActionResult object or undefined (got Promise/thenable — wire your action result synchronously)",
      ),
    );
  });

  it("an answer whose `then` throws on its read rejects the start with that error, as a getResult that throws does", async () => {
    let outcome: unknown;

    const seen = await watchProcess(async () => {
      outcome = await startWith(() => ({
        // eslint-disable-next-line unicorn/no-thenable -- a `then` that throws on its read is the answer under test
        get then(): never {
          throw boom;
        },
      }));
    });

    expect(outcome).toBe(boom);
    expect(seen).toStrictEqual({ unhandled: [], uncaught: [] });
  });
});

describe("an async function written in place of an RSC loader factory (#3113)", () => {
  let router: Router;

  afterEach(() => {
    router.dispose();
  });

  it.each(REJECTING)(
    "$shape is refused by usePlugin, and leaves no rejection unhandled",
    async ({ answer }) => {
      router = createRouter([{ name: "home", path: "/" }]);

      const seen = await watchProcess(() => {
        expect(() =>
          router.usePlugin(
            rscServerPluginFactory({
              home: answer as unknown as RscLoaderFactoryMap[string],
            }),
          ),
        ).toThrow(
          new TypeError(
            `[@real-router/rsc-server-plugin] Async loader factories are not supported: the factory for route "home" returned a thenable. A loader factory returns its loader synchronously; an async loader is the function it returns.`,
          ),
        );
      });

      expect(seen).toStrictEqual({ unhandled: [], uncaught: [] });
    },
  );
});
