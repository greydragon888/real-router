import { createRouter, errorCodes } from "@real-router/core";
import { getLifecycleApi } from "@real-router/core/api";
import { afterEach, describe, expect, it } from "vitest";

import { navigationPluginFactory } from "@real-router/navigation-plugin";

import { MockNavigation } from "../helpers/mockNavigation";
import { createMockNavigationBrowser } from "../helpers/testUtils";

import type { Options, Router, RouterError, State } from "@real-router/core";

// An application's call for the page shown takes the visitor back to it: the
// router ends the navigation in flight, and the plugin the Back behind it. What a
// script writes to the history at the page's address, and a step between its
// entries, is no such call, and the navigation in flight goes on through it
// (#3513).

const ORIGIN = "http://localhost";
const LIST = `${ORIGIN}/list`;

const settle = (): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, 0);
  });

/** Where a navigation ended: the page it opened, or the code it ended with. */
const endOf = (navigation: Promise<State>): Promise<string> =>
  navigation.then(
    ({ name }) => name,
    (error: unknown) => (error as RouterError).code,
  );

let router: Router;
let mock: MockNavigation;

/** The history `/`, `/report`, `/list`, with the router on the last. */
async function onTheList(options?: Partial<Options>): Promise<void> {
  mock = new MockNavigation(`${ORIGIN}/`);
  router = createRouter(
    [
      { name: "home", path: "/" },
      { name: "list", path: "/list" },
      { name: "report", path: "/report" },
    ],
    options,
  );
  router.usePlugin(
    navigationPluginFactory({}, createMockNavigationBrowser(mock)),
  );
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
const place = (): (string | number | undefined)[] => [
  router.getState()?.name,
  mock.currentUrl,
  mock.currentEntry?.index,
];

/** An entry of a dialog, at the page's URL. */
const openDialog = (): Promise<unknown> => mock.historyPushState(LIST).finished;

describe("the page shown, while a navigation is in flight (#3513)", () => {
  afterEach(() => {
    router.stop();
  });

  it("a call for it returns the browser from the entry a Back has reached", async () => {
    await onTheList();
    const open = holdTheReport();

    mock.back().finished.catch(() => undefined);
    await settle();

    expect(place()).toStrictEqual(["list", `${ORIGIN}/report`, 1]);

    await expect(endOf(router.navigate("list"))).resolves.toBe(
      errorCodes.SAME_STATES,
    );

    await settle();

    // The entries stay where they were: the report is still one Back away.
    expect(place()).toStrictEqual(["list", LIST, 2]);

    open();
    await mock.back().finished;

    expect(place()).toStrictEqual(["report", `${ORIGIN}/report`, 1]);
  });

  it("a guard may ask in a dialog that Back closes", async () => {
    await onTheList();
    getLifecycleApi(router).addDeactivateGuard("list", () => async () => {
      await openDialog();
      await mock.back().finished;

      return true;
    });

    await expect(endOf(router.navigate("report"))).resolves.toBe("report");
    expect(place()).toStrictEqual(["report", `${ORIGIN}/report`, 3]);
  });

  // The router keeps no key that the route does not declare, so the address
  // still names the page shown.
  it("a script may write a query to the address", async () => {
    await onTheList({ queryParamsMode: "default" });
    const open = holdTheReport();
    const navigation = endOf(router.navigate("report"));

    await mock.historyReplaceState(`${LIST}?dialog=1`).finished;
    open();

    await expect(navigation).resolves.toBe("report");
    expect(place()).toStrictEqual(["report", `${ORIGIN}/report`, 3]);
  });
});
