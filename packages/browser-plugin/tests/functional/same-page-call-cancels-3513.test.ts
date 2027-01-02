import { createRouter, errorCodes } from "@real-router/core";
import { getLifecycleApi } from "@real-router/core/api";
import { afterEach, describe, expect, it } from "vitest";

import { browserPluginFactory } from "@real-router/browser-plugin";

import type { Router, RouterError, State } from "@real-router/core";

// An application's call for the page shown takes the visitor back to it: the
// router ends the navigation in flight, and the plugin the Back behind it. A step
// between the entries of the page's address is no such call, and the navigation
// in flight goes on through it (#3513).

// A traversal and what the plugin does about it take a task each.
const settle = async (): Promise<void> => {
  for (let i = 0; i < 8; i++) {
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
  }
};

const travel = async (delta: number): Promise<void> => {
  globalThis.history.go(delta);
  await settle();
};

/** A dialog that Back closes: an entry of its own at the page's URL. */
const openDialog = (): void => {
  globalThis.history.pushState({ dialog: true }, "");
};

/** Where a navigation ended: the page it opened, or the code it ended with. */
const endOf = (navigation: Promise<State>): Promise<string> =>
  navigation.then(
    ({ name }) => name,
    (error: unknown) => (error as RouterError).code,
  );

let router: Router;

/** The history `/`, `/report`, `/list`, with the router on the last. */
async function onTheList(): Promise<void> {
  globalThis.history.pushState(null, "", "/");
  router = createRouter([
    { name: "home", path: "/" },
    { name: "list", path: "/list" },
    { name: "report", path: "/report" },
  ]);
  router.usePlugin(browserPluginFactory());
  await router.start();
  await router.navigate("report");
  await router.navigate("list");
}

/** A guard of the report that waits for the function this returns. */
function holdTheReport(): () => void {
  let open!: () => void;
  const opened = new Promise<boolean>((resolve) => {
    open = () => {
      resolve(true);
    };
  });

  getLifecycleApi(router).addActivateGuard("report", () => () => opened);

  return open;
}

/** The page the router shows, and where the browser stands. */
const place = (): (string | undefined)[] => [
  router.getState()?.name,
  globalThis.location.pathname,
  (globalThis.history.state as { name?: string } | null)?.name,
];

describe("the page shown, while a navigation is in flight (#3513)", () => {
  afterEach(() => {
    router.stop();
  });

  it("a call for it returns the browser from the entry a Back has reached", async () => {
    await onTheList();
    const open = holdTheReport();

    await travel(-1);

    expect(place()).toStrictEqual(["list", "/report", "report"]);

    await expect(endOf(router.navigate("list"))).resolves.toBe(
      errorCodes.SAME_STATES,
    );

    await settle();

    expect(place()).toStrictEqual(["list", "/list", "list"]);

    // The entries stay where they were: the report is still one Back away.
    open();
    await travel(-1);

    expect(place()).toStrictEqual(["report", "/report", "report"]);
  });

  it("a guard may ask in a dialog that Back closes", async () => {
    await onTheList();
    getLifecycleApi(router).addDeactivateGuard("list", () => async () => {
      openDialog();
      await travel(-1);

      return true;
    });

    await expect(endOf(router.navigate("report"))).resolves.toBe("report");
    expect(place()).toStrictEqual(["report", "/report", "report"]);

    await travel(-1);

    expect(place()).toStrictEqual(["list", "/list", "list"]);
  });
});
