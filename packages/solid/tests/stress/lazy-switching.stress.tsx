import { render, screen, waitFor } from "@solidjs/testing-library";
import { createSignal, lazy, onCleanup, flush } from "solid-js";
import { describe, it, expect } from "vitest";

import { RouteView, RouterProvider } from "@real-router/solid";

import { createStressRouter } from "./helpers";

import type { JSX } from "@solidjs/web";

/**
 * Audit section 7, scenario #10: RouteView switching between lazy() components
 * with a fallback.
 *
 * Verifies:
 *   - Previous lazy component is disposed (onCleanup fires) on every switch.
 *   - The fallback clears once the new chunk resolves.
 *   - Rapid A→B→A→B cycles do not leak onCleanup subscriptions.
 */
describe("S8 — RouteView lazy switching (Solid)", () => {
  it("8.1: N switches between lazy routes — previous component disposed each time", async () => {
    const router = createStressRouter(1);

    await router.start("/users/list");

    let usersDisposed = 0;
    let adminDisposed = 0;

    // Deferred loaders — we resolve them eagerly for test determinism.
    const LazyUsers = lazy(() =>
      Promise.resolve({
        default: function UsersPage() {
          onCleanup(() => {
            usersDisposed++;
          });

          return <div data-testid="users">Users</div>;
        },
      }),
    );

    const LazyAdmin = lazy(() =>
      Promise.resolve({
        default: function AdminPage() {
          onCleanup(() => {
            adminDisposed++;
          });

          return <div data-testid="admin">Admin</div>;
        },
      }),
    );

    render(() => (
      <RouterProvider router={router}>
        <RouteView nodeName="">
          <RouteView.Match segment="users" fallback={<div>loading-users</div>}>
            <LazyUsers />
          </RouteView.Match>
          <RouteView.Match segment="admin" fallback={<div>loading-admin</div>}>
            <LazyAdmin />
          </RouteView.Match>
        </RouteView>
      </RouterProvider>
    ));

    await waitFor(() => {
      expect(screen.getByTestId("users")).toBeInTheDocument();
    });

    const SWITCHES = 20;

    for (let i = 0; i < SWITCHES; i++) {
      const target = i % 2 === 0 ? "admin.dashboard" : "users.list";

      await router.navigate(target);
      await waitFor(() => {
        const expectedId = target.startsWith("admin") ? "admin" : "users";

        expect(screen.getByTestId(expectedId)).toBeInTheDocument();
      });
    }

    // 20 switches starting from users: users → admin → users → … → users.
    // An even-indexed switch (i=0,2,…) leaves users, an odd-indexed one
    // leaves admin, so each page is disposed exactly once per exit.
    expect(usersDisposed).toBe(SWITCHES / 2);
    expect(adminDisposed).toBe(SWITCHES / 2);

    router.stop();
  });

  it("8.3 — 50 rapid switches with pending chunks — each chunk loads once, the active route mounts its chunk once resolved (audit-2026-05-17 §7 P1 #6)", async () => {
    // Audit-7 P1 #6: a `<Loading>` boundary that unmounts while a `lazy()`
    // chunk is still pending must not break the route that mounts it
    // later. Two lazy routes keep their chunk promises pending through a
    // 50-iteration switch storm, then resolve at the end: only the active
    // route shows its chunk.
    const router = createStressRouter(1);

    await router.start("/users/list");

    const unresolvedChunks: ((m: { default: () => unknown }) => void)[] = [];

    const LazyUsers = lazy(
      () =>
        new Promise<{ default: () => JSX.Element }>((resolve) => {
          unresolvedChunks.push(
            resolve as (m: { default: () => unknown }) => void,
          );
        }),
    );
    const LazyAdmin = lazy(
      () =>
        new Promise<{ default: () => JSX.Element }>((resolve) => {
          unresolvedChunks.push(
            resolve as (m: { default: () => unknown }) => void,
          );
        }),
    );

    render(() => (
      <RouterProvider router={router}>
        <RouteView nodeName="">
          <RouteView.Match
            segment="users"
            fallback={<div data-testid="load-users">load-users</div>}
          >
            <section data-testid="users-slot">
              <LazyUsers />
            </section>
          </RouteView.Match>
          <RouteView.Match
            segment="admin"
            fallback={<div data-testid="load-admin">load-admin</div>}
          >
            <section data-testid="admin-slot">
              <LazyAdmin />
            </section>
          </RouteView.Match>
        </RouteView>
      </RouterProvider>
    ));

    // 50 rapid switches WITHOUT resolving any chunk — fallback flips
    // between load-users and load-admin. The `<Loading>` boundary in
    // each `<RouteView.Match>` un/re-mounts on every nav.
    for (let i = 0; i < 50; i++) {
      const target = i % 2 === 0 ? "admin.dashboard" : "users.list";

      await router.navigate(target);
    }

    // `lazy()` starts its loader once per component, however many times
    // the boundary remounts.
    expect(unresolvedChunks).toHaveLength(2);
    expect(screen.getByTestId("load-users")).toBeInTheDocument();

    // Resolve both chunks. The admin chunk resolves into a route that is
    // no longer shown.
    for (const r of unresolvedChunks) {
      r({
        default: () => <div data-testid="resolved">resolved</div>,
      });
    }

    // The last switch lands on users.
    await waitFor(() => {
      expect(screen.getByTestId("users-slot").textContent).toBe("resolved");
    });

    expect(screen.getAllByTestId("resolved")).toHaveLength(1);
    expect(screen.queryByTestId("admin-slot")).toBeNull();
    expect(screen.queryByTestId("load-users")).toBeNull();

    router.stop();
  }, 60_000);

  it("8.2: the content stays while a lazy chunk loads beside it, with no fallback", async () => {
    const router = createStressRouter(1);

    await router.start("/users/list");

    let resolveChunk!: (module_: {
      default: () => ReturnType<typeof SlowPage>;
    }) => void;

    function SlowPage() {
      return <div data-testid="slow">Slow</div>;
    }

    const LazySlow = lazy(
      () =>
        new Promise<{ default: typeof SlowPage }>((resolve) => {
          resolveChunk = resolve;
        }),
    );

    const [show, setShow] = createSignal(false);

    render(() => (
      <RouterProvider router={router}>
        <RouteView nodeName="">
          <RouteView.Match segment="users" fallback={<div>users-fallback</div>}>
            {show() ? <LazySlow /> : <div data-testid="eager">Eager</div>}
          </RouteView.Match>
        </RouteView>
      </RouterProvider>
    ));

    expect(screen.getByTestId("eager")).toBeInTheDocument();

    setShow(true);
    flush();

    // A `<Loading>` that has shown its content keeps it while the chunk loads.
    expect(screen.getByTestId("eager")).toBeInTheDocument();
    expect(screen.queryByText("users-fallback")).not.toBeInTheDocument();

    expect(screen.queryByTestId("slow")).not.toBeInTheDocument();

    await waitFor(() => {
      expect(resolveChunk).toBeDefined();
    });
    resolveChunk({ default: SlowPage });

    await waitFor(() => {
      expect(screen.getByTestId("slow")).toBeInTheDocument();
    });

    expect(screen.queryByText("users-fallback")).not.toBeInTheDocument();

    router.stop();
  });
});
