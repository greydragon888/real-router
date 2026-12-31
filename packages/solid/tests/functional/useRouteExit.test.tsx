// Solid useRouteExit tests
//
// Test scope vs React reference (`packages/react/tests/functional/useRouteExit.test.tsx`):
//
//   - **Excluded**: "uses the latest handler reference without resubscribing".
//     Solid components run **once** at mount; the handler is captured in
//     closure at the call site and there is no re-render-driven swap.
//     Reactivity in Solid happens through signals consumed inside the
//     handler body — not by replacing the handler reference.
//   - StrictMode test is React-only — Solid has no equivalent.
//
// All other tests mirror the React suite 1:1.

import { render, renderHook } from "@solidjs/testing-library";
import {
  Loading,
  createMemo,
  createSignal,
  lazy,
  onSettled,
  flush,
} from "solid-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { RouteView, RouterProvider, useRouteExit } from "@real-router/solid";

import { createTestRouterWithADefaultRouter } from "../helpers";

import type { Router, State } from "@real-router/core";
import type {
  RouteExitContext,
  RouteExitHandler,
  UseRouteExitOptions,
} from "@real-router/solid";
import type { JSX } from "@solidjs/web";

const wrapper = (router: Router) => (props: { children: JSX.Element }) => (
  <RouterProvider router={router}>{props.children}</RouterProvider>
);

describe("useRouteExit", () => {
  let router: Router;

  beforeEach(async () => {
    router = createTestRouterWithADefaultRouter();
    await router.start("/");
  });

  afterEach(() => {
    router.stop();
  });

  it("invokes the handler on cross-route navigation", async () => {
    const handler = vi.fn();

    renderHook(
      () => {
        useRouteExit(handler);
      },
      { wrapper: wrapper(router) },
    );

    await router.navigate("about");

    expect(handler).toHaveBeenCalledTimes(1);

    const ctx: RouteExitContext = handler.mock.calls[0][0];

    expect(ctx.route.name).toBe("test");
    expect(ctx.nextRoute.name).toBe("about");
    expect(ctx.signal).toBeInstanceOf(AbortSignal);
  });

  // Solid shows the two in one go, so the page of the first was never there.
  it("of two navigations in one task the page on screen hears the first, and what is around it both", async () => {
    const heard: string[] = [];

    const Page = (props: { name: string }): JSX.Element => {
      useRouteExit(({ nextRoute }) => {
        heard.push(`${props.name} before ${nextRoute.name}`);
      });

      return <>{props.name}</>;
    };

    render(() => (
      <RouterProvider router={router}>
        <Page name="header" />
        <RouteView nodeName="">
          <RouteView.Match segment="test">
            <Page name="test" />
          </RouteView.Match>
          <RouteView.Match segment="about">
            <Page name="about" />
          </RouteView.Match>
          <RouteView.Match segment="home">
            <Page name="home" />
          </RouteView.Match>
        </RouteView>
      </RouterProvider>
    ));

    await Promise.all([router.navigate("about"), router.navigate("home")]);

    expect(heard).toStrictEqual([
      "header before about",
      "test before about",
      "header before home",
    ]);
  });

  it("skips the handler on same-route navigation by default", async () => {
    const handler = vi.fn();

    renderHook(
      () => {
        useRouteExit(handler);
      },
      { wrapper: wrapper(router) },
    );

    await router.navigate("users.view", { id: "1" });
    handler.mockClear();

    await router.navigate("users.view", { id: "1" }, { q: "x" });

    expect(handler).not.toHaveBeenCalled();
  });

  it("invokes the handler on same-route navigation when skipSameRoute=false", async () => {
    const handler = vi.fn();
    const options: UseRouteExitOptions = { skipSameRoute: false };

    renderHook(
      () => {
        useRouteExit(handler, options);
      },
      {
        wrapper: wrapper(router),
      },
    );

    await router.navigate("users.view", { id: "1" });
    handler.mockClear();

    await router.navigate("users.view", { id: "1" }, { q: "x" });

    expect(handler).toHaveBeenCalledTimes(1);
  });

  it("blocks navigation until the returned Promise resolves", async () => {
    let resolveExit!: () => void;
    const exitPromise = new Promise<void>((resolve) => {
      resolveExit = resolve;
    });
    const handler: RouteExitHandler = vi.fn(() => exitPromise);

    renderHook(
      () => {
        useRouteExit(handler);
      },
      { wrapper: wrapper(router) },
    );

    let navigated = false;
    const navigation = router.navigate("about").then(() => {
      navigated = true;
    });

    await Promise.resolve();
    await Promise.resolve();

    expect(handler).toHaveBeenCalledTimes(1);
    expect(navigated).toBe(false);

    resolveExit();
    await navigation;

    expect(navigated).toBe(true);
  });

  it("unsubscribes on unmount", async () => {
    const handler = vi.fn();

    const { cleanup } = renderHook(
      () => {
        useRouteExit(handler);
      },
      {
        wrapper: wrapper(router),
      },
    );

    cleanup();

    await router.navigate("about");

    expect(handler).not.toHaveBeenCalled();
  });

  it("provides AbortSignal context to the handler", async () => {
    let receivedSignal: AbortSignal | undefined;
    const handler = vi.fn(({ signal }) => {
      receivedSignal = signal;
    });

    renderHook(
      () => {
        useRouteExit(handler);
      },
      { wrapper: wrapper(router) },
    );

    await router.navigate("about");

    expect(receivedSignal).toBeInstanceOf(AbortSignal);
    expect(receivedSignal?.aborted).toBe(false);
  });

  it("handler is captured at init — replacing the handler reference has no effect (gotcha #1)", async () => {
    // Solid components run **once** at mount; `useRouteExit(handler)` reads
    // its argument synchronously during init and stores it in a closure on
    // the subscribeLeave listener. Swapping the prop/signal that produced
    // the handler later must NOT reach the live subscription.
    //
    // Mirrors the React "uses the latest handler reference without resubscribing"
    // test inverted — React DOES swap via handlerRef; Solid does NOT.
    const initialHandler = vi.fn();
    const swappedHandler = vi.fn();
    const [handler, setHandler] = createSignal<typeof initialHandler>(
      () => initialHandler,
    );

    render(() => (
      <RouterProvider router={router}>
        <ProbeExit handler={handler()} />
      </RouterProvider>
    ));

    // Swap the signal BEFORE navigating — useRouteExit already captured
    // `initialHandler` at component init, so this update is invisible to
    // the subscribed listener.
    setHandler(() => swappedHandler);
    flush();

    await router.navigate("about");

    expect(initialHandler).toHaveBeenCalledTimes(1);
    expect(swappedHandler).not.toHaveBeenCalled();
  });

  it("skips the handler when signal is already aborted (reentrant abort)", () => {
    // Stub subscribeLeave via spy so we can inject a pre-aborted signal.
    // This exercises the early-return branch that's hard to reproduce via
    // real navigation timing without races.
    const handler = vi.fn();
    const leaveListeners: Parameters<Router["subscribeLeave"]>[0][] = [];

    vi.spyOn(router, "subscribeLeave").mockImplementation((listener) => {
      leaveListeners.push(listener);

      return () => {
        const index = leaveListeners.indexOf(listener);

        if (index !== -1) {
          leaveListeners.splice(index, 1);
        }
      };
    });

    // skipSameRoute off, so the same-route leave below reaches the abort check.
    render(() => (
      <RouterProvider router={router}>
        <ProbeExit handler={handler} options={{ skipSameRoute: false }} />
      </RouterProvider>
    ));

    expect(leaveListeners).toHaveLength(1);

    const leave = (signal: AbortSignal) => {
      for (const listener of leaveListeners) {
        void listener({
          route: router.getState()!,
          nextRoute: router.getState()!,
          signal,
        });
      }
    };
    const controller = new AbortController();

    controller.abort();
    leave(controller.signal);

    expect(handler).not.toHaveBeenCalled();

    // Control: the same leave with a live signal reaches the handler.
    leave(new AbortController().signal);

    expect(handler).toHaveBeenCalledTimes(1);
  });
});

function ProbeExit(
  props: Readonly<{
    handler: RouteExitHandler;
    options?: UseRouteExitOptions;
  }>,
): JSX.Element {
  useRouteExit(props.handler, props.options);

  return <div data-testid="probe" />;
}

describe("useRouteExit — explicit guard pins (Mini-sprint F.5 — audit-6 Stage-2 #23)", () => {
  let router: Router;

  beforeEach(async () => {
    router = createTestRouterWithADefaultRouter();
    await router.start("/users/1");
  });

  afterEach(() => {
    router.stop();
  });

  // Pin the EXACT documented use-case for `skipSameRoute=true` —
  // sort/filter/pagination navigations on the same route DO change
  // params but should NOT trigger the exit handler (component stays
  // mounted, no "leave animation" desired).
  it("skipSameRoute=true (default) skips on PARAMS-only navigation (sort/filter usecase)", async () => {
    const handler = vi.fn();

    renderHook(
      () => {
        useRouteExit(handler);
      },
      { wrapper: wrapper(router) },
    );

    // Same route name, different params → counts as same-route for
    // the exit handler.
    await router.navigate("users.view", { id: "1" }, { sort: "asc" });

    expect(handler).not.toHaveBeenCalled();

    // Now ACTUAL cross-route → handler fires.
    await router.navigate("about");

    expect(handler).toHaveBeenCalledTimes(1);
  });

  // The order of guards inside useRouteExit:
  //   if (skipSameRoute && route.name === nextRoute.name) return;
  //   if (signal.aborted) return;
  //   return handler(...);
  // Both guards must independently short-circuit. Pin the
  // signal.aborted guard with an explicit injected listener (the
  // existing test at line 205 uses leaveListeners array — same pattern).
  it("signal.aborted guard short-circuits even when skipSameRoute would NOT apply (cross-route)", () => {
    const handler = vi.fn();
    const leaveListeners: ((payload: {
      route: State;
      nextRoute: State;
      signal: AbortSignal;
    }) => void | Promise<void>)[] = [];

    vi.spyOn(router, "subscribeLeave").mockImplementation((listener) => {
      leaveListeners.push(listener);

      return () => {
        leaveListeners.splice(leaveListeners.indexOf(listener), 1);
      };
    });

    render(() => (
      <RouterProvider router={router}>
        <ProbeExit handler={handler} />
      </RouterProvider>
    ));

    expect(leaveListeners).toHaveLength(1);

    const controller = new AbortController();

    controller.abort();

    // Cross-route nav (users.view → about) — skipSameRoute would NOT
    // suppress. But signal.aborted is true → handler still skipped.
    // Locks the order: signal-aborted check runs regardless of name.
    const aboutState = { ...router.getState()!, name: "about" } as State;

    for (const listener of leaveListeners) {
      void listener({
        route: router.getState()!,
        nextRoute: aboutState,
        signal: controller.signal,
      });
    }

    expect(handler).not.toHaveBeenCalled();
  });
});

describe("useRouteExit — a page its <Loading> has not shown is never left (#3138)", () => {
  let router: Router;
  let log: string[];
  let created: number;

  beforeEach(async () => {
    router = createTestRouterWithADefaultRouter();
    log = [];
    created = 0;
    await router.start("/");
  });

  afterEach(() => {
    router.stop();
  });

  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

  function Users(): JSX.Element {
    created += 1;
    useRouteExit(({ route, nextRoute }) => {
      log.push(`users(${route.name}->${nextRoute.name})`);
    });

    return <div>users</div>;
  }

  function Page(props: Readonly<{ children?: JSX.Element }>): JSX.Element {
    useRouteExit(({ route, nextRoute }) => {
      log.push(`page(${route.name}->${nextRoute.name})`);
    });

    return <div>{props.children}</div>;
  }

  /** A sibling that suspends until `release()`, and renders at once after it. */
  function holdBack(kind: "a lazy chunk" | "a resource") {
    let release = (): void => {};
    const pending = new Promise<void>((resolve) => {
      release = resolve;
    });

    if (kind === "a lazy chunk") {
      const Chunk = lazy(async () => {
        await pending;

        return { default: () => <i>chunk</i> };
      });

      return { Sibling: Chunk, release };
    }

    let released = false;

    void pending.then(() => {
      released = true;
    });

    function Data(): JSX.Element {
      const data = createMemo(async () => {
        if (!released) {
          await pending;
        }

        return "data";
      });

      return <i>{data()}</i>;
    }

    return { Sibling: Data, release };
  }

  it.each(["a lazy chunk", "a resource"] as const)(
    "a page left while %s holds its <Loading> back runs no exit handler",
    async (kind) => {
      const { Sibling, release } = holdBack(kind);

      render(() => (
        <RouterProvider router={router}>
          <RouteView nodeName="">
            <RouteView.Match segment="users" fallback={<p>loading</p>}>
              <Users />
              <Sibling />
            </RouteView.Match>
            <RouteView.Match segment="about">
              <div>about</div>
            </RouteView.Match>
          </RouteView>
        </RouterProvider>
      ));

      await router.navigate("users.list");
      await settle();

      expect(created).toBe(1);

      await router.navigate("about");
      await settle();

      expect(log).toStrictEqual([]);

      release();
      await settle();
      await router.navigate("users.list");
      await settle();
      await router.navigate("about");
      await settle();

      expect(log).toStrictEqual(["users(users.list->about)"]);
    },
  );

  it("a page under a resolved <Loading> is not left while an outer one shows its fallback", async () => {
    const { Sibling } = holdBack("a lazy chunk");

    const { container } = render(() => (
      <RouterProvider router={router}>
        <RouteView nodeName="">
          <RouteView.Match segment="users" fallback={<p>loading</p>}>
            <Loading fallback={<p>inner</p>}>
              <Users />
            </Loading>
            <Sibling />
          </RouteView.Match>
          <RouteView.Match segment="about">
            <div>about</div>
          </RouteView.Match>
        </RouteView>
      </RouterProvider>
    ));

    await router.navigate("users.list"); // the outer <Loading> shows its fallback
    await settle();

    expect(container.textContent).toBe("loading");

    await router.navigate("about");
    await settle();

    expect(log).toStrictEqual([]);
  });

  it.each([
    { from: "an ancestor's onSettled", inBody: false },
    { from: "a descendant's body", inBody: true },
  ])(
    "a page left from $from at the first render runs no exit handler, and is left once its own onSettled has run",
    async ({ inBody }) => {
      function Redirect(): JSX.Element {
        if (inBody) {
          void router.navigate("about");
        }

        return null;
      }

      function Layout(props: Readonly<{ children: JSX.Element }>): JSX.Element {
        onSettled(() => {
          if (!inBody) {
            void router.navigate("about");
          }
        });

        return <main>{props.children}</main>;
      }

      render(() => (
        <RouterProvider router={router}>
          <Layout>
            <Page>
              <Redirect />
            </Page>
          </Layout>
        </RouterProvider>
      ));
      await settle();

      expect(router.getState()?.name).toBe("about");
      expect(log).toStrictEqual([]);

      await router.navigate("home");
      await settle();

      expect(log).toStrictEqual(["page(about->home)"]);
    },
  );
});
