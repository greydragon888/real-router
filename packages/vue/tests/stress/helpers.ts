import { createRouter } from "@real-router/core";
import { mount, flushPromises } from "@vue/test-utils";
import { onTestFinished } from "vitest";
import { defineComponent, h, nextTick } from "vue";

import { RouterProvider } from "../../src/RouterProvider";

import type { Route, Router } from "@real-router/core";
import type { Component, VNode } from "vue";

/**
 * Creates a router with N flat routes (route0..routeN-1) plus
 * a "users" subtree with list/view/edit children.
 */
export function createStressRouter(routeCount = 10): Router {
  const routes: Route[] = [
    {
      name: "users",
      path: "/users",
      children: [
        { name: "list", path: "/list" },
        { name: "view", path: "/:id" },
        { name: "edit", path: "/:id/edit" },
      ],
    },
    {
      name: "admin",
      path: "/admin",
      children: [
        { name: "dashboard", path: "/dashboard" },
        { name: "settings", path: "/settings" },
      ],
    },
  ];

  for (let i = 0; i < routeCount; i++) {
    routes.push({ name: `route${i}`, path: `/route${i}` });
  }

  return createRouter(routes, { defaultRoute: "route0" });
}

function createTestApp(router: Router, content: () => VNode | VNode[]) {
  return defineComponent({
    name: "TestApp",
    setup() {
      return () => h(RouterProvider, { router }, { default: content });
    },
  });
}

/**
 * Mounts a component tree inside RouterProvider.
 */
export function mountWithProvider(
  router: Router,
  content: () => VNode | VNode[],
): ReturnType<typeof mount> {
  return mount(createTestApp(router, content));
}

/**
 * Navigates sequentially through a list of routes, flushing Vue updates after each.
 */
export async function navigateSequentially(
  router: Router,
  routes: { name: string; params?: Record<string, string> }[],
): Promise<void> {
  for (const { name, params } of routes) {
    await router.navigate(name, params);
    await nextTick();
    await flushPromises();
  }
}

/**
 * Generates a round-robin route name list from available routes.
 */
export function roundRobinRoutes(
  routeNames: string[],
  count: number,
): string[] {
  return Array.from(
    { length: count },
    (_, i) => routeNames[i % routeNames.length],
  );
}

/**
 * Creates a render-counting wrapper component.
 * Returns the component and functions to read how many times it rendered and
 * how many instances of it were set up.
 */
export function createRenderCounter(testId: string): {
  Component: Component;
  getRenderCount: () => number;
  getMountCount: () => number;
} {
  let count = 0;
  let mounts = 0;

  const Component = defineComponent({
    name: `RenderCounter-${testId}`,
    setup() {
      const id = testId;

      mounts++;

      return () => {
        count++;

        return h("div", { "data-testid": id }, `rendered: ${count}`);
      };
    },
  });

  return {
    Component,
    getRenderCount: () => count,
    getMountCount: () => mounts,
  };
}

/**
 * Counts the subscriptions `target` holds through its `method`: a call adds
 * one, the first call of the unsubscribe it returned takes it away. The
 * wrapper records no calls, so a heap reading in the same test does not carry
 * what the subscriptions closed over. The method is restored when the test
 * finishes.
 */
export function countLiveSubscriptions(
  target: object,
  method: "subscribe" | "subscribeLeave" = "subscribe",
): () => number {
  const counted = target as Record<
    typeof method,
    (...args: unknown[]) => () => void
  >;
  const original = counted[method];
  const ownMethod = Object.hasOwn(counted, method);
  let live = 0;

  counted[method] = (...args: unknown[]) => {
    const unsubscribe = original.apply(counted, args);
    let active = true;

    live++;

    return () => {
      if (active) {
        active = false;
        live--;
      }

      unsubscribe();
    };
  };

  onTestFinished(() => {
    if (ownMethod) {
      counted[method] = original;
    } else {
      Reflect.deleteProperty(counted, method);
    }
  });

  return () => live;
}

export function forceGC(): void {
  if (typeof globalThis.gc === "function") {
    globalThis.gc();
  }
}

/** How many targets of `refs` a full collection leaves alive. */
export async function countAlive(
  refs: readonly WeakRef<object>[],
): Promise<number> {
  if (typeof globalThis.gc !== "function") {
    throw new TypeError("countAlive needs --expose-gc");
  }

  // A WeakRef keeps its target until the task that made or read it ends.
  await new Promise<void>((resolve) => {
    setTimeout(resolve, 0);
  });
  forceGC();

  return refs.filter((ref) => ref.deref() !== undefined).length;
}

export function getHeapUsedBytes(): number {
  return process.memoryUsage().heapUsed;
}

export function takeHeapSnapshot(): number {
  forceGC();

  return getHeapUsedBytes();
}

export const MB = 1024 * 1024;
