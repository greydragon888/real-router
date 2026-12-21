import { getRoutesApi } from "@real-router/core/api";
import { render, screen } from "@testing-library/svelte";
import { flushSync } from "svelte";
import { describe, beforeEach, afterEach, it, expect } from "vitest";

import { createTestRouterWithADefaultRouter } from "../helpers";
import RouteViewBasicTest from "../helpers/RouteViewBasicTest.svelte";
import RouteViewBoundaryTest from "../helpers/RouteViewBoundaryTest.svelte";
import RouteViewNestedTest from "../helpers/RouteViewNestedTest.svelte";
import RouteViewNoNotFoundTest from "../helpers/RouteViewNoNotFoundTest.svelte";
import RouteViewSelfTest from "../helpers/RouteViewSelfTest.svelte";
import RouteViewSubtreeTest from "../helpers/RouteViewSubtreeTest.svelte";

import type { Router } from "@real-router/core";

describe("RouteView", () => {
  let router: Router;

  beforeEach(() => {
    router = createTestRouterWithADefaultRouter();
  });

  afterEach(() => {
    router.stop();
  });

  describe("State", () => {
    it("should render nothing if route is undefined (router not started)", () => {
      render(RouteViewBasicTest, { props: { router } });

      expect(screen.queryByTestId("test")).toBeNull();
      expect(screen.queryByTestId("home")).toBeNull();
      expect(screen.queryByTestId("not-found")).toBeNull();
    });
  });

  describe("Snippet Rendering", () => {
    it("should render matching snippet when router is started", async () => {
      await router.start("/");

      render(RouteViewBasicTest, { props: { router } });

      expect(screen.getByTestId("test")).toHaveTextContent("Test Page");
    });

    it("should render different snippet when route changes", async () => {
      await router.start("/");

      render(RouteViewBasicTest, { props: { router } });

      expect(screen.getByTestId("test")).toHaveTextContent("Test Page");

      await router.navigate("users.list");
      flushSync();

      expect(screen.queryByTestId("test")).toBeNull();
      expect(screen.getByTestId("users")).toHaveTextContent("Users Page");
    });

    it("should render notFound snippet for unknown route", async () => {
      await router.start("/nonexistent-path-xyz");

      render(RouteViewBasicTest, { props: { router } });

      expect(screen.getByTestId("not-found")).toHaveTextContent("Not Found");
    });

    it("should render nothing when no snippet matches and no notFound", async () => {
      await router.start("/nonexistent-path-xyz");

      render(RouteViewNoNotFoundTest, { props: { router } });

      expect(screen.queryByTestId("home")).toBeNull();
      expect(document.body.textContent.trim()).toBe("");
    });
  });

  describe("Nested RouteView", () => {
    it("should match sub-segments with nodeName", async () => {
      await router.start("/users/list");

      render(RouteViewNestedTest, { props: { router } });

      expect(screen.getByTestId("users-list")).toHaveTextContent("Users List");
    });

    it("should switch between sub-segments", async () => {
      await router.start("/users/list");

      render(RouteViewNestedTest, { props: { router } });

      expect(screen.getByTestId("users-list")).toHaveTextContent("Users List");

      await router.navigate("users.view", { id: "42" });
      flushSync();

      expect(screen.queryByTestId("users-list")).toBeNull();
      expect(screen.getByTestId("users-view")).toHaveTextContent("User View");
    });

    it("should render nothing when parent route is not active", async () => {
      await router.start("/home");

      render(RouteViewNestedTest, { props: { router } });

      expect(screen.queryByTestId("users-list")).toBeNull();
      expect(screen.queryByTestId("users-view")).toBeNull();
    });
  });

  describe("Self snippet", () => {
    it("renders self snippet when active route name === nodeName", async () => {
      await router.start("/users");

      render(RouteViewSelfTest, { props: { router } });

      expect(screen.getByTestId("users-self")).toHaveTextContent("UsersList");
      expect(screen.queryByTestId("users-view")).toBeNull();
    });

    it("does not render self when a descendant snippet matches", async () => {
      await router.start("/users/42");

      render(RouteViewSelfTest, { props: { router } });

      expect(screen.getByTestId("users-view")).toHaveTextContent("User View");
      expect(screen.queryByTestId("users-self")).toBeNull();
    });

    it("does not render self when route is unrelated to nodeName", async () => {
      await router.start("/home");

      render(RouteViewSelfTest, { props: { router } });

      expect(screen.queryByTestId("users-self")).toBeNull();
      expect(screen.queryByTestId("users-view")).toBeNull();
    });
  });

  // RouteView hands the walk its segment snippets alone: `nodeName`, `self`
  // and `notFound` are named props, so neither reserved snippet is a segment,
  // whatever the routes are called.
  describe("Segment matching", () => {
    it("matches a snippet at a segment boundary, not a route name that only starts with it", async () => {
      getRoutesApi(router).add([{ name: "user", path: "/user" }]);
      await router.start("/users/list");

      render(RouteViewBoundaryTest, { props: { router } });

      expect(screen.queryByTestId("user")).toBeNull();
      expect(screen.getByTestId("users")).toHaveTextContent("Users Page");
    });

    it("CONTROL — the snippet named like the route renders", async () => {
      getRoutesApi(router).add([{ name: "user", path: "/user" }]);
      await router.start("/user");

      render(RouteViewBoundaryTest, { props: { router } });

      expect(screen.getByTestId("user")).toHaveTextContent("User Page");
      expect(screen.queryByTestId("users")).toBeNull();
    });

    it("a route named notFound, or under it, does not render the notFound snippet", async () => {
      getRoutesApi(router).add([
        {
          name: "notFound",
          path: "/not-found",
          children: [{ name: "detail", path: "/detail" }],
        },
      ]);
      await router.start("/home");
      await router.navigate("notFound");

      render(RouteViewBasicTest, { props: { router } });

      const rendered = [document.body.textContent.trim()];

      await router.navigate("notFound.detail");
      flushSync();
      rendered.push(document.body.textContent.trim());

      expect(rendered).toStrictEqual(["", ""]);
    });

    it("a child route named self renders neither the self snippet nor a segment", async () => {
      getRoutesApi(router).add([{ name: "self", path: "/self" }], {
        parent: "users",
      });
      await router.start("/home");
      await router.navigate("users.self");

      render(RouteViewSelfTest, { props: { router } });

      expect(router.getState()?.name).toBe("users.self");
      expect(document.body.textContent.trim()).toBe("");
    });
  });

  // #1439 — Svelte's structural exemption from the duplicate-<NotFound>
  // first-vs-last question. A RouteView marker is a named snippet, which
  // compiles to a lexical binding, so two same-named snippets are a duplicate
  // declaration — a COMPILE error, never a runtime last-wins/first-wins choice.
  // The other five adapters resolve duplicates in JS (React/Preact/Solid/Vue
  // first-wins via a guard, #1439); Svelte cannot express the duplicate at all.
  describe("prototype extensions reach the render (#1853)", () => {
    const PLANTED = "items";

    afterEach(() => {
      if (Object.hasOwn(Object.prototype, PLANTED)) {
        delete (Object.prototype as Record<string, unknown>)[PLANTED];
      }
    });

    it("renders nothing instead of throwing when a slot name is inherited", async () => {
      // ⚑ The end-to-end half. `getActiveSegment` returning "" is only half the
      // story: `RouteView.svelte` then indexes the bag with whatever it got, and
      // that index resolves through the prototype chain too — so before the fix
      // the component rendered the inherited value as if it were a snippet and
      // died with `TypeError: snippet is not a function`.
      //
      // ⚠ Started BEFORE planting, deliberately. An enumerable member of
      // `Object.prototype` is also walked by `match()`'s own chain walk
      // (#1840), which would fail this cell for an unrelated reason.
      await router.start("/items/7");

      Object.defineProperty(Object.prototype, PLANTED, {
        value: 1,
        enumerable: true,
        writable: true,
        configurable: true,
      });

      // The fixture declares test / home / users / about / notFound — never
      // `items` — so nothing may render for the `items.item` route.
      expect(() =>
        render(RouteViewBasicTest, { props: { router } }),
      ).not.toThrow();
      expect(document.body.textContent.trim()).toBe("");
    });

    it("CONTROL — a declared slot still renders with the same name planted", async () => {
      await router.start("/users/list");

      Object.defineProperty(Object.prototype, PLANTED, {
        value: 1,
        enumerable: true,
        writable: true,
        configurable: true,
      });

      render(RouteViewBasicTest, { props: { router } });

      expect(screen.getByTestId("users")).toHaveTextContent("Users Page");
    });
  });

  describe("duplicate marker exemption (#1439)", () => {
    it("two identically-named marker snippets fail to compile (declaration_duplicate)", async () => {
      const { compile } = await import("svelte/compiler");
      const duplicate =
        "{#snippet notFound()}first{/snippet}{#snippet notFound()}second{/snippet}";

      expect(() => compile(duplicate, { generate: "client" })).toThrow(
        /already been declared/,
      );
    });

    it("a single marker snippet compiles cleanly (control)", async () => {
      const { compile } = await import("svelte/compiler");
      const single = "{#snippet notFound()}only{/snippet}";

      expect(() => compile(single, { generate: "client" })).not.toThrow();
    });
  });

  // #1252 — F3: RouteView must PRESERVE the winning segment's rendered subtree
  // (and its component state) across an in-winner navigation (a route change
  // where the same top-level segment stays active). Remounting would lose local
  // state — the #1094 correctness bug the Solid adapter had. Mirrors
  // `packages/solid/tests/functional/RouteView.subtree.test.tsx`.
  describe("subtree preservation (F3, #1252)", () => {
    it("preserves the active subtree across an in-winner navigation", async () => {
      await router.start("/users/list");

      const probe = { mounts: 0, destroys: 0 };

      render(RouteViewSubtreeTest, { props: { router, probe } });
      flushSync();

      expect(screen.getByTestId("probe")).toBeInTheDocument();
      expect(probe.mounts).toBe(1);

      // users.list -> users.view: the winning "users" snippet stays active, so
      // the probe child must NOT remount.
      await router.navigate("users.view", { id: "42" });
      flushSync();

      expect(probe.mounts).toBe(1);
      expect(probe.destroys).toBe(0);
      expect(screen.getByTestId("probe")).toBeInTheDocument();
    });

    it("remounts when the winning segment changes (control)", async () => {
      await router.start("/users/list");

      const probe = { mounts: 0, destroys: 0 };

      render(RouteViewSubtreeTest, { props: { router, probe } });
      flushSync();

      expect(probe.mounts).toBe(1);

      // users.list -> about: the winner flips, so the probe subtree disposes and
      // the about subtree mounts. Proves the preservation above is real, not a
      // probe that never remounts.
      await router.navigate("about");
      flushSync();

      expect(probe.destroys).toBe(1);
      expect(screen.queryByTestId("probe")).toBeNull();
      expect(screen.getByTestId("about")).toBeInTheDocument();
    });
  });
});
