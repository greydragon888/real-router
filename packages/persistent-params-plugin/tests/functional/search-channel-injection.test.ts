import { createRouter } from "@real-router/core";
import { cloneRouter, getPluginApi } from "@real-router/core/api";
import { describe, expect, it } from "vitest";

import { persistentParamsPluginFactory } from "../../src";

import type { Params, Router, SearchParams } from "@real-router/core";

/**
 * The plugin DECLARES its keys as query — a root path `?lang` via `setRootPath`
 * (`plugin.ts`) — so their values belong in the query channel (`search`),
 * never in the path bag (`params`). Writing them to `params` was router5
 * single-bag residue: core's `separateChannels` re-routed them back, which made
 * the net output look right while the plugin itself stayed channel-incorrect
 * (#1563).
 *
 * Every fixture here declares the keys through the plugin's OWN mechanism — no
 * route-level `?…` anywhere — so the tests cannot be masked by a route
 * declaration (the trap #1556 documented).
 */
const plain = (): Router =>
  createRouter([
    { name: "a", path: "/a" },
    { name: "b", path: "/b/:id" },
  ]);

const tracked = (router: Router): Router => {
  router.usePlugin(persistentParamsPluginFactory(["lang"]));

  return router;
};

/**
 * Routers whose root path does not declare the tracked key, or declares it
 * glued to another name (#3165). The URL prints the key all the same under the
 * default `queryParamsMode`.
 */
const UNDECLARED_KEY: [label: string, make: () => Router, prefix: string][] = [
  ["a clone", () => cloneRouter(tracked(plain())), ""],
  [
    "a root path set after the plugin",
    () => {
      const router = tracked(plain());

      getPluginApi(router).setRootPath("/en");

      return router;
    },
    "/en",
  ],
  [
    "a root path that declares a name of its own",
    () => {
      const router = plain();

      getPluginApi(router).setRootPath("?theme");

      return tracked(router);
    },
    "",
  ],
];

describe("Persistent params inject into the search channel (#1563)", () => {
  const makeRouter = (): Router => {
    const router = createRouter([
      { name: "home", path: "/" },
      { name: "a", path: "/a" },
      { name: "b", path: "/b/:id" },
      { name: "c", path: "/c?mode" },
      { name: "d", path: "/d", defaultSearch: { page: "1" } },
    ]);

    router.usePlugin(persistentParamsPluginFactory({ lang: "en" }));

    return router;
  };

  it("hands core a params bag with no query key in it — the value rides in search", async () => {
    const router = makeRouter();
    const seen: { params: Params; search: SearchParams }[] = [];

    // Registered AFTER the plugin ⇒ outermost in the LIFO chain ⇒ observes the
    // channels the whole interceptor chain hands back to core.
    getPluginApi(router).addInterceptor(
      "forwardState",
      (next, name, params, search) => {
        const result = next(name, params, search);

        seen.push({ params: result.params, search: result.search });

        return result;
      },
    );

    await router.start("/a");

    expect(seen.at(-1)).toStrictEqual({ params: {}, search: { lang: "en" } });

    await router.navigate("b", { id: "7" });

    expect(seen.at(-1)).toStrictEqual({
      params: { id: "7" },
      search: { lang: "en" },
    });

    router.stop();
  });

  it("honors an undefined removal marker passed in the search channel", async () => {
    const router = makeRouter();

    await router.start("/a");

    const removed = await router.navigate("a", {}, { lang: undefined });

    expect(removed.search).toStrictEqual({});
    expect(removed.path).toBe("/a");

    // The committed removal cleared the stored value.
    const next = await router.navigate("b", { id: "7" });

    expect(next.path).toBe("/b/7");

    router.stop();
  });

  // The PATH bag, deliberately — this is the half of the "either channel" rule
  // the cell above does not reach. Core refuses a declared query name there only
  // when it carries a VALUE, so an undefined one is a removal request rather
  // than a channel error, and the plugin honours it as one.
  it("still honors an undefined removal marker passed in the params bag", async () => {
    const router = makeRouter();

    await router.start("/a");

    // The href agrees with the destination on the same intent, checked BEFORE
    // the removal commits and clears the stored value.
    expect(router.buildPath("a", { lang: undefined })).toBe("/a");

    const removed = await router.navigate("a", { lang: undefined });

    expect(removed.search).toStrictEqual({});
    expect(removed.path).toBe("/a");

    const next = await router.navigate("b", { id: "7" });

    expect(next.path).toBe("/b/7");

    router.stop();
  });

  it.each(UNDECLARED_KEY)(
    "honors that marker whatever the root path declares: %s (#2578)",
    async (_label, make, prefix) => {
      const router = make();

      await router.start(`${prefix}/a?lang=de`);

      expect(router.buildPath("a")).toBe(`${prefix}/a?lang=de`);
      expect(router.buildPath("a", { lang: undefined })).toBe(`${prefix}/a`);

      const removed = await router.navigate("b", { id: "7", lang: undefined });
      const next = await router.navigate("a");

      expect(removed.path).toBe(`${prefix}/b/7`);
      expect(next.path).toBe(`${prefix}/a`);

      router.stop();
    },
  );

  it("honors that marker under a name that every object inherits", async () => {
    const router = plain();

    router.usePlugin(persistentParamsPluginFactory(["toString"]));

    await router.start("/a?toString=x");

    expect(router.buildPath("a")).toBe("/a?toString=x");
    expect(router.buildPath("a", { toString: undefined })).toBe("/a");

    router.stop();
  });

  // The params-bag marker stands down for a value the search channel carries:
  // the value lives there, and the caller's word there wins.
  it("lets a value in the search channel win over an undefined marker in the params bag", async () => {
    const router = makeRouter();

    await router.start("/a");

    expect(router.buildPath("a", { lang: undefined }, { lang: "fr" })).toBe(
      "/a?lang=fr",
    );

    const landed = await router.navigate(
      "a",
      { lang: undefined },
      { lang: "fr" },
    );

    expect(landed.path).toBe("/a?lang=fr");

    const next = await router.navigate("b", { id: "7" });

    expect(next.path).toBe("/b/7?lang=fr");

    router.stop();
  });

  it("injects into a buildPath with no search on a route that declares defaultSearch", async () => {
    const router = makeRouter();

    await router.start("/a");

    // Core prints the query string from the query channel alone, the route's
    // `defaultSearch` included, so the injection lands there for `buildPath`
    // to agree with what `navigate` commits.
    expect(router.buildPath("d")).toBe("/d?lang=en&page=1");

    const committed = await router.navigate("d");

    expect(committed.path).toBe("/d?lang=en&page=1");

    router.stop();
  });

  // #1847. These two used to pin the plugin's single-bag fallback: it read the
  // caller's PARAMS bag as the query source, on the reasoning that "the caller's
  // params bag IS the query source core would read (`search ?? params`)". Core
  // retired that fallback — the query string is printed from the canonical query
  // channel alone — so the compensation outlived its cause and began
  // MANUFACTURING the divergence #1552 / #1578 exist to close.
  //
  // Measured before the change, with `?lang` declared on the root path and
  // `?mode` on route `c`:
  //
  //     buildPath("a", { lang: "fr" })   → /a?lang=fr    navigate → THROWS
  //     buildPath("c", { mode: "dark" }) → /c?lang=en&mode=dark   navigate → THROWS
  //
  // An href whose click cannot navigate. Both spellings are the retired
  // single-bag form — a DECLARED query name handed in the path bag — which this
  // package's own CLAUDE.md already calls gone (#1572): "tracked values ride the
  // `search` argument". `buildPath` may not throw (it is a render-path
  // predicate, #1581), so it prints what the SUPPORTED intent gives instead, and
  // the caller's retired-form value is ignored exactly as core ignores it.
  it("ignores a declared query name handed in the params bag, as navigate does", async () => {
    const router = makeRouter();

    await router.start("/a");

    // The value is not honoured — the stored one prints — and the assertion
    // below is what makes that the RIGHT answer rather than merely the new one.
    // P1 throws SYNCHRONOUSLY on the raw argument, before any transition exists
    // — an argument-shape defect at the API boundary, not a navigation failure.
    expect(router.buildPath("c", { mode: "dark" })).toBe("/c?lang=en");
    expect(() => router.navigate("c", { mode: "dark" })).toThrow(TypeError);

    expect(router.buildPath("a", { lang: "fr" })).toBe("/a?lang=en");
    expect(() => router.navigate("a", { lang: "fr" })).toThrow(TypeError);

    // CONTROL — a path slot in the path bag is not a channel error, so it still
    // builds, and the persistent value still rides the query.
    expect(router.buildPath("b", { id: "7" })).toBe("/b/7?lang=en");

    router.stop();
  });

  // An outer interceptor may hand `next` fewer arguments than it received. The
  // injection has to survive that, and it does for a structural reason rather
  // than a compensating default: the URL prints the query from the canonical
  // channel this seam RETURNS, not from the argument that was dropped.
  it("still injects when an outer interceptor drops the search argument", async () => {
    const router = makeRouter();

    await router.start("/a");

    // CONTROL — with nothing dropping it, the caller's declared query key rides
    // through beside the injected one.
    expect(router.buildPath("c", {}, { mode: "dark" })).toBe(
      "/c?lang=en&mode=dark",
    );

    // Registered AFTER the plugin ⇒ outermost in the LIFO chain ⇒ it is the one
    // calling into the plugin's interceptor.
    getPluginApi(router).addInterceptor("forwardState", (next, name, params) =>
      next(name, params),
    );

    // The drop is REAL — `mode` is gone, which is what makes the other half of
    // this assertion mean something — and the injection survived it.
    expect(router.buildPath("c", {}, { mode: "dark" })).toBe("/c?lang=en");
    expect(router.buildPath("a")).toBe("/a?lang=en");

    router.stop();
  });

  it("lets the caller's value win over the stored one, in the search channel", async () => {
    const router = makeRouter();

    await router.start("/a");

    // The supported spelling, and the one the plugin's own docs prescribe.
    expect(router.buildPath("a", {}, { lang: "de" })).toBe("/a?lang=de");

    const viaParams = await router.navigate("b", { id: "1" }, { lang: "fr" });

    expect(viaParams.search).toStrictEqual({ lang: "fr" });

    const viaSearch = await router.navigate("b", { id: "2" }, { lang: "de" });

    expect(viaSearch.search).toStrictEqual({ lang: "de" });

    // href equals destination on that spelling — the invariant the retired
    // fallback was breaking.
    expect(router.buildPath("b", { id: "2" }, { lang: "de" })).toBe(
      viaSearch.path,
    );

    router.stop();
  });
});
