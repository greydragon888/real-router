import { UNKNOWN_ROUTE } from "@real-router/core";
import {
  describe,
  it,
  expect,
  beforeEach,
  beforeAll,
  afterAll,
  vi,
} from "vitest";

import { createStressRouter, noop, waitForTransitions } from "./helpers";

/**
 * B7.6 — Exotic popstate.state stress
 *
 * `isStateStrict` from `browser-env/state-guard` screens an entry's `params`
 * by prototype and by value: the bag must be a plain object, and each value, at
 * every level, a primitive, a `Date`, an array or a plain object — a top-level
 * value meets a fast-path check, a nested one the walk. An entry it refuses falls
 * through to the URL-matching fallback in `getRouteFromEvent`. Plain-object
 * stress is already covered by `corrupted-state-storm.stress.ts` — this file
 * targets prototypes and values that only show up via reflection, each in an
 * entry that is otherwise a valid `users.view` record.
 */
class Point {
  readonly id = "1";
}

const EXOTIC_PARAMS: readonly (() => unknown)[] = [
  () => new Map([["id", "1"]]),
  () => ({ id: "1", at: new Point() }),
  () => ({ id: () => "1" }),
  () => ({ id: Symbol("1") }),
  () => ({ id: "1", at: { fn: () => "1" } }),
  () => ({ id: "1", at: { symbol: Symbol("1") } }),
];

describe("B7.6 — exotic popstate.state values", () => {
  beforeAll(() => {
    vi.spyOn(console, "warn").mockImplementation(noop);
  });

  beforeEach(() => {
    globalThis.history.replaceState({}, "", "/");
  });

  afterAll(() => {
    (console.warn as unknown as { mockRestore?: () => void }).mockRestore?.();
  });

  it("refuses exotic params (a Map bag, a class instance, a function or a Symbol at the top level or nested): every event takes the URL fallback", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(noop);
    const { router, dispatchPopstate } = createStressRouter();

    try {
      await router.start();
      await router.navigate("users.list");

      // An unmatched URL: a refused entry commits the not-found state, and an
      // entry let through would commit `users.view`.
      globalThis.history.replaceState({}, "", "/never-matches-anything");

      const commits: string[] = [];

      router.subscribe(({ route }) => {
        commits.push(route.name);
      });

      // 250 rounds of each kind.
      for (let i = 0; i < 250; i++) {
        for (const params of EXOTIC_PARAMS) {
          dispatchPopstate({
            name: "users.view",
            params: params(),
            path: "/users/view/1",
          });
        }
      }

      await waitForTransitions(50);

      // The first event commits the not-found state (`allowNotFound: true`,
      // the helpers' default); every later one finds it committed for this
      // path and is skipped (#1448).
      expect(commits).toStrictEqual([UNKNOWN_ROUTE]);
      expect(errorSpy).not.toHaveBeenCalled();
    } finally {
      router.stop();
      errorSpy.mockRestore();
    }
  });
});
