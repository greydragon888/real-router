import { createRouter } from "@real-router/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createActiveNameSelector, createRouteSource } from "../../src";
import { captureAsyncRethrows } from "../helpers";

import type { Router } from "@real-router/core";

const wait = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

/**
 * Runs `action` with Node's `unhandledRejection` listeners — vitest's among
 * them — swapped for a recorder, and the re-throws of this package diverted by
 * `captureAsyncRethrows`.
 */
async function watch(
  action: () => Promise<void>,
): Promise<{ rethrown: unknown[]; scheduled: number; unhandled: unknown[] }> {
  const unhandled: unknown[] = [];
  const previous = process.listeners("unhandledRejection");
  const onUnhandled = (reason: unknown): void => {
    unhandled.push(reason);
  };
  const rethrows = captureAsyncRethrows();
  let scheduled = 0;

  process.removeAllListeners("unhandledRejection");
  process.on("unhandledRejection", onUnhandled);

  try {
    await action();
  } finally {
    // Waited for even when `action` throws, so no rejection outlives the cell.
    await wait(20);
    // Read before `restore`, which clears the spy's calls.
    scheduled = rethrows.scheduled();
    rethrows.restore();
    process.off("unhandledRejection", onUnhandled);

    for (const listener of previous) {
      process.on("unhandledRejection", listener);
    }
  }

  return { rethrown: rethrows.errors, scheduled, unhandled };
}

const failure = new Error("listener failed");

/** What a listener answers; the listener itself is typed `() => void`. */
const ANSWERS: readonly (readonly [string, () => unknown])[] = [
  ["a rejected native promise", () => Promise.reject(failure)],
  [
    "a thenable that is not a native promise and rejects",
    () => ({
      // eslint-disable-next-line unicorn/no-thenable -- a thenable that is not a Promise is the answer under test
      then(_resolve: unknown, reject: (reason: unknown) => void): void {
        reject(failure);
      },
    }),
  ],
];

/** A listener whose promise resolves: no failure to report. */
const resolves = (): unknown => Promise.resolve("ok");

describe("a listener's rejection is re-thrown the way its throw is (#3117)", () => {
  let router: Router;

  beforeEach(async () => {
    router = createRouter([
      { name: "home", path: "/" },
      {
        name: "users",
        path: "/users",
        children: [{ name: "list", path: "/list" }],
      },
    ]);
    await router.start("/");
  });

  afterEach(() => {
    router.stop();
  });

  describe("a source's listener (BaseSource)", () => {
    it.each(ANSWERS)(
      "%s: re-thrown once, siblings notified, nothing unhandled",
      async (_, answer) => {
        const source = createRouteSource(router);
        const sibling = vi.fn();

        const seen = await watch(async () => {
          source.subscribe(answer);
          source.subscribe(sibling);
          await router.navigate("users.list");
        });

        source.destroy();

        expect(sibling).toHaveBeenCalledTimes(1);
        expect(seen).toStrictEqual({
          rethrown: [failure],
          scheduled: 1,
          unhandled: [],
        });
      },
    );

    it("a resolved promise is no failure: nothing re-thrown, nothing unhandled", async () => {
      const source = createRouteSource(router);

      const seen = await watch(async () => {
        source.subscribe(resolves);
        await router.navigate("users.list");
      });

      source.destroy();

      expect(seen).toStrictEqual({ rethrown: [], scheduled: 0, unhandled: [] });
    });
  });

  describe("a selector's listener (createActiveNameSelector)", () => {
    it.each(ANSWERS)(
      "%s: re-thrown once, siblings notified, nothing unhandled",
      async (_, answer) => {
        const selector = createActiveNameSelector(router);
        const sibling = vi.fn();
        const unsubscribes: (() => void)[] = [];

        const seen = await watch(async () => {
          unsubscribes.push(
            selector.subscribe("users", answer),
            selector.subscribe("users", sibling),
          );
          await router.navigate("users.list");
        });

        for (const unsubscribe of unsubscribes) {
          unsubscribe();
        }

        expect(sibling).toHaveBeenCalledTimes(1);
        expect(seen).toStrictEqual({
          rethrown: [failure],
          scheduled: 1,
          unhandled: [],
        });
      },
    );

    it("a resolved promise is no failure: nothing re-thrown, nothing unhandled", async () => {
      const selector = createActiveNameSelector(router);

      const seen = await watch(async () => {
        const unsubscribe = selector.subscribe("users", resolves);

        await router.navigate("users.list");
        unsubscribe();
      });

      expect(seen).toStrictEqual({ rethrown: [], scheduled: 0, unhandled: [] });
    });
  });
});
