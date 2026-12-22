import { createRouter } from "@real-router/core";
import { persistentParamsPluginFactory } from "@real-router/persistent-params-plugin";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { navigationPluginFactory } from "@real-router/navigation-plugin";

import { MockNavigation } from "../helpers/mockNavigation";
import { createMockNavigationBrowser } from "../helpers/testUtils";

import type { Router } from "@real-router/core";

/**
 * persistent-params-plugin under this plugin (#3158). A traversal commits the
 * state the entry's URL matches, through the `forwardState` seam: the value the
 * URL carries is stored, and a key an explicit removal cleared stays tracked.
 */

const routes = [
  { name: "home", path: "/" },
  { name: "list", path: "/list" },
  { name: "about", path: "/about" },
];

const settle = async (): Promise<void> => {
  for (let i = 0; i < 6; i++) {
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
  }
};

describe("persistent-params-plugin: a traversal stores the value its entry's URL carries (#3158)", () => {
  let router: Router;
  let mock: MockNavigation;

  async function traverse(step: () => unknown): Promise<void> {
    const committed = new Promise<void>((resolve) => {
      const unsubscribe = router.subscribe(() => {
        unsubscribe();
        resolve();
      });
    });

    step();
    await committed;
    await settle();
  }

  beforeEach(async () => {
    mock = new MockNavigation("http://localhost/");
    router = createRouter(routes, { defaultRoute: "home" });
    router.usePlugin(
      navigationPluginFactory({}, createMockNavigationBrowser(mock)),
    );
    router.usePlugin(persistentParamsPluginFactory(["lang"]));
    await router.start();
  });

  afterEach(() => {
    router.dispose();
  });

  it("a Back onto an entry whose URL carries another value stores that value", async () => {
    await router.navigate("about", {}, { lang: "es" });
    await router.navigate("home", {}, { lang: "fr" });
    await router.navigate("list", {}, { lang: "de" });
    await traverse(() => mock.back());

    const next = await router.navigate("about");

    expect(next.path).toBe("/about?lang=fr");
  });

  it("a Back onto the entry before an explicit removal stores the value again", async () => {
    await router.navigate("list", {}, { lang: "fr" });
    await router.navigate("about", {}, { lang: undefined });
    await traverse(() => mock.back());

    const next = await router.navigate("home");

    expect(next.path).toBe("/?lang=fr");
  });
});
