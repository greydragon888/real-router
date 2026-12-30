import { createRouter, getNavigator } from "@real-router/core";
import { createRouteSource } from "@real-router/sources";
import { render } from "@testing-library/svelte";
import { tick } from "svelte";

import type { Route, Router } from "@real-router/core";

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

// eslint-disable-next-line @typescript-eslint/explicit-module-boundary-types
export function renderWithRouter(
  router: Router,

  Component: any,
  props: Record<string, unknown> = {},
) {
  const navigator = getNavigator(router);
  const source = createRouteSource(router);

  const unsub = source.subscribe(() => {});

  const context = new Map<string, unknown>([
    ["real-router:router", router],
    ["real-router:navigator", navigator],
    [
      "real-router:route",
      {
        navigator,
        get route() {
          return {
            get current() {
              return source.getSnapshot().route;
            },
          };
        },
        get previousRoute() {
          return {
            get current() {
              return source.getSnapshot().previousRoute;
            },
          };
        },
      },
    ],
  ]);

  const result = render(Component, { props, context });

  const originalUnmount = result.unmount;

  result.unmount = () => {
    unsub();
    originalUnmount();
  };

  return result;
}

export async function navigateSequentially(
  router: Router,
  routes: { name: string; params?: Record<string, string> }[],
): Promise<void> {
  for (const { name, params } of routes) {
    await router.navigate(name, params);
    await tick();
  }
}

// What each `<prefix><k>` consumer of ManyConsumers (k < count) runs after
// mounting on `start` and navigating through `targets`: once at mount, then
// once for every navigation that enters or leaves its route.
export function expectedRenders(
  count: number,
  start: string,
  targets: string[],
  prefix = "route",
): number[] {
  const counts = Array.from({ length: count }, () => 1);
  let from = start;

  for (const to of targets) {
    for (const name of [from, to]) {
      const k = name.startsWith(prefix)
        ? Number(name.slice(prefix.length))
        : Number.NaN;

      if (k < count) {
        counts[k]++;
      }
    }

    from = to;
  }

  return counts;
}

export function roundRobinRoutes(
  routeNames: string[],
  count: number,
): string[] {
  return Array.from(
    { length: count },
    (_, i) => routeNames[i % routeNames.length],
  );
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
