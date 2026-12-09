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
  expectedStressError,
  noop,
  waitForTransitions,
} from "./helpers";

/**
 * B7.2 — `replaceHistoryState` racing concurrent `navigate()`
 *
 * `router.replaceHistoryState(name, params)` writes to `history.state`
 * synchronously without going through the navigation pipeline. If a real
 * `navigate()` is in flight at the same moment, the order in which the
 * two writes hit `history.state` is decided by JS microtask scheduling.
 *
 * The invariant we care about: whichever write lands LAST wins, and
 * `history.state` is that write's record whole — the record and the URL
 * beside it describe one state (never stale, never `null`, never a torn
 * merge of the two).
 */
describe("B7.2 — replaceHistoryState vs navigate race", () => {
  beforeAll(() => {
    vi.spyOn(console, "warn").mockImplementation(noop);
    vi.spyOn(console, "error").mockImplementation(noop);
  });

  beforeEach(() => {
    globalThis.history.replaceState({}, "", "/");
  });

  afterAll(() => {
    (console.warn as unknown as { mockRestore?: () => void }).mockRestore?.();
    (console.error as unknown as { mockRestore?: () => void }).mockRestore?.();
  });

  it("history.state ends as the last write's whole record, in agreement with the URL", async () => {
    const { router } = createStressRouter();

    try {
      await router.start();

      // 200 paired writes: navigate("users.list") interleaved with
      // replaceHistoryState("home"). The first navigate commits; every later
      // one is SAME_STATES and writes nothing, so the last write is the last
      // replaceHistoryState.
      const navPromises: Promise<unknown>[] = [];

      for (let i = 0; i < 200; i++) {
        navPromises.push(
          router.navigate("users.list").catch(expectedStressError),
        );
        // replaceHistoryState is synchronous — this is the race.
        router.replaceHistoryState("home");
      }

      await Promise.allSettled(navPromises);
      await waitForTransitions(20);

      expect(globalThis.history.state).toMatchObject({
        name: "home",
        params: {},
        search: {},
        path: "/home",
      });
      expect(globalThis.location.pathname).toBe("/home");

      // replaceHistoryState writes the URL only: the router stays where the
      // navigate took it.
      expect(router.getState()?.name).toBe("users.list");
    } finally {
      router.stop();
    }
  });
});
