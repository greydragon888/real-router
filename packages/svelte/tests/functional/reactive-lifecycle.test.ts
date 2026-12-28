import { render, screen } from "@testing-library/svelte";
import { flushSync } from "svelte";
import { describe, afterEach, it, expect } from "vitest";

import { createTestRouterWithADefaultRouter } from "../helpers";
import GatedErrorBoundary from "../helpers/GatedErrorBoundary.svelte";
import GatedRouteNodeEffect from "../helpers/GatedRouteNodeEffect.svelte";
import GatedRouteReader from "../helpers/GatedRouteReader.svelte";

import type { Router } from "@real-router/core";

// Reactive-lifecycle regression invariants (#778): P1 locks what a reader finds
// that an ordinary `{#if}`, a login-gate, hid while the router moved (#765).
describe("reactive lifecycle (#778)", () => {
  let router: Router;

  afterEach(() => {
    router.stop();
  });

  // The provider keeps the route source connected, so `useRoute()` misses
  // nothing. A node source loses its router subscription with its last reader:
  // it answers the next one from the router, which says nothing of the previous
  // route.
  it.each([
    { reader: "useRoute()", previous: "users.list" },
    { reader: "useRouteNode()", previous: "none" },
  ] as const)(
    "P1: a {#if}-gated reader of $reader is fresh after off → navigate → on",
    async ({ reader, previous }) => {
      router = createTestRouterWithADefaultRouter();

      await router.start();
      await router.navigate("users.list");
      flushSync();

      const { rerender } = render(GatedRouteReader, {
        props: { router, reader, show: true },
      });

      expect(screen.getByTestId("route-name").textContent).toBe("users.list");

      await rerender({ router, reader, show: false });
      flushSync();

      expect(screen.getByTestId("off")).not.toBeNull();
      expect(screen.queryByTestId("route-name")).toBeNull();

      await router.navigate("about");
      flushSync();

      await rerender({ router, reader, show: true });
      flushSync();

      expect(screen.getByTestId("route-name").textContent).toBe("about");
      expect(screen.getByTestId("previous-route").textContent).toBe(previous);
    },
  );

  // The source of the node catches up as the gate opens again. The effect reads the
  // route that this has brought, so it is not told of it.
  it("P1: a {#if}-gated effect of useRouteNode() runs once each time the gate opens", async () => {
    const seen: (string | undefined)[] = [];
    const props = {
      nodeName: "users",
      onRoute: (name: string | undefined) => {
        seen.push(name);
      },
    };

    router = createTestRouterWithADefaultRouter();

    await router.start("/users/list");

    const { rerender } = render(GatedRouteNodeEffect, {
      props: { router, show: true, ...props },
    });

    await rerender({ show: false });
    await router.navigate("users.view", { id: "1" });
    await rerender({ show: true });
    flushSync();

    expect(seen).toStrictEqual(["users.list", "users.view"]);
  });

  // #765 1.2 manifestation: a navigation error that fires BEFORE a
  // RouterErrorBoundary mounts (the ordinary load order — a lazy app shell, or a
  // failed boot navigation) is invisible to a boundary that creates its error
  // source lazily on mount, AFTER the error. RouterProvider now eagerly creates
  // the per-router error source, so it captures the error from Provider mount;
  // the boundary's createDismissableError catches up (#765) and shows the
  // fallback.
  it("P2: a RouterErrorBoundary mounted AFTER a navigation error shows the fallback", async () => {
    router = createTestRouterWithADefaultRouter();

    await router.start();

    const { rerender } = render(GatedErrorBoundary, {
      props: { router, show: false },
    });

    flushSync();

    // Navigation error BEFORE the boundary mounts.
    await router.navigate("nonexistent").catch(() => {});
    flushSync();

    // Mount the boundary now (e.g. a lazily-loaded app shell).
    await rerender({ router, show: true });
    flushSync();

    expect(screen.getByTestId("fb")).not.toBeNull();
    expect(screen.getByTestId("fb").textContent).toBe("ROUTE_NOT_FOUND");
  });
});
