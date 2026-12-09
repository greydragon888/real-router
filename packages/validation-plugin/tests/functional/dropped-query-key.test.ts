import { createRouter } from "@real-router/core";
import { cloneRouter, getPluginApi } from "@real-router/core/api";
import { describe, beforeEach, afterEach, it, expect, vi } from "vitest";

import { validationPlugin } from "../../src";

import type { QueryParamsMode, Router } from "@real-router/core";

/**
 * The mode gate's opt-in diagnostic (#1575).
 *
 * Core's gate is always-on and SILENT: under `default` / `strict` a query key
 * the mode will not print is dropped, so `state.search` carries no key NAME
 * `state.path` cannot show. `loose` drops nothing, and there an undeclared key
 * named like a path slot enters `state.search` without being printed (#2892).
 * The drop is correct, but invisible — and the two ways to hit it (an
 * undeclared caller key, a `defaultSearch` for an undeclared key) look nothing
 * alike from outside. This plugin is what makes them visible.
 *
 * Warn, never throw: `queryParamsMode` is a serialization option, not an error
 * policy (RFC §4.7).
 */
const ROUTES = [
  { name: "h", path: "/h" },
  { name: "plain", path: "/plain" },
  { name: "dec", path: "/dec?a" },
  { name: "dead", path: "/dead", defaultSearch: { und: "U" } },
];

let router: Router;
let warnSpy: ReturnType<typeof vi.spyOn>;

function mk(mode: QueryParamsMode): Router {
  const instance = createRouter(ROUTES, { queryParamsMode: mode });

  instance.usePlugin(validationPlugin());

  return instance;
}

describe("validation-plugin — dropped query key diagnostic (#1575)", () => {
  beforeEach(() => {
    // No cache reset here, and that is the point of #1583: the de-dup lives in
    // the plugin's registration, so every `mk()` starts with an empty one.
    warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  afterEach(() => {
    warnSpy.mockRestore();
    router.stop();
  });

  it("warns when the caller's undeclared key is dropped under default", async () => {
    router = mk("default");
    await router.start("/h");

    const state = await router.navigate("plain", {}, { foo: "1" });

    expect(state.search).toStrictEqual({});
    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(warnSpy.mock.calls[0]?.[0]).toContain('Query key "foo"');
    expect(warnSpy.mock.calls[0]?.[0]).toContain('route "plain"');
  });

  it("names the dead-config edge for a defaultSearch on an undeclared key", async () => {
    router = mk("default");
    await router.start("/h");

    await router.navigate("dead");

    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(warnSpy.mock.calls[0]?.[0]).toContain('Query key "und"');
    expect(warnSpy.mock.calls[0]?.[0]).toContain("dead config");
  });

  it("stays silent for a DECLARED key — the discriminator", async () => {
    router = mk("default");
    await router.start("/h");

    const state = await router.navigate("dec", {}, { a: "1" });

    expect(state.search).toStrictEqual({ a: "1" });
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it("stays silent under loose, where nothing is dropped", async () => {
    router = mk("loose");
    await router.start("/h");

    const state = await router.navigate("plain", {}, { foo: "1" });

    expect(state.search).toStrictEqual({ foo: "1" });
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it("reports the same route+key once, however often the gate runs", async () => {
    router = mk("default");
    await router.start("/h");

    await router.navigate("plain", {}, { foo: "1" });
    await router.navigate("h");
    await router.navigate("plain", {}, { foo: "1" });

    // The gate runs on every navigation and every matchPath; without the de-dup
    // a revisited route would flood the console.
    expect(warnSpy).toHaveBeenCalledTimes(1);
  });

  it("reaches isActiveRoute only on the arm that matches the active route", async () => {
    router = mk("default");
    await router.start("/h");

    // DISTINCT keys per door. The de-dup is keyed on route+key, so reusing one
    // key makes a later zero unreadable: it cannot be told from "this door is
    // silent". Each call below is the first of its pair.
    router.buildPath("plain", {}, { k1: "1" });

    expect(warnSpy).toHaveBeenCalledTimes(1);

    // The arm a `<Link>` takes on every nav item you are NOT on.
    warnSpy.mockClear();

    // The return value is asserted so a silent zero cannot come from the arm
    // never being taken — the same vacuity a bare `not.toHaveBeenCalled` hides.
    expect(router.isActiveRoute("plain", {}, { k2: "1" })).toBe(false);
    expect(warnSpy).not.toHaveBeenCalled();

    // And the arm it takes on the one you are. The sink is read inside
    // `canonicalize`'s slow path, which the non-matching arm answers before.
    warnSpy.mockClear();

    expect(router.isActiveRoute("h", {}, { k3: "1" })).toBe(true);
    expect(warnSpy).toHaveBeenCalledTimes(1);
  });

  it("collapses DIFFERENT producers on the same route+key into one line (#1581)", async () => {
    router = mk("default");
    await router.start("/h");

    // Split by MOMENT, not counted once at the end: a total of 1 is satisfied
    // both by "the predicate warned and the rest de-duped" and by "the predicate
    // was silenced and `navigate` warned instead" — the second is exactly the
    // regression this pins against, and a final count cannot tell them apart.
    router.buildPath("plain", {}, { foo: "1" });

    expect(warnSpy).toHaveBeenCalledTimes(1);

    router.canNavigateTo("plain", {}, { foo: "1" });
    await router.navigate("plain", {}, { foo: "1" });

    // This is why the message names the route and the key and NOT the producer:
    // the name would credit whichever ran first — `buildPath` here — and say
    // nothing about the `navigate` carrying the identical defect. Naming one
    // would assert a locality the de-dup has already destroyed; naming all of
    // them means de-duplicating per producer, which is the console flood the
    // de-dup exists to prevent.
    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(warnSpy.mock.calls[0]?.[0]).not.toContain("buildPath");
  });

  it("warns again for a SECOND router — the cache is per router, not per process (#1583)", async () => {
    // The de-dup exists so a revisited route does not flood the console. It was
    // keyed per PROCESS, so it silenced every router after the first: under SSR
    // or SSG the diagnostic fired for request #1 and never again for the life of
    // the process — the opposite of what a dev-time diagnostic should do.
    router = mk("default");
    await router.start("/h");
    await router.navigate("plain", {}, { foo: "1" });

    expect(warnSpy).toHaveBeenCalledTimes(1);

    const second = mk("default");

    await second.start("/h");
    await second.navigate("plain", {}, { foo: "1" });
    second.stop();

    expect(warnSpy).toHaveBeenCalledTimes(2);

    // …and a clone, which is what an SSR request scope actually uses.
    const clone = cloneRouter(router);

    // ⚑ No `usePlugin` on the clone: `cloneRouter` re-runs plugin factories, so
    // it arrives validated, and a second install is refused since #2349.
    await clone.start("/h");
    await clone.navigate("plain", {}, { foo: "1" });
    clone.stop();

    expect(warnSpy).toHaveBeenCalledTimes(3);
  });

  it("warns again after the plugin is torn down and re-registered (#1583)", () => {
    // Each registration builds its own cache, so re-registering after
    // `teardown()` starts fresh rather than silenced.
    //
    // Pre-start on purpose, and that is the reachable shape of this defect
    // rather than a convenience: the plugin REFUSES registration after
    // `start()` (`VALIDATION_PLUGIN_AFTER_START`), so a teardown/re-register
    // cycle can only happen before the router runs. The URL direction is the
    // producer that warns without a start.
    router = createRouter(ROUTES, { queryParamsMode: "default" });

    const un = router.usePlugin(validationPlugin());

    getPluginApi(router).matchPath("/plain?foo=1");

    expect(warnSpy).toHaveBeenCalledTimes(1);

    un();
    router.usePlugin(validationPlugin());

    getPluginApi(router).matchPath("/plain?foo=1");

    expect(warnSpy).toHaveBeenCalledTimes(2);
  });

  it("reports a different key on the same route separately", async () => {
    router = mk("default");
    await router.start("/h");

    await router.navigate("plain", {}, { foo: "1" });
    await router.navigate("h");
    await router.navigate("plain", {}, { bar: "2" });

    expect(warnSpy).toHaveBeenCalledTimes(2);
  });

  it("says nothing about the query when the ROUTE does not exist (#1584)", async () => {
    // The sibling of the params-bag diagnostic's defect, found by sweeping this
    // file's port consumers rather than by the issue, which named only the
    // other one: both ask "does route X declare this key?" and both read `[]`
    // for a route that has no declarations AND for a route that has no
    // existence. Reporting the second blames the query for a typo in the ROUTE
    // name.
    //
    // The DROP itself is unaffected and always-on — only the report is gated.
    router = mk("default");
    await router.start("/h");

    await router.navigate("plainn", {}, { foo: "1" }).catch(() => undefined);

    expect(warnSpy).not.toHaveBeenCalled();

    // Discrimination: the same key on a route that DOES exist still warns.
    await router.navigate("plain", {}, { foo: "1" });

    expect(warnSpy).toHaveBeenCalledTimes(1);
  });

  it("warns on the URL direction too", () => {
    router = mk("default");

    const state = getPluginApi(router).matchPath("/plain?foo=1");

    expect(state?.search).toStrictEqual({});
    expect(warnSpy).toHaveBeenCalledTimes(1);
  });

  it("never throws — the mode is a serialization option, not an error policy", async () => {
    router = mk("strict");
    await router.start("/h");

    await expect(
      router.navigate("plain", {}, { foo: "1" }),
    ).resolves.toBeDefined();
  });
});
