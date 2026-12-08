import { createRouter } from "@real-router/core";
import { getPluginApi } from "@real-router/core/api";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { persistentParamsPluginFactory } from "@real-router/persistent-params-plugin";

import type { Router, State } from "@real-router/core";

/**
 * #3158 — a tracked key absent from a committed state clears the stored value,
 * and the key stays tracked: a later commit that carries it stores it again.
 *
 * `navigateToState` commits a state past the `forwardState` seam, as a history
 * step under browser-, hash- and memory-plugin does. `plugin.test.ts` holds the
 * clear ("drops a persisted param when navigateToState bypasses forwardState");
 * `tests/integration/history-engines-3158.test.ts` runs the steps under those
 * engines.
 */

const routes = [
  { name: "home", path: "/" },
  { name: "list", path: "/list" },
  { name: "about", path: "/about" },
];

let router: Router;

/** Commits a recorded state again, as a history step does. */
function restore(entry: State): Promise<State> {
  const api = getPluginApi(router);

  return api.navigateToState(
    api.makeState(entry.name, entry.params, entry.search, entry.path),
  );
}

describe("a removal is never permanent (#3158)", () => {
  let recordedBeforeTheValue: State;

  beforeEach(async () => {
    router = createRouter(routes);
    router.usePlugin(persistentParamsPluginFactory(["lang"]));
    recordedBeforeTheValue = await router.start("/");
  });

  afterEach(() => {
    router.stop();
  });

  it("a commit without the key leaves it tracked: a later navigation that sets it stores it again", async () => {
    await router.navigate("list", {}, { lang: "fr" });
    await restore(recordedBeforeTheValue);
    await router.navigate("home", {}, { lang: "y" });

    const next = await router.navigate("list");

    expect(next.path).toBe("/list?lang=y");
  });

  it("a commit without the key, then a commit that carries it, stores the value again", async () => {
    const recordedWithTheValue = await router.navigate(
      "list",
      {},
      { lang: "fr" },
    );

    await restore(recordedBeforeTheValue);
    await restore(recordedWithTheValue);

    const next = await router.navigate("about");

    expect(next.path).toBe("/about?lang=fr");
  });

  it("an explicit removal, then a commit of the state before it, stores the value again", async () => {
    const recordedWithTheValue = await router.navigate(
      "list",
      {},
      { lang: "fr" },
    );

    await router.navigate("about", {}, { lang: undefined });
    await restore(recordedWithTheValue);

    const next = await router.navigate("home");

    expect(next.path).toBe("/?lang=fr");
  });
});

describe("a route's `defaultSearch` that names a tracked key (#3158)", () => {
  const withDefault = [
    ...routes,
    { name: "lists", path: "/lists", defaultSearch: { lang: "de" } },
  ];

  afterEach(() => {
    router.stop();
  });

  it("after a removal, the route's default is stored again", async () => {
    router = createRouter(withDefault);
    router.usePlugin(persistentParamsPluginFactory(["lang"]));
    await router.start("/");
    await router.navigate("list", {}, { lang: "fr" });
    await router.navigate("home", {}, { lang: undefined });

    const landed = await router.navigate("lists");
    const next = await router.navigate("about");

    expect(landed.path).toBe("/lists?lang=de");
    expect(next.path).toBe("/about?lang=de");
  });

  it("a removal onto that route commits the default, and the default is stored", async () => {
    router = createRouter(withDefault);
    router.usePlugin(persistentParamsPluginFactory({ lang: "en" }));
    await router.start("/");

    const landed = await router.navigate("lists", {}, { lang: undefined });
    const next = await router.navigate("list");

    expect(landed.path).toBe("/lists?lang=de");
    expect(next.path).toBe("/list?lang=de");
  });
});
