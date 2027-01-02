import { createRouter, errorCodes } from "@real-router/core";
import { getLifecycleApi } from "@real-router/core/api";
import { describe, expect, it } from "vitest";

import { memoryPluginFactory } from "@real-router/memory-plugin";

const settle = (): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, 0);
  });

// A call for the page shown is refused, and it ends the `back()` in flight: the
// visitor stays, and the stack stands on the entry of their page (#3513).
describe("a call for the page shown, while a back() is in flight (#3513)", () => {
  it("keeps the page, and its entry", async () => {
    const router = createRouter([
      { name: "home", path: "/" },
      { name: "about", path: "/about" },
      { name: "users", path: "/users" },
    ]);

    router.usePlugin(memoryPluginFactory());
    await router.start("/");
    await router.navigate("about");
    await router.navigate("users");

    let open!: () => void;
    const opened = new Promise<boolean>((resolve) => {
      open = () => {
        resolve(true);
      };
    });

    getLifecycleApi(router).addActivateGuard("about", () => () => opened);

    const shown = router.getState();
    const position = (): unknown[] => [
      router.getState()?.name,
      router.canGoBack(),
      router.canGoForward(),
    ];

    router.back();

    // The position is the one the restore moves to.
    expect(position()).toStrictEqual(["users", true, true]);

    await expect(router.navigate("users")).rejects.toMatchObject({
      code: errorCodes.SAME_STATES,
    });

    open();
    await settle();

    expect(router.getState()).toBe(shown);
    expect(position()).toStrictEqual(["users", true, false]);

    router.back();
    await settle();

    expect(position()).toStrictEqual(["about", true, true]);

    router.stop();
  });
});
