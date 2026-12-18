import { createRouter } from "@real-router/core";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

import { createActiveRouteSource } from "../../src";

import type { Router } from "@real-router/core";

describe("createActiveRouteSources", () => {
  let router: Router;

  beforeEach(async () => {
    router = createRouter([
      { name: "home", path: "/" },
      {
        name: "users",
        path: "/users",
        children: [{ name: "view", path: "/:id" }],
      },
      { name: "admin", path: "/admin" },
    ]);
    await router.start("/");
  });

  afterEach(() => {
    router.stop();
  });

  it("initial value: true when route currently active", () => {
    const source = createActiveRouteSource(router, "home");

    expect(source.getSnapshot()).toBe(true);
  });

  it("initial value: false when route not active", () => {
    const source = createActiveRouteSource(router, "admin");

    expect(source.getSnapshot()).toBe(false);
  });

  it("before router.start(): false", () => {
    const freshRouter = createRouter([{ name: "home", path: "/" }]);
    const source = createActiveRouteSource(freshRouter, "home");

    expect(source.getSnapshot()).toBe(false);

    freshRouter.stop();
  });

  it("listener called when route becomes active", async () => {
    const source = createActiveRouteSource(router, "admin");
    const listener = vi.fn();

    source.subscribe(listener);

    await router.navigate("admin");

    expect(listener).toHaveBeenCalledTimes(1);
    expect(source.getSnapshot()).toBe(true);
  });

  it("listener called when route becomes inactive", async () => {
    await router.navigate("admin");
    const source = createActiveRouteSource(router, "admin");
    const listener = vi.fn();

    source.subscribe(listener);

    await router.navigate("home");

    expect(listener).toHaveBeenCalledTimes(1);
    expect(source.getSnapshot()).toBe(false);
  });

  it("asks core on a navigation its name is not related to, and notifies only a changed answer (#2947)", async () => {
    const source = createActiveRouteSource(router, "users");
    const spy = vi.spyOn(router, "isActiveRoute");
    const listener = vi.fn();

    source.subscribe(listener);

    // Ignore the reconcile-on-subscribe isActiveRoute call (#766 lazy connect).
    spy.mockClear();

    // home → admin: neither route is related to `users` by name, and a link to
    // a forwarding route can still flip on such a navigation, so core is asked.
    await router.navigate("admin");

    expect(spy).toHaveBeenCalledTimes(1);
    // The answer did not change, so nothing is announced.
    expect(listener).not.toHaveBeenCalled();
    expect(source.getSnapshot()).toBe(false);
  });

  it('a connected source for "" is not asked again on a navigation (#2947)', async () => {
    // Core answers "" with a constant false and a warning per call.
    const source = createActiveRouteSource(router, "");
    // Control: a connected source for a name is asked on the same navigation.
    const control = createActiveRouteSource(router, "admin");
    const spy = vi.spyOn(router, "isActiveRoute");
    const listener = vi.fn();
    const askedFor = (name: string): number =>
      spy.mock.calls.filter(([asked]) => asked === name).length;

    source.subscribe(listener);
    control.subscribe(() => {});
    await router.navigate("admin");

    expect({
      asked: askedFor(""),
      control: askedFor("admin") > 0,
      notified: listener.mock.calls.length,
      active: source.getSnapshot(),
    }).toStrictEqual({ asked: 0, control: true, notified: 0, active: false });
  });

  it("strict=false: ancestor match (users active when on users.view)", async () => {
    const source = createActiveRouteSource(
      router,
      "users",
      undefined,
      undefined,
      {
        strict: false,
      },
    );

    // Connected, so the router listener takes each navigation.
    source.subscribe(() => {});

    await router.navigate("users.view", { id: "1" });

    expect(source.getSnapshot()).toBe(true);
  });

  it("strict=true: exact match only (users NOT active when on users.view)", async () => {
    const source = createActiveRouteSource(
      router,
      "users",
      undefined,
      undefined,
      {
        strict: true,
      },
    );

    await router.navigate("users.view", { id: "1" });

    expect(source.getSnapshot()).toBe(false);
  });

  it("ignoreQueryParams=true (default): isActiveRoute called with ignoreQueryParams=true", async () => {
    const spy = vi.spyOn(router, "isActiveRoute");

    const source = createActiveRouteSource(router, "users");

    // Lazy: connect so the subscribe handler runs on navigation (#766).
    source.subscribe(() => {});

    spy.mockClear();

    await router.navigate("users");

    // Slot-shift (RFC-4 M2 / #1548): search channel at position 3 (undefined here).
    expect(spy).toHaveBeenCalledWith(
      "users",
      undefined,
      undefined,
      false,
      true,
    );
  });

  it("ignoreQueryParams=false: isActiveRoute called with ignoreQueryParams=false", async () => {
    const spy = vi.spyOn(router, "isActiveRoute");

    const source = createActiveRouteSource(
      router,
      "users",
      undefined,
      undefined,
      {
        ignoreQueryParams: false,
      },
    );

    // Lazy: connect so the subscribe handler runs on navigation (#766).
    source.subscribe(() => {});

    spy.mockClear();

    await router.navigate("users");

    // Slot-shift (RFC-4 M2 / #1548): search channel at position 3 (undefined here).
    expect(spy).toHaveBeenCalledWith(
      "users",
      undefined,
      undefined,
      false,
      false,
    );
  });

  it("boolean dedup: listener NOT called if value unchanged (both active)", async () => {
    // Navigate to users first so users source starts active
    await router.navigate("users");
    const source = createActiveRouteSource(router, "users");

    expect(source.getSnapshot()).toBe(true);

    const listener = vi.fn();

    source.subscribe(listener);

    // Navigate users → users.view: users is still active (strict=false), so
    // isActiveRoute("users") answers true again → Object.is(true, true) → no update
    await router.navigate("users.view", { id: "1" });

    expect(listener).not.toHaveBeenCalled();
    expect(source.getSnapshot()).toBe(true);
  });

  it("boolean dedup: listener NOT called if value unchanged (both inactive)", async () => {
    const source = createActiveRouteSource(router, "admin");

    expect(source.getSnapshot()).toBe(false);

    const listener = vi.fn();

    source.subscribe(listener);

    // Navigate home → users: isActiveRoute("admin") answers false again
    await router.navigate("users");

    // admin is still false, listener should not be called
    expect(listener).not.toHaveBeenCalled();
  });

  it("boolean dedup: listener NOT called when navigation is related but boolean unchanged", async () => {
    // Same-subtree navigation with only a param changed: isActiveRoute("users")
    // returns true on both sides → updateSnapshot skipped (Object.is dedup).
    await router.navigate("users.view", { id: "1" });

    const source = createActiveRouteSource(router, "users");

    expect(source.getSnapshot()).toBe(true);

    const listener = vi.fn();

    source.subscribe(listener);

    await router.navigate("users.view", { id: "2" });

    expect(source.getSnapshot()).toBe(true);
    expect(listener).not.toHaveBeenCalled();
  });

  it("destroy: is a no-op on shared cached source (listener still receives updates)", async () => {
    const source = createActiveRouteSource(router, "admin");
    const listener = vi.fn();

    source.subscribe(listener);

    source.destroy();
    await router.navigate("admin");

    // Shared cached source ignores external destroy() — updates still flow.
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("destroy: idempotent — snapshot value stable across N destroys (cached no-op)", () => {
    const source = createActiveRouteSource(router, "admin");
    const beforeDestroy = source.getSnapshot();

    source.destroy();

    expect(source.getSnapshot()).toBe(beforeDestroy);

    expect(() => {
      source.destroy();
      source.destroy();
    }).not.toThrow();

    expect(source.getSnapshot()).toBe(beforeDestroy);
  });

  it("a source subscribed before start() turns on with the start navigation (previousRoute undefined)", async () => {
    // Create source BEFORE starting — so the first nav event has previousRoute=undefined
    const freshRouter = createRouter([
      { name: "home", path: "/" },
      { name: "admin", path: "/admin" },
    ]);

    // Sources for "home", created before start. Initial value: false (no state yet)
    const source = createActiveRouteSource(freshRouter, "home");
    const listener = vi.fn();

    source.subscribe(listener);

    // Start at home — fires next = { route: home-state, previousRoute: undefined };
    // isActiveRoute("home") = true → updates source from false to true
    await freshRouter.start("/");

    expect(source.getSnapshot()).toBe(true);
    expect(listener).toHaveBeenCalledTimes(1);

    freshRouter.stop();
  });

  it("post-destroy: getSnapshot still returns last value", async () => {
    await router.navigate("admin");
    const source = createActiveRouteSource(router, "admin");

    expect(source.getSnapshot()).toBe(true);

    source.destroy();

    expect(source.getSnapshot()).toBe(true);
  });

  it("post-destroy: subscribe still works (shared source survives external teardown)", async () => {
    const source = createActiveRouteSource(router, "admin");

    source.destroy();

    const listener = vi.fn();
    const unsubscribe = source.subscribe(listener);

    await router.navigate("admin");

    expect(listener).toHaveBeenCalledTimes(1);

    unsubscribe();
  });

  it("reconnect: active state changed while disconnected is reconciled on re-subscribe (#766)", async () => {
    const source = createActiveRouteSource(router, "users");

    // Connect at "home" (users inactive), then drop the last listener so the
    // lazy source disconnects from the router.
    const unsub1 = source.subscribe(() => {});

    expect(source.getSnapshot()).toBe(false);

    unsub1();

    // Navigate into the "users" subtree while the source has ZERO listeners.
    await router.navigate("users.view", { id: "1" });

    // Re-subscribe: the catch-up that follows the connect sets the boolean to
    // the current router state (true) instead of replaying the stale `false`,
    // and notifies the just-added listener.
    const listener = vi.fn();
    const unsub2 = source.subscribe(listener);

    expect(source.getSnapshot()).toBe(true);
    expect(listener).toHaveBeenCalledTimes(1);

    unsub2();
  });

  describe("hash-aware active state (#532)", () => {
    function makeRouterWithUrlContext(initialHash = ""): Router {
      const r = createRouter([
        { name: "home", path: "/" },
        { name: "settings", path: "/settings" },
      ]);

      // Tiny stand-in for browser-plugin's onTransitionSuccess: write the
      // requested hash to state.context.url after every navigation.
      // Cast to any keeps the test isolated from the URL-plugin module
      // augmentations of NavigationOptions / StateContext.
      r.usePlugin(((): unknown => ({
        onTransitionSuccess: (
          toState: unknown,
          _from: unknown,
          opts: unknown,
        ) => {
          const optsAny = opts as
            { hash?: string; hashChange?: boolean } | undefined;
          const ctx = (toState as { context: Record<string, unknown> }).context;
          const prevUrl = ctx.url as { hash?: string } | undefined;
          const prevHash = prevUrl?.hash ?? initialHash;
          const next = optsAny?.hash ?? prevHash;

          ctx.url = Object.freeze({
            hash: next,
            hashChanged: optsAny?.hashChange ?? next !== prevHash,
          });
        },
      })) as Parameters<typeof r.usePlugin>[0]);

      return r;
    }

    it("initial value: true when route AND hash both match", async () => {
      const r = makeRouterWithUrlContext("billing");

      await r.start("/settings");

      const source = createActiveRouteSource(
        r,
        "settings",
        undefined,
        undefined,
        {
          hash: "billing",
        },
      );

      expect(source.getSnapshot()).toBe(true);

      r.stop();
    });

    it("initial value: false when route matches but hash differs", async () => {
      const r = makeRouterWithUrlContext("profile");

      await r.start("/settings");

      const source = createActiveRouteSource(
        r,
        "settings",
        undefined,
        undefined,
        {
          hash: "billing",
        },
      );

      expect(source.getSnapshot()).toBe(false);

      r.stop();
    });

    it("initial value: false when hash is empty-string sentinel and current is non-empty", async () => {
      const r = makeRouterWithUrlContext("anchor");

      await r.start("/settings");

      const source = createActiveRouteSource(
        r,
        "settings",
        undefined,
        undefined,
        {
          hash: "",
        },
      );

      expect(source.getSnapshot()).toBe(false);

      r.stop();
    });

    it("flips on a same-route hash change: every emission re-reads the fragment", async () => {
      const r = makeRouterWithUrlContext("profile");

      await r.start("/settings");

      const source = createActiveRouteSource(
        r,
        "settings",
        undefined,
        undefined,
        {
          hash: "billing",
        },
      );

      expect(source.getSnapshot()).toBe(false);

      const listener = vi.fn();

      source.subscribe(listener);

      await r
        .navigate(
          "settings",
          {},
          // Cast keeps this test independent of URL-plugin augmentations.
          undefined,
          { hash: "billing", force: true, hashChange: true } as Parameters<
            typeof r.navigate
          >[2],
        )
        .catch(() => {});

      expect(source.getSnapshot()).toBe(true);
      expect(listener).toHaveBeenCalled();

      r.stop();
    });

    it("hash-undefined source ignores hash (legacy semantics preserved)", async () => {
      const r = makeRouterWithUrlContext("billing");

      await r.start("/settings");

      const source = createActiveRouteSource(r, "settings");

      // Connected, so the router listener takes each navigation.
      source.subscribe(() => {});

      expect(source.getSnapshot()).toBe(true);

      // The router listener runs with `hash === undefined`: the fragment is not
      // compared, only the route.
      await r.navigate("home").catch(() => {});

      expect(source.getSnapshot()).toBe(false);

      r.stop();
    });

    it("hash-aware source returns false on hash-plugin runtime (no state.context.url)", async () => {
      const r = createRouter([
        { name: "home", path: "/" },
        { name: "settings", path: "/settings" },
      ]);

      await r.start("/settings");

      const source = createActiveRouteSource(
        r,
        "settings",
        undefined,
        undefined,
        {
          hash: "billing",
        },
      );

      // Lazy: subscribe so the router listener runs on each navigation and
      // reads the fragment from a missing state.context.url (#766).
      source.subscribe(() => {});

      // No URL plugin → state.context.url undefined → readContextHash returns ""
      // → does not equal "billing" → not active.
      expect(source.getSnapshot()).toBe(false);

      // With `hash !== undefined` and no state.context.url, every navigation
      // reads the fragment as "": the source stays false on the route as off it.
      await r.navigate("home").catch(() => {});

      expect(source.getSnapshot()).toBe(false);

      await r.navigate("settings").catch(() => {});

      expect(source.getSnapshot()).toBe(false);

      r.stop();
    });

    it("cache key separates hash variants", async () => {
      const r = makeRouterWithUrlContext("billing");

      await r.start("/settings");

      const a = createActiveRouteSource(r, "settings", undefined, undefined, {
        hash: "profile",
      });
      const b = createActiveRouteSource(r, "settings", undefined, undefined, {
        hash: "billing",
      });
      const c = createActiveRouteSource(r, "settings", undefined, undefined, {
        hash: "profile",
      });

      // a and b are distinct (different hash), a and c are same (cache hit)
      expect(a).toBe(c);
      expect(a).not.toBe(b);
      expect(a.getSnapshot()).toBe(false); // hash differs from "billing"
      expect(b.getSnapshot()).toBe(true);

      r.stop();
    });
  });
});
