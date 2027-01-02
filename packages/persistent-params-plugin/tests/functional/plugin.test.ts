import { createRouter } from "@real-router/core";
import {
  getLifecycleApi,
  getPluginApi,
  getRoutesApi,
} from "@real-router/core/api";
import { describe, beforeEach, afterEach, it, expect, vi } from "vitest";

import { persistentParamsPluginFactory as persistentParamsPlugin } from "@real-router/persistent-params-plugin";

import type { Router } from "@real-router/core";

let router: Router;

describe("Persistent params plugin", () => {
  beforeEach(async () => {
    router = createRouter(
      [
        { name: "home", path: "/" },
        // Persistent params ARE query params (plugin contract): declare them as
        // `?…` so they route to state.search and reach the URL. Since #1549 3a
        // removed splitParamsBySearch, an UNdeclared caller key stays in
        // state.params and never reaches the URL query.
        { name: "route1", path: "/route1/:id?mode&lang&theme" },
        { name: "route2", path: "/route2/:id?mode&lang&theme" },
        { name: "route3", path: "/route3/:id?mode&lang&theme" },
      ],
      { defaultRoute: "home", queryParamsMode: "default" },
    );
  });

  afterEach(() => {
    router.stop();
  });

  describe("Basic Functionality", () => {
    beforeEach(async () => {
      router.usePlugin(persistentParamsPlugin(["mode"]));
    });

    it("should not include persistent param initially when not provided", async () => {
      await router.start("route1");
      await router.navigate("route2", { id: "2" });

      const state = router.getState();

      expect(state?.path).toBe("/route2/2");
    });

    it("should persist parameter after it was passed once", async () => {
      await router.start("route1");
      await router.navigate("route2", { id: "2" });
      await router.navigate("route1", { id: "1" }, { mode: "dev" });

      const stateWithMode = router.getState();

      expect(stateWithMode?.path).toBe("/route1/1?mode=dev");
    });

    it("should inject saved persistent param in subsequent navigations", async () => {
      await router.start("route1");
      await router.navigate("route2", { id: "2" });
      await router.navigate("route1", { id: "1" }, { mode: "dev" });
      await router.navigate("route2", { id: "2" });

      const finalState = router.getState();

      expect(finalState?.path).toBe("/route2/2?mode=dev");
    });

    it("should extract persistent param from initial URL", async () => {
      await router.start("/route2/1?mode=dev");

      const state = router.getState();

      expect(state?.params).toStrictEqual({ id: "1" });
      expect(state?.search).toStrictEqual({ mode: "dev" });
    });

    it("should inject persistent param from initial URL on subsequent navigation", async () => {
      await router.start("/route2/1?mode=dev");
      await router.navigate("route2", { id: "2" });

      const state = router.getState();

      expect(state?.path).toBe("/route2/2?mode=dev");
    });

    it("should accept string values", async () => {
      await router.start("/");

      await router.navigate("route1", { id: "1" }, { mode: "dev" });

      const state = router.getState();

      expect(state?.search.mode).toBe("dev");
    });

    it("should accept number values", async () => {
      await router.start("/");

      await router.navigate(
        "route1",
        { id: "1" },
        { mode: 42 as unknown as string },
      );

      const state = router.getState();

      expect(state?.search.mode).toBe(42);
    });

    it("should accept boolean values", async () => {
      await router.start("/");

      await router.navigate(
        "route1",
        { id: "1" },
        { mode: true as unknown as string },
      );

      const state = router.getState();

      expect(state?.search.mode).toBe(true);
    });

    it("should accept undefined to remove parameter", async () => {
      await router.start("/");
      await router.navigate("route1", { id: "1" }, { mode: "dev" });

      await router.navigate("route2", { id: "2" }, { mode: undefined });

      const state = router.getState();

      expect(state?.params.mode).toBeUndefined();
    });
  });

  describe("Basic Functionality - Default Values", () => {
    it("should inject default param value from configuration", async () => {
      router.usePlugin(persistentParamsPlugin({ mode: "dev" }));
      await router.start("/");
      await router.navigate("route1", { id: "1" });

      const state = router.getState();

      expect(state?.path).toStrictEqual("/route1/1?mode=dev");
    });

    it("should store and apply multiple default parameters", async () => {
      router.usePlugin(persistentParamsPlugin({ mode: "dev", lang: "en" }));
      await router.start("/");

      expect(router.buildPath("route2", { id: "2" })).toBe(
        "/route2/2?mode=dev&lang=en",
      );

      await router.navigate("route1", { id: "1" });

      const state = router.getState();

      expect(state?.path).toBe("/route1/1?mode=dev&lang=en");
    });
  });

  describe("Basic Functionality - Multiple Persistent Params", () => {
    beforeEach(async () => {
      router.usePlugin(persistentParamsPlugin(["mode", "lang", "theme"]));
      await router.start("/");
    });

    it("should persist multiple parameters independently", async () => {
      await router.navigate(
        "route1",
        { id: "1" },
        { mode: "dev", lang: "en", theme: "light" },
      );
      await router.navigate("route2", { id: "2" });

      const state = router.getState();

      expect(state?.search.mode).toBe("dev");
      expect(state?.search.lang).toBe("en");
      expect(state?.search.theme).toBe("light");
    });

    it("should only update changed parameters", async () => {
      await router.navigate(
        "route1",
        { id: "1" },
        { mode: "dev", lang: "en", theme: "light" },
      );

      await router.navigate("route2", { id: "2" }, { mode: "prod" });

      const state = router.getState();

      expect(state?.search.mode).toBe("prod");
      expect(state?.search.lang).toBe("en");
      expect(state?.search.theme).toBe("light");
    });
  });

  describe("Basic Functionality - Integration with Router API", () => {
    beforeEach(async () => {
      router.usePlugin(persistentParamsPlugin({ mode: "dev" }));
      await router.start("/");
    });

    it("should use persistent params in buildPath", async () => {
      const builtPath = router.buildPath("route2", { id: "2" });

      expect(builtPath).toBe("/route2/2?mode=dev");
    });

    it("injects persistent params into the explicit search channel (search-aware buildPath)", () => {
      // buildPath(name, params, search) — RFC-4 M2 slot-shift (#1548): persistent
      // (query) params land in the search channel, not the path bag. Passing an
      // explicit search (even `{}`) takes the search-aware interceptor branch,
      // so `mode=dev` is injected into the query the URL builds from `search`.
      const builtPath = router.buildPath("route2", { id: "2" }, {});

      expect(builtPath).toBe("/route2/2?mode=dev");
    });

    it("buildPath should prioritize explicit value over stored", async () => {
      // beforeEach already called router.start(), navigate to set mode from URL
      await router.navigate("route1", { id: "1" }, { mode: "dev" });

      // #1847. "Explicit" means the SEARCH argument. It used to mean the params
      // bag too — the plugin read that bag as the query source, compensating for
      // core's retired `search ?? params` fallback — and that made `buildPath`
      // print an href `navigate` refuses: the same call in the params bag throws
      // `TypeError` (#1572), pinned in `search-channel-injection.test.ts`.
      const path = router.buildPath("route2", { id: "2" }, { mode: "test" });

      expect(path).toBe("/route2/2?mode=test");

      // href equals destination, on the spelling that has one.
      const committed = await router.navigate(
        "route2",
        { id: "2" },
        { mode: "test" },
      );

      expect(committed.path).toBe(path);
    });

    it("buildPath should include stored value if explicit one is missing", async () => {
      // beforeEach already called router.start(), navigate to set mode from URL
      await router.navigate("route1", { id: "1" }, { mode: "dev" });

      expect(router.buildPath("route2", { id: "2" })).toBe(
        "/route2/2?mode=dev",
      );
    });

    it("buildPath should work without params argument", async () => {
      await router.navigate("route1", { id: "1" }, { mode: "dev" });

      expect(router.buildPath("home")).toBe("/?mode=dev");
    });
  });

  describe("Basic Functionality - Navigate Method Overloads", () => {
    beforeEach(async () => {
      router.usePlugin(persistentParamsPlugin({ mode: "dev" }));
      await router.start("/");
    });

    it("should handle navigate(routeName) without params (line 237)", async () => {
      // This tests the branch: if (param1 === undefined) return originalNavigate(routeName);
      // Navigate away first to avoid SAME_STATES (router starts on "home" by default)
      await router.navigate("route1", { id: "1" });
      await router.navigate("home");

      const state = router.getState();

      expect(state?.name).toBe("home");
    });

    it("should handle navigate(routeName, params)", async () => {
      await router.navigate("route1", { id: "1" });

      const state = router.getState();

      expect(state?.path).toBe("/route1/1?mode=dev");
    });

    it("should resolve navigate(routeName) to the new state", async () => {
      // Navigate away first to avoid SAME_STATES (router starts on "home" by default)
      await router.navigate("route1", { id: "1" });
      const state = await router.navigate("home");

      expect(state).toBeDefined();
      expect(state.name).toBe("home");
    });

    it("should resolve navigate(routeName, params) to the new state", async () => {
      const state = await router.navigate("route1", { id: "1" });

      expect(state).toBeDefined();
      expect(state.path).toBe("/route1/1?mode=dev");
    });

    it("should handle navigate(routeName, params, search, options)", async () => {
      await router.navigate("route1", { id: "1" }, undefined, {
        replace: true,
      });

      const state = router.getState();

      expect(state?.path).toBe("/route1/1?mode=dev");
    });

    it("should resolve navigate(routeName, params, search, options) to the new state", async () => {
      const state = await router.navigate("route1", { id: "1" }, undefined, {
        replace: true,
      });

      expect(state).toBeDefined();
      expect(state.path).toBe("/route1/1?mode=dev");
    });

    it("should apply persistent params in all navigate overloads", async () => {
      await router.navigate("route1", { id: "1" }, { mode: "prod" });

      await router.navigate("route2", { id: "2" });

      expect(router.getState()?.path).toBe("/route2/2?mode=prod");

      const state1 = await router.navigate("route1", { id: "1" });

      expect(state1).toBeDefined();
      expect(router.getState()?.path).toBe("/route1/1?mode=prod");

      await router.navigate("route2", { id: "2" }, undefined, {
        replace: false,
      });

      expect(router.getState()?.path).toBe("/route2/2?mode=prod");

      const state2 = await router.navigate("route1", { id: "1" }, undefined, {
        replace: false,
      });

      expect(state2).toBeDefined();
      expect(router.getState()?.path).toBe("/route1/1?mode=prod");
    });
  });

  describe("Edge Cases", () => {
    describe("Empty Configuration", () => {
      it("should do nothing when passed an empty array", async () => {
        router.usePlugin(persistentParamsPlugin([]));

        await router.start("/");
        await router.navigate("route1", { id: "1" });

        const state = router.getState();

        expect(state?.path).toBe("/route1/1");
      });

      it("should do nothing when passed an empty object", async () => {
        router.usePlugin(persistentParamsPlugin({}));
        await router.start("/");
        await router.navigate("route1", { id: "1" });

        const state = router.getState();

        expect(state?.path).toBe("/route1/1");
      });
    });

    describe("Parameter Updates and Removal", () => {
      beforeEach(async () => {
        router.usePlugin(persistentParamsPlugin(["mode"]));
        await router.start("/");
      });

      it("should update persistent param value on subsequent transitions", async () => {
        await router.navigate("route1", { id: "1" }, { mode: "dev" });
        await router.navigate("route2", { id: "2" }, { mode: "prod" });
        await router.navigate("route1", { id: "3" });

        const state = router.getState();

        expect(state?.path).toBe("/route1/3?mode=prod");
      });

      it("should remove param if explicitly set to undefined", async () => {
        await router.navigate("route1", { id: "1" }, { mode: "dev" });
        await router.navigate("route2", { id: "2" }, { mode: undefined });

        const state = router.getState();

        expect(state?.path).toBe("/route2/2");
      });

      it("should include explicitly passed parameter in current transition even after removal", async () => {
        await router.navigate("route1", { id: "1" }, { mode: "dev" });
        await router.navigate("route2", { id: "2" }, { mode: undefined });
        await router.navigate("route3", { id: "3" }, { mode: "test" });

        const state = router.getState();

        expect(state?.path).toBe("/route3/3?mode=test");
      });

      it("should persist a parameter passed again after its removal (#3158)", async () => {
        await router.navigate("route1", { id: "1" }, { mode: "dev" });
        await router.navigate("route2", { id: "2" }, { mode: undefined });
        await router.navigate("route3", { id: "3" }, { mode: "test" });
        await router.navigate("route1", { id: "4" });

        expect(router.getState()?.path).toBe("/route1/4?mode=test");
      });
    });

    describe("Removal on rejected/cancelled transition (#803)", () => {
      beforeEach(async () => {
        router.usePlugin(persistentParamsPlugin({ lang: "en" }));
        await router.start("/");
      });

      it("should keep the persistent param when a removal navigation is rejected by a guard", async () => {
        // route2 activation is always blocked
        getLifecycleApi(router).addActivateGuard("route2", () => () => false);

        // attempt to remove `lang` on a transition the guard rejects
        await router
          .navigate("route2", { id: "2" }, { lang: undefined })
          .catch(() => {});

        // the transition never committed — the removal must be rolled back
        const state = await router.navigate("route1", { id: "1" });

        expect(state.search.lang).toBe("en");
        expect(state.path).toBe("/route1/1?lang=en");
      });

      it("should keep the persistent param when a removal navigation is cancelled mid-flight", async () => {
        // route2 activation suspends in an async guard, so the removal navigation
        // to route2 stays in-flight and can be superseded by another navigate
        let releaseGuard: (allow: boolean) => void = () => {};
        let enterGuard: () => void = () => {};
        const guardEntered = new Promise<void>((resolve) => {
          enterGuard = resolve;
        });

        getLifecycleApi(router).addActivateGuard("route2", () => () => {
          enterGuard();

          return new Promise<boolean>((resolve) => {
            releaseGuard = resolve;
          });
        });

        // removal navigation to route2 suspends inside the async guard
        const removal = router.navigate(
          "route2",
          { id: "2" },
          { lang: undefined },
        );

        await guardEntered;

        // supersede it with a navigation to route3 → cancels the removal
        const winner = await router.navigate("route3", { id: "3" });

        // the superseding navigation still carries the (not-yet-removed) param
        expect(winner.search.lang).toBe("en");

        // release the now-cancelled guard; the removal rejects as cancelled
        releaseGuard(true);
        await removal.catch(() => {});

        // the cancelled removal must not have dropped `lang`
        const state = await router.navigate("route1", { id: "9" });

        expect(state.search.lang).toBe("en");
      });

      it("should drop the param once a removal navigation actually commits", async () => {
        await router.navigate("route1", { id: "1" }, { lang: undefined });

        const state = await router.navigate("route3", { id: "3" });

        expect(state.path).toBe("/route3/3");
      });
    });

    describe("Parameter Synchronization", () => {
      beforeEach(async () => {
        router.usePlugin(persistentParamsPlugin(["mode", "lang"]));
        await router.start("/");
      });

      it("should stop carrying a param once a navigation sets it to undefined", async () => {
        await router.navigate(
          "route1",
          { id: "1" },
          { mode: "dev", lang: "en" },
        );
        await router.navigate("route2", { id: "2" }, { lang: undefined });
        await router.navigate("route3", { id: "3" });

        expect(router.getState()?.path).toBe("/route3/3?mode=dev");
      });

      it("should not persist parameters not listed in plugin configuration", async () => {
        await router.navigate(
          "route1",
          { id: "1", extra: "shouldNotPersist" },
          { mode: "dev" },
        );
        await router.navigate("route2", { id: "2" });

        const state = router.getState();

        expect(state?.params).not.toHaveProperty("extra");
        expect(state?.search).not.toHaveProperty("extra");
        expect(state?.params).toStrictEqual({ id: "2" });
        expect(state?.search).toStrictEqual({ mode: "dev" });
      });

      it("should not include undefined values in query string", async () => {
        await router.navigate("route1", { id: "1" }, { mode: "dev" });

        const state = router.getState();

        expect(state?.path).toBe("/route1/1?mode=dev");
      });
    });

    describe("Same Route Navigation", () => {
      beforeEach(async () => {
        router.usePlugin(persistentParamsPlugin(["mode"]));
        await router.start("/");
      });

      it("should preserve persistent param when navigating to same route", async () => {
        await router.navigate("route1", { id: "1" }, { mode: "dev" });

        try {
          await router.navigate("route1", { id: "1" });
        } catch {
          // May reject with SAME_STATES error
        }

        const state = router.getState();

        expect(state?.path).toBe("/route1/1?mode=dev");
      });
    });

    describe("Priority of Values", () => {
      beforeEach(async () => {
        router.usePlugin(persistentParamsPlugin(["mode"]));
        await router.start("/");
      });

      it("should prioritize explicit param value over persisted value", async () => {
        await router.navigate("route1", { id: "1" }, { mode: "dev" });
        await router.navigate("route2", { id: "2" }, { mode: "prod" });

        const state = router.getState();

        expect(state?.path).toBe("/route2/2?mode=prod");
      });

      it("should override stored param with explicit value", async () => {
        // beforeEach already called router.start(), navigate to set mode
        await router.navigate("route1", { id: "1" }, { mode: "dev" });
        await router.navigate("route2", { id: "2" }, { mode: "override" });

        expect(router.buildPath("route3", { id: "3" })).toBe(
          "/route3/3?mode=override",
        );
      });
    });

    describe("Empty String Value", () => {
      it("should persist empty string as a valid param value", async () => {
        router.usePlugin(persistentParamsPlugin(["mode"]));
        await router.start("/");

        await router.navigate("route1", { id: "1" }, { mode: "" });

        const state1 = router.getState();

        expect(state1?.search.mode).toBe("");

        await router.navigate("route2", { id: "2" });

        const state2 = router.getState();

        // Empty string should persist across navigations
        expect(state2?.search.mode).toBe("");
      });
    });

    describe("Special Characters", () => {
      it("should persist value containing special characters", async () => {
        router.usePlugin(persistentParamsPlugin(["mode"]));
        await router.start("/");

        const specialValue = "a&b=c d/☃";

        await router.navigate("route1", { id: "1" }, { mode: specialValue });

        const state = router.getState();

        expect(state?.path).toContain(encodeURIComponent(specialValue));
      });
    });

    describe("Router Start Timing", () => {
      it("should not persist params before await router.start() is called", async () => {
        router.usePlugin(persistentParamsPlugin(["mode"]));

        // Navigate before start - router is not started so this will be rejected
        try {
          await router.navigate("route1", { id: "1" }, { mode: "dev" });
        } catch {
          // Expected: router not started
        }

        await router.start("/");
        await router.navigate("route2", { id: "2" });

        const state = router.getState();

        expect(state?.path).toBe("/route2/2");
      });
    });

    describe("URL Parsing", () => {
      it("should include persistent param in built paths after plugin init", async () => {
        router.usePlugin(persistentParamsPlugin({ mode: "dev" }));
        await router.start("/");

        expect(router.buildPath("route1", { id: "1" })).toBe(
          "/route1/1?mode=dev",
        );
      });

      it("should handle multiple persistent params in built paths", async () => {
        router.usePlugin(
          persistentParamsPlugin({ mode: "dev", lang: "en", theme: "light" }),
        );
        await router.start("/");

        expect(router.buildPath("route1", { id: "1" })).toBe(
          "/route1/1?mode=dev&lang=en&theme=light",
        );
      });

      it("should work correctly after updating root path", async () => {
        router.usePlugin(persistentParamsPlugin(["mode"]));
        await router.start("/");
        await router.navigate("route1", { id: "1" }, { mode: "dev" });

        const state = router.getState();

        expect(state?.path).toBe("/route1/1?mode=dev");
      });
    });

    describe("Transition Callbacks", () => {
      it("should call onTransitionSuccess and persist last values", async () => {
        const plugin = persistentParamsPlugin(["mode"]);
        const spy = vi.fn();

        router.usePlugin(plugin);
        getLifecycleApi(router).addDeactivateGuard("route1", () => () => true);
        await router.start("/route1/1?mode=dev");
        router.subscribe(spy);

        await router.navigate("route2", { id: "2" }, { mode: "test" });
        await router.navigate("route3", { id: "3" });

        expect(spy).toHaveBeenCalledTimes(2);
        expect(router.getState()?.search).toMatchObject({ mode: "test" });
      });
    });
  });

  describe("Input Validation", () => {
    describe("Invalid Types", () => {
      it("should throw on null params", () => {
        expect(() => {
          persistentParamsPlugin(null as unknown as string[]);
        }).toThrow(/Invalid params configuration/);
      });

      it("should throw on number params", () => {
        expect(() => {
          persistentParamsPlugin(42 as unknown as string[]);
        }).toThrow(/Invalid params configuration/);
      });

      it("should throw on string params", () => {
        expect(() => {
          persistentParamsPlugin("mode" as unknown as string[]);
        }).toThrow(/Invalid params configuration/);
      });

      it("should throw on Date object", () => {
        expect(() => {
          persistentParamsPlugin(new Date() as unknown as string[]);
        }).toThrow(/Invalid params configuration/);
      });

      it("should throw on Map object", () => {
        expect(() => {
          persistentParamsPlugin(new Map() as unknown as string[]);
        }).toThrow(/Invalid params configuration/);
      });
    });

    describe("Invalid Array Items", () => {
      it("should throw on array with non-string items", () => {
        expect(() => {
          persistentParamsPlugin([123, "mode"] as unknown as string[]);
        }).toThrow(/Invalid params configuration/);
      });

      it("should throw on array with empty strings", () => {
        expect(() => {
          persistentParamsPlugin(["mode", ""]);
        }).toThrow(/Invalid params configuration/);
      });

      it("should throw on array with keys containing special characters", () => {
        expect(() => {
          persistentParamsPlugin(["valid", "param=bad"]);
        }).toThrow(/Invalid params configuration/);
      });

      it("should throw on array with keys containing whitespace", () => {
        expect(() => {
          persistentParamsPlugin(["param name"]);
        }).toThrow(/Invalid params configuration/);
      });
    });

    describe("Invalid Object Keys", () => {
      it("should throw on object with empty string key", () => {
        expect(() => {
          persistentParamsPlugin({ "": "value" });
        }).toThrow(/Invalid params configuration/);
      });

      it("should throw on object with keys containing special characters", () => {
        expect(() => {
          persistentParamsPlugin({ "bad=key": "value" });
        }).toThrow(/Invalid params configuration/);
      });

      it("should throw on object with keys containing question mark", () => {
        expect(() => {
          persistentParamsPlugin({ "bad?key": "value" });
        }).toThrow(/Invalid params configuration/);
      });
    });

    describe("Invalid Object Values", () => {
      it("should throw on object with non-primitive values", () => {
        expect(() => {
          persistentParamsPlugin({
            mode: { nested: "value" },
          } as unknown as Record<string, string>);
        }).toThrow(/Invalid params configuration/);
      });

      // A navigation stores `null` and arrays (#3159); a default is still a
      // string, a finite number or a boolean.
      it.each([
        ["null", null],
        ["an array", ["a"]],
        ["NaN", Number.NaN],
        ["Infinity", Number.POSITIVE_INFINITY],
        ["a Date", new Date(0)],
      ])("should throw on %s as a default value", (_label, value) => {
        expect(() => {
          persistentParamsPlugin({ mode: value } as unknown as Record<
            string,
            string
          >);
        }).toThrow(/Invalid params configuration/);
      });
    });

    describe("Valid Edge Cases", () => {
      it("should accept empty array", () => {
        expect(() => {
          router.usePlugin(persistentParamsPlugin([]));
        }).not.toThrow();
      });

      it("should accept empty object", () => {
        expect(() => {
          router.usePlugin(persistentParamsPlugin({}));
        }).not.toThrow();
      });
    });
  });

  describe("Value Types (#3159)", () => {
    beforeEach(async () => {
      router.usePlugin(persistentParamsPlugin(["mode"]));
      await router.start("/");
    });

    // `url-values-3159.test.ts` compares each value with bare core. These cells
    // hold the same split after a removal, which leaves the key tracked (#3158):
    // a value the URL carries is stored again, and a value only code passes
    // commits without being stored.
    it.each([
      ["null", null, { mode: null }],
      ["an array", [1, 2, 3], { mode: [1, 2, 3] }],
      ["an object", { nested: "object" }, {}],
      ["a function", () => "dev", {}],
      ["NaN", Number.NaN, {}],
      ["Infinity", Number.POSITIVE_INFINITY, {}],
      ["-Infinity", Number.NEGATIVE_INFINITY, {}],
    ])(
      "after the parameter's removal, %s commits and is stored only if the URL carries it",
      async (_value, value, snapshot) => {
        await router.navigate("route1", { id: "1" }, { mode: "dev" });
        await router.navigate("route2", { id: "2" }, { mode: undefined });

        const state = await router.navigate(
          "route3",
          { id: "3" },
          { mode: value as never },
        );

        expect(state.name).toBe("route3");
        expect(state.context.persistentParams).toStrictEqual(snapshot);
      },
    );
  });

  describe("Security", () => {
    describe("Prototype Pollution Protection", () => {
      beforeEach(async () => {
        router.usePlugin(persistentParamsPlugin(["mode"]));
        await router.start("/");
      });

      it("should prevent __proto__ pollution", async () => {
        const malicious: Record<string, unknown> = {
          mode: undefined,
          __proto__: { isAdmin: true },
        };

        await router.navigate("route1", {
          id: "1",
          ...(malicious as Record<string, string>),
        });

        expect(({} as Record<string, unknown>).isAdmin).toBeUndefined();
      });

      it("an object under `constructor` in the path bag is the route's data — committed untouched, never stored (#2939)", async () => {
        const meta = { prototype: { polluted: true } };
        const state = await router.navigate("route1", {
          id: "1",
          // eslint-disable-next-line @typescript-eslint/no-base-to-string -- the rule reads the key's type off `Object.prototype`
          constructor: meta,
        });

        expect(state.params).toStrictEqual({ id: "1", constructor: meta });
        expect(state.context.persistentParams).toStrictEqual({
          mode: undefined,
        });
      });

      it("should only process own properties", async () => {
        // The prototype-bearing bag is the SEARCH argument: `mode` is a
        // declared query param, so that is the channel whose own-vs-inherited
        // handling this test is about. The inherited key is the TRACKED one:
        // read as the caller's value, it would replace the stored `dev`.
        const own = await router.navigate(
          "route1",
          { id: "1" },
          { mode: "dev" },
        );

        expect(own.search.mode).toBe("dev");

        const search = Object.create({ mode: "prod" }) as Record<
          string,
          string
        >;
        const state = await router.navigate("route2", { id: "1" }, search);

        expect(state.search.mode).toBe("dev");
        expect(state.path).toBe("/route2/1?mode=dev");
      });
    });
  });

  describe("Plugin Lifecycle", () => {
    describe("Initialization", () => {
      it("should initialize plugin without errors", () => {
        expect(() => {
          router.usePlugin(persistentParamsPlugin(["mode"]));
        }).not.toThrow();
      });

      it("should allow initialization on different routers", async () => {
        const router2 = createRouter([{ name: "home", path: "/" }]);

        router.usePlugin(persistentParamsPlugin(["mode"]));

        expect(() => {
          router2.usePlugin(persistentParamsPlugin(["mode"]));
        }).not.toThrow();

        router2.stop();
      });
    });

    describe("Method Restoration (Teardown)", () => {
      it("should restore original buildPath on teardown", async () => {
        const pathBefore = router.buildPath("route1", { id: "1" });

        expect(pathBefore).toBe("/route1/1");

        const unsubscribe = router.usePlugin(
          persistentParamsPlugin({ mode: "dev" }),
        );

        const pathWithPlugin = router.buildPath("route1", { id: "1" });

        expect(pathWithPlugin).toBe("/route1/1?mode=dev");

        unsubscribe();

        const pathAfter = router.buildPath("route1", { id: "1" });

        expect(pathAfter).toBe("/route1/1");
      });

      it("should restore original navigate on teardown", async () => {
        const unsubscribe = router.usePlugin(
          persistentParamsPlugin({ mode: "dev" }),
        );

        await router.start("/");

        await router.navigate("route1", { id: "1" });

        expect(router.getState()?.path).toBe("/route1/1?mode=dev");

        unsubscribe();

        await router.navigate("route2", { id: "2" });

        expect(router.getState()?.path).toBe("/route2/2");
      });

      it("should build URLs without the tracked key after teardown", async () => {
        const pathBefore = router.buildPath("route1", { id: "1" });

        expect(pathBefore).toBe("/route1/1");

        const unsubscribe = router.usePlugin(
          persistentParamsPlugin({ mode: "dev" }),
        );

        expect(router.buildPath("route1", { id: "1" })).toBe(
          "/route1/1?mode=dev",
        );

        unsubscribe();

        expect(router.buildPath("route1", { id: "1" })).toBe("/route1/1");
      });
    });

    describe("Re-initialization After Teardown", () => {
      it("should allow plugin re-initialization after teardown", () => {
        const unsubscribe1 = router.usePlugin(persistentParamsPlugin(["mode"]));

        unsubscribe1();

        expect(() => {
          router.usePlugin(persistentParamsPlugin(["theme"]));
        }).not.toThrow();
      });

      it("should use new config after re-init with different params", async () => {
        const unsubscribe1 = router.usePlugin(
          persistentParamsPlugin({ mode: "dev" }),
        );

        await router.start("/");
        await router.navigate("route1", { id: "1" });

        expect(router.getState()?.path).toBe("/route1/1?mode=dev");

        unsubscribe1();

        router.usePlugin(persistentParamsPlugin({ theme: "dark" }));

        await router.navigate("route2", { id: "2" });

        const state = router.getState();

        // Old param "mode" should no longer be injected; new param "theme" should be
        expect(state?.path).toBe("/route2/2?theme=dark");
        expect(state?.params).not.toHaveProperty("mode");
      });
    });
  });

  describe("Data Integrity", () => {
    describe("Immutability", () => {
      it("should create new params object on merge", async () => {
        router.usePlugin(persistentParamsPlugin(["mode"]));
        await router.start("/");

        await router.navigate("route1", { id: "1" }, { mode: "dev" });
        const state1 = router.getState();
        const params1 = state1?.params;
        const search1 = state1?.search;

        await router.navigate("route2", { id: "2" }, { mode: "prod" });
        const state2 = router.getState();
        const params2 = state2?.params;
        const search2 = state2?.search;

        expect(params1).not.toBe(params2);
        expect(search1?.mode).toBe("dev");
        expect(search2?.mode).toBe("prod");
      });

      it("should not mutate persistent params directly", async () => {
        router.usePlugin(persistentParamsPlugin({ mode: "dev" }));
        await router.start("/");

        const path1 = router.buildPath("route1", { id: "1" });

        expect(path1).toContain("mode=dev");

        await router.navigate("route1", { id: "1" }, { mode: "prod" });

        const path2 = router.buildPath("route2", { id: "2" });

        expect(path2).toContain("mode=prod");
      });
    });
  });

  describe("Error Handling", () => {
    it("should not break navigation on onTransitionSuccess error", async () => {
      router.usePlugin(persistentParamsPlugin(["mode"]));
      await router.start("/");

      await router.navigate("route1", { id: "1" }, { mode: "dev" });

      expect(router.getState()?.name).toBe("route1");
    });

    it("should propagate errors from params getters during validation", async () => {
      // Note: real-router core validates params in isParams() which reads all values.
      // If a getter throws, the error propagates directly without wrapping.
      // This test verifies error propagation behavior.
      router.usePlugin(persistentParamsPlugin(["mode"]));
      await router.start("/");

      // Create params object that throws a generic Error when iterated
      const maliciousParams = {
        id: "1",
        get mode(): string {
          throw new Error("Generic error during iteration");
        },
      };

      await expect(router.navigate("route1", maliciousParams)).rejects.toThrow(
        /Generic error during iteration/,
      );
    });

    it("should propagate non-Error thrown values from params getters", async () => {
      // Core reads the caller's params while it prepares the navigation, and
      // hands a thrown value that is not an Error on as the cause of one.
      router.usePlugin(persistentParamsPlugin(["mode"]));
      await router.start("/");

      // Create params object that throws a non-Error value (string)
      const maliciousParams = {
        id: "1",
        get mode(): string {
          // eslint-disable-next-line @typescript-eslint/only-throw-error
          throw "String error thrown";
        },
      };

      await expect(
        router.navigate("route1", maliciousParams),
      ).rejects.toMatchObject({ cause: "String error thrown" });
    });
  });

  describe("Plugin Composition", () => {
    it("should work with other plugins", async () => {
      const mockPlugin = () => () => ({
        onTransitionSuccess: vi.fn(),
      });

      router.usePlugin(mockPlugin());
      router.usePlugin(persistentParamsPlugin(["mode"]));

      await router.start("/");
      await router.navigate("route1", { id: "1" }, { mode: "dev" });

      expect(router.getState()?.path).toBe("/route1/1?mode=dev");
    });

    it("should allow teardown with other plugins active", async () => {
      const mockPlugin = () => () => ({});

      const unsubscribe1 = router.usePlugin(mockPlugin());
      const unsubscribe2 = router.usePlugin(persistentParamsPlugin(["mode"]));

      unsubscribe2();

      await router.start("/");

      unsubscribe1();

      expect(router.getState()).not.toBeNull();
    });
  });

  describe("Multiple Parameter Removal", () => {
    it("should remove multiple parameters in single navigation", async () => {
      // Persistent params declared as query (#1549 3a) so they reach state.search.
      const routes = [{ name: "route", path: "/route/:id?a&b&c&d&e" }];

      const router = createRouter(routes, {
        queryParamsMode: "default",
      });

      router.usePlugin(persistentParamsPlugin(["a", "b", "c", "d", "e"]));
      await router.start("/route/1");

      await router.navigate(
        "route",
        { id: "1" },
        { a: "1", b: "2", c: "3", d: "4", e: "5" },
      );

      let state = router.getState();

      expect(state?.search.a).toBe("1");
      expect(state?.search.b).toBe("2");
      expect(state?.search.c).toBe("3");

      await router.navigate(
        "route",
        { id: "2" },
        { a: undefined, c: undefined, e: undefined },
      );

      state = router.getState();

      expect(state?.params).toStrictEqual({ id: "2" });
      expect(state?.search).toStrictEqual({ b: "2", d: "4" });
      expect(router.buildPath("route", { id: "3" })).toBe("/route/3?b=2&d=4");
    });
  });

  describe("onTransitionSuccess Removal", () => {
    it("should inject persistent param during start() even when URL doesn't contain it", async () => {
      // Persistent param declared as query (#1549 3a) so it reaches state.search + URL.
      const routes = [{ name: "route", path: "/route/:id?mode" }];

      const router = createRouter(routes, {
        queryParamsMode: "default",
      });

      // Configure with default value
      router.usePlugin(persistentParamsPlugin({ mode: "dev" }));

      // Start with path that doesn't include mode
      // forwardState is called during matchPath, so the plugin injects mode=dev
      await router.start("/route/1");

      const state = router.getState();

      expect(state?.path).toBe("/route/1?mode=dev");
      // `mode` is query-declared → it rides in state.search (#1549 3a); the path
      // param stays in state.params.
      expect(state?.params).toStrictEqual({ id: "1" });
      expect(state?.search).toStrictEqual({ mode: "dev" });

      // Persistent param carries over to subsequent navigations
      await router.navigate("route", { id: "2" });
      const state2 = router.getState();

      expect(state2?.path).toBe("/route/2?mode=dev");
    });

    it("drops a persisted param when navigateToState bypasses forwardState", async () => {
      const router = createRouter([{ name: "route", path: "/route/:id" }], {
        queryParamsMode: "default",
      });

      router.usePlugin(persistentParamsPlugin({ lang: "en" }));

      await router.start("/route/1");

      expect(router.getState()?.context.persistentParams).toStrictEqual({
        lang: "en",
      });

      // navigateToState commits the given state directly, bypassing the
      // forwardState interceptor, as a history step does — so this state
      // carries no `lang` even though the snapshot still holds lang=en. The
      // snapshot follows the committed state; the key stays tracked (#3158,
      // removal-never-permanent-3158.test.ts).
      const noLangState = getPluginApi(router).makeState(
        "route",
        { id: "2" },
        undefined,
        "/route/2",
      );

      await getPluginApi(router).navigateToState(noLangState);

      expect(router.getState()?.context.persistentParams).toStrictEqual({});
    });

    // #1676 — an UNKNOWN_ROUTE commit is NOT a removal request. The 404 state is
    // hand-built with both channels empty (it matched no route, so it has no
    // channels to fill), and reading that emptiness as `navigate({ k: undefined })`
    // would clear the stored value. One test per reachable
    // channel — the defect is in the shared branch, but each caller reaches it
    // on its own.
    it("keeps the snapshot when a 404 is committed directly (popstate channel)", async () => {
      const router = createRouter(
        [{ name: "route", path: "/route/:id?lang" }],
        {
          allowNotFound: true,
          queryParamsMode: "default",
        },
      );

      router.usePlugin(persistentParamsPlugin({ lang: "en" }));
      await router.start("/route/1?lang=ru");

      // what shared/browser-env/popstate-handler.ts commits when Back lands on a
      // URL that matches no route
      router.navigateToNotFound("/nonexistent");

      expect(router.getState()?.context.persistentParams).toStrictEqual({
        lang: "ru",
      });

      await router.navigate("route", { id: "2" });

      expect(router.getState()?.path).toBe("/route/2?lang=ru");
    });

    it("keeps the snapshot when start() lands on an unmatched path", async () => {
      const router = createRouter(
        [{ name: "route", path: "/route/:id?lang" }],
        {
          allowNotFound: true,
          queryParamsMode: "default",
        },
      );

      router.usePlugin(persistentParamsPlugin({ lang: "en" }));

      // RouterLifecycleNamespace commits UNKNOWN_ROUTE — the plugin would be dead
      // before the app's first navigation
      await router.start("/nope");

      await router.navigate("route", { id: "1" });

      expect(router.getState()?.path).toBe("/route/1?lang=en");
    });

    it("keeps the snapshot when replace() drops the active route", async () => {
      const router = createRouter([{ name: "login", path: "/login?lang" }], {
        allowNotFound: true,
        queryParamsMode: "default",
      });

      router.usePlugin(persistentParamsPlugin({ lang: "en" }));
      await router.start("/login?lang=ru");

      // the examples' login flow: swap the public route set for the private one.
      // "login" is gone from the new tree, so replace() commits a 404 (#1674).
      getRoutesApi(router).replace([
        { name: "dashboard", path: "/dashboard?lang" },
      ]);

      await router.navigate("dashboard");

      expect(router.getState()?.path).toBe("/dashboard?lang=ru");
    });
  });

  describe("state.context.persistentParams", () => {
    it("should publish persistent params snapshot to state.context after navigation", async () => {
      router.usePlugin(persistentParamsPlugin({ lang: "en" }));
      await router.start("/");

      const state = await router.navigate(
        "route1",
        { id: "1" },
        { lang: "fr" },
      );

      expect(state.context.persistentParams).toStrictEqual({ lang: "fr" });
    });

    it("should publish initial params on first navigation", async () => {
      router.usePlugin(persistentParamsPlugin({ mode: "dark" }));
      const state = await router.start("/");

      expect(state.context.persistentParams).toStrictEqual({ mode: "dark" });
    });

    it("should reflect updated params after subsequent navigation", async () => {
      router.usePlugin(persistentParamsPlugin(["mode"]));
      await router.start("/");

      await router.navigate("route1", { id: "1" }, { mode: "dev" });
      const state = await router.navigate("route2", { id: "2" });

      expect(state.context.persistentParams).toStrictEqual({ mode: "dev" });
    });

    it("should publish the same snapshot while the values stay the same", async () => {
      router.usePlugin(persistentParamsPlugin(["mode"]));
      await router.start("/");

      const first = await router.navigate(
        "route1",
        { id: "1" },
        { mode: "dev" },
      );
      const second = await router.navigate(
        "route2",
        { id: "2" },
        { mode: "dev" },
      );

      expect(first.context.persistentParams).toStrictEqual({ mode: "dev" });
      expect(second.context.persistentParams).toBe(
        first.context.persistentParams,
      );
    });

    // `toString` is a name `Object.prototype` answers for: the snapshot's read
    // of a cleared key must not take the member for a stored value (#3158).
    it.each(["mode", "toString"])(
      "should publish the same snapshot while a cleared `%s` stays absent",
      async (name) => {
        router.usePlugin(persistentParamsPlugin([name]));
        await router.start("/");
        await router.navigate("route1", { id: "1" }, { [name]: "x" });
        await router.navigate("route2", { id: "2" }, { [name]: undefined });

        const first = await router.navigate("route3", { id: "3" });
        const second = await router.navigate("route1", { id: "4" });

        expect(first.context.persistentParams).toStrictEqual({});
        expect(second.context.persistentParams).toBe(
          first.context.persistentParams,
        );
      },
    );

    it("should reflect removal when param set to undefined", async () => {
      router.usePlugin(persistentParamsPlugin({ lang: "en" }));
      await router.start("/");

      const state = await router.navigate(
        "route1",
        { id: "1" },
        { lang: undefined },
      );

      expect(state.context.persistentParams).toStrictEqual({});
    });

    it("should be frozen", async () => {
      router.usePlugin(persistentParamsPlugin({ lang: "en" }));
      const state = await router.start("/");

      expect(Object.isFrozen(state.context.persistentParams)).toBe(true);
    });

    it("should be available in subscribe callback", async () => {
      router.usePlugin(persistentParamsPlugin({ mode: "light" }));
      await router.start("/");

      let contextParams: unknown;

      router.subscribe(({ route }) => {
        contextParams = route.context.persistentParams;
      });

      await router.navigate("route1", { id: "1" }, { mode: "dark" });

      expect(contextParams).toStrictEqual({ mode: "dark" });
    });
  });
});

describe("teardown takes the names off the root path from inside a navigation (#1755)", () => {
  /**
   * Core refuses a `setRootPath` while a navigation is in flight — it moves
   * every route's path, including the one being navigated to. This plugin's
   * `teardown()` is the case that made that gate scope itself to the PATH half
   * of the root: it changes only the `?`-declared names, which move nothing.
   *
   * ⚠ The whole-string gate was written first and made that change a SILENT
   * no-op — no throw, so the `try/catch` around it could not see the failure,
   * and the plugin's `?`-declaration survived on a live router it had been
   * uninstalled from. A later `navigate("home", { lang })` then threw
   * `WRONG_CHANNEL` for a plugin that was no longer there.
   */
  const routes = [
    { name: "home", path: "/home" },
    { name: "users", path: "/users" },
  ];

  /** What the root path declares: neither route declares a name of its own. */
  const declaredIn = (router: Router): readonly string[] =>
    getPluginApi(router).getDeclaredQueryNames("home");

  it("takes them off when unsubscribe() is reached from an activation guard", async () => {
    const router = createRouter(routes, { allowNotFound: true });
    const unsubscribe = router.usePlugin(persistentParamsPlugin(["lang"]));

    expect(declaredIn(router)).toStrictEqual(["lang"]);

    await router.start("/home");

    getLifecycleApi(router).addActivateGuard("users", () => () => {
      unsubscribe();

      return true;
    });

    await router.navigate("users");

    expect(declaredIn(router)).toStrictEqual([]);
    // What a leaked declaration MEANS: the path bag throws for a plugin that is
    // gone.
    await expect(
      router.navigate("home", { lang: "de" } as never),
    ).resolves.toBeDefined();

    router.dispose();
  });

  it("takes them off when unsubscribe() is reached from a subscribeLeave listener", async () => {
    const router = createRouter(routes, { allowNotFound: true });
    const unsubscribe = router.usePlugin(persistentParamsPlugin(["lang"]));

    await router.start("/home");

    router.subscribeLeave(() => {
      unsubscribe();
    });

    await router.navigate("users");

    expect(declaredIn(router)).toStrictEqual([]);

    router.dispose();
  });

  it("declares its keys when usePlugin() itself runs inside a navigation", async () => {
    const router = createRouter(routes, { allowNotFound: true });

    await router.start("/home");

    getLifecycleApi(router).addActivateGuard("users", () => () => {
      router.usePlugin(persistentParamsPlugin(["lang"]));

      return true;
    });

    await router.navigate("users");

    expect(declaredIn(router)).toStrictEqual(["lang"]);

    router.dispose();
  });
});
