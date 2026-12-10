import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";

import { createStressRouter, waitForTransitions, noop } from "./helpers";

/**
 * N21 — Hash storm. The 2026-05-18 audit (§7.2) flagged the lack of a stress
 * test for the `event.hashChange === true` branch in `navigate-handler.ts`
 * and the `state.context.url.hashChanged` correctness contract from #532.
 *
 * Scenario: 1000 hash-only browser-driven navigations on the same path. Each
 * fires `navigate` with `hashChange: true`. The plugin must:
 *   - bypass core's SAME_STATES rejection via `force: true, hashChange: true`;
 *   - publish `state.context.url.hash` matching the destination fragment;
 *   - publish `state.context.url.hashChanged === true` when the hash differs
 *     from the previous transition's published hash.
 */

describe("N21 — Hash storm", () => {
  beforeAll(() => {
    vi.spyOn(console, "warn").mockImplementation(noop);
    vi.spyOn(console, "error").mockImplementation(noop);
  });

  afterAll(() => {
    (console.warn as unknown as { mockRestore?: () => void }).mockRestore?.();
    (console.error as unknown as { mockRestore?: () => void }).mockRestore?.();
  });

  it("N21.1: 1000 hash-only navigations — every transition publishes correct context.url.hash and hashChanged signal", async () => {
    const { router, mockNav, unsubscribe } = createStressRouter();

    mockNav.reset("http://localhost/home");
    await router.start();

    for (let i = 0; i < 1000; i++) {
      const target = `section${i}`;

      await mockNav.navigate(`http://localhost/home#${target}`).finished;
      await waitForTransitions(0);

      const state = router.getState();
      const url = (
        state?.context as { url?: { hash: string; hashChanged: boolean } }
      ).url;

      // Each iteration uses a fresh `section${i}` hash, so hashChanged is
      // true on every step.
      expect(url).toStrictEqual({ hash: target, hashChanged: true });
    }

    router.stop();
    unsubscribe();
  });

  it("N21.2: 300 navigations cycling a path change, a path-and-hash change and a hash-only change — hashChanged follows the published hash", async () => {
    // hashChanged compares the committed hash with the one the previous
    // state published, whatever changed with it: a path change that keeps
    // the fragment publishes false, a path change to another fragment and a
    // fragment-only change publish true.
    const { router, mockNav, unsubscribe } = createStressRouter();

    mockNav.reset("http://localhost/home#a");
    await router.start();

    const cycle = [
      { url: "/users/list#a", hash: "a", hashChanged: false },
      { url: "/home#b", hash: "b", hashChanged: true },
      { url: "/home#a", hash: "a", hashChanged: true },
    ] as const;

    for (let i = 0; i < 300; i++) {
      const step = cycle[i % cycle.length];

      await mockNav.navigate(`http://localhost${step.url}`).finished;

      const url = (
        router.getState()?.context as
          { url?: { hash: string; hashChanged: boolean } } | undefined
      )?.url;

      expect(url).toStrictEqual({
        hash: step.hash,
        hashChanged: step.hashChanged,
      });
    }

    router.stop();
    unsubscribe();
  });

  it("N21.3: same-hash repeats — router stays on /home#stuck, no state corruption under 100 SAME_STATES rejections", async () => {
    // Repeated same-URL navigations trigger MockNavigation's auto-replace
    // path (history: "replace" when destination === current). Each fires a
    // navigate event with `hashChange: false`, so the plugin forwards to
    // `api.navigateToState` WITHOUT `force: true`. Core rejects with
    // SAME_STATES; navigate-handler's `withRecovery` swallows the
    // RouterError (SAME_STATES branch — the entry is already at the
    // router's URL, so its resync writes nothing). After 100 such
    // rejections the router must still be on the original hash, with
    // `state.context.url` unchanged from the initial transition.
    const { router, mockNav, browser, unsubscribe } = createStressRouter();

    mockNav.reset("http://localhost/home#stuck");
    await router.start();

    const writes = vi.spyOn(browser, "navigate");

    const initialUrlCtx = (
      router.getState()?.context as {
        url?: { hash: string; hashChanged: boolean };
      }
    ).url;

    expect(initialUrlCtx!.hash).toBe("stuck");

    for (let i = 0; i < 100; i++) {
      await mockNav.navigate("http://localhost/home#stuck").finished;
      await waitForTransitions(0);
    }

    const finalState = router.getState();
    const finalUrl = (
      finalState?.context as { url?: { hash: string; hashChanged: boolean } }
    ).url;

    // Hash must still be "stuck"; state name unchanged; no crash log.
    expect(finalState?.name).toBe("home");
    expect(finalUrl!.hash).toBe("stuck");
    // The entry stands at the router's URL already: no resync is written.
    expect(writes).not.toHaveBeenCalled();
    expect(mockNav.currentUrl).toBe("http://localhost/home#stuck");

    router.stop();
    unsubscribe();
  });
});
