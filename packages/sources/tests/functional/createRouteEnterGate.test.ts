import { createRouter } from "@real-router/core";
import { getRoutesApi } from "@real-router/core/api";
import { describe, it, expect } from "vitest";

import { createRouteEnterGate, createRouteSource } from "../../src";

import type { Router, State } from "@real-router/core";

// The gate is pure over `route.name`, `route.transition.from` and the identity
// of `route.transition` — a minimal structural fake gives precise truth-table
// control.
const mkState = (name: string, from?: string): State =>
  ({ name, transition: { from } }) as unknown as State;

describe("createRouteEnterGate", () => {
  it("skips when route is undefined (arm 1 — svelte SSR / pre-start)", () => {
    const gate = createRouteEnterGate();

    expect(gate(undefined, mkState("home"), true)).toBeNull();
  });

  it("survives a committed State with NO transition at all (#1976)", () => {
    // Core's commit door commits a foreign State's ABSENT `transition` rather
    // than fabricating one (#1792), so `subscribe` can hand this gate a state
    // without the field. The flat read threw here; measured in core by
    // `guard-state-completeness-1976`.
    const gate = createRouteEnterGate();
    const noTransition = { name: "home" } as unknown as State;

    expect(() => gate(noTransition, mkState("x"), true)).not.toThrow();
    // Same answer as a state whose `from` is absent: no origin known, skip.
    expect(gate(noTransition, mkState("x"), true)).toBeNull();
  });

  it("skips the initial commit — transition.from undefined (arm 2, skip-initial)", () => {
    const gate = createRouteEnterGate();

    expect(gate(mkState("home"), mkState("x"), true)).toBeNull();
  });

  it("skips a same-route navigation when skipSameRoute is true (arm 3)", () => {
    const gate = createRouteEnterGate();

    // transition.from === name → query-only / sort-filter navigation
    expect(gate(mkState("users", "users"), mkState("home"), true)).toBeNull();
  });

  it("fires a same-route navigation when skipSameRoute is false", () => {
    const gate = createRouteEnterGate();
    const route = mkState("users", "users");
    const previousRoute = mkState("home");

    expect(gate(route, previousRoute, false)).toStrictEqual({
      route,
      previousRoute,
    });
  });

  it("fires each of two same-route navigations in a row when skipSameRoute is false (#2946)", () => {
    const gate = createRouteEnterGate();
    const sorted = mkState("users", "users");
    const filtered = mkState("users", "users");

    expect(gate(sorted, mkState("users"), false)?.route).toBe(sorted);
    expect(gate(filtered, sorted, false)?.route).toBe(filtered);
  });

  it("dedupes the same snapshot reference — dispatches exactly once (arm 4)", () => {
    const gate = createRouteEnterGate();
    const route = mkState("users", "home");
    const previousRoute = mkState("home");

    expect(gate(route, previousRoute, true)).toStrictEqual({
      route,
      previousRoute,
    });
    // same reference again → skipped (StrictMode double-invoke guard)
    expect(gate(route, previousRoute, true)).toBeNull();
  });

  it.each([true, false])(
    "answers null for a new state of the transition it handled (skipSameRoute %s, #2946)",
    (skipSameRoute) => {
      const gate = createRouteEnterGate();
      const entered = mkState("users", "home");

      expect(gate(entered, mkState("home"), skipSameRoute)).not.toBeNull();
      expect(gate({ ...entered }, entered, skipSameRoute)).toBeNull();
    },
  );

  it("counts a state it skipped for want of a previousRoute as handled (#2946)", () => {
    const gate = createRouteEnterGate();
    const entered = mkState("users", "home");

    expect(gate(entered, undefined, true)).toBeNull();
    expect(gate({ ...entered }, entered, true)).toBeNull();
  });

  it("answers a state that comes again with its previousRoute, and once (#2946)", () => {
    const gate = createRouteEnterGate();
    const route = mkState("users", "home");
    const previousRoute = mkState("home");

    expect(gate(route, undefined, true)).toBeNull();
    expect(gate(route, undefined, true)).toBeNull();
    expect(gate(route, previousRoute, true)).toStrictEqual({
      route,
      previousRoute,
    });
    expect(gate(route, previousRoute, true)).toBeNull();
    expect(gate({ ...route }, route, true)).toBeNull();
  });

  it.each<{ next: string; commit: (router: Router) => unknown }>([
    { next: "a page", commit: (router) => router.navigate("users") },
    {
      next: "a not-found page",
      commit: (router) => router.navigateToNotFound("/nowhere"),
    },
  ])(
    "over a router: $next shown ahead of its announcement is entered once (#2946)",
    async ({ commit }) => {
      const router = createRouter(
        [
          { name: "home", path: "/" },
          { name: "users", path: "/users" },
        ],
        { allowNotFound: true },
      );

      await router.start("/");

      const source = createRouteSource(router);
      const entered: string[] = [];

      // The page that comes: it runs its handler as it is created, and again on
      // what the source tells it.
      const show = () => {
        const gate = createRouteEnterGate();
        const enter = () => {
          const { route, previousRoute } = source.getSnapshot();
          const context = gate(route, previousRoute, true);

          if (context) {
            entered.push(
              `${context.previousRoute.name} -> ${context.route.path}`,
            );
          }
        };

        enter();

        return source.subscribe(enter);
      };

      router.subscribe(() => {
        leave();
        leave = show();
      });

      let leave = show();

      await commit(router);

      expect(entered).toStrictEqual([`home -> ${router.getState()?.path}`]);

      router.dispose();
    },
  );

  it("over a router: a page that stays through replace() is entered once, and again when it is come back to (#2946)", async () => {
    const routes = [
      { name: "home", path: "/" },
      { name: "users", path: "/users" },
    ];
    const router = createRouter(routes);

    await router.start("/");

    const source = createRouteSource(router);
    const gate = createRouteEnterGate();
    const entered: (string | undefined)[] = [];

    source.subscribe(() => {
      const { route, previousRoute } = source.getSnapshot();

      entered.push(gate(route, previousRoute, true)?.route.name);
    });

    await router.navigate("users");
    getRoutesApi(router).replace(routes);
    getRoutesApi(router).replace(routes);
    await router.navigate("home");
    await router.navigate("users");

    expect(entered).toStrictEqual([
      "users",
      undefined,
      undefined,
      "home",
      "users",
    ]);

    router.dispose();
  });

  it("skips when previousRoute is undefined — the non-nullable contract guard (arm 5, #1218)", () => {
    const gate = createRouteEnterGate();

    expect(gate(mkState("users", "home"), undefined, true)).toBeNull();
  });

  it("returns the enter context on a genuine navigation (happy path)", () => {
    const gate = createRouteEnterGate();
    const route = mkState("users", "home");
    const previousRoute = mkState("home");

    expect(gate(route, previousRoute, true)).toStrictEqual({
      route,
      previousRoute,
    });
  });

  it("holds dedupe state per gate instance — independent gates do not share", () => {
    const route = mkState("users", "home");
    const previousRoute = mkState("home");
    const g1 = createRouteEnterGate();
    const g2 = createRouteEnterGate();

    expect(g1(route, previousRoute, true)).not.toBeNull();
    // g2 has its own lastHandledRoute → still fires for the same reference
    expect(g2(route, previousRoute, true)).not.toBeNull();
  });
});
