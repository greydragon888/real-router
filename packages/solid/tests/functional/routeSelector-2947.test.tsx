import { createRouter } from "@real-router/core";
import { getRoutesApi } from "@real-router/core/api";
import { cleanup, render, screen } from "@solidjs/testing-library";
import {
  createEffect,
  createRenderEffect,
  createRoot,
  createSignal,
  Show,
  useContext,
  Errored,
  flush,
} from "solid-js";
import { describe, expect, it, vi } from "vitest";

import {
  Link,
  RouterContext,
  RouterProvider,
  useRoute,
} from "@real-router/solid";

import { countLiveSubscriptions } from "../helpers";

import type { Route, Router } from "@real-router/core";
import type { RouterContextValue } from "@real-router/solid";

// #2947: `RouterContext`'s `routeSelector(name)` answers what the shared
// active-name selector answers for a non-empty name, and `false` for `""`; a
// tracked read re-runs its computation when that answer flips.

const routes: Route[] = [
  { name: "home", path: "/", forwardTo: "dashboard" },
  { name: "dashboard", path: "/dashboard" },
  {
    name: "users",
    path: "/users",
    children: [{ name: "list", path: "/list" }],
  },
  { name: "settings", path: "/settings" },
];

function isLit(testId: string): boolean {
  return screen.getByTestId(testId).classList.contains("active");
}

function captureContext(router: Router): RouterContextValue {
  const holder: { context?: RouterContextValue | null } = {};

  function Capture() {
    holder.context = useContext(RouterContext);

    return null;
  }

  render(() => (
    <RouterProvider router={router}>
      <Capture />
    </RouterProvider>
  ));

  const { context } = holder;

  if (!context) {
    throw new Error("RouterContext was not provided");
  }

  return context;
}

describe("RouterContext routeSelector (#2947)", () => {
  it('answers "" with false, as core does, before and after start, without asking core', async () => {
    const router = createRouter(routes);
    const asked = vi.spyOn(router, "isActiveRoute");
    const tracked: boolean[] = [];
    const holder: { context?: RouterContextValue | null } = {};

    function Probe() {
      const context = useContext(RouterContext);

      holder.context = context;

      createRenderEffect(
        () => {
          tracked.push(context?.routeSelector("") ?? true);
        },
        () => {},
      );

      return null;
    }

    render(() => (
      <RouterProvider router={router}>
        <Probe />
      </RouterProvider>
    ));

    const untrackedBeforeStart = holder.context?.routeSelector("");

    await router.start("/settings");
    await router.navigate("dashboard");

    expect({
      tracked,
      untrackedBeforeStart,
      untrackedAfterStart: holder.context?.routeSelector(""),
      askedForEmpty: asked.mock.calls.filter(([name]) => name === "").length,
    }).toStrictEqual({
      tracked: [false],
      untrackedBeforeStart: false,
      untrackedAfterStart: false,
      askedForEmpty: 0,
    });

    router.stop();
  });

  it("asks core nothing before start(), so a dynamic forwardTo does not run there", async () => {
    const forwardTo = vi.fn(() => "dashboard");
    const router = createRouter([
      { name: "landing", path: "/landing", forwardTo },
      { name: "dashboard", path: "/dashboard" },
    ]);
    const asked = vi.spyOn(router, "isActiveRoute");
    const tracked: boolean[] = [];
    const holder: { context?: RouterContextValue | null } = {};

    function Probe() {
      const context = useContext(RouterContext);

      holder.context = context;

      createRenderEffect(
        () => {
          tracked.push(context?.routeSelector("landing") ?? true);
        },
        () => {},
      );

      return null;
    }

    render(() => (
      <RouterProvider router={router}>
        <Probe />
      </RouterProvider>
    ));

    const beforeStart = {
      tracked: [...tracked],
      untracked: holder.context?.routeSelector("landing"),
      asked: asked.mock.calls.length,
      forwarded: forwardTo.mock.calls.length,
    };

    // Control: started on the page the route forwards to, the selector asks
    // core for the held name on the start emission, which runs the callback
    // and lights the link; the read answers from that.
    await router.start("/dashboard");

    expect({
      beforeStart,
      afterStart: holder.context?.routeSelector("landing"),
      askedAfterStart: asked.mock.calls.length > 0,
      forwardedAfterStart: forwardTo.mock.calls.length > 0,
    }).toStrictEqual({
      beforeStart: {
        tracked: [false],
        untracked: false,
        asked: 0,
        forwarded: 0,
      },
      afterStart: true,
      askedAfterStart: true,
      forwardedAfterStart: true,
    });

    router.stop();
  });

  it("answers an untracked read from core and holds nothing for it", async () => {
    const router = createRouter(routes);

    await router.start("/dashboard");

    const context = captureContext(router);
    // An owner without a tracking scope reads untracked too.
    const inRoot = createRoot((dispose) => ({
      dispose,
      home: context.routeSelector("home"),
    }));
    const answers = {
      home: context.routeSelector("home"),
      settings: context.routeSelector("settings"),
      homeInRoot: inRoot.home,
    };
    // Control: a tracked read holds its name, and a navigation asks core for it.
    const held = createRoot((dispose) => {
      createRenderEffect(
        () => context.routeSelector("users"),
        () => {},
      );

      return dispose;
    });
    const asked = vi.spyOn(router, "isActiveRoute");

    await router.navigate("settings");

    expect({
      answers,
      askedOnNavigation: [
        ...new Set(asked.mock.calls.map(([name]) => name)),
      ].toSorted((a, b) => a.localeCompare(b)),
    }).toStrictEqual({
      answers: { home: true, settings: false, homeInRoot: true },
      askedOnNavigation: ["users"],
    });

    held();
    inRoot.dispose();
    router.stop();
  });

  it("never hands a computation that reads useRoute() a name the router has left", async () => {
    const router = createRouter(routes);
    const runs: { route: string; active: boolean; core: boolean }[] = [];

    function Pair() {
      const context = useContext(RouterContext);
      const route = useRoute();

      createRenderEffect(
        () => {
          runs.push({
            route: route().route.name,
            active: context?.routeSelector("users") ?? false,
            core: router.isActiveRoute("users"),
          });
        },
        () => {},
      );

      return null;
    }

    await router.start("/users/list");

    render(() => (
      <RouterProvider router={router}>
        <Pair />
      </RouterProvider>
    ));

    await router.navigate("settings");
    await router.navigate("users.list");
    await router.navigate("dashboard");

    expect(runs.filter(({ active, core }) => active !== core)).toStrictEqual(
      [],
    );
    // Control: the walk lit the name and darkened it again.
    expect(new Set(runs.map(({ active }) => active))).toStrictEqual(
      new Set([true, false]),
    );

    router.stop();
  });

  it("keeps a name until one microtask after its last reader left; the provider's cleanup releases it at once", async () => {
    const router = createRouter(routes);

    await router.start("/settings");

    const live = countLiveSubscriptions(router);
    const [shown, setShown] = createSignal(true);

    const { unmount } = render(() => (
      <RouterProvider router={router}>
        <Show when={shown()}>
          <Link routeName="users">Users</Link>
        </Show>
      </RouterProvider>
    ));

    const asked = vi.spyOn(router, "isActiveRoute");
    // A navigation no guard holds emits before `navigate()` returns, so it
    // lands in the same tick as the line before it. Each one asks core for
    // every name the selector still holds.
    const askedForUsersOn = (name: string): number => {
      asked.mockClear();
      void router.navigate(name);

      return asked.mock.calls.filter(([routeName]) => routeName === "users")
        .length;
    };

    setShown(false);
    flush();

    const sameTick = askedForUsersOn("dashboard");

    await Promise.resolve();

    const afterMicrotask = askedForUsersOn("settings");

    setShown(true);
    flush();

    const remounted = askedForUsersOn("dashboard");

    unmount();

    expect({
      sameTick,
      afterMicrotask,
      remounted,
      afterUnmount: askedForUsersOn("settings"),
      liveAfterUnmount: live(),
    }).toStrictEqual({
      sameTick: 1,
      afterMicrotask: 0,
      remounted: 1,
      afterUnmount: 0,
      liveAfterUnmount: 0,
    });

    router.stop();
  });

  it("a late release of a name's old reader leaves the reader that replaced it to the provider's cleanup", async () => {
    const router = createRouter(routes);

    await router.start("/settings");

    const live = countLiveSubscriptions(router);
    const { routeSelector } = captureContext(router);
    const readUsers = (): (() => void) =>
      createRoot((dispose) => {
        createRenderEffect(
          () => routeSelector("users"),
          () => {},
        );

        return dispose;
      });

    // A reader comes and goes, so a release is queued. A reader outside the
    // provider arrives in a microtask queued after it, and another reader
    // comes and goes, so a second release of the old reader is queued last.
    readUsers()();

    let disposeOutside = (): void => {};

    queueMicrotask(() => {
      disposeOutside = readUsers();
    });
    readUsers()();
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 0);
    });

    cleanup();

    const liveAfterUnmount = live();

    disposeOutside();

    expect(liveAfterUnmount).toBe(0);

    router.stop();
  });

  it("lights a link mounted while the router was stopped once start() lands on its page", async () => {
    const router = createRouter(routes);

    await router.start("/dashboard");

    const [shown, setShown] = createSignal(false);

    render(() => (
      <RouterProvider router={router}>
        <Link routeName="dashboard" data-testid="mounted-before-stop">
          Dashboard
        </Link>
        <Show when={shown()}>
          <Link routeName="dashboard" data-testid="mounted-while-stopped">
            Dashboard
          </Link>
        </Show>
      </RouterProvider>
    ));

    router.stop();
    setShown(true);
    flush();
    await router.start("/dashboard");

    expect({
      beforeStop: isLit("mounted-before-stop"),
      whileStopped: isLit("mounted-while-stopped"),
    }).toStrictEqual({ beforeStop: true, whileStopped: true });

    router.stop();
  });

  it("lights a link for a navigation that a component starts as it renders", async () => {
    const router = createRouter(routes);

    await router.start("/dashboard");

    const [shown, setShown] = createSignal(false);

    function Redirect(): null {
      void router.navigate("settings");

      return null;
    }

    render(() => (
      <RouterProvider router={router}>
        <Link routeName="settings" data-testid="settings">
          Settings
        </Link>
        <Show when={shown()}>
          <Redirect />
        </Show>
      </RouterProvider>
    ));

    setShown(true);
    flush();
    await Promise.resolve();
    flush();

    expect(router.getState()?.name).toBe("settings");
    expect(isLit("settings")).toBe(true);

    router.stop();
  });

  it("answers what core answers on the navigation after a route-tree change, for a link mounted in between", async () => {
    const router = createRouter(routes);

    await router.start("/settings");

    const [shown, setShown] = createSignal(false);

    render(() => (
      <RouterProvider router={router}>
        <Link routeName="home" data-testid="mounted-before-update">
          Home
        </Link>
        <Show when={shown()}>
          <Link routeName="home" data-testid="mounted-after-update">
            Home
          </Link>
        </Show>
      </RouterProvider>
    ));

    // No emission: links answer as before until the next navigation.
    getRoutesApi(router).update("home", { forwardTo: "settings" });
    setShown(true);
    flush();
    await router.navigate("dashboard");

    const afterNavigation = {
      core: router.isActiveRoute("home"),
      beforeUpdate: isLit("mounted-before-update"),
      afterUpdate: isLit("mounted-after-update"),
    };

    // Control: on the page the new forward lands on, both links are lit.
    await router.navigate("settings");

    expect({
      afterNavigation,
      onForwardTarget: {
        core: router.isActiveRoute("home"),
        beforeUpdate: isLit("mounted-before-update"),
        afterUpdate: isLit("mounted-after-update"),
      },
    }).toStrictEqual({
      afterNavigation: { core: false, beforeUpdate: false, afterUpdate: false },
      onForwardTarget: { core: true, beforeUpdate: true, afterUpdate: true },
    });

    router.stop();
  });

  it("mounts a subtree shown on a routeSelector answer with the route it is shown for, from before start() on", async () => {
    const router = createRouter(routes);
    const mountedOn: string[] = [];

    function UsersPanel() {
      const route = useRoute();

      // Read once, at setup.
      mountedOn.push(route().route.name);

      return <span data-testid="panel">{route().route.name}</span>;
    }

    function Gate() {
      const context = useContext(RouterContext);

      return (
        <Show when={context?.routeSelector("users")}>
          <UsersPanel />
        </Show>
      );
    }

    render(() => (
      <RouterProvider router={router}>
        <Gate />
      </RouterProvider>
    ));

    await router.start("/users/list");
    await router.navigate("settings");
    await router.navigate("users.list");

    expect({
      mountedOn,
      panel: screen.getByTestId("panel").textContent,
    }).toStrictEqual({
      mountedOn: ["users.list", "users.list"],
      panel: "users.list",
    });

    router.stop();
  });

  it("keeps writing link classes before the effects that read useRoute() after a sibling provider of the router unmounts", async () => {
    const router = createRouter(routes);

    await router.start("/settings");

    const [sibling, setSibling] = createSignal(true);
    const [shown, setShown] = createSignal(false);
    const seen: Record<string, boolean | string>[] = [];

    function DashboardLinkReader() {
      const route = useRoute();

      createEffect(
        () => route().route.name,
        (name) => {
          seen.push({ route: name, dashboard: isLit("dashboard") });
        },
      );

      return null;
    }

    render(() => (
      <>
        <Show when={sibling()}>
          <RouterProvider router={router}>
            <span />
          </RouterProvider>
        </Show>
        <RouterProvider router={router}>
          <Show when={shown()}>
            <Link routeName="dashboard" data-testid="dashboard">
              Dashboard
            </Link>
            <DashboardLinkReader />
          </Show>
        </RouterProvider>
      </>
    ));

    // The survivor holds no link for a moment, then shows one.
    setSibling(false);
    flush();
    setShown(true);
    flush();
    await router.navigate("dashboard");

    expect(seen).toStrictEqual([
      { route: "settings", dashboard: false },
      { route: "dashboard", dashboard: true },
    ]);

    router.stop();
  });

  it("delivers new answers in one batch on an emission that leaves the route as it was", async () => {
    const router = createRouter(routes);

    await router.start("/settings");

    let routeRuns = 0;
    const usersLitWhenHomeLit: boolean[] = [];

    function Readers() {
      const route = useRoute();
      const context = useContext(RouterContext);

      createRenderEffect(
        () => {
          route();
          routeRuns++;
        },
        () => {},
      );
      createEffect(
        () => context?.routeSelector("home"),
        (lit) => {
          if (lit) {
            usersLitWhenHomeLit.push(isLit("users"));
          }
        },
      );

      return null;
    }

    render(() => (
      <RouterProvider router={router}>
        <Link routeName="home" data-testid="home">
          Home
        </Link>
        <Link routeName="users" data-testid="users">
          Users
        </Link>
        <Readers />
      </RouterProvider>
    ));

    const forced = { force: true } as Parameters<typeof router.navigate>[3];

    // A forced navigation to the page shown: after the first one the route
    // and the previous route both stay what they were, so `useRoute()` does
    // not change on the second.
    await router.navigate("settings", {}, undefined, forced);

    const beforeUpdate = {
      home: isLit("home"),
      users: isLit("users"),
      routeRuns,
    };
    const routesApi = getRoutesApi(router);

    routesApi.update("home", { forwardTo: "settings" });
    routesApi.update("users", { forwardTo: "settings" });
    await router.navigate("settings", {}, undefined, forced);

    expect({
      beforeUpdate,
      afterUpdate: { home: isLit("home"), users: isLit("users"), routeRuns },
      usersLitWhenHomeLit,
    }).toStrictEqual({
      beforeUpdate: { home: false, users: false, routeRuns: 2 },
      afterUpdate: { home: true, users: true, routeRuns: 2 },
      usersLitWhenHomeLit: [true],
    });

    router.stop();
  });

  it("rethrows to the global handlers a throw from answers delivered on an emission that leaves the route as it was", async () => {
    const logged: string[] = [];
    const router = createRouter(routes, {
      logger: {
        level: "error-only",
        callback: (level, _context, message) => {
          logged.push(`${level}:${message}`);
        },
      },
    });

    await router.start("/settings");

    const rethrown: unknown[] = [];
    const microtask = vi
      .spyOn(globalThis, "queueMicrotask")
      .mockImplementation((callback: VoidFunction) => {
        void Promise.resolve().then(() => {
          try {
            callback();
          } catch (error) {
            rethrown.push(error);
          }
        });
      });

    function Thrower(): null {
      throw new Error("users panel failed");
    }

    function Gate() {
      const context = useContext(RouterContext);

      return (
        <Show when={context?.routeSelector("users")}>
          <Thrower />
        </Show>
      );
    }

    try {
      render(() => (
        <RouterProvider router={router}>
          <Errored
            fallback={(error) => {
              rethrown.push(error());

              return null;
            }}
          >
            <Gate />
          </Errored>
        </RouterProvider>
      ));

      const forced = { force: true } as Parameters<typeof router.navigate>[3];

      // The second forced navigation leaves `useRoute()` as it was.
      await router.navigate("settings", {}, undefined, forced);
      getRoutesApi(router).update("users", { forwardTo: "settings" });
      await router.navigate("settings", {}, undefined, forced);
      await new Promise<void>((resolve) => {
        setTimeout(resolve, 0);
      });
    } finally {
      microtask.mockRestore();
    }

    expect({
      rethrown: rethrown.map((error) => (error as Error).message),
      logged,
    }).toStrictEqual({ rethrown: ["users panel failed"], logged: [] });

    router.stop();
  });

  it("leaves no router subscription behind when the provider fails to mount", () => {
    const router = createRouter(routes);
    const live = countLiveSubscriptions(router);
    const scrollSpy = {
      get selector(): string {
        throw new Error("no options");
      },
    };
    let mounted: unknown;
    let refusal = "";

    const dispose = createRoot((disposeRoot) => {
      try {
        mounted = (
          <RouterProvider router={router} scrollSpy={scrollSpy}>
            <span />
          </RouterProvider>
        );
      } catch (error) {
        refusal = (error as Error).message;
      }

      return disposeRoot;
    });

    const liveBeforeDispose = live();

    dispose();

    expect({
      mounted,
      refusal,
      liveBeforeDispose,
      liveAfterDispose: live(),
    }).toStrictEqual({
      mounted: undefined,
      refusal: "no options",
      liveBeforeDispose: 1,
      liveAfterDispose: 0,
    });
  });

  it("writes every link's class before the effects that read useRoute() run", async () => {
    const router = createRouter(routes);

    await router.start("/settings");

    const seen: Record<string, boolean | string>[] = [];

    function ActiveLinksReader() {
      const route = useRoute();

      createEffect(
        () => route().route.name,
        (name) => {
          seen.push({
            route: name,
            home: isLit("home"),
            dashboard: isLit("dashboard"),
            settings: isLit("settings"),
          });
        },
      );

      return null;
    }

    render(() => (
      <RouterProvider router={router}>
        <Link routeName="home" data-testid="home">
          Home
        </Link>
        <Link routeName="dashboard" data-testid="dashboard">
          Dashboard
        </Link>
        <Link routeName="settings" data-testid="settings">
          Settings
        </Link>
        <ActiveLinksReader />
      </RouterProvider>
    ));

    await router.navigate("dashboard");
    await router.navigate("settings");

    expect(seen).toStrictEqual([
      { route: "settings", home: false, dashboard: false, settings: true },
      { route: "dashboard", home: true, dashboard: true, settings: false },
      { route: "settings", home: false, dashboard: false, settings: true },
    ]);

    router.stop();
  });

  it("updates links to one name under two providers of one router", async () => {
    const router = createRouter(routes);

    await router.start("/settings");

    render(() => (
      <>
        <RouterProvider router={router}>
          <Link routeName="home" data-testid="first">
            Home
          </Link>
        </RouterProvider>
        <RouterProvider router={router}>
          <Link routeName="home" data-testid="second">
            Home
          </Link>
        </RouterProvider>
      </>
    ));

    const lit = (): boolean[] =>
      ["first", "second"].map((testId) =>
        screen.getByTestId(testId).classList.contains("active"),
      );

    const onSettings = lit();

    await router.navigate("dashboard");

    const onDashboard = lit();

    await router.navigate("settings");

    expect({ onSettings, onDashboard, back: lit() }).toStrictEqual({
      onSettings: [false, false],
      onDashboard: [true, true],
      back: [false, false],
    });

    router.stop();
  });
});
