import { createRouter, UNKNOWN_ROUTE } from "@real-router/core";
import { getRoutesApi } from "@real-router/core/api";
import { createActiveRouteSource } from "@real-router/sources";
import { userEvent } from "@testing-library/user-event";
import { flushSync } from "svelte";
import { describe, beforeEach, afterEach, it, expect, vi } from "vitest";

import { Link } from "@real-router/svelte";

import {
  createTestRouterWithADefaultRouter,
  renderWithRouter,
} from "../helpers";
import LinkWithButton from "../helpers/LinkWithButton.svelte";

import type { Router, State } from "@real-router/core";

describe("Link component", () => {
  let router: Router;

  beforeEach(async () => {
    router = createTestRouterWithADefaultRouter();
    await router.start("/");
  });

  afterEach(() => {
    router.stop();
  });

  it("should render an anchor with correct href", () => {
    renderWithRouter(router, Link, {
      routeName: "one-more-test",
    });

    const link = document.querySelector("a")!;

    expect(link.getAttribute("href")).toBe("/test");
  });

  it("should render component with passed class name", () => {
    renderWithRouter(router, Link, {
      routeName: "one-more-test",
      class: "test-class",
    });

    const link = document.querySelector("a");

    expect(link!.classList.contains("test-class")).toBe(true);
  });

  describe("activeClassName", () => {
    it("should set active class when route matches", async () => {
      renderWithRouter(router, Link, {
        routeName: "one-more-test",
        activeClassName: "active",
      });

      const link = document.querySelector("a")!;

      expect(link.classList.contains("active")).toBe(false);

      await userEvent.click(link);
      flushSync();

      expect(link.classList.contains("active")).toBe(true);
    });

    it("should apply default 'active' class when no activeClassName prop is provided", async () => {
      renderWithRouter(router, Link, {
        routeName: "one-more-test",
      });

      const link = document.querySelector("a")!;

      expect(link.classList.contains("active")).toBe(false);

      await userEvent.click(link);
      flushSync();

      expect(link.classList.contains("active")).toBe(true);
    });

    it("should add active class based on activeStrict", async () => {
      await router.navigate("items.item", { id: 6 });

      renderWithRouter(router, Link, {
        routeName: "items",
        activeStrict: false,
        activeClassName: "active",
      });

      expect(document.querySelector("a")!.classList.contains("active")).toBe(
        true,
      );
    });

    // Closes CLAUDE.md gotcha #10 audit gap: Link's `ignoreQueryParams`
    // default is `true` (Link.svelte:22). Without an explicit functional
    // test, an unobservant refactor (e.g. flipping the default to `false`
    // for "safer" param matching) would silently break every consumer that
    // relies on tab-style query-param links staying active across page
    // changes. This test pins the default value behaviorally — `Link`
    // mounted WITHOUT the prop must stay active when only query params
    // change on the same route.
    it("ignoreQueryParams defaults to true — same route + different query params still active", async () => {
      // Navigate first so the link's params match the active state.
      await router.navigate("items.item", { id: "6" }, { page: "1" });
      flushSync();

      renderWithRouter(router, Link, {
        routeName: "items.item",
        routeParams: { id: "6" },
        activeClassName: "active",
        // NOTE: ignoreQueryParams intentionally omitted — drives the default.
      });

      const link = document.querySelector("a")!;

      expect(link.classList.contains("active")).toBe(true);

      // Same route name + same path params, ONLY the query param differs.
      // Default behavior must keep the link active.
      await router.navigate("items.item", { id: "6" }, { page: "2" });
      flushSync();

      expect(link.classList.contains("active")).toBe(true);
    });

    // Symmetry pin: when consumers explicitly opt out via
    // `ignoreQueryParams={false}`, the link MUST drop active on query-param
    // change. Catches a hypothetical regression that ignored the prop value
    // entirely and always treated query params as "ignore".
    it("ignoreQueryParams={false} — same route + different query params drops active", async () => {
      await router.navigate("items.item", { id: "6" }, { page: "1" });
      flushSync();

      renderWithRouter(router, Link, {
        routeName: "items.item",
        routeParams: { id: "6" },
        routeSearch: { page: "1" },
        activeStrict: true,
        ignoreQueryParams: false,
        activeClassName: "active",
      });

      const link = document.querySelector("a")!;

      expect(link.classList.contains("active")).toBe(true);

      await router.navigate("items.item", { id: "6" }, { page: "2" });
      flushSync();

      // ignoreQueryParams=false → different query params → NOT active.
      expect(link.classList.contains("active")).toBe(false);
    });
  });

  describe("clickHandler", () => {
    it("should not navigate when target is _blank", async () => {
      vi.spyOn(router, "navigate");

      renderWithRouter(router, Link, {
        routeName: "one-more-test",
        target: "_blank",
      });

      await userEvent.click(document.querySelector("a")!);

      expect(router.navigate).not.toHaveBeenCalled();
    });

    it("should not navigate on a click with a modifier key", () => {
      vi.spyOn(router, "navigate");

      renderWithRouter(router, Link, { routeName: "one-more-test" });

      const event = new MouseEvent("click", {
        bubbles: true,
        cancelable: true,
        ctrlKey: true,
      });

      document.querySelector("a")!.dispatchEvent(event);

      expect(router.navigate).not.toHaveBeenCalled();
      expect(event.defaultPrevented).toBe(false);
    });

    it("should not navigate when custom onclick calls preventDefault", () => {
      vi.spyOn(router, "navigate");

      renderWithRouter(router, Link, {
        routeName: "one-more-test",
        onclick: (evt: MouseEvent) => {
          evt.preventDefault();
        },
      });

      const link = document.querySelector("a")!;
      const event = new MouseEvent("click", {
        bubbles: true,
        cancelable: true,
      });

      link.dispatchEvent(event);

      expect(router.navigate).not.toHaveBeenCalled();
    });

    it("does not navigate when a handler inside the link prevents default (#3328)", async () => {
      vi.spyOn(router, "navigate");

      renderWithRouter(router, LinkWithButton, {
        onclick: (evt: MouseEvent) => {
          evt.preventDefault();
        },
      });

      await userEvent.click(document.querySelector("button")!);

      expect(router.navigate).not.toHaveBeenCalled();
    });

    // The browser follows the `<a href>` all the same.
    it("navigates when its own handler stops the click (#3328)", async () => {
      vi.spyOn(router, "navigate");

      renderWithRouter(router, Link, {
        routeName: "one-more-test",
        onclick: (evt: MouseEvent) => {
          evt.stopPropagation();
        },
      });

      await userEvent.click(document.querySelector("a")!);

      expect(router.navigate).toHaveBeenCalledTimes(1);
    });

    it("should navigate when custom onclick does not prevent default", () => {
      vi.spyOn(router, "navigate").mockResolvedValue({} as State);

      renderWithRouter(router, Link, {
        routeName: "one-more-test",
        onclick: () => {},
      });

      const link = document.querySelector("a")!;
      const event = new MouseEvent("click", {
        bubbles: true,
        cancelable: true,
      });

      link.dispatchEvent(event);

      expect(router.navigate).toHaveBeenCalledWith(
        "one-more-test",
        {},
        undefined,
        {},
      );
    });

    it("still navigates (isolated) when the onclick handler throws (#1436)", () => {
      // Native <a> semantics: a throwing click listener is logged and the
      // default action still runs — mirrors vue's #1352 isolation. Pre-fix the
      // throw escapes handleClick before navigateWithHash, aborting navigation.
      const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

      vi.spyOn(router, "navigate").mockResolvedValue({} as State);

      renderWithRouter(router, Link, {
        routeName: "one-more-test",
        onclick: () => {
          throw new Error("boom");
        },
      });

      const link = document.querySelector("a")!;
      const event = new MouseEvent("click", {
        bubbles: true,
        cancelable: true,
      });

      // Swallow the pre-fix propagated throw so the discriminating asserts run.
      try {
        link.dispatchEvent(event);
      } catch {
        /* pre-fix: unisolated throw */
      }

      expect(router.navigate).toHaveBeenCalledWith(
        "one-more-test",
        {},
        undefined,
        {},
      );
      expect(errorSpy).toHaveBeenCalledWith(
        expect.stringContaining("[real-router]"),
        expect.any(Error),
      );

      errorSpy.mockRestore();
    });
  });

  describe("target — the anchor's browsing context (#1834)", () => {
    it.each(["_blank", "_BLANK", "_top", "_parent", "_unfencedTop", "myframe"])(
      "leaves the click to the browser when target is %s",
      (target) => {
        vi.spyOn(router, "navigate");

        renderWithRouter(router, Link, {
          routeName: "one-more-test",
          target,
        });

        const link = document.querySelector("a")!;
        const evt = new MouseEvent("click", {
          bubbles: true,
          cancelable: true,
          button: 0,
        });

        link.dispatchEvent(evt);

        expect(link.getAttribute("target")).toBe(target);
        expect(evt.defaultPrevented).toBe(false);
        expect(router.navigate).not.toHaveBeenCalled();
      },
    );

    // Control — the two values that name the CURRENT browsing context still
    // navigate in-app, so the cells above measure the target and not a
    // component that stopped navigating altogether.
    it.each([undefined, "", "_self"])(
      "navigates in-app when target is %s",
      (target) => {
        vi.spyOn(router, "navigate");

        renderWithRouter(router, Link, {
          routeName: "one-more-test",
          target,
        });

        const evt = new MouseEvent("click", {
          bubbles: true,
          cancelable: true,
          button: 0,
        });

        document.querySelector("a")!.dispatchEvent(evt);

        expect(evt.defaultPrevented).toBe(true);
        expect(router.navigate).toHaveBeenCalledTimes(1);
      },
    );
  });

  describe("descriptor form `to` (#1548)", () => {
    // A `to`-only Link supplies no channel props, so it must not draw the
    // warning about mixing the two forms.
    let warnSpy: ReturnType<typeof vi.spyOn>;

    beforeEach(() => {
      warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    });

    afterEach(() => {
      warnSpy.mockRestore();
    });

    it("builds the href from the descriptor", () => {
      renderWithRouter(router, Link, {
        to: { name: "users.view", params: { id: "7" } },
      });

      expect(document.querySelector("a")!.getAttribute("href")).toBe(
        "/users/7",
      );
      expect(warnSpy).not.toHaveBeenCalled();
    });

    it("lights up on the descriptor's route", async () => {
      renderWithRouter(router, Link, {
        to: { name: "users.view", params: { id: "7" } },
        activeClassName: "active",
      });

      const link = document.querySelector("a")!;

      expect(link.classList.contains("active")).toBe(false);

      await router.navigate("users.view", { id: "7" });
      flushSync();

      expect(link.classList.contains("active")).toBe(true);
      expect(warnSpy).not.toHaveBeenCalled();
    });

    it("navigates with the descriptor's name, params and search", async () => {
      vi.spyOn(router, "navigate");

      renderWithRouter(router, Link, {
        to: {
          name: "users.view",
          params: { id: "7" },
          search: { tab: "posts" },
        },
      });

      await userEvent.click(document.querySelector("a")!);

      expect(router.navigate).toHaveBeenCalledTimes(1);

      const [name, params, search] = vi.mocked(router.navigate).mock
        .calls[0] as [string, object, object];

      expect(name).toBe("users.view");
      expect(params).toStrictEqual({ id: "7" });
      expect(search).toStrictEqual({ tab: "posts" });
      expect(warnSpy).not.toHaveBeenCalled();
    });
  });

  describe("URL Building", () => {
    it("should use buildPath when router has no buildUrl", async () => {
      const routerWithoutBuildUrl = createRouter([
        { name: "test", path: "/" },
        { name: "users", path: "/users" },
      ]);

      await routerWithoutBuildUrl.start("/");

      renderWithRouter(routerWithoutBuildUrl, Link, {
        routeName: "users",
      });

      expect(document.querySelector("a")!.getAttribute("href")).toBe("/users");

      routerWithoutBuildUrl.stop();
    });
  });

  it("should render without href and log error for invalid routeName", () => {
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});

    renderWithRouter(router, Link, { routeName: "@@nonexistent-route" });

    const link = document.querySelector("a")!;

    expect(link.hasAttribute("href")).toBe(false);
    expect(consoleError).toHaveBeenCalledWith(
      expect.stringMatching(
        /Route ".*@@nonexistent-route.*" is not defined\. The element will render without an href attribute\./,
      ),
    );

    consoleError.mockRestore();
  });

  // Documents buildHref behavior when routeName is an empty string.
  // Core throws on printing the route "", buildHref catches it and returns undefined
  // while logging a console.error. Consumers that pass routeName="" should expect
  // an anchor without href — this test locks the contract.
  it("should render without href and log error for empty routeName", () => {
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});

    renderWithRouter(router, Link, { routeName: "" });

    const link = document.querySelector("a")!;

    expect(link.hasAttribute("href")).toBe(false);
    expect(consoleError).toHaveBeenCalledWith(
      expect.stringContaining('Route ""'),
    );

    consoleError.mockRestore();
  });

  // An index route and its parent print one URL, and so do a 404 and a route
  // added for its address. The link names the page that the router does not show.
  describe("a link to the other page of the URL shown (#3320)", () => {
    let own: Router;

    beforeEach(() => {
      own = createRouter(
        [
          {
            name: "users",
            path: "/users",
            children: [{ name: "index", path: "/" }],
          },
        ],
        { allowNotFound: true },
      );
    });

    afterEach(() => {
      own.dispose();
    });

    it("opens the parent of the index route, with the hash of the link", async () => {
      await own.start("/users");

      expect(own.getState()?.name).toBe("users.index");

      const navigate = vi.spyOn(own, "navigate");

      renderWithRouter(own, Link, { routeName: "users", hash: "team" });

      await userEvent.click(document.querySelector("a")!);

      expect(navigate.mock.lastCall?.[3]).toStrictEqual({ hash: "team" });
      expect(own.getState()?.name).toBe("users");
    });

    it("opens the route of the URL that a 404 stands at", async () => {
      await own.start("/reports/q3");

      expect(own.getState()?.name).toBe(UNKNOWN_ROUTE);

      getRoutesApi(own).add({ name: "report", path: "/reports/:id" });

      renderWithRouter(own, Link, {
        routeName: "report",
        routeParams: { id: "q3" },
      });

      await userEvent.click(document.querySelector("a")!);

      expect(own.getState()?.name).toBe("report");
    });
  });

  describe("no-params active state — fast path (#1099) vs slow-path dedup (#776)", () => {
    it("a default no-params <Link> uses the shared name-selector fast path, NOT a per-link createActiveRouteSource (#1099)", () => {
      // #1099 — a default-options no-params `<Link routeName="users">` resolves
      // active state through the per-router `createActiveNameSelector` (ONE
      // shared `router.subscribe` for any number of distinct-name links), NOT a
      // per-link `createActiveRouteSource` (a `BaseSource` + its own router
      // subscription EACH). That per-link source was the bulk of the Svelte
      // `<Link>`'s excess link-build cost over the Solid adapter.
      //
      // Discriminator: the canonical undefined-params slow-path source is
      // therefore still UNBUILT after the Link mounts. Building it now is a cache
      // MISS — `buildActiveRouteSource` computes its initial value via
      // `router.isActiveRoute`. (Pre-#1099 the Link built this exact source, so
      // the same call was a cache HIT and `isActiveRoute` was NOT re-run.)
      renderWithRouter(router, Link, { routeName: "users" });

      const isActiveRouteSpy = vi.spyOn(router, "isActiveRoute");

      createActiveRouteSource(router, "users", undefined, undefined, {
        strict: false,
        ignoreQueryParams: true,
      });

      expect(isActiveRouteSpy).toHaveBeenCalled();
    });

    it("a slow-path no-params <Link> (activeStrict) still shares the canonical undefined-params source (#776)", () => {
      // When a no-params Link falls to the slow path (here via `activeStrict`,
      // which the fast path excludes), it must still pass `routeParams` straight
      // through as `undefined` — keying the source "" (not "{}") — so a manual
      // `useIsActiveRoute` / a matching Link shares the SAME cached source (one
      // router subscription, not two). Discriminator: after the Link mounts +
      // subscribes (building the source, calling `isActiveRoute` before the spy),
      // asking for the identical source is a cache HIT → `isActiveRoute` is NOT
      // re-run.
      renderWithRouter(router, Link, {
        routeName: "users",
        activeStrict: true,
      });

      const isActiveRouteSpy = vi.spyOn(router, "isActiveRoute");

      createActiveRouteSource(router, "users", undefined, undefined, {
        strict: true,
        ignoreQueryParams: true,
      });

      expect(isActiveRouteSpy).not.toHaveBeenCalled();
    });
  });
});
