import { createRouter } from "@real-router/core";
import {
  describe,
  it,
  expect,
  afterEach,
  beforeAll,
  afterAll,
  vi,
} from "vitest";

import { lifecyclePluginFactory } from "../../src";

import type { LifecycleHookFactory } from "../../src";
import type { Router } from "@real-router/core";

type HookName = "onEnter" | "onStay" | "onLeave" | "onNavigate";

const noop = (): void => undefined;

/** All four hooks of a route, each recording its name in `calls` when it runs. */
function recordingHooks(
  calls: HookName[],
): Record<HookName, LifecycleHookFactory> {
  const record =
    (hook: HookName): LifecycleHookFactory =>
    () =>
    () => {
      calls.push(hook);
    };

  return {
    onEnter: record("onEnter"),
    onStay: record("onStay"),
    onLeave: record("onLeave"),
    onNavigate: record("onNavigate"),
  };
}

let router: Router;

describe("Nested Route Hooks Under Stress", () => {
  beforeAll(() => {
    vi.spyOn(console, "warn").mockImplementation(noop);
    vi.spyOn(console, "error").mockImplementation(noop);
  });

  afterEach(() => {
    router.stop();
  });

  afterAll(() => {
    vi.restoreAllMocks();
  });

  it("100 navigations across nested routes: only leaf hooks fire", async () => {
    const parentCalls: HookName[] = [];
    const childEnter = vi.fn();
    const childLeave = vi.fn();

    router = createRouter(
      [
        { name: "home", path: "/" },
        {
          name: "users",
          path: "/users",
          ...recordingHooks(parentCalls),
          children: [
            {
              name: "view",
              path: "/:id",
              onEnter: () => childEnter,
              onLeave: () => childLeave,
            },
            { name: "list", path: "/list" },
          ],
        },
      ],
      { defaultRoute: "home" },
    );
    router.usePlugin(lifecyclePluginFactory());

    await router.start("/");

    for (let i = 0; i < 100; i++) {
      await router.navigate("users.view", { id: String(i) });
      await router.navigate("home");
    }

    // None of the parent's four hooks fires: only the leaf's do.
    expect(parentCalls).toStrictEqual([]);

    // Child hooks fire 100 times each
    expect(childEnter).toHaveBeenCalledTimes(100);
    expect(childLeave).toHaveBeenCalledTimes(100);
  });

  it("100 sibling navigations under same parent: leave/enter fire for leaf only", async () => {
    const parentCalls: HookName[] = [];
    const viewEnter = vi.fn();
    const viewLeave = vi.fn();
    const listEnter = vi.fn();
    const listLeave = vi.fn();

    router = createRouter(
      [
        { name: "home", path: "/" },
        {
          name: "users",
          path: "/users",
          ...recordingHooks(parentCalls),
          children: [
            {
              name: "view",
              path: "/:id",
              onEnter: () => viewEnter,
              onLeave: () => viewLeave,
            },
            {
              name: "list",
              path: "/list",
              onEnter: () => listEnter,
              onLeave: () => listLeave,
            },
          ],
        },
      ],
      { defaultRoute: "home" },
    );
    router.usePlugin(lifecyclePluginFactory());

    await router.start("/");
    await router.navigate("users.view", { id: "1" });

    viewEnter.mockClear();

    for (let i = 0; i < 100; i++) {
      await router.navigate("users.list");
      await router.navigate("users.view", { id: String(i) });
    }

    expect(parentCalls).toStrictEqual([]);

    // Each cycle: leave view, enter list, leave list, enter view = 2 enters + 2 leaves per route
    expect(viewEnter).toHaveBeenCalledTimes(100);
    expect(viewLeave).toHaveBeenCalledTimes(100);
    expect(listEnter).toHaveBeenCalledTimes(100);
    expect(listLeave).toHaveBeenCalledTimes(100);
  });

  it("200 same-route param changes on nested route: onStay fires, parent hooks do not", async () => {
    const parentCalls: HookName[] = [];
    const childStay = vi.fn();

    router = createRouter(
      [
        { name: "home", path: "/" },
        {
          name: "users",
          path: "/users",
          ...recordingHooks(parentCalls),
          children: [{ name: "view", path: "/:id", onStay: () => childStay }],
        },
      ],
      { defaultRoute: "home" },
    );
    router.usePlugin(lifecyclePluginFactory());

    await router.start("/");
    await router.navigate("users.view", { id: "0" });

    for (let i = 1; i <= 200; i++) {
      await router.navigate("users.view", { id: String(i) });
    }

    expect(parentCalls).toStrictEqual([]);
    expect(childStay).toHaveBeenCalledTimes(200);
    expect(router.getState()?.params).toStrictEqual({ id: "200" });
  });
});
