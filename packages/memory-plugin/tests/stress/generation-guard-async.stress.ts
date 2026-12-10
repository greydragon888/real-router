import { createRouter } from "@real-router/core";
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";

import { memoryPluginFactory } from "@real-router/memory-plugin";

import { noop, settle } from "./helpers";

import type { GuardFnFactory, Route } from "@real-router/core";

function wait(ms: number): Promise<void> {
  return new Promise<void>((resolve) => setTimeout(resolve, ms));
}

describe("S9: back() storms over async guards", () => {
  beforeAll(() => {
    vi.spyOn(console, "warn").mockImplementation(noop);
    vi.spyOn(console, "error").mockImplementation(noop);
  });

  afterAll(() => {
    (console.warn as unknown as { mockRestore?: () => void }).mockRestore?.();
    (console.error as unknown as { mockRestore?: () => void }).mockRestore?.();
  });

  it("S9.1: 10 back() calls over 100ms async guards walk to the oldest entry, one step each", async () => {
    let activations = 0;
    const slowGuard: GuardFnFactory = () => () => {
      activations++;

      return wait(100).then(() => true);
    };
    const routes: Route[] = [
      { name: "home", path: "/" },
      { name: "a", path: "/a", canActivate: slowGuard },
      { name: "b", path: "/b", canActivate: slowGuard },
      { name: "c", path: "/c", canActivate: slowGuard },
    ];

    const router = createRouter(routes, { defaultRoute: "home" });
    const unsubscribe = router.usePlugin(memoryPluginFactory());

    await router.start("/");

    await router.navigate("a");
    await router.navigate("b");
    await router.navigate("c");

    // Each back() counts from the entry the restore in flight moves to: the
    // first three go to b and a — held by their guards and superseded — and
    // to home, which commits at once; the other seven find no older entry.
    for (let i = 0; i < 10; i++) {
      router.back();
    }

    await wait(600);
    await settle();

    expect(router.getState()?.name).toBe("home");
    expect(router.getState()?.context.memory).toStrictEqual({
      direction: "back",
      historyIndex: 0,
    });
    expect(router.canGoBack()).toBe(false);
    expect(router.canGoForward()).toBe(true);
    // Three pushes, then the held restores to b and a.
    expect(activations).toBe(5);

    unsubscribe();
  });

  it("S9.2: a back() its async guard refuses, then one superseded on the shown path — the stack follows the router", async () => {
    let allowB = true;
    const routes: Route[] = [
      { name: "home", path: "/" },
      { name: "a", path: "/a" },
      {
        name: "b",
        path: "/b",
        canActivate: () => () => wait(80).then(() => allowB),
      },
    ];

    const router = createRouter(routes, { defaultRoute: "home" });
    const unsubscribe = router.usePlugin(memoryPluginFactory());

    await router.start("/");
    await router.navigate("a");
    await router.navigate("b");
    await router.navigate("a"); // [home, a, b, a], the router shows index 3

    // A refused back() stops moving the stack once its navigation is refused.
    allowB = false;
    router.back(); // → b, held by its guard

    // Control: while held, the stack stands on b.
    expect(router.canGoForward()).toBe(true);

    await wait(200);

    expect(router.getState()?.context.memory).toStrictEqual({
      direction: "navigate",
      historyIndex: 3,
    });
    expect(router.canGoBack()).toBe(true);
    expect(router.canGoForward()).toBe(false);

    // A held back() superseded by a back() onto the path the router shows:
    // the second is restored with `force` and lands; the first never does.
    allowB = true;
    router.back(); // → b, held by its guard, which would allow it
    router.back(); // → a at index 1, the router's own path

    await wait(200);
    await settle();

    expect(router.getState()?.name).toBe("a");
    expect(router.getState()?.context.memory).toStrictEqual({
      direction: "back",
      historyIndex: 1,
    });
    expect(router.canGoBack()).toBe(true);
    expect(router.canGoForward()).toBe(true);

    unsubscribe();
  });
});
