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

describe("B7.1: teardown in the middle of in-flight navigation", () => {
  beforeAll(() => {
    vi.spyOn(console, "warn").mockImplementation(noop);
  });

  beforeEach(() => {
    globalThis.history.replaceState({}, "", "/");
  });

  afterAll(() => {
    (console.warn as unknown as { mockRestore?: () => void }).mockRestore?.();
  });

  it("B7.1: teardown mid-traversal — the traversal in flight lands, the 49 events queued behind it do not replay", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(noop);
    const { router, dispatchPopstate, unsubscribe } = createStressRouter();

    try {
      await router.start();

      // Holds the first traversal open, so the teardown finds the rest of the
      // storm queued behind it.
      getLifecycleApi(router).addActivateGuard(
        "users.view",
        () => () =>
          new Promise<boolean>((resolve) => {
            setTimeout(() => {
              resolve(true);
            }, 20);
          }),
      );

      dispatchPopstate(
        makePopstateState("users.view", { id: "1" }, "/users/view/1"),
      );

      for (let i = 0; i < 49; i++) {
        dispatchPopstate(makePopstateState("users.list", {}, "/users/list"));
      }

      unsubscribe();

      await waitForTransitions();

      // The router outlives the plugin, so the traversal in flight commits;
      // the queued `users.list` would replay after it.
      expect(router.getState()).toMatchObject({
        name: "users.view",
        params: { id: "1" },
      });
      expect(errorSpy).not.toHaveBeenCalled();
    } finally {
      router.stop();
      errorSpy.mockRestore();
    }
  });

  it("B7.1: popstate after unsubscribe is ignored (listener removed)", async () => {
    const { router, unsubscribe } = createStressRouter();

    try {
      await router.start();
      await router.navigate("users.list");

      const stateBefore = router.getState()?.name;

      unsubscribe();

      // After teardown, a popstate event must not trigger any navigation
      // because the plugin's listener was removed in `createPopstateLifecycle.teardown`.
      globalThis.dispatchEvent(
        new PopStateEvent("popstate", {
          state: { name: "home", params: {}, path: "/home" },
        }),
      );

      await waitForTransitions(10);

      expect(router.getState()?.name).toBe(stateBefore);
    } finally {
      router.stop();
    }
  });
});
