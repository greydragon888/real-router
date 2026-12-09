import { createRouter } from "@real-router/core";
import { onTestFinished } from "vitest";

import type { Route, Router } from "@real-router/core";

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

export async function navigateSequentially(
  router: Router,
  routes: { name: string; params?: Record<string, string> }[],
): Promise<void> {
  for (const { name, params } of routes) {
    await router.navigate(name, params);
  }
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

export function getHeapUsedBytes(): number {
  return process.memoryUsage().heapUsed;
}

export function takeHeapSnapshot(): number {
  forceGC();

  return getHeapUsedBytes();
}

export const MB = 1024 * 1024;

export const KB = 1024;

type Subscribe = (...args: unknown[]) => () => void;

interface LiveCount {
  live: number;
}

// Each closure below is made in a function of its own: V8 gives the closures
// of one function a shared context, and a closure that outlives the target
// would keep every variable of that context alive with it.
function countingSubscribe(
  original: Subscribe,
  receiver: object,
  count: LiveCount,
): Subscribe {
  return (...args: unknown[]) => {
    const unsubscribe = original.apply(receiver, args);
    let active = true;

    count.live++;

    return () => {
      if (active) {
        active = false;
        count.live--;
      }

      unsubscribe();
    };
  };
}

function restoreWhenTestFinishes(
  targetRef: WeakRef<object>,
  method: string,
  // A router binds its own `subscribe`, so the original refers to the
  // router: only an entry keyed by the router may hold it.
  originals: WeakMap<object, Subscribe> | undefined,
): void {
  onTestFinished(() => {
    const alive = targetRef.deref() as Record<string, unknown> | undefined;

    if (alive === undefined) {
      return;
    }

    const original = originals?.get(alive);

    if (original === undefined) {
      Reflect.deleteProperty(alive, method);
    } else {
      alive[method] = original;
    }
  });
}

function readCount(count: LiveCount): () => number {
  return () => count.live;
}

/**
 * Counts the subscriptions `target` holds through its `method`: a call adds
 * one, the first call of the unsubscribe it returned takes it away. The
 * wrapper records no calls, so a heap reading in the same test does not carry
 * what the subscriptions closed over. The method is restored when the test
 * finishes, and neither the restore nor the returned counter refers to
 * `target`: a counted router can still be collected.
 */
export function countLiveSubscriptions(
  target: object,
  method: "subscribe" | "subscribeLeave" = "subscribe",
): () => number {
  const counted = target as Record<typeof method, Subscribe>;
  const original = counted[method];
  const count: LiveCount = { live: 0 };

  restoreWhenTestFinishes(
    new WeakRef(target),
    method,
    Object.hasOwn(counted, method)
      ? new WeakMap([[target, original]])
      : undefined,
  );
  counted[method] = countingSubscribe(original, counted, count);

  return readCount(count);
}

/**
 * Counts the listeners of event `type` that `target` holds: an
 * `addEventListener` of a new listener adds one, its `removeEventListener`
 * takes it away. Patching a prototype counts every instance that inherits the
 * method. Like `countLiveSubscriptions`, it records no calls, and the two
 * methods are restored when the test finishes.
 */
export function countLiveListeners(
  target: EventTarget,
  type: string,
): () => number {
  const listeners = new Set<unknown>();
  const patched = target as EventTarget & Record<string, unknown>;
  const add = target.addEventListener;
  const remove = target.removeEventListener;
  const ownAdd = Object.hasOwn(patched, "addEventListener");
  const ownRemove = Object.hasOwn(patched, "removeEventListener");

  patched.addEventListener = function (
    this: EventTarget,
    ...args: Parameters<EventTarget["addEventListener"]>
  ) {
    if (args[0] === type) {
      listeners.add(args[1]);
    }

    add.apply(this, args);
  };
  patched.removeEventListener = function (
    this: EventTarget,
    ...args: Parameters<EventTarget["removeEventListener"]>
  ) {
    if (args[0] === type) {
      listeners.delete(args[1]);
    }

    remove.apply(this, args);
  };

  onTestFinished(() => {
    for (const [name, original, own] of [
      ["addEventListener", add, ownAdd],
      ["removeEventListener", remove, ownRemove],
    ] as const) {
      if (own) {
        patched[name] = original;
      } else {
        Reflect.deleteProperty(patched, name);
      }
    }
  });

  return () => listeners.size;
}

// V8 keeps the target of a `WeakRef` alive until the task that created or
// read the reference ends, and a loop of awaits on settled promises runs in
// one task. A reading taken inside it carries every such target.
async function nextTask(): Promise<void> {
  await new Promise<void>((resolve) => {
    setTimeout(resolve, 0);
  });
}

/**
 * Takes a heap reading in a new task, so a router a counter or a `WeakRef`
 * refers to is not kept alive for it.
 */
export async function takeSettledHeapSnapshot(): Promise<number> {
  await nextTask();

  return takeHeapSnapshot();
}

/**
 * Counts the targets of `refs` that a full collection in a new task leaves
 * alive.
 */
export async function countAlive(
  refs: readonly WeakRef<object>[],
): Promise<number> {
  await nextTask();
  forceGC();

  return refs.filter((ref) => ref.deref() !== undefined).length;
}
