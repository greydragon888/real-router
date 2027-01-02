import { createRouter, errorCodes } from "@real-router/core";
import { describe, expect, it } from "vitest";

import { invalidate, ssrDataPluginFactory } from "@real-router/ssr-data-plugin";

import type { Router, State } from "@real-router/core";

/** The page shown, with its data refreshed: the loader of the refresh waits for `release`. */
async function refreshing(): Promise<{
  router: Router;
  refresh: Promise<State>;
  release: () => void;
}> {
  let release = (): void => {};
  let calls = 0;
  const router = createRouter([
    { name: "list", path: "/list" },
    { name: "about", path: "/about" },
  ]);

  router.usePlugin(
    ssrDataPluginFactory({
      list: () => () => {
        calls += 1;

        return calls === 1
          ? "stale"
          : new Promise((resolve) => {
              release = () => {
                resolve("fresh");
              };
            });
      },
    }),
  );
  await router.start("/list");
  invalidate(router, "data");

  const refresh = router.navigate("list", {}, undefined, { reload: true });

  await Promise.resolve();

  return {
    router,
    refresh,
    release: () => {
      release();
    },
  };
}

// The visitor saves a form, which refreshes the page's data, and clicks the
// link of that page while the loader runs (#3513).
describe("a refresh of the page shown, while its loader runs", () => {
  it("brings the fresh data past a call for the same page", async () => {
    const { router, refresh, release } = await refreshing();

    await expect(router.navigate("list")).rejects.toMatchObject({
      code: errorCodes.SAME_STATES,
    });

    release();
    await refresh;

    expect(router.getState()?.context.data).toBe("fresh");

    router.stop();
  });

  it("CONTROL — ends at a call for another page", async () => {
    const { router, refresh, release } = await refreshing();

    await Promise.all([
      expect(refresh).rejects.toMatchObject({
        code: errorCodes.TRANSITION_CANCELLED,
      }),
      router.navigate("about"),
    ]);

    release();

    expect(router.getState()?.name).toBe("about");

    router.stop();
  });
});
