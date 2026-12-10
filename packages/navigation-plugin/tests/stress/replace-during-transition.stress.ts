import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";

import { createStressRouter, waitForTransitions, noop } from "./helpers";

describe("N10: replaceHistoryState during active transition", () => {
  beforeAll(() => {
    vi.spyOn(console, "warn").mockImplementation(noop);
    vi.spyOn(console, "error").mockImplementation(noop);
  });

  afterAll(() => {
    (console.warn as unknown as { mockRestore?: () => void }).mockRestore?.();
    (console.error as unknown as { mockRestore?: () => void }).mockRestore?.();
  });

  it("N10.1: 50 cycles: navigate event + replaceHistoryState before transition completes", async () => {
    const { router, mockNav, unsubscribe } = createStressRouter();

    await router.start();

    // Intent: both `target` and `other` are declared routes, so
    // replaceHistoryState MUST NOT throw. A throw during an active transition
    // would indicate a state-machine/sync-flag regression — fail the test
    // instead of silently swallowing it.
    let replaceThrew = 0;

    for (let i = 0; i < 50; i++) {
      // Alternate between two routes
      const target = i % 2 === 0 ? "users.list" : "home";
      const other = i % 2 === 0 ? "home" : "users.list";

      await router.navigate(target);

      // Fire browser navigate event to a different route
      mockNav.navigate(`http://localhost${router.buildPath(other)}`);

      try {
        router.replaceHistoryState(target);
      } catch {
        replaceThrew++;
      }

      await waitForTransitions();

      // The replace write aborts the event's navigation, so the router stays
      // on `target`, at the URL the replace wrote.
      expect(router.getState()?.name).toBe(target);
      expect(new URL(mockNav.currentUrl).pathname).toBe(
        router.buildPath(target),
      );
    }

    expect(replaceThrew).toBe(0);

    // Each cycle pushes the navigate's entry and the event's, and the replace
    // rewrites the event's: 1 + 2 × 50.
    expect(mockNav.entries()).toHaveLength(101);

    router.stop();
    unsubscribe();
  });

  it("N10.2: rapid replaceHistoryState during programmatic navigation", async () => {
    const { router, unsubscribe } = createStressRouter();

    await router.start();

    let replaceThrew = 0;

    for (let i = 0; i < 50; i++) {
      const navigatePromise = router.navigate("users.list");

      try {
        router.replaceHistoryState("home");
      } catch {
        replaceThrew++;
      }

      await navigatePromise;
      await router.navigate("home");
    }

    // Both "home" and "users.list" are valid routes: replaceHistoryState
    // must never throw, not even while a transition is in flight.
    expect(replaceThrew).toBe(0);

    const state = router.getState();

    expect(state).toBeDefined();
    expect(state!.name).toBe("home");

    router.stop();
    unsubscribe();
  });
});
