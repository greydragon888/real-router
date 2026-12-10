import { describe, it, expect, beforeEach, afterEach } from "vitest";

import { createStressRouter, noop, waitForTransitions } from "./helpers";

import type { MockNavigation } from "../helpers/mockNavigation";
import type { StressRouterResult } from "./helpers";
import type { Router } from "@real-router/core";

describe("N3 — Navigate Event/Router Interleave Stress", () => {
  let router: Router;
  let mockNav: MockNavigation;
  let unsubscribe: StressRouterResult["unsubscribe"];

  beforeEach(async () => {
    const result = createStressRouter();

    ({ router, mockNav, unsubscribe } = result);
    await router.start();
  });

  afterEach(() => {
    router.stop();
    unsubscribe();
  });

  it("3.1 — navigate event then router.navigate: 100 pairs, final state consistent", async () => {
    for (let i = 0; i < 100; i++) {
      mockNav.navigate(`http://localhost/users/view/${i}`);
      router.navigate("users.list").catch(noop);
    }

    await waitForTransitions();

    // The router.navigate calls after the first meet the state it committed
    // (SAME_STATES), and the last event is the navigation nothing aborts.
    expect(router.getState()?.path).toBe("/users/view/99");
    // State ↔ URL consistency: router state path must match browser URL pathname
    expect(new URL(mockNav.currentUrl).pathname).toBe("/users/view/99");
  });

  it("3.2 — router.navigate then navigate event: 100 pairs", async () => {
    for (let i = 0; i < 100; i++) {
      router.navigate("users.list").catch(noop);
      mockNav.navigate("http://localhost/home");
    }

    await waitForTransitions();

    // The last navigate event, to /home, is the one no later call supersedes.
    expect(router.getState()?.name).toBe("home");

    // State ↔ URL consistency
    expect(new URL(mockNav.currentUrl).pathname).toBe("/home");
  });

  it("3.3 — alternating event/navigate × 50: state consistent", async () => {
    for (let i = 0; i < 50; i++) {
      mockNav.navigate(`http://localhost/users/view/${i}`);
      router.navigate("users.list").catch(noop);
      mockNav.navigate("http://localhost/home");
      router.navigate("users.view", { id: String(i) }).catch(noop);
    }

    await waitForTransitions();

    const finalState = router.getState();

    expect(finalState).toBeDefined();
    // State ↔ URL consistency
    expect(new URL(mockNav.currentUrl).pathname).toBe(finalState!.path);
  });

  it("3.4 — fire-and-forget concurrent: no unhandled rejections", async () => {
    const firedRoutes: string[] = [];

    router.subscribe(({ route }) => {
      firedRoutes.push(route.name);
    });

    for (let i = 0; i < 50; i++) {
      const routeName = i % 2 === 0 ? "users.list" : "home";
      const targetUrl =
        i % 3 === 0
          ? `http://localhost/users/view/${i}`
          : "http://localhost/home";

      router.navigate(routeName).catch(noop);
      mockNav.navigate(targetUrl);
    }

    await waitForTransitions();

    // The storm's last call and last event both go to /home.
    expect(router.getState()?.name).toBe("home");
    expect(firedRoutes.at(-1)).toBe("home");
    expect(new URL(mockNav.currentUrl).pathname).toBe("/home");
  });
});
