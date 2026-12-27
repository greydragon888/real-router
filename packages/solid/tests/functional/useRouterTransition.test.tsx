import { createRouter, errorCodes } from "@real-router/core";
import { getLifecycleApi } from "@real-router/core/api";
import { render, screen, renderHook } from "@solidjs/testing-library";
import { fireEvent } from "@testing-library/dom";
import { createEffect, createSignal, Show, flush } from "solid-js";
import { describe, beforeEach, afterEach, it, expect } from "vitest";

import { RouterProvider, useRouterTransition } from "@real-router/solid";

import type { Router } from "@real-router/core";
import type { JSX } from "@solidjs/web";

const wrapper = (router: Router) => (props: { children: JSX.Element }) => (
  <RouterProvider router={router}>{props.children}</RouterProvider>
);

describe("useRouterTransition", () => {
  let router: Router;

  beforeEach(async () => {
    router = createRouter([
      { name: "home", path: "/" },
      { name: "dashboard", path: "/dashboard" },
      { name: "settings", path: "/settings" },
    ]);
    await router.start("/");
  });

  afterEach(() => {
    router.stop();
  });

  it("snapshot is IDLE initially (all fields cleared)", () => {
    const { result } = renderHook(() => useRouterTransition(), {
      wrapper: wrapper(router),
    });

    // audit-2026-05-17 §1 MEDIUM #14 — strict shape (toStrictEqual without
    // objectContaining) locks the snapshot shape exactly. A regression that
    // added a stray field to IDLE_SNAPSHOT (e.g. `phase: "idle"`) would slip
    // past `objectContaining` because it ignores extra keys.
    expect(result()).toStrictEqual({
      isTransitioning: false,
      toRoute: null,
      fromRoute: null,
      isLeaveApproved: false,
    });
  });

  it("isTransitioning === true upon TRANSITION_START", async () => {
    const lifecycle = getLifecycleApi(router);
    let resolveGuard!: (value: boolean) => void;

    lifecycle.addActivateGuard("dashboard", () => () => {
      return new Promise<boolean>((resolve) => {
        resolveGuard = resolve;
      });
    });

    const { result } = renderHook(() => useRouterTransition(), {
      wrapper: wrapper(router),
    });

    void router.navigate("dashboard");
    await Promise.resolve();

    expect(result().isTransitioning).toBe(true);

    resolveGuard(true);
    await Promise.resolve();
    await Promise.resolve();
  });

  it("isTransitioning === false upon TRANSITION_SUCCESS", async () => {
    const { result } = renderHook(() => useRouterTransition(), {
      wrapper: wrapper(router),
    });

    await router.navigate("dashboard");

    expect(result().isTransitioning).toBe(false);
  });

  // One that waits for nothing has ended before Solid runs the readers.
  it("reports a transition that waits for a guard, and none that waits for nothing", async () => {
    const seen: boolean[] = [];

    getLifecycleApi(router).addActivateGuard(
      "settings",
      () => () => Promise.resolve(true),
    );

    renderHook(
      () => {
        const transition = useRouterTransition();

        createEffect(
          () => transition().isTransitioning,
          (isTransitioning) => {
            seen.push(isTransitioning);
          },
        );
      },
      { wrapper: wrapper(router) },
    );

    await router.navigate("dashboard");

    expect(seen).not.toContain(true);

    await router.navigate("settings");

    expect(seen).toContain(true);
  });

  it("isTransitioning === false upon TRANSITION_ERROR", async () => {
    const lifecycle = getLifecycleApi(router);

    lifecycle.addActivateGuard("dashboard", () => () => false);

    const { result } = renderHook(() => useRouterTransition(), {
      wrapper: wrapper(router),
    });

    await expect(router.navigate("dashboard")).rejects.toMatchObject({
      code: errorCodes.CANNOT_ACTIVATE,
    });

    expect(result().isTransitioning).toBe(false);
  });

  it("isTransitioning === false upon TRANSITION_CANCEL", async () => {
    const lifecycle = getLifecycleApi(router);
    let resolveGuard!: (value: boolean) => void;

    lifecycle.addActivateGuard("dashboard", () => () => {
      return new Promise<boolean>((resolve) => {
        resolveGuard = resolve;
      });
    });

    const { result } = renderHook(() => useRouterTransition(), {
      wrapper: wrapper(router),
    });

    const p1 = router.navigate("dashboard");

    await Promise.resolve();

    const p2 = router.navigate("settings");

    resolveGuard(true);
    await p2;

    await expect(p1).rejects.toMatchObject({
      code: errorCodes.TRANSITION_CANCELLED,
    });

    expect(result().isTransitioning).toBe(false);
  });

  it("toRoute contains target state during transition", async () => {
    const lifecycle = getLifecycleApi(router);
    let resolveGuard!: (value: boolean) => void;

    lifecycle.addActivateGuard("dashboard", () => () => {
      return new Promise<boolean>((resolve) => {
        resolveGuard = resolve;
      });
    });

    const { result } = renderHook(() => useRouterTransition(), {
      wrapper: wrapper(router),
    });

    void router.navigate("dashboard");
    await Promise.resolve();

    expect(result().toRoute).not.toBeNull();
    expect(result().toRoute!.name).toBe("dashboard");

    resolveGuard(true);
    await Promise.resolve();
    await Promise.resolve();
  });

  it("fromRoute contains source state during transition", async () => {
    const lifecycle = getLifecycleApi(router);
    let resolveGuard!: (value: boolean) => void;

    lifecycle.addActivateGuard("dashboard", () => () => {
      return new Promise<boolean>((resolve) => {
        resolveGuard = resolve;
      });
    });

    const { result } = renderHook(() => useRouterTransition(), {
      wrapper: wrapper(router),
    });

    void router.navigate("dashboard");
    await Promise.resolve();

    expect(result().fromRoute).not.toBeNull();
    expect(result().fromRoute!.name).toBe("home");

    resolveGuard(true);
    await Promise.resolve();
    await Promise.resolve();
  });

  it("handles cancel by new navigate correctly", async () => {
    const lifecycle = getLifecycleApi(router);
    let resolveGuard!: (value: boolean) => void;

    lifecycle.addActivateGuard("dashboard", () => () => {
      return new Promise<boolean>((resolve) => {
        resolveGuard = resolve;
      });
    });

    const { result } = renderHook(() => useRouterTransition(), {
      wrapper: wrapper(router),
    });

    const p1 = router.navigate("dashboard");

    await Promise.resolve();

    expect(result().toRoute!.name).toBe("dashboard");

    const p2 = router.navigate("settings");

    await Promise.resolve();
    await Promise.resolve();

    resolveGuard(true);
    await p2;

    await expect(p1).rejects.toMatchObject({
      code: errorCodes.TRANSITION_CANCELLED,
    });

    expect(result().isTransitioning).toBe(false);
    expect(result().toRoute).toBeNull();
  });

  // KNOWN LIMITATION (pinning current behavior, not endorsing it):
  // The transition source replays only the LATEST snapshot to new
  // subscribers. A consumer that mounts AFTER `TRANSITION_START` (but
  // before TRANSITION_SUCCESS/CANCEL) sees the IDLE snapshot — there is
  // no replay of the in-flight TRANSITION_START frame. Ideally the
  // source would surface the live transition immediately on subscribe.
  // See `useRouteEnter`-style abort+revisit pattern for the symmetric
  // shape on the route side. Until the source is reworked, this test
  // pins existing behavior so a regression to "captures mid-transition"
  // would surface as a deliberate test update, not silent breakage.
  it.todo("ideally captures mid-transition state on subscribe");

  it("reports IDLE when mounted mid-transition (known limitation)", async () => {
    const lifecycle = getLifecycleApi(router);
    let resolveGuard!: (value: boolean) => void;

    lifecycle.addActivateGuard("dashboard", () => () => {
      return new Promise<boolean>((resolve) => {
        resolveGuard = resolve;
      });
    });

    function TransitionDisplay() {
      const transition = useRouterTransition();

      return (
        <div data-testid="status">{String(transition().isTransitioning)}</div>
      );
    }

    function Wrapper() {
      const [show, setShow] = createSignal(false);

      return (
        <>
          <button
            data-testid="show"
            onClick={() => {
              setShow(true);
            }}
          >
            Show
          </button>
          <Show when={show()}>
            <TransitionDisplay />
          </Show>
        </>
      );
    }

    render(() => (
      <RouterProvider router={router}>
        <Wrapper />
      </RouterProvider>
    ));

    void router.navigate("dashboard");
    await Promise.resolve();

    fireEvent.click(screen.getByTestId("show"));
    flush();

    expect(screen.getByTestId("status").textContent).toBe("false");

    resolveGuard(true);
    await Promise.resolve();
    await Promise.resolve();
  });

  it("should set isLeaveApproved to true after deactivation guards pass", async () => {
    const lifecycle = getLifecycleApi(router);
    let resolveGuard!: (value: boolean) => void;

    lifecycle.addActivateGuard("dashboard", () => () => {
      return new Promise<boolean>((resolve) => {
        resolveGuard = resolve;
      });
    });

    const { result } = renderHook(() => useRouterTransition(), {
      wrapper: wrapper(router),
    });

    expect(result().isLeaveApproved).toBe(false);

    const navPromise = router.navigate("dashboard");

    await Promise.resolve();

    expect(result().isTransitioning).toBe(true);
    expect(result().isLeaveApproved).toBe(true);

    resolveGuard(true);
    await navPromise;

    expect(result().isTransitioning).toBe(false);
    expect(result().isLeaveApproved).toBe(false);
  });

  it("SSR: always returns IDLE_SNAPSHOT", () => {
    const freshRouter = createRouter([{ name: "home", path: "/" }]);

    const { result } = renderHook(() => useRouterTransition(), {
      wrapper: wrapper(freshRouter),
    });

    expect(result().isTransitioning).toBe(false);
    expect(result().toRoute).toBeNull();
    expect(result().fromRoute).toBeNull();
  });
});
