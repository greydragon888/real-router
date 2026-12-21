import { errorCodes } from "@real-router/core";
import { getRoutesApi } from "@real-router/core/api";
import { createActiveRouteSource } from "@real-router/sources";
import { act, render, screen, within } from "@testing-library/preact";
import { describe, beforeEach, afterEach, it, expect, vi } from "vitest";

import { Link, RouterProvider } from "@real-router/preact";

import { createTestRouterWithADefaultRouter } from "../helpers";

import type { Params, Router, SearchParams } from "@real-router/core";
import type { VNode } from "preact";

/** The props that decide whether a `<Link>` is active. */
interface Question {
  routeName: string;
  routeParams?: Params;
  routeSearch?: SearchParams;
  activeStrict?: boolean;
  ignoreQueryParams?: boolean;
  hash?: string;
}

/**
 * Mounts a `<Link>` that asks `question` of `router`; `isActive` reads the
 * answer from its default `active` class.
 */
function mountLink(router: Router, question: Question) {
  const tree = (props: Question): VNode => (
    <RouterProvider router={router}>
      <Link {...props} data-testid="link">
        link
      </Link>
    </RouterProvider>
  );
  const view = render(tree(question));

  return {
    isActive: (): boolean =>
      within(view.container as HTMLElement)
        .getByTestId("link")
        .classList.contains("active"),
    rerender: (next: Question): void => {
      view.rerender(tree(next));
    },
  };
}

/**
 * Navigates inside `act()`. Not named `navigate`: core's config-door census
 * reads every call of that name as `router.navigate`.
 */
async function settle(
  router: Router,
  ...args: Parameters<Router["navigate"]>
): Promise<void> {
  await act(async () => {
    await router.navigate(...args);
  });
}

describe("Link active state", () => {
  let router: Router;

  beforeEach(async () => {
    router = createTestRouterWithADefaultRouter();
    await router.start("/users/123");
  });

  afterEach(() => {
    router.stop();
  });

  it("is active on the route and params it names", () => {
    const link = mountLink(router, {
      routeName: "users.view",
      routeParams: { id: "123" },
    });

    expect(link.isActive()).toBe(true);
  });

  it("a default-options Link uses the shared name-selector fast path, NOT a per-instance createActiveRouteSource (#1249)", () => {
    // #1249 — a default-options Link (no params, non-strict, ignoreQueryParams,
    // no hash) resolves active state through the per-router
    // `createActiveNameSelector` (ONE shared `router.subscribe` for any number
    // of distinct-name links) instead of a per-instance `createActiveRouteSource`.
    //
    // Discriminator: the canonical undefined-params slow-path source is
    // therefore still UNBUILT after the Link mounts. Building it now is a cache
    // MISS, which runs `router.isActiveRoute` for its initial value. The
    // slow-path twin of this cell, a HIT, is the #776 cell of Link.test.tsx.
    mountLink(router, { routeName: "users" });

    const isActiveRouteSpy = vi.spyOn(router, "isActiveRoute");

    createActiveRouteSource(router, "users", undefined, undefined, {
      strict: false,
      ignoreQueryParams: true,
    });

    expect(isActiveRouteSpy).toHaveBeenCalled();
  });

  it("an empty routeName is inactive — agrees with router.isActiveRoute('') (#1427)", () => {
    // #1427 — an empty `routeName` is a misuse (matches no route). The canonical
    // answer is `router.isActiveRoute("") === false`, and the Link agrees: the
    // shared `createActiveSource` builder routes "" to the slow path, whose
    // snapshot is `router.isActiveRoute("")`, and not to the name selector,
    // where the root is every route's ancestor.
    expect(router.isActiveRoute("")).toBe(false);

    const link = mountLink(router, { routeName: "" });

    expect(link.isActive()).toBe(false);
  });

  it("is active on a descendant of its route when not strict", () => {
    const link = mountLink(router, {
      routeName: "users",
      routeParams: {},
      activeStrict: false,
    });

    expect(link.isActive()).toBe(true); // "users.view" is child of "users"
  });

  it("is inactive on a descendant of its route when strict", () => {
    const link = mountLink(router, {
      routeName: "users",
      routeParams: {},
      activeStrict: true,
    });

    expect(link.isActive()).toBe(false); // Exact match required
  });

  it("asks core on every navigation and re-renders only on a changed answer (#2947)", async () => {
    // A link to a forwarding route can flip on a navigation between routes its
    // name is not related to, so the source asks core each time; an unchanged
    // answer reaches no listener. A Link prints its href through
    // `router.buildUrl`, which the URL plugin provides, on every render and
    // nowhere else: the calls count the Link's renders.
    const link = mountLink(router, {
      routeName: "users.view",
      routeParams: { id: "123" },
    });
    const isActiveRouteSpy = vi.spyOn(router, "isActiveRoute");
    const buildUrlSpy = vi.spyOn(router, "buildUrl");

    const step = async (target: string) => {
      const askedBefore = isActiveRouteSpy.mock.calls.length;
      const rendersBefore = buildUrlSpy.mock.calls.length;

      await settle(router, target);

      return {
        asked: isActiveRouteSpy.mock.calls.length - askedBefore,
        rerendered: buildUrlSpy.mock.calls.length > rendersBefore,
        active: link.isActive(),
      };
    };

    // users.view → home flips the answer; home → about leaves it false.
    expect({
      leaving: await step("home"),
      unrelated: await step("about"),
    }).toStrictEqual({
      leaving: { asked: 1, rerendered: true, active: false },
      unrelated: { asked: 1, rerendered: false, active: false },
    });
  });

  describe("Changing props", () => {
    it("follows activeStrict when it changes", async () => {
      // One params reference throughout, so each rerender changes the flag alone.
      const params = {};
      const link = mountLink(router, {
        routeName: "users",
        routeParams: params,
        activeStrict: false,
      });

      // Non-strict: users.view is child of users
      expect(link.isActive()).toBe(true);

      link.rerender({
        routeName: "users",
        routeParams: params,
        activeStrict: true,
      });

      // Navigate away and back to trigger selector re-evaluation
      await settle(router, "home");
      await settle(router, "users.view", { id: "123" });

      // Strict: exact match required, users.view !== users
      expect(link.isActive()).toBe(false);

      link.rerender({
        routeName: "users",
        routeParams: params,
        activeStrict: false,
      });

      await settle(router, "home");
      await settle(router, "users.view", { id: "123" });

      expect(link.isActive()).toBe(true);
    });

    it("compares a bag of primitive and array params", async () => {
      getRoutesApi(router).add([{ name: "complex", path: "/complex" }]);

      const complexParams = {
        filter: "active",
        sort: "date",
        page: 1,
        // A primitive array is a valid route-param value (SearchParamValue) and
        // compares by CONTENT (areParamValuesEqual). A nested object is NOT a
        // valid param value (M2 params are primitives / primitive arrays) and
        // would compare by reference — fragile across adapters.
        tags: [1, 2],
      };

      // `/complex` has no path params and these keys are undeclared, so they
      // don't render to the URL — both navigations build the same path. `reload`
      // allows the same-URL re-navigation; isActiveRoute still compares the
      // params bag (path/arbitrary channel), which is what this test exercises.
      await settle(router, "complex", complexParams, undefined, {
        reload: true,
      });

      const link = mountLink(router, {
        routeName: "complex",
        routeParams: complexParams,
      });

      expect(link.isActive()).toBe(true);

      await settle(
        router,
        "complex",
        { ...complexParams, page: 2 },
        undefined,
        { reload: true },
      );

      const second = mountLink(router, {
        routeName: "complex",
        routeParams: { ...complexParams, page: 2 },
      });

      expect(second.isActive()).toBe(true);
    });

    it("follows routeParams when they change", async () => {
      const link = mountLink(router, {
        routeName: "users.view",
        routeParams: { id: "123" },
      });

      expect(link.isActive()).toBe(true);

      link.rerender({ routeName: "users.view", routeParams: { id: "456" } });

      // Navigate away and back to trigger update with new selector
      await settle(router, "home");
      await settle(router, "users.view", { id: "123" });

      // Now checking for id: "456" but router is on id: "123"
      expect(link.isActive()).toBe(false);

      link.rerender({ routeName: "users.view", routeParams: { id: "123" } });

      await settle(router, "home");
      await settle(router, "users.view", { id: "123" });

      expect(link.isActive()).toBe(true);
    });

    it("follows routeName when it changes", async () => {
      // Current route is "users.view". One params reference throughout: a
      // fresh bag on every rerender rebuilds the source on its own and would
      // hide a name change the Link missed.
      const params = { id: "123" };
      const cases: [string, boolean][] = [
        ["users", true], // ancestor, not strict
        ["users.view", true], // exact match
        ["users.list", false], // sibling route
        ["home", false], // unrelated route
        ["users", true], // back to the ancestor
      ];

      const link = mountLink(router, {
        routeName: "about",
        routeParams: params,
      });
      const observed: { name: string; active: boolean }[] = [];

      for (const [routeName] of cases) {
        link.rerender({ routeName, routeParams: params });
        observed.push({ name: routeName, active: link.isActive() });
      }

      expect(observed).toStrictEqual(
        cases.map(([name, active]) => ({ name, active })),
      );
    });
  });

  describe("hash and routeSearch", () => {
    it("with a hash, is active only on the hash the URL carries (#532)", async () => {
      // One params reference throughout, so the rerender changes the hash alone.
      const params = { id: "123" };
      const link = mountLink(router, {
        routeName: "users.view",
        routeParams: params,
        hash: "posts",
      });

      // The route matches, the URL has no hash yet.
      expect(link.isActive()).toBe(false);

      await settle(router, "home");
      await settle(router, "users.view", { id: "123" }, undefined, {
        hash: "posts",
      });

      expect(link.isActive()).toBe(true);

      link.rerender({
        routeName: "users.view",
        routeParams: params,
        hash: "comments",
      });

      expect(link.isActive()).toBe(false);
    });

    it("with ignoreQueryParams={false}, is active only on the query of its routeSearch", async () => {
      await settle(router, "users.list", {}, { page: "2" });

      const link = mountLink(router, {
        routeName: "users.list",
        routeSearch: { page: "2" },
        ignoreQueryParams: false,
      });

      expect(link.isActive()).toBe(true);

      link.rerender({
        routeName: "users.list",
        routeSearch: { page: "3" },
        ignoreQueryParams: false,
      });

      expect(link.isActive()).toBe(false);
    });
  });

  describe("Edge cases with parameters", () => {
    it("treats empty, undefined and undefined-valued params as no params", async () => {
      router.stop();
      await router.start("/users/list");

      expect(
        mountLink(router, {
          routeName: "users.list",
          routeParams: {},
        }).isActive(),
      ).toBe(true);
      expect(mountLink(router, { routeName: "users.list" }).isActive()).toBe(
        true,
      );
      expect(
        mountLink(router, {
          routeName: "users.list",
          routeParams: { id: undefined },
        }).isActive(),
      ).toBe(true);
    });

    it("compares params with URL-special characters", async () => {
      getRoutesApi(router).add([{ name: "search", path: "/search" }]);

      const specialParams = {
        q: "hello#world&test?param=value/path",
        filter: "a&b",
      };

      await settle(router, "search", specialParams);

      const link = mountLink(router, {
        routeName: "search",
        routeParams: specialParams,
      });

      expect(link.isActive()).toBe(true);
    });

    it("compares a number param with the string the URL decodes (#1554)", () => {
      // URL params decode as strings, but a caller commonly passes the number —
      // both print the same path (/users/123), so the Link is active for either
      // form (provenance-tolerant comparison in core).
      expect({
        string: mountLink(router, {
          routeName: "users.view",
          routeParams: { id: "123" },
        }).isActive(),
        number: mountLink(router, {
          routeName: "users.view",
          routeParams: { id: 123 },
        }).isActive(),
        other: mountLink(router, {
          routeName: "users.view",
          routeParams: { id: 124 },
        }).isActive(),
      }).toStrictEqual({ string: true, number: true, other: false });
    });

    it("stays active through a navigation refused as SAME_STATES", async () => {
      const link = mountLink(router, {
        routeName: "users.view",
        routeParams: { id: "123" },
      });

      expect(link.isActive()).toBe(true);

      await act(async () => {
        await expect(
          router.navigate("users.view", { id: "123" }),
        ).rejects.toMatchObject({ code: errorCodes.SAME_STATES });
      });

      expect(link.isActive()).toBe(true);
    });
  });

  describe("Frequent updates", () => {
    it("tracks 1000 navigations", async () => {
      const link = mountLink(router, {
        routeName: "users.view",
        routeParams: { id: "123" },
      });

      // Sample at start, two intermediate points, and the end so a mid-loop
      // flip-flop in the active source can't slip through with only the final
      // assertion catching it.
      const intermediateCheckpoints = [0, 250, 500, 750];
      // For each checkpoint i, after navigate(i % 2 === 0 ? "home" : "users.view"),
      // the Link is active iff i is odd.
      const observedSamples: { index: number; active: boolean }[] = [];

      for (let i = 0; i < 1000; i++) {
        await settle(router, i % 2 === 0 ? "home" : "users.view", {
          id: "123",
        });

        if (intermediateCheckpoints.includes(i)) {
          observedSamples.push({ index: i, active: link.isActive() });
        }
      }

      expect(observedSamples).toStrictEqual(
        intermediateCheckpoints.map((index) => ({
          index,
          active: index % 2 === 1,
        })),
      );

      // i=999 is odd, so the last navigation is to users.view
      expect(link.isActive()).toBe(true);
    });

    it("updates every Link that asks the same question", async () => {
      const links = Array.from({ length: 10 }, () =>
        mountLink(router, {
          routeName: "users.view",
          routeParams: { id: "123" },
        }),
      );

      expect(links.map((link) => link.isActive())).toStrictEqual(
        Array.from({ length: 10 }, () => true),
      );

      await settle(router, "home");

      expect(links.map((link) => link.isActive())).toStrictEqual(
        Array.from({ length: 10 }, () => false),
      );
    });
  });

  describe("Route hierarchy edge cases", () => {
    it("answers for each level of a nested active route", async () => {
      getRoutesApi(router).add([
        {
          name: "settings",
          path: "/settings",
          children: [
            {
              name: "profile",
              path: "/profile",
              children: [{ name: "edit", path: "/edit" }],
            },
          ],
        },
      ]);

      await settle(router, "settings.profile.edit");

      expect({
        nonStrict: mountLink(router, {
          routeName: "settings",
          routeParams: {},
          activeStrict: false,
        }).isActive(),
        strict: mountLink(router, {
          routeName: "settings",
          routeParams: {},
          activeStrict: true,
        }).isActive(),
        intermediate: mountLink(router, {
          routeName: "settings.profile",
          routeParams: {},
          activeStrict: false,
        }).isActive(),
      }).toStrictEqual({ nonStrict: true, strict: false, intermediate: true });
    });

    it("distinguishes routes whose names share a prefix", async () => {
      getRoutesApi(router).add([
        { name: "user", path: "/user" },
        { name: "user-settings", path: "/user-settings" },
      ]);

      const user = mountLink(router, { routeName: "user", routeParams: {} });

      expect(user.isActive()).toBe(false);

      await settle(router, "user");

      expect(user.isActive()).toBe(true);

      const users = mountLink(router, { routeName: "users", routeParams: {} });

      expect(users.isActive()).toBe(false);
    });

    it("answers for a root-level route", async () => {
      getRoutesApi(router).add([{ name: "dashboard", path: "/dashboard" }]);

      await settle(router, "dashboard");

      const link = mountLink(router, {
        routeName: "dashboard",
        routeParams: {},
      });

      expect(link.isActive()).toBe(true);

      await settle(router, "users.view", { id: "123" });

      expect(link.isActive()).toBe(false);
    });
  });

  describe("Router synchronization", () => {
    it("is inactive before start and active once the router starts on its route", async () => {
      const newRouter = createTestRouterWithADefaultRouter();
      const link = mountLink(newRouter, {
        routeName: "users.view",
        routeParams: { id: "123" },
      });

      expect(link.isActive()).toBe(false);

      await act(async () => {
        await newRouter.start("/users/123");
      });

      expect(link.isActive()).toBe(true);

      newRouter.stop();
    });

    it("follows the router after a stop and restart", async () => {
      await act(async () => {
        router.stop();
        await router.start("/home");
      });

      const link = mountLink(router, {
        routeName: "users.view",
        routeParams: { id: "123" },
      });

      expect(link.isActive()).toBe(false);

      await settle(router, "users.view", { id: "123" });

      expect(link.isActive()).toBe(true);

      await settle(router, "home");

      expect(link.isActive()).toBe(false);
    });

    it("follows the router when the provider's router changes", async () => {
      const other = createTestRouterWithADefaultRouter();

      await other.start("/home");

      // One params reference, so the rerender changes the router alone.
      const params = { id: "123" };
      const tree = (current: Router): VNode => (
        <RouterProvider router={current}>
          <Link routeName="users.view" routeParams={params} data-testid="link">
            link
          </Link>
        </RouterProvider>
      );
      const view = render(tree(router));
      const isActive = (): boolean =>
        screen.getByTestId("link").classList.contains("active");

      expect(isActive()).toBe(true);

      view.rerender(tree(other));

      expect(isActive()).toBe(false);

      // The old router's navigations no longer reach the Link.
      await settle(router, "home");
      await settle(router, "users.view", { id: "123" });

      expect(isActive()).toBe(false);

      other.stop();
    });

    it("answers for its own router when two routers render", async () => {
      const router1 = createTestRouterWithADefaultRouter();
      const router2 = createTestRouterWithADefaultRouter();

      await router1.start("/users/123");
      await router2.start("/home");

      const question = { routeName: "users.view", routeParams: { id: "123" } };
      const link1 = mountLink(router1, question);
      const link2 = mountLink(router2, question);

      expect({ one: link1.isActive(), two: link2.isActive() }).toStrictEqual({
        one: true,
        two: false,
      });

      await settle(router2, "users.view", { id: "123" });

      expect({ one: link1.isActive(), two: link2.isActive() }).toStrictEqual({
        one: true,
        two: true,
      });

      router1.stop();
      router2.stop();
    });
  });
});
