import { getRoutesApi } from "@real-router/core/api";
import { within } from "@testing-library/svelte";
import { flushSync } from "svelte";
import { describe, beforeEach, afterEach, it, expect } from "vitest";

import { Link } from "@real-router/svelte";

import {
  createTestRouterWithADefaultRouter,
  renderWithRouter,
} from "../helpers";

import type { Params, Router, SearchParams } from "@real-router/core";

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
 * answer from its default `active` class. The answer is captured at mount, so
 * a changed question is a new Link.
 */
function mountLink(router: Router, question: Question) {
  const view = renderWithRouter(router, Link, {
    ...question,
    "data-testid": "link",
  });

  return {
    isActive: (): boolean =>
      within(view.container).getByTestId("link").classList.contains("active"),
  };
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

  it("is active on a descendant of its route when not strict", () => {
    const link = mountLink(router, {
      routeName: "users",
      routeParams: {},
      activeStrict: false,
    });

    expect(link.isActive()).toBe(true);
  });

  it("is inactive on a descendant of its route when strict", () => {
    const link = mountLink(router, {
      routeName: "users",
      routeParams: {},
      activeStrict: true,
    });

    expect(link.isActive()).toBe(false);
  });

  it("turns inactive when the router leaves its route", async () => {
    const link = mountLink(router, {
      routeName: "users.view",
      routeParams: { id: "123" },
    });

    expect(link.isActive()).toBe(true);

    await router.navigate("home");
    flushSync();

    expect(link.isActive()).toBe(false);
  });

  it("treats empty params as no params", async () => {
    await router.navigate("users.list");
    flushSync();

    const link = mountLink(router, {
      routeName: "users.list",
      routeParams: {},
    });

    expect(link.isActive()).toBe(true);
  });

  it("with ignoreQueryParams={false}, turns inactive when the query moves off its routeSearch", async () => {
    await router.navigate("items.item", { id: "6" }, { page: "1" });
    flushSync();

    const link = mountLink(router, {
      routeName: "items.item",
      routeParams: { id: "6" },
      routeSearch: { page: "1" },
      activeStrict: true,
      ignoreQueryParams: false,
    });

    expect(link.isActive()).toBe(true);

    await router.navigate("items.item", { id: "6" }, { page: "2" });
    flushSync();

    expect(link.isActive()).toBe(false);
  });

  it("ignores the query by default", async () => {
    await router.navigate("items.item", { id: "6" }, { page: "1" });
    flushSync();

    const link = mountLink(router, {
      routeName: "items.item",
      routeParams: { id: "6" },
    });

    expect(link.isActive()).toBe(true);

    await router.navigate("items.item", { id: "6" }, { page: "2" });
    flushSync();

    expect(link.isActive()).toBe(true);
  });

  it("answers for an ancestor two levels up, strict and not", async () => {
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

    await router.navigate("settings.profile.edit");
    flushSync();

    expect({
      loose: mountLink(router, {
        routeName: "settings",
        routeParams: {},
        activeStrict: false,
      }).isActive(),
      strict: mountLink(router, {
        routeName: "settings",
        routeParams: {},
        activeStrict: true,
      }).isActive(),
    }).toStrictEqual({ loose: true, strict: false });
  });

  it("an empty routeName is inactive — agrees with router.isActiveRoute('') (#1427)", () => {
    // #1427 — an empty routeName is a misuse (matches no route). The canonical
    // answer is router.isActiveRoute("") === false, and the Link agrees: the
    // shared createActiveSource builder routes "" to the slow path, whose
    // snapshot is router.isActiveRoute(""), and not to the name selector, where
    // the root is every route's ancestor.
    expect(router.isActiveRoute("")).toBe(false);

    const link = mountLink(router, { routeName: "" });

    expect(link.isActive()).toBe(false);
  });

  describe("with a hash (#532)", () => {
    it("is active only on the hash the URL carries", async () => {
      const posts = mountLink(router, {
        routeName: "users.view",
        routeParams: { id: "123" },
        hash: "posts",
      });

      // The route matches, the URL has no hash yet.
      expect(posts.isActive()).toBe(false);

      await router.navigate("home");
      await router.navigate("users.view", { id: "123" }, undefined, {
        hash: "posts",
      });
      flushSync();

      const comments = mountLink(router, {
        routeName: "users.view",
        routeParams: { id: "123" },
        hash: "comments",
      });

      expect({
        posts: posts.isActive(),
        comments: comments.isActive(),
      }).toStrictEqual({ posts: true, comments: false });
    });
  });

  describe("fast path (#1099 — default options, no params)", () => {
    // A no-params Link with default options (not strict, ignoreQueryParams, no
    // hash) takes the createActiveNameSelector fast path — one shared router
    // subscription for all links — instead of a per-link
    // createActiveRouteSource. These lock that path's answers: exact and
    // descendant matches, inactive names, and updates on navigation.
    // (beforeEach started the router at /users/123 → route "users.view".)
    it("is active on its exact name", async () => {
      await router.navigate("users.list");
      flushSync();

      expect(mountLink(router, { routeName: "users.list" }).isActive()).toBe(
        true,
      );
    });

    // The fast path answers what `router.isActiveRoute` answers (#2947): a
    // paramless link names `users.view` with no `:id`, and the route declares
    // no default, so on `/users/123` the link is not the page it points at.
    it("a paramless link to the param route the router shows answers as core", () => {
      const link = mountLink(router, { routeName: "users.view" });

      expect([
        link.isActive(),
        router.isActiveRoute("users.view"),
      ]).toStrictEqual([false, false]);
    });

    it("is active on a descendant of its name", () => {
      expect(mountLink(router, { routeName: "users" }).isActive()).toBe(true);
    });

    it("an unrelated name is inactive, then active after navigating to it", async () => {
      const link = mountLink(router, { routeName: "home" });

      expect(link.isActive()).toBe(false);

      await router.navigate("home");
      flushSync();

      expect(link.isActive()).toBe(true);
    });
  });
});
