import { createRouter } from "@real-router/core";
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";

import { lifecyclePluginFactory } from "../../src";

import type { LifecycleHook } from "../../src";
import type { Route, Router } from "@real-router/core";

interface Deps {
  id: number;
}

const noop = (): void => undefined;

/**
 * One router's life: the plugin registered, a start and a navigation from home
 * to about, then `dispose()` or a plain drop. The router is made in this call,
 * so no frame of the test holds it once the call returns.
 */
async function liveOnce(
  dispose: boolean,
  calls: string[],
): Promise<WeakRef<object>> {
  const router = createRouter(
    [
      {
        name: "home",
        path: "/",
        onLeave: () => () => {
          calls.push("leave:home");
        },
      },
      {
        name: "about",
        path: "/about",
        onEnter: () => () => {
          calls.push("enter:about");
        },
      },
    ],
    { defaultRoute: "home" },
  );

  router.usePlugin(lifecyclePluginFactory());
  await router.start("/");
  await router.navigate("about");

  if (dispose) {
    router.dispose();
  }

  return new WeakRef(router);
}

/** How many targets of `refs` a full collection in a new task leaves alive. */
async function countAlive(refs: readonly WeakRef<object>[]): Promise<number> {
  const { gc } = globalThis as { gc?: () => void };

  if (gc === undefined) {
    throw new TypeError("countAlive needs --expose-gc");
  }

  // A WeakRef keeps its target until the task that created or read it ends.
  await new Promise<void>((resolve) => {
    setTimeout(resolve, 0);
  });
  gc();

  return refs.filter((ref) => ref.deref() !== undefined).length;
}

describe("Lifecycle Plugin Churn", () => {
  beforeAll(() => {
    vi.spyOn(console, "warn").mockImplementation(noop);
    vi.spyOn(console, "error").mockImplementation(noop);
  });

  afterAll(() => {
    vi.restoreAllMocks();
  });

  it("100 usePlugin/unsubscribe cycles: hooks fire only while plugin active", async () => {
    const enterCalls: number[] = [];
    const onEnter: LifecycleHook = () => {
      enterCalls.push(1);
    };

    const router = createRouter(
      [
        { name: "home", path: "/" },
        { name: "about", path: "/about", onEnter: () => onEnter },
      ],
      { defaultRoute: "home" },
    );

    await router.start("/");

    for (let i = 0; i < 100; i++) {
      const unsub = router.usePlugin(lifecyclePluginFactory());

      await router.navigate("about");
      unsub();
      await router.navigate("home");
    }

    // onEnter should fire exactly 100 times (once per active plugin cycle)
    expect(enterCalls).toHaveLength(100);

    router.stop();
  });

  // Guards the plugin's registry of the routers it is on (#2974): teardown
  // takes a disposed router out of it, and its weakness lets go of a router
  // dropped without teardown.
  it("50 router lives, every other one dropped without dispose(): hooks fire once per life and no router is retained", async () => {
    const calls: string[] = [];
    const refs: WeakRef<object>[] = [];

    for (let i = 0; i < 50; i++) {
      refs.push(await liveOnce(i % 2 === 0, calls));
    }

    // Each life leaves home and enters about once; its start runs neither.
    expect(calls).toStrictEqual(
      Array.from({ length: 50 }, () => ["leave:home", "enter:about"]).flat(),
    );
    await expect(countAlive(refs)).resolves.toBe(0);
  });

  // Guards the slot of onEnter's controller: leaving the route empties it, so
  // the plugin keeps neither the aborted controller nor the listeners a hook
  // hung on its signal, though the route entered next runs no onEnter to
  // refill the slot.
  it("100 trips from a route with onEnter to one without: each trip's signal aborts and is released with its listeners", async () => {
    const resources: WeakRef<object>[] = [];
    let closed = 0;

    const router = createRouter(
      [
        { name: "home", path: "/" },
        {
          name: "feed",
          path: "/feed",
          // The resource is made in the hook, so no frame of the test holds it.
          onEnter: () => (_toState, _fromState, signal) => {
            const resource = { open: true };

            signal.addEventListener("abort", () => {
              resource.open = false;
              closed++;
            });
            resources.push(new WeakRef(resource));
          },
        },
      ],
      { defaultRoute: "home" },
    );

    router.usePlugin(lifecyclePluginFactory());
    await router.start("/");

    for (let i = 0; i < 100; i++) {
      await router.navigate("feed");
      await router.navigate("home");
    }

    // Each trip back home aborted its signal, and the plugin keeps none.
    expect(closed).toBe(100);
    await expect(countAlive(resources)).resolves.toBe(0);

    router.dispose();
  });

  it("a repeat registration on one router is refused: hooks fire once per navigation (#2974)", async () => {
    const enterCallsA: number[] = [];
    const enterCallsB: number[] = [];

    const onEnterA: LifecycleHook = () => {
      enterCallsA.push(1);
    };
    const onEnterB: LifecycleHook = () => {
      enterCallsB.push(1);
    };

    const router = createRouter(
      [
        { name: "home", path: "/" },
        { name: "about", path: "/about", onEnter: () => onEnterA },
      ],
      { defaultRoute: "home" },
    );

    const unsub = router.usePlugin(lifecyclePluginFactory());

    for (let i = 0; i < 50; i++) {
      expect(() => router.usePlugin(lifecyclePluginFactory())).toThrow(
        "[@real-router/lifecycle-plugin] is already registered on this router",
      );
    }

    await router.start("/");

    for (let i = 0; i < 50; i++) {
      await router.navigate("about");
      await router.navigate("home");
    }

    // The refused repeats left one instance: onEnterA fires once per trip.
    expect(enterCallsA).toHaveLength(50);

    unsub();

    // Another router carries an instance of its own.
    const routerB = createRouter(
      [
        { name: "home", path: "/" },
        { name: "about", path: "/about", onEnter: () => onEnterB },
      ],
      { defaultRoute: "home" },
    );

    routerB.usePlugin(lifecyclePluginFactory());
    await routerB.start("/");

    for (let i = 0; i < 25; i++) {
      await routerB.navigate("about");
      await routerB.navigate("home");
    }

    expect(enterCallsB).toHaveLength(25);

    router.stop();
    routerB.stop();
  });

  it("100 start/stop cycles: each onEnter gets a live signal that stop() aborts", async () => {
    const handed: AbortSignal[] = [];
    const liveWhenHanded: boolean[] = [];
    const onEnter: LifecycleHook = (_toState, _fromState, signal) => {
      handed.push(signal);
      liveWhenHanded.push(!signal.aborted);
    };

    const router: Router = createRouter(
      [
        { name: "home", path: "/" },
        { name: "about", path: "/about", onEnter: () => onEnter },
      ],
      { defaultRoute: "home" },
    );

    router.usePlugin(lifecyclePluginFactory());

    for (let i = 0; i < 100; i++) {
      await router.start("/");
      await router.navigate("about");
      router.stop();
    }

    // One onEnter per cycle — start("/") lands on home, which has none — and
    // each is handed a live signal, though the cycle before ended in stop().
    expect(liveWhenHanded).toStrictEqual(
      Array.from({ length: 100 }, () => true),
    );
    // Each cycle's stop() aborted the signal its onEnter got.
    expect(handed.filter((signal) => !signal.aborted)).toHaveLength(0);

    router.dispose();
  });

  it("one factory result on 50 live routers: each router runs the hook compiled for it", async () => {
    const pluginFactory = lifecyclePluginFactory();
    const entered: number[] = [];
    // One definition array for every router, as an app shares its routes: one
    // hook factory reference, which each router's plugin instance compiles with
    // that router's dependencies.
    const routes: Route<Deps>[] = [
      { name: "home", path: "/" },
      {
        name: "about",
        path: "/about",
        onEnter: (_router, getDependency) => () => {
          entered.push(getDependency("id"));
        },
      },
    ];
    const routers = Array.from({ length: 50 }, (_, id) =>
      createRouter<Deps>(routes, { defaultRoute: "home" }, { id }),
    );

    for (const r of routers) {
      r.usePlugin(pluginFactory);
    }

    for (const r of routers) {
      await r.start("/");
      await r.navigate("about");
    }

    expect(entered).toStrictEqual(Array.from({ length: 50 }, (_, id) => id));

    for (const r of routers) {
      r.dispose();
    }
  });
});
