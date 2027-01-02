import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

import {
  createRouter,
  errorCodes,
  events,
  RouterError,
} from "@real-router/core";
import {
  getDependenciesApi,
  getLifecycleApi,
  getPluginApi,
  getRoutesApi,
} from "@real-router/core/api";

import { getInternals } from "../../../../src/internals";
import { createTestRouter } from "../../../helpers";

import type { Router } from "@real-router/core";
import type { PluginApi } from "@real-router/core/api";

let router: Router;
let api: PluginApi;

describe("getPluginApi()", () => {
  beforeEach(() => {
    router = createTestRouter();
    api = getPluginApi(router);
  });

  afterEach(() => {
    if (router.isActive()) {
      router.stop();
    }
  });

  it("should return an object with all expected methods", () => {
    expect(typeof api.makeState).toBe("function");
    expect(typeof api.forwardState).toBe("function");
    expect(typeof api.matchPath).toBe("function");
    expect(typeof api.setRootPath).toBe("function");
    expect(typeof api.getRootPath).toBe("function");
    expect(typeof api.addEventListener).toBe("function");
    expect(typeof api.buildNavigationState).toBe("function");
    expect(typeof api.getOptions).toBe("function");
    expect(typeof api.getTree).toBe("function");
    expect(typeof api.addInterceptor).toBe("function");
    expect(typeof api.extendRouter).toBe("function");
  });

  it("should return the cached instance on each call for the same router (#525)", () => {
    // Mirrors getNavigator()'s WeakMap-cached behaviour: avoids repeated
    // closure allocations and gives spy/stub helpers a stable identity to
    // attach to (browser-plugin/hash-plugin/navigation-plugin recovery
    // tests spy on `getPluginApi(router).navigateToState`).
    const api2 = getPluginApi(router);

    expect(api).toBe(api2);
  });

  it("should return a different instance per router", () => {
    const router2 = createTestRouter();

    expect(getPluginApi(router)).not.toBe(getPluginApi(router2));

    router2.stop();
  });

  it("makeState should delegate to router.makeState", () => {
    const state = api.makeState("home", {}, undefined, "/home");

    expect(state.name).toBe("home");
    expect(state.path).toBe("/home");
  });

  it("forwardState should delegate to router.forwardState", () => {
    const result = api.forwardState("home", {});

    expect(result.name).toBe("home");
  });

  it("addInterceptor('forwardState') should wrap forwardState", () => {
    const unsub = api.addInterceptor(
      "forwardState",
      (_next, _name, params) => ({
        name: "users",
        params,
        search: {},
      }),
    );

    expect(api.forwardState("home", {}).name).toBe("users");

    unsub();

    expect(api.forwardState("home", {}).name).toBe("home");
  });

  it("matchPath should delegate to router.matchPath", () => {
    const state = api.matchPath("/home");

    expect(state).toBeDefined();
    expect(state!.name).toBe("home");
  });

  it("setRootPath/getRootPath should delegate to router", () => {
    api.setRootPath("/app");

    expect(api.getRootPath()).toBe("/app");
    expect(router.buildPath("home")).toBe("/app/home");

    api.setRootPath("");
  });

  it("addEventListener should register event listeners", async () => {
    await router.start("/home");
    let called = false;
    const unsub = api.addEventListener(events.TRANSITION_SUCCESS, () => {
      called = true;
    });

    await router.navigate("users");

    expect(called).toBe(true);

    unsub();
  });

  it("getOptions should delegate to router.getOptions", () => {
    const opts = api.getOptions();

    expect(opts).toBeDefined();
    expect(opts.defaultRoute).toBe("home");
  });

  it("getTree should delegate to router.getTree", () => {
    const tree = api.getTree() as { children: ReadonlyMap<string, unknown> };

    expect(tree).toBeDefined();
    expect(tree.children.size).toBeGreaterThan(0);
  });

  it("matchPath should return undefined for non-matching path", () => {
    const result = api.matchPath("/no-such-route");

    expect(result).toBeUndefined();
  });

  it("should throw ROUTER_DISPOSED for addEventListener after dispose", () => {
    router.dispose();

    const disposedApi = getPluginApi(router);

    expect(() => {
      disposedApi.addEventListener(events.TRANSITION_SUCCESS, () => {});
    }).toThrow(RouterError);
  });

  it("should throw ROUTER_DISPOSED for setRootPath after dispose", () => {
    router.dispose();

    const disposedApi = getPluginApi(router);

    expect(() => {
      disposedApi.setRootPath("/app");
    }).toThrow(RouterError);
  });

  it("should throw TypeError for invalid router instance", () => {
    expect(() => getPluginApi({} as Router)).toThrow(TypeError);
  });
});

describe("setRootPath refuses while a navigation is in flight (#1755)", () => {
  /**
   * `applyRootPath` rebuilds tree AND matcher from the same definitions, so
   * every route name survives and every route PATH moves. That is the whole-tree
   * destruction `clear` and `replace` are refused for mid-navigation — and
   * `setRootPath` was the one member of the family that applied anyway.
   *
   * Measured before the gate: an activation guard calling it made its OWN
   * navigation resolve and commit `{ name: "users", path: "/users" }` while
   * `buildPath("users")` had become `/app/users` and nothing owned `/users`.
   * Every URL plugin writes that path to the address bar, so the next Back is a
   * 404 for the route the router believes it is on.
   *
   * ⚠ Deliberately NOT a commit-door fix. The committed state is identical
   * whether the call lands mid-navigation or one statement after it — measured
   * both ways — so widening `completeTransition` to ask ownership would pay the
   * #307 hot path to catch half a class. What is specific to the window is that
   * a destructive tree-wide mutator ran where its siblings refuse; the residual
   * "setRootPath does not revalidate" is #1752's Gap B.
   */
  const routes = [
    { name: "home", path: "/home" },
    { name: "users", path: "/users" },
  ];

  it("does not apply, and the in-flight navigation commits a consistent state", async () => {
    const r = createRouter(routes, { allowNotFound: true });

    await r.start("/home");

    getLifecycleApi(r).addActivateGuard("users", () => () => {
      getPluginApi(r).setRootPath("/app");

      return true;
    });

    await expect(r.navigate("users")).resolves.toBeDefined();

    // The discriminator is not the throw (there is none) but the STATE: before
    // the gate this committed `/users` while `buildPath` said `/app/users`.
    expect(getPluginApi(r).getRootPath()).toBe("");
    expect(r.getState()?.path).toBe("/users");
    expect(r.buildPath("users")).toBe("/users");

    r.dispose();
  });

  it("is a logged no-op, not a throw — the navigation is unaffected", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const r = createRouter(routes, { allowNotFound: true });

    await r.start("/home");

    let threw: unknown;

    getLifecycleApi(r).addActivateGuard("users", () => () => {
      try {
        getPluginApi(r).setRootPath("/app");
      } catch (error) {
        threw = error;
      }

      return true;
    });

    await r.navigate("users");

    // The family's own rule: a condition that clears by itself gets a log, one
    // that never does gets a throw. A navigation settles; a `TREE_CHANGED`
    // dispatch (the ban beside this one) cannot be waited out from inside it.
    expect(threw).toBeUndefined();
    expect(r.getState()?.name).toBe("users");
    // ⚠ The LOG half is asserted too. Without this the "logged no-op" claim was
    // half-unpinned: silence and a log are indistinguishable to every other
    // assertion here, and silence is the outcome the refusal exists to avoid.
    expect(
      errorSpy.mock.calls.some((call) =>
        String(call[0]).includes("[router.setRootPath]"),
      ),
    ).toBe(true);

    errorSpy.mockRestore();
    r.dispose();
  });

  it("refuses from a canDeactivate guard too — the TRANSITION_STARTED half", async () => {
    // ⚠ The cell that pins the PREDICATE rather than the policy. Every other
    // in-flight cell here runs from an activation guard or a `subscribeLeave`
    // listener, i.e. `LEAVE_APPROVED` — so substituting `isLeaveApproved()` for
    // `isTransitioning()` left the whole suite green while a `canDeactivate`
    // guard reproduced the full damage. `isTransitioning()` spans BOTH bands,
    // and this is the only test that says so.
    const r = createRouter(routes, { allowNotFound: true });

    await r.start("/home");

    getLifecycleApi(r).addDeactivateGuard("home", () => () => {
      getPluginApi(r).setRootPath("/app");

      return true;
    });

    await r.navigate("users");

    expect(getPluginApi(r).getRootPath()).toBe("");
    expect(r.buildPath("users")).toBe("/users");

    r.dispose();
  });

  it("reports the refusal — a teardown cannot wait for the navigation", async () => {
    // The one place this door departs from its `void` + log siblings. The
    // refusal's justification is "the condition clears by itself", which is
    // false for a `teardown()`: the plugin will never call again, so a refused
    // restore is permanent. Returning `void` made it undetectable — measured, a
    // plugin holding a path prefix leaked it forever when torn down in flight.
    const r = createRouter(routes, { allowNotFound: true });

    await r.start("/home");

    let applied: boolean | undefined;
    let appliedAfter: boolean | undefined;

    getLifecycleApi(r).addActivateGuard("users", () => () => {
      applied = getPluginApi(r).setRootPath("/app");

      return true;
    });

    await r.navigate("users");

    appliedAfter = getPluginApi(r).setRootPath("/app");

    expect(applied).toBe(false);
    expect(appliedAfter).toBe(true);
    expect(getPluginApi(r).getRootPath()).toBe("/app");
    expect(r.buildPath("users")).toBe("/app/users");

    r.dispose();
  });

  it("allows a QUERY-only change in the same window — it moves no paths", async () => {
    // The gate is scoped to the PATH half of the root, and that scoping is not
    // a nicety. `@real-router/persistent-params-plugin` declares its keys on
    // the root path and takes them off in `teardown()`; the whole-string form
    // silently refused that when `unsubscribe()` was reached from a guard or a
    // leave listener, leaving the keys declared on a router the caller believed
    // was clean — with no throw for the plugin's own `catch` to see. Measured
    // with the gate off: `"" → "/app"` commits a `state.path` the tree cannot
    // match, while `"" → "?lang"` and its inverse both commit a state that still
    // round-trips.
    const r = createRouter(routes, { allowNotFound: true });

    await r.start("/home");

    getLifecycleApi(r).addActivateGuard("users", () => () => {
      getPluginApi(r).setRootPath("?lang");

      return true;
    });

    await r.navigate("users");

    expect(getPluginApi(r).getRootPath()).toBe("?lang");
    expect(getPluginApi(r).getDeclaredQueryNames("users")).toStrictEqual([
      "lang",
    ]);
    // and the in-flight navigation still committed something coherent
    expect(r.getState()?.path).toBe("/users");
    expect(r.buildPath("users")).toBe("/users");

    r.dispose();
  });

  it("refuses when the PATH half moves even if the query half is untouched", async () => {
    const r = createRouter(routes, { allowNotFound: true });

    getPluginApi(r).setRootPath("/app?lang");

    await r.start("/app/home");

    getLifecycleApi(r).addActivateGuard("users", () => () => {
      // query half identical, path half moves — still the damaging half
      getPluginApi(r).setRootPath("/other?lang");

      return true;
    });

    await r.navigate("users");

    expect(getPluginApi(r).getRootPath()).toBe("/app?lang");
    expect(r.buildPath("users")).toBe("/app/users");

    r.dispose();
  });

  it("CONTROL — applies before start()", () => {
    // Split from the settled-router control below: as one test the first
    // `expect` aborts before the second half is built, so "always refuse" reds
    // one case and hides the other.
    const r = createRouter(routes, { allowNotFound: true });

    getPluginApi(r).setRootPath("/app");

    expect(getPluginApi(r).getRootPath()).toBe("/app");
    expect(r.buildPath("users")).toBe("/app/users");

    r.dispose();
  });

  it("CONTROL — applies after a navigation settles", async () => {
    const r = createRouter(routes, { allowNotFound: true });

    await r.start("/home");
    await r.navigate("users");
    getPluginApi(r).setRootPath("/app");

    expect(getPluginApi(r).getRootPath()).toBe("/app");
    expect(r.buildPath("users")).toBe("/app/users");

    r.dispose();
  });

  it("CONTROL — the disposed check and the reentrancy ban still win", async () => {
    const disposed = createRouter(routes, { allowNotFound: true });

    disposed.dispose();

    expect(() => {
      getPluginApi(disposed).setRootPath("/app");
    }).toThrow(RouterError);

    // The reentrancy ban throws where this one logs, and it is ordered ABOVE
    // the new gate: inside a TREE_CHANGED dispatch there is no navigation in
    // flight, so only the ban can speak.
    const emitting = createRouter(routes, { allowNotFound: true });
    let code: string | undefined;

    getRoutesApi(emitting).subscribeChanges(() => {
      try {
        getPluginApi(emitting).setRootPath("/x");
      } catch (error) {
        code = (error as RouterError).code;
      }
    });

    getRoutesApi(emitting).add({ name: "extra", path: "/extra" });

    expect(code).toBe(errorCodes.REENTRANT_TREE_MUTATION);
    expect(getPluginApi(emitting).getRootPath()).toBe("");

    emitting.dispose();
  });

  it("the ban still wins when BOTH conditions hold — order is observable", async () => {
    // The only cell where the two predicates are true together: a guard adds a
    // route mid-navigation, the resulting TREE_CHANGED dispatch reaches a
    // handler, and that handler calls `setRootPath`. `isTransitioning()` is
    // true AND a dispatch is on the stack.
    //
    // The ban has to win. It is the stronger statement — a structural violation
    // that no amount of waiting fixes — and it is LOUD, where the new gate is a
    // log the caller can miss. Putting the gate first turns this into a silent
    // no-op, and nothing else in the suite separates the two orderings.
    const r = createRouter(routes, { allowNotFound: true });

    await r.start("/home");

    let code: string | undefined;
    let sawDispatch = false;

    getRoutesApi(r).subscribeChanges(() => {
      sawDispatch = true;

      try {
        getPluginApi(r).setRootPath("/x");
      } catch (error) {
        code = (error as RouterError).code;
      }
    });

    getLifecycleApi(r).addActivateGuard("users", () => () => {
      getRoutesApi(r).add({ name: "extra", path: "/extra" });

      return true;
    });

    await r.navigate("users");

    expect(sawDispatch).toBe(true);
    expect(code).toBe(errorCodes.REENTRANT_TREE_MUTATION);

    r.dispose();
  });

  describe("the two members published by #2339 slice 2", () => {
    it("getDeclaredQueryNames answers a route's DECLARED query names, path slots excluded", () => {
      expect(api.getDeclaredQueryNames("section.query")).toStrictEqual([
        "param1",
        "param2",
        "param3",
      ]);
      // `section` is a PATH slot on the parent, so it is not a query name
      expect(api.getDeclaredQueryNames("section.view")).toStrictEqual([]);
    });

    it("getDeclaredQueryNames lists a name declared at several levels once (#2578)", () => {
      const held = createRouter([
        {
          name: "list",
          path: "/list?sort&lang",
          children: [{ name: "item", path: "/item?sort&tab" }],
        },
      ]);

      getPluginApi(held).setRootPath("?lang");

      expect(
        getPluginApi(held).getDeclaredQueryNames("list.item"),
      ).toStrictEqual(["lang", "sort", "tab"]);
    });

    /** Routes of a table whose `/files/*rest?rest` declares a name in both channels. */
    const SHARED_NAME = [
      ["below a splat", "files.edit", ["rest"]],
      ["below a splat, on a `~` path", "files.raw", ["rest"]],
      ["control: the splat's own route", "files", []],
      ["control: a route that binds the name itself", "files.at", []],
    ] as const;

    it("the shared name is asked about on each of its routes", () => {
      expect(SHARED_NAME).toHaveLength(4);
    });

    it.each(SHARED_NAME)(
      "getDeclaredQueryNames leaves out a name the route's URL carries in the path, and no other: %s (#2578)",
      (_label, name, names) => {
        const held = createRouter([
          {
            name: "files",
            path: "/files/*rest?rest",
            children: [
              { name: "edit", path: "/edit" },
              { name: "raw", path: "~/raw" },
              { name: "at", path: "/at/:rest" },
            ],
          },
        ]);

        expect(getPluginApi(held).getDeclaredQueryNames(name)).toStrictEqual(
          names,
        );
      },
    );

    it("navigate refuses in the params bag a query name a splat above shares, whose value no URL would hold (#2578)", async () => {
      const held = createRouter([
        {
          name: "files",
          path: "/files/*rest",
          children: [{ name: "edit", path: "/edit?rest" }],
        },
      ]);

      await held.start("/files/a");

      expect(() => held.navigate("files.edit", { rest: "b" })).toThrow(
        'Route "files.edit" declares `rest` as a query param',
      );

      const state = await held.navigate("files.edit", {}, { rest: "b" });

      expect(state.path).toBe("/files/edit?rest=b");

      held.stop();
    });

    it("getDeclaredQueryNames answers for a route the tree does not hold", () => {
      // The door is total — a name is not a claim that the route exists.
      expect(api.getDeclaredQueryNames("nope")).toStrictEqual([]);
    });

    it("logger is a frozen three-method view, not the instance", () => {
      expect(api.logger).toBe(getPluginApi(router).logger);
      expect(Object.isFrozen(api.logger)).toBe(true);
      expect(
        Object.keys(api.logger).toSorted((a, b) => a.localeCompare(b)),
      ).toStrictEqual(["error", "log", "warn"]);

      // The instance behind it carries `configure`, which would let any holder
      // re-aim this router's logging for every consumer at once. The view is
      // what closes that, so the absence is the assertion.
      expect(
        (api.logger as unknown as { configure?: unknown }).configure,
      ).toBeUndefined();
    });

    it("the view DELEGATES, so a spy installed after the surface is built lands", () => {
      // Built before the spy: if the view had copied the methods, the spy would
      // be missed — which is the difference between this class and an alias.
      const seen: string[][] = [];

      for (const method of ["log", "warn", "error"] as const) {
        vi.spyOn(getInternals(router).logger, method).mockImplementation(
          (context, message) => {
            seen.push([method, context, message]);
          },
        );

        api.logger[method]("ctx", `${method}-message`);
      }

      expect(seen).toStrictEqual([
        ["log", "ctx", "log-message"],
        ["warn", "ctx", "warn-message"],
        ["error", "ctx", "error-message"],
      ]);
    });
  });

  describe("the dependency and guard facts published by #2382", () => {
    it("getResolvedLimits is the frozen resolved object, coerced once", () => {
      const limited = createRouter([], {
        limits: { maxDependencies: "7" as unknown as number },
      });
      const limits = getPluginApi(limited).getResolvedLimits();

      expect(limits.maxDependencies).toBe(7);
      // An unset limit arrives resolved, not absent.
      expect(limits.maxPlugins).toBe(api.getResolvedLimits().maxPlugins);
      expect(typeof limits.maxPlugins).toBe("number");
      expect(Object.isFrozen(limits)).toBe(true);
      expect(getPluginApi(limited).getResolvedLimits()).toBe(limits);
    });

    it("getDependencyKeys lists own string keys, __proto__ included, as a fresh frozen array", () => {
      const withDeps = createRouter([], {}, { a: 1 });
      const deps = getDependenciesApi(withDeps);
      const pluginApi = getPluginApi(withDeps);

      deps.setAll(JSON.parse('{"__proto__": 2}') as never);
      deps.set(Symbol.for("sym") as never, 3 as never);

      const keys = pluginApi.getDependencyKeys();

      expect(keys).toStrictEqual(["a", "__proto__"]);
      expect(Object.isFrozen(keys)).toBe(true);
      expect(pluginApi.getDependencyKeys()).not.toBe(keys);
      // The container `getAll` hands out withholds `__proto__`.
      expect(Object.keys(deps.getAll())).toStrictEqual(["a"]);

      deps.remove("a");

      expect(pluginApi.getDependencyKeys()).toStrictEqual(["__proto__"]);
    });

    it("getExternalGuardNames lists external guard names, deactivate first, each once", () => {
      const guarded = createRouter([
        { name: "a", path: "/a", canActivate: () => () => true },
        { name: "b", path: "/b" },
      ]);
      const lifecycle = getLifecycleApi(guarded);
      const pluginApi = getPluginApi(guarded);

      lifecycle.addActivateGuard("orphan", () => () => true);
      lifecycle.addActivateGuard("b", () => () => true);
      lifecycle.addDeactivateGuard("b", () => () => true);

      const names = pluginApi.getExternalGuardNames();

      // `a` carries only a DEFINITION guard, so it is absent.
      expect(names).toStrictEqual(["b", "orphan"]);
      expect(Object.isFrozen(names)).toBe(true);
      expect(pluginApi.getExternalGuardNames()).not.toBe(names);

      lifecycle.removeActivateGuard("orphan");

      expect(pluginApi.getExternalGuardNames()).toStrictEqual(["b"]);
    });
  });
});
