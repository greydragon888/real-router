import { createRouter } from "@real-router/core";
import { getLifecycleApi } from "@real-router/core/api";
import { flushSync } from "svelte";
import { describe, beforeEach, afterEach, it, expect } from "vitest";

import { renderWithRouter } from "../helpers";
import TransitionCapture from "../helpers/TransitionCapture.svelte";

import type { Router } from "@real-router/core";
import type { RouterTransitionSnapshot } from "@real-router/sources";

interface TransitionState {
  readonly current: RouterTransitionSnapshot;
}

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

  it("isTransitioning === false initially", () => {
    let result!: TransitionState;

    renderWithRouter(router, TransitionCapture, {
      onCapture: (r: unknown) => {
        result = r as TransitionState;
      },
    });

    expect(result.current.isTransitioning).toBe(false);
  });

  it("isTransitioning toggles true upon TRANSITION_START and back to false after the guard resolves", async () => {
    const lifecycle = getLifecycleApi(router);
    let resolveGuard!: (value: boolean) => void;

    lifecycle.addActivateGuard("dashboard", () => () => {
      return new Promise<boolean>((resolve) => {
        resolveGuard = resolve;
      });
    });

    let result!: TransitionState;

    renderWithRouter(router, TransitionCapture, {
      onCapture: (r: unknown) => {
        result = r as TransitionState;
      },
    });

    const navPromise = router.navigate("dashboard");

    await Promise.resolve();
    flushSync();

    expect(result.current.isTransitioning).toBe(true);

    resolveGuard(true);
    await navPromise;
    flushSync();

    expect(result.current.isTransitioning).toBe(false);
  });

  it("consumers of one router share one transition snapshot", async () => {
    const lifecycle = getLifecycleApi(router);
    let resolveGuard!: (value: boolean) => void;

    lifecycle.addActivateGuard("dashboard", () => () => {
      return new Promise<boolean>((resolve) => {
        resolveGuard = resolve;
      });
    });

    const captured: TransitionState[] = [];

    for (let i = 0; i < 2; i++) {
      renderWithRouter(router, TransitionCapture, {
        onCapture: (r: unknown) => {
          captured.push(r as TransitionState);
        },
      });
    }

    const navPromise = router.navigate("dashboard");

    await Promise.resolve();
    flushSync();

    // In flight, so the snapshot is not the shared idle one: a source per
    // consumer would build an object of its own for the same TRANSITION_START.
    expect(captured[0].current.isTransitioning).toBe(true);
    expect(captured[1].current).toBe(captured[0].current);

    resolveGuard(true);
    await navPromise;
  });

  it("isTransitioning === false upon TRANSITION_SUCCESS", async () => {
    let result!: TransitionState;

    renderWithRouter(router, TransitionCapture, {
      onCapture: (r: unknown) => {
        result = r as TransitionState;
      },
    });

    await router.navigate("dashboard");
    flushSync();

    expect(result.current.isTransitioning).toBe(false);
  });

  it("isTransitioning === false upon TRANSITION_ERROR", async () => {
    const lifecycle = getLifecycleApi(router);

    lifecycle.addActivateGuard("dashboard", () => () => false);

    let result!: TransitionState;

    renderWithRouter(router, TransitionCapture, {
      onCapture: (r: unknown) => {
        result = r as TransitionState;
      },
    });

    await router.navigate("dashboard").catch(() => {});
    flushSync();

    expect(result.current.isTransitioning).toBe(false);
  });

  it("toRoute and fromRoute === null when no transition", () => {
    let result!: TransitionState;

    renderWithRouter(router, TransitionCapture, {
      onCapture: (r: unknown) => {
        result = r as TransitionState;
      },
    });

    expect(result.current.toRoute).toBeNull();
    expect(result.current.fromRoute).toBeNull();
  });

  it("should set isLeaveApproved to true after deactivation guards pass", async () => {
    const lifecycle = getLifecycleApi(router);
    let resolveGuard!: (value: boolean) => void;

    lifecycle.addActivateGuard("dashboard", () => () => {
      return new Promise<boolean>((resolve) => {
        resolveGuard = resolve;
      });
    });

    let result!: TransitionState;

    renderWithRouter(router, TransitionCapture, {
      onCapture: (r: unknown) => {
        result = r as TransitionState;
      },
    });

    expect(result.current.isLeaveApproved).toBe(false);

    const navPromise = router.navigate("dashboard");

    await Promise.resolve();
    flushSync();

    expect(result.current.isTransitioning).toBe(true);
    expect(result.current.isLeaveApproved).toBe(true);

    resolveGuard(true);
    await navPromise;
    flushSync();

    expect(result.current.isTransitioning).toBe(false);
    expect(result.current.isLeaveApproved).toBe(false);
  });

  it("SSR: always returns IDLE_SNAPSHOT", () => {
    const freshRouter = createRouter([{ name: "home", path: "/" }]);
    let result!: TransitionState;

    renderWithRouter(freshRouter, TransitionCapture, {
      onCapture: (r: unknown) => {
        result = r as TransitionState;
      },
    });

    expect(result.current.isTransitioning).toBe(false);
    expect(result.current.toRoute).toBeNull();
    expect(result.current.fromRoute).toBeNull();
  });
});
