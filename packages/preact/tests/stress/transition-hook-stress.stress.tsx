import { createRouter } from "@real-router/core";
import { getLifecycleApi } from "@real-router/core/api";
import { act, cleanup, render } from "@testing-library/preact";
import { afterEach, describe, expect, it } from "vitest";

import { RouterProvider, useRouterTransition } from "@real-router/preact";

import { createStressRouter } from "./helpers";

import type { FunctionComponent } from "preact";

function asyncGuard() {
  return new Promise<boolean>((resolve) => {
    asyncGuardResolve = resolve;
  });
}

function asyncGuardFactory() {
  return asyncGuard;
}

function neverResolveGuard() {
  return new Promise<boolean>(() => {});
}

function neverResolveGuardFactory() {
  return neverResolveGuard;
}

let asyncGuardResolve!: (v: boolean) => void;

const makeTransitionConsumer = (
  onTransition: (t: { isTransitioning: boolean }) => void,
): FunctionComponent => {
  return () => {
    const transition = useRouterTransition();

    onTransition(transition);

    return null;
  };
};

describe("useRouterTransition stress (Preact)", () => {
  afterEach(() => {
    cleanup();
  });

  it("7.1: 50 navigations with async guard — isTransitioning true→false each time", async () => {
    const router = createRouter(
      [
        { name: "home", path: "/" },
        { name: "target", path: "/target" },
        { name: "alt", path: "/alt" },
      ],
      { defaultRoute: "home" },
    );

    await router.start("/");

    const lifecycle = getLifecycleApi(router);

    lifecycle.addActivateGuard("target", asyncGuardFactory);

    let snapshot = { isTransitioning: false };

    const Consumer = makeTransitionConsumer((t) => {
      snapshot = t;
    });

    render(
      <RouterProvider router={router}>
        <Consumer />
      </RouterProvider>,
    );

    for (let i = 0; i < 50; i++) {
      let navPromise!: Promise<unknown>;

      // TRANSITION_START fires synchronously within navigate(); await the
      // navigation's actual settlement rather than counting microtask flushes.
      await act(async () => {
        navPromise = router.navigate("target");
      });

      expect(snapshot.isTransitioning).toBe(true);

      await act(async () => {
        asyncGuardResolve(true);
        await navPromise;
      });

      expect(snapshot.isTransitioning).toBe(false);

      if (i < 49) {
        await act(async () => {
          await router.navigate(i % 2 === 0 ? "alt" : "home");
        });
      }
    }

    expect(snapshot.isTransitioning).toBe(false);

    router.stop();
  });

  it("7.2: 50 concurrent navigations — last wins, isTransitioning finally false", async () => {
    const router = createStressRouter(50);

    await router.start("/route0");

    let snapshot = { isTransitioning: false };

    const Consumer = makeTransitionConsumer((t) => {
      snapshot = t;
    });

    render(
      <RouterProvider router={router}>
        <Consumer />
      </RouterProvider>,
    );

    await act(async () => {
      const navs: Promise<unknown>[] = [];

      for (let i = 1; i <= 50; i++) {
        navs.push(router.navigate(`route${i % 50}`).catch(() => {}));
      }

      // Await every concurrent navigation's actual settlement rather than
      // counting microtask flushes.
      await Promise.all(navs);
    });

    expect(snapshot.isTransitioning).toBe(false);
    // The last call, `route${50 % 50}`, wins.
    expect(router.getState()?.name).toBe("route0");

    router.stop();
  });

  it("7.3: 20 useRouterTransition consumers + 50 navigations — all consistent", async () => {
    const router = createStressRouter(50);

    await router.start("/route0");

    const snapshots: { isTransitioning: boolean }[] = Array.from(
      { length: 20 },
      () => ({ isTransitioning: false }),
    );

    const Consumers: FunctionComponent = () => (
      <>
        {Array.from({ length: 20 }, (_, i) => {
          const Sub: FunctionComponent = () => {
            const transition = useRouterTransition();

            snapshots[i] = transition;

            return null;
          };

          return <Sub key={i} />;
        })}
      </>
    );

    render(
      <RouterProvider router={router}>
        <Consumers />
      </RouterProvider>,
    );

    for (let nav = 0; nav < 50; nav++) {
      await act(async () => {
        await router.navigate(`route${(nav % 49) + 1}`);
      });
    }

    const transitioning = snapshots.map((s) => s.isTransitioning);

    expect(new Set(transitioning).size).toBe(1);
    expect(transitioning[0]).toBe(false);

    router.stop();
  });

  it("7.5: concurrent navigations with guards of varying duration — correct final state", async () => {
    const durations = [10, 20, 30, 40, 50];
    const routeNames = durations.map((_, i) => `guarded${i}`);

    const router = createRouter(
      [
        { name: "start", path: "/start" },
        ...routeNames.map((name) => ({ name, path: `/${name}` })),
      ],
      { defaultRoute: "start" },
    );

    await router.start("/start");

    const lifecycle = getLifecycleApi(router);

    const makeTimedGuardFactory = (duration: number) => {
      const guard = () =>
        new Promise<boolean>((resolve) => {
          setTimeout(() => {
            resolve(true);
          }, duration);
        });

      return () => guard;
    };

    for (const [i, duration] of durations.entries()) {
      lifecycle.addActivateGuard(
        routeNames[i],
        makeTimedGuardFactory(duration),
      );
    }

    let snapshot = { isTransitioning: false };

    const Consumer = makeTransitionConsumer((t) => {
      snapshot = t;
    });

    render(
      <RouterProvider router={router}>
        <Consumer />
      </RouterProvider>,
    );

    await act(async () => {
      const promises = routeNames.map((name) =>
        router.navigate(name).catch(() => {}),
      );

      await Promise.all(promises);
    });

    expect(snapshot.isTransitioning).toBe(false);

    // Each call cancels the one before it, so the last one wins.
    expect(router.getState()?.name).toBe(routeNames.at(-1));

    router.stop();
  });

  it("7.4: navigate + cancel pattern × 50 — isTransitioning never stuck", async () => {
    const router = createRouter(
      [
        { name: "home", path: "/" },
        { name: "guarded", path: "/guarded" },
        { name: "other2", path: "/other2" },
      ],
      { defaultRoute: "home" },
    );

    await router.start("/");

    const lifecycle = getLifecycleApi(router);

    lifecycle.addActivateGuard("guarded", neverResolveGuardFactory);

    let snapshot = { isTransitioning: false };

    const Consumer = makeTransitionConsumer((t) => {
      snapshot = t;
    });

    render(
      <RouterProvider router={router}>
        <Consumer />
      </RouterProvider>,
    );

    for (let i = 0; i < 50; i++) {
      const controller = new AbortController();

      await act(async () => {
        void router
          .navigate("guarded", {}, undefined, { signal: controller.signal })
          .catch(() => {});
      });

      expect(snapshot.isTransitioning).toBe(true);

      if (i % 2 === 0) {
        // Cancelled with no navigation after it: only the cancel itself can
        // end the transition.
        await act(async () => {
          controller.abort();
        });
      } else {
        // Superseded by the next navigation, which alternates its target so
        // it never repeats the current route.
        await act(async () => {
          await router.navigate(i % 4 === 1 ? "other2" : "home");
        });
      }

      expect(snapshot.isTransitioning).toBe(false);
    }

    expect(snapshot.isTransitioning).toBe(false);

    router.stop();
  });
});
