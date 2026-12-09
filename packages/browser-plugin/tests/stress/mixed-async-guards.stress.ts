import { getLifecycleApi } from "@real-router/core/api";
import {
  describe,
  it,
  expect,
  beforeEach,
  beforeAll,
  afterAll,
  vi,
} from "vitest";

import {
  createStressRouter,
  makePopstateState,
  noop,
  waitForTransitions,
} from "./helpers";

/**
 * B7.5 — Mixed-timing async guards
 *
 * `popstate-storm.stress.ts` covers a single uniform 100ms guard. Real
 * apps mix sync / fast / slow guards across routes, and the
 * `isTransitioning` flag in `createPopstateHandler` has to switch cleanly
 * regardless of which guard's promise settles first. This file blends
 * three timing classes — sync (~0 ms), fast (10 ms), slow (200 ms) —
 * across the available routes and sends 200 popstate events through them
 * in waves, so a wave lands while a sync, a fast or a slow transition runs,
 * or none.
 *
 * Invariant: the handler never wedges (`isTransitioning` permanently true,
 * later events dropped) and lands the last event of the storm — an event
 * queued behind a transition replays when that transition ends. Settled
 * `console.error` count must remain zero.
 */
describe("B7.5 — mixed sync/async guard timings", () => {
  beforeAll(() => {
    vi.spyOn(console, "warn").mockImplementation(noop);
  });

  beforeEach(() => {
    globalThis.history.replaceState({}, "", "/");
  });

  afterAll(() => {
    (console.warn as unknown as { mockRestore?: () => void }).mockRestore?.();
  });

  /**
   * Event `i` of the storm: 10% sync `home`, 10% slow `users.view` — the last
   * of every ten, with its own `id` — and 80% fast `users.list`.
   */
  function stateFor(i: number): Record<string, unknown> {
    const r = i % 10;

    if (r === 0) {
      return makePopstateState("home", {}, "/home");
    }

    if (r === 9) {
      return makePopstateState(
        "users.view",
        { id: String(i) },
        `/users/view/${i}`,
      );
    }

    return makePopstateState("users.list", {}, "/users/list");
  }

  it("lands the last popstate and never wedges with mixed sync / fast / slow guards", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(noop);
    const { router, dispatchPopstate } = createStressRouter();

    try {
      const lifecycle = getLifecycleApi(router);

      // Sync (no microtask)
      lifecycle.addActivateGuard("home", () => () => true);

      // Fast async (~10 ms)
      lifecycle.addActivateGuard(
        "users.list",
        () => () =>
          new Promise<boolean>((resolve) => {
            setTimeout(() => {
              resolve(true);
            }, 10);
          }),
      );

      // Slow async (~200 ms)
      lifecycle.addActivateGuard(
        "users.view",
        () => () =>
          new Promise<boolean>((resolve) => {
            setTimeout(() => {
              resolve(true);
            }, 200);
          }),
      );

      await router.start();

      // 200 events in 20 waves of 10.
      for (let wave = 0; wave < 20; wave++) {
        for (let j = 0; j < 10; j++) {
          dispatchPopstate(stateFor(wave * 10 + j));
        }

        await waitForTransitions(5);
      }

      // Event 199 is the only one carrying its `id`.
      await vi.waitFor(
        () => {
          expect(router.getState()).toMatchObject({
            name: "users.view",
            params: { id: "199" },
          });
        },
        { timeout: 3000 },
      );

      // The handler did NOT wedge: a fresh popstate still lands.
      dispatchPopstate(makePopstateState("home", {}, "/home"));
      await waitForTransitions(10);

      expect(router.getState()?.name).toBe("home");

      // No silent crashes inside the popstate handler / claim writes.
      expect(errorSpy).not.toHaveBeenCalled();
    } finally {
      router.stop();
      errorSpy.mockRestore();
    }
  });
});
