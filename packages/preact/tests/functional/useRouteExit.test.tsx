import { createRouter } from "@real-router/core";
import { act, render, waitFor } from "@testing-library/preact";
import { useLayoutEffect, useRef } from "preact/hooks";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { RouterProvider, RouteView, useRouteExit } from "@real-router/preact";

import { createTestRouterWithADefaultRouter } from "../helpers";

import type { Router } from "@real-router/core";
import type {
  RouteExitHandler,
  UseRouteExitOptions,
} from "@real-router/preact";
import type { ComponentChildren, JSX } from "preact";

function Probe({
  handler,
  options,
}: Readonly<{
  handler: RouteExitHandler;
  options?: UseRouteExitOptions;
}>): JSX.Element {
  useRouteExit(handler, options);

  return <div data-testid="probe" />;
}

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

    render(
      <RouterProvider router={router}>
        <Probe handler={handler} />
      </RouterProvider>,
    );

    await act(async () => {
      await router.navigate("about");
    });

    expect(handler).toHaveBeenCalledTimes(1);

    const ctx = handler.mock.calls[0][0];

    expect(ctx.route.name).toBe("test");
    expect(ctx.nextRoute.name).toBe("about");
    expect(ctx.signal).toBeInstanceOf(AbortSignal);
  });

  it("skips the handler on same-route navigation by default", async () => {
    const handler = vi.fn();

    render(
      <RouterProvider router={router}>
        <Probe handler={handler} />
      </RouterProvider>,
    );

    await act(async () => {
      await router.navigate("users.view", { id: "1" });
    });
    handler.mockClear();

    await act(async () => {
      await router.navigate("users.view", { id: "1" }, { q: "x" });
    });

    expect(handler).not.toHaveBeenCalled();
  });

  it("invokes the handler on same-route navigation when skipSameRoute=false", async () => {
    const handler = vi.fn();

    render(
      <RouterProvider router={router}>
        <Probe handler={handler} options={{ skipSameRoute: false }} />
      </RouterProvider>,
    );

    await act(async () => {
      await router.navigate("users.view", { id: "1" });
    });
    handler.mockClear();

    await act(async () => {
      await router.navigate("users.view", { id: "1" }, { q: "x" });
    });

    expect(handler).toHaveBeenCalledTimes(1);
  });

  it("blocks navigation until the returned Promise resolves", async () => {
    let resolveExit!: () => void;
    const exitPromise = new Promise<void>((resolve) => {
      resolveExit = resolve;
    });
    const handler = vi.fn(() => exitPromise);

    render(
      <RouterProvider router={router}>
        <Probe handler={handler} />
      </RouterProvider>,
    );

    let navigated = false;
    const navigation = act(async () => {
      await router.navigate("about");
      navigated = true;
    });

    // Two microtask flushes: first settles the subscribeLeave notification
    // Promise (which fires the handler), second lets Preact's deferred effect
    // queue drain so that the handler call-count is stable before asserting.
    await Promise.resolve();
    await Promise.resolve();

    expect(handler).toHaveBeenCalledTimes(1);
    expect(navigated).toBe(false);

    resolveExit();
    await navigation;

    expect(navigated).toBe(true);
  });

  it("uses the latest handler reference without resubscribing", async () => {
    const handlerA = vi.fn();
    const handlerB = vi.fn();

    const { rerender } = render(
      <RouterProvider router={router}>
        <Probe handler={handlerA} />
      </RouterProvider>,
    );

    rerender(
      <RouterProvider router={router}>
        <Probe handler={handlerB} />
      </RouterProvider>,
    );

    await act(async () => {
      await router.navigate("about");
    });

    expect(handlerA).not.toHaveBeenCalled();
    expect(handlerB).toHaveBeenCalledTimes(1);
  });

  it("follows a new skipSameRoute", async () => {
    const handler = vi.fn();
    const app = (skipSameRoute: boolean): JSX.Element => (
      <RouterProvider router={router}>
        <Probe handler={handler} options={{ skipSameRoute }} />
      </RouterProvider>
    );

    await router.navigate("users.view", { id: "1" });

    const { rerender } = render(app(true));

    await act(async () => {
      await router.navigate("users.view", { id: "2" });
    });

    expect(handler).not.toHaveBeenCalled();

    rerender(app(false));

    await act(async () => {
      await router.navigate("users.view", { id: "3" });
    });

    expect(handler).toHaveBeenCalledTimes(1);
  });

  // The commit that runs the effect of the page renders its hooks as well.
  it("hears a page on screen that goes on from a layout effect above the call", async () => {
    const handler = vi.fn();

    function Login({ done }: Readonly<{ done: boolean }>): JSX.Element {
      useLayoutEffect(() => {
        if (done) {
          void router.navigate("about");
        }
      }, [done]);
      useRouteExit(handler);

      return <p>login</p>;
    }

    const app = (done: boolean): JSX.Element => (
      <RouterProvider router={router}>
        <Login done={done} />
      </RouterProvider>
    );
    const { rerender } = render(app(false));

    rerender(app(true));

    expect(router.getState()?.name).toBe("about");
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it("unsubscribes on unmount", async () => {
    const handler = vi.fn();

    const { unmount } = render(
      <RouterProvider router={router}>
        <Probe handler={handler} />
      </RouterProvider>,
    );

    unmount();

    await act(async () => {
      await router.navigate("about");
    });

    expect(handler).not.toHaveBeenCalled();
  });

  // The component that has gone is silent by itself: a listener left behind says nothing.
  it("leaves the router no listener as the component goes", async () => {
    const subscribeLeave = router.subscribeLeave.bind(router);
    let listeners = 0;

    vi.spyOn(router, "subscribeLeave").mockImplementation((listener) => {
      const off = subscribeLeave(listener);

      listeners++;

      return () => {
        listeners--;
        off();
      };
    });

    const { unmount } = render(
      <RouterProvider router={router}>
        <Probe handler={() => {}} />
      </RouterProvider>,
    );

    await waitFor(() => {
      expect(listeners).toBe(1);
    });

    unmount();

    await waitFor(() => {
      expect(listeners).toBe(0);
    });
  });

  it("provides AbortSignal context to the handler", async () => {
    let receivedSignal: AbortSignal | undefined;
    const handler = vi.fn(({ signal }) => {
      receivedSignal = signal;
    });

    render(
      <RouterProvider router={router}>
        <Probe handler={handler} />
      </RouterProvider>,
    );

    await act(async () => {
      await router.navigate("about");
    });

    expect(receivedSignal).toBeInstanceOf(AbortSignal);
    expect(receivedSignal!.aborted).toBe(false);
  });

  it("skips the handler when signal is already aborted (reentrant abort)", async () => {
    // Stub the router with a controllable subscribeLeave so we can inject
    // a pre-aborted signal — exercises the early-return branch that's
    // hard to reproduce via real navigation timing.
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

    render(
      <RouterProvider router={router}>
        <Probe handler={handler} />
      </RouterProvider>,
    );

    const controller = new AbortController();

    controller.abort();

    for (const listener of leaveListeners) {
      void listener({
        // @ts-expect-error -- simplified stub: LeaveState requires full State<Params>; only signal.aborted matters here
        route: { name: "test" },
        // @ts-expect-error -- simplified stub: LeaveState requires full State<Params>
        nextRoute: { name: "about" },
        signal: controller.signal,
      });
    }

    expect(handler).not.toHaveBeenCalled();
  });
});

// A page falls silent as it unmounts, not after the next paint, and is heard once
// it has been painted: a navigation that starts in between reaches neither page.
// The navigations run outside `act`, which would run what is left for the paint.
describe("useRouteExit — two navigations within one frame (#2659)", () => {
  function Layout({
    children,
  }: Readonly<{ children?: ComponentChildren }>): JSX.Element {
    return <main>{children}</main>;
  }

  async function navigateTwiceInOneFrame(): Promise<{
    heard: string[];
    second: string;
  }> {
    const heard: string[] = [];
    const router = createRouter([
      { name: "a", path: "/a" },
      { name: "b", path: "/b" },
      { name: "c", path: "/c" },
    ]);

    await router.start("/a");

    function Page({ id }: Readonly<{ id: string }>): JSX.Element {
      const ref = useRef<HTMLParagraphElement>(null);

      useRouteExit(({ route, nextRoute }) => {
        heard.push(`${id}: ${route.name} to ${nextRoute.name}`);
        ref.current!.classList.add("leaving");
      });

      return <p ref={ref}>{id}</p>;
    }

    render(
      <RouterProvider router={router}>
        <Layout>
          <RouteView nodeName="">
            <RouteView.Match segment="a">
              <Page id="A" />
            </RouteView.Match>
            <RouteView.Match segment="b">
              <Page id="B" />
            </RouteView.Match>
          </RouteView>
        </Layout>
      </RouterProvider>,
    );

    await router.navigate("b");

    const second = await router.navigate("c").then(
      (state) => `landed on ${state.name}`,
      (error: unknown) => `rejected: ${String(error)}`,
    );

    return { heard, second };
  }

  it("the second navigation lands", async () => {
    const { second } = await navigateTwiceInOneFrame();

    expect(second).toBe("landed on c");
  });

  it("the page already gone does not hear it", async () => {
    const { heard } = await navigateTwiceInOneFrame();

    expect(heard).not.toContain("A: b to c");
  });

  it("the page in between, which was not painted, has no exit", async () => {
    const { heard } = await navigateTwiceInOneFrame();

    expect(heard).not.toContain("B: b to c");
  });
});
