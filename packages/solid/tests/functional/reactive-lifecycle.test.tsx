import { render, screen } from "@solidjs/testing-library";
import { createSignal, Show, flush } from "solid-js";
import { describe, afterEach, it, expect } from "vitest";

import {
  RouterErrorBoundary,
  RouterProvider,
  useRouteNode,
} from "@real-router/solid";

import { createTestRouterWithADefaultRouter, labelOf } from "../helpers";

import type { Router } from "@real-router/core";

// Reactive-lifecycle regression invariants (#778) — the gap the audit flagged.
// This is the solid P1 probe ported as a permanent guard: it locks the #765
// reconnect-reconcile fix at the adapter composition level.
describe("reactive lifecycle (#778)", () => {
  let router: Router;

  afterEach(() => {
    router.stop();
  });

  // #765 manifestation in Solid: the only reader of a node behind a `<Show>`.
  // When `show` flips off, the reader's owner is disposed and the node's cached
  // source loses its last listener and disconnects from the router; a
  // navigation that lands "off" was stale on re-show before #765. A
  // disconnected source answers a read from the router and catches up on the
  // re-subscribe (#765, #2909), so the re-created reader sees the current route.
  it("P1: the only useRouteNode reader behind <Show> is fresh after off → navigate → on", async () => {
    router = createTestRouterWithADefaultRouter();

    await router.start("/users/list");

    const [show, setShow] = createSignal(true);

    const Reader = () => {
      const node = useRouteNode("users");

      return <div data-testid="reader">{node().route?.name ?? "none"}</div>;
    };

    render(() => (
      <RouterProvider router={router}>
        <Show when={show()} fallback={<div data-testid="off">off</div>}>
          <Reader />
        </Show>
      </RouterProvider>
    ));

    expect(screen.getByTestId("reader").textContent).toBe("users.list");

    // Hide → Reader's owner disposes → the node's source loses its last
    // listener and disconnects from the router.
    setShow(false);
    flush();

    expect(screen.getByTestId("off")).not.toBeNull();
    expect(screen.queryByTestId("reader")).toBeNull();

    // Navigate while the source is disconnected.
    await router.navigate("users.view", { id: "1" });

    // Show → a fresh Reader reads and re-subscribes → the source answers from
    // the router → the reader shows the current route, not the stale one.
    setShow(true);
    flush();

    expect(screen.getByTestId("reader").textContent).toBe("users.view");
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

    const [show, setShow] = createSignal(false);

    render(() => (
      <RouterProvider router={router}>
        <Show when={show()} fallback={<div>app</div>}>
          <RouterErrorBoundary
            fallback={(error) => <div data-testid="fb">{labelOf(error)}</div>}
          >
            <div>app</div>
          </RouterErrorBoundary>
        </Show>
      </RouterProvider>
    ));

    // Navigation error BEFORE the boundary mounts.
    await router.navigate("nonexistent").catch(() => {});

    // Mount the boundary now (e.g. a lazily-loaded app shell).
    setShow(true);
    flush();

    expect(screen.getByTestId("fb")).not.toBeNull();
    expect(screen.getByTestId("fb").textContent).toBe("ROUTE_NOT_FOUND");
  });
});
