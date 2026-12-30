// Vue useRouteExit tests
//
// Test scope vs React reference (`packages/react/tests/functional/useRouteExit.test.tsx`):
//
//   - **Excluded**: "uses the latest handler reference without resubscribing".
//     Vue composables run **once** during `setup()`; the handler is captured
//     in closure at the call site and there is no re-render-driven swap.
//     Reactivity in Vue happens through refs/computeds consumed inside the
//     handler body.
//   - StrictMode test is React-only — Vue has no equivalent.
//
// All other tests mirror the React suite 1:1.

import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  computed,
  defineAsyncComponent,
  defineComponent,
  h,
  KeepAlive,
  onMounted,
  ref,
  Suspense,
  Transition,
  watch,
  watchEffect,
} from "vue";

import {
  RouterProvider,
  RouteView,
  useRoute,
  useRouteExit,
} from "@real-router/vue";

import { createTestRouterWithADefaultRouter } from "../helpers";

import type { Router } from "@real-router/core";
import type { RouteExitHandler, UseRouteExitOptions } from "@real-router/vue";
import type { Component, VNodeChild } from "vue";

/**
 * Counts the live leave subscriptions: `router.subscribeLeave` adds one, and
 * the first call of the unsubscribe it returned takes it away.
 */
function countLiveLeaveSubscriptions(router: Router): () => number {
  const subscribeLeave = router.subscribeLeave;
  let live = 0;

  vi.spyOn(router, "subscribeLeave").mockImplementation((listener) => {
    const unsubscribe = subscribeLeave(listener);
    let active = true;

    live++;

    return () => {
      if (active) {
        active = false;
        live--;
      }

      unsubscribe();
    };
  });

  return () => live;
}

function mountProbe(
  router: Router,
  handler: RouteExitHandler,
  options?: UseRouteExitOptions,
) {
  const Probe = defineComponent({
    setup() {
      useRouteExit(handler, options);

      return () => h("div", { "data-testid": "probe" });
    },
  });

  return mount(
    defineComponent({
      setup: () => () =>
        h(RouterProvider, { router }, { default: () => h(Probe) }),
    }),
  );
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

    mountProbe(router, handler);

    await router.navigate("about");
    await flushPromises();

    expect(handler).toHaveBeenCalledTimes(1);

    const ctx = handler.mock.calls[0][0];

    expect(ctx.route.name).toBe("test");
    expect(ctx.nextRoute.name).toBe("about");
    expect(ctx.signal).toBeInstanceOf(AbortSignal);
    expect(ctx.signal.aborted).toBe(false);
  });

  it("skips the handler on same-route navigation by default", async () => {
    const handler = vi.fn();

    mountProbe(router, handler);

    await router.navigate("users.view", { id: "1" });
    await flushPromises();
    handler.mockClear();

    await router.navigate("users.view", { id: "1" }, { q: "x" });
    await flushPromises();

    expect(handler).not.toHaveBeenCalled();
  });

  it("invokes the handler on same-route navigation when skipSameRoute=false", async () => {
    const handler = vi.fn();

    mountProbe(router, handler, { skipSameRoute: false });

    await router.navigate("users.view", { id: "1" });
    await flushPromises();
    handler.mockClear();

    await router.navigate("users.view", { id: "1" }, { q: "x" });
    await flushPromises();

    expect(handler).toHaveBeenCalledTimes(1);
  });

  it("blocks navigation until the returned Promise resolves", async () => {
    let resolveExit!: () => void;
    const exitPromise = new Promise<void>((resolve) => {
      resolveExit = resolve;
    });
    const handler = vi.fn(() => exitPromise);

    mountProbe(router, handler);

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
    const live = countLiveLeaveSubscriptions(router);
    const handler = vi.fn();

    const wrapper = mountProbe(router, handler);

    expect(live()).toBe(1);

    wrapper.unmount();

    // The awake gate alone would keep the handler silent; the count sees the
    // subscription itself.
    expect(live()).toBe(0);

    await router.navigate("about");
    await flushPromises();

    expect(handler).not.toHaveBeenCalled();
  });

  it("provides AbortSignal context to the handler", async () => {
    let receivedSignal: AbortSignal | undefined;
    const handler = vi.fn(({ signal }) => {
      receivedSignal = signal;
    });

    mountProbe(router, handler);

    await router.navigate("about");
    await flushPromises();

    expect(receivedSignal).toBeDefined();
    expect(receivedSignal).toBeInstanceOf(AbortSignal);
    expect(receivedSignal?.aborted).toBe(false);
  });

  it("what the handler reads is no dependency of an effect that navigates", async () => {
    const savesRunning = ref(0);
    const handler = vi.fn(async () => {
      savesRunning.value++;
      await new Promise((resolve) => setTimeout(resolve));

      // The bound ends the loop of an effect that depends on the ref.
      if (handler.mock.calls.length < 5) {
        savesRunning.value--;
      }
    });

    mountProbe(router, handler);
    mount(
      defineComponent({
        setup() {
          watchEffect(() => {
            void router.navigate("about");
          });

          return () => null;
        },
      }),
    );
    await vi.waitFor(() => {
      expect(router.getState()?.name).toBe("about");
    });

    expect(handler).toHaveBeenCalledTimes(1);
  });

  it("a handler that has thrown is done with what it has read", async () => {
    const items = ref(["draft"]);
    const count = vi.fn(() => items.value.length);
    const unsaved = computed(count);

    mountProbe(router, () => {
      if (unsaved.value > 0) {
        throw new Error("unsaved");
      }
    });

    await expect(router.navigate("about")).rejects.toThrow("unsaved");

    items.value = [];

    // Vue computes it anew at once for as long as an effect depends on it.
    expect(count).toHaveBeenCalledTimes(1);
  });

  // CLAUDE.md gotcha #1 — Handler captured at init (Vue-specific contract)
  //
  // Vue composables run **once** during `setup()`; the `handler` argument is
  // captured in closure at that moment and is **not** swapped on subsequent
  // parent re-renders. This contrasts with React/Preact, where `useRouteExit`
  // maintains a `handlerRef` that's refreshed every render.
  //
  // Practical: passing a `ref<Handler>` and reassigning `.value` does NOT
  // make `useRouteExit` pick up the new function. Consumers who need
  // varying behaviour must read the latest reactive state INSIDE the handler
  // body (the handler closes over the reactive sources, which DO update).
  //
  // Regression test: mount a probe with a fixed handler-arg pattern, then
  // try to replace the captured handler from outside. The original handler
  // must still receive the leave event; the replacement must never fire.
  it("CLAUDE.md gotcha #1: handler is captured at setup() — late reassignment has no effect", async () => {
    const originalHandler = vi.fn();
    const replacementHandler = vi.fn();

    // Surface the captured handler via a parent-controlled ref so we can try
    // to swap it after mount. The composable should ignore the swap entirely.
    const Probe = defineComponent({
      props: {
        handlerRef: {
          type: Object as () => { current: RouteExitHandler },
          required: true,
        },
      },
      setup(probeProps) {
        // Note: we pass `probeProps.handlerRef.current` once during setup —
        // the closure captures the function reference at this moment.
        // Vue's reactivity does NOT re-run setup() on prop changes.
        useRouteExit(probeProps.handlerRef.current);

        return () => h("div", { "data-testid": "probe" });
      },
    });

    const handlerRef = { current: originalHandler as RouteExitHandler };

    mount(
      defineComponent({
        setup: () => () =>
          h(
            RouterProvider,
            { router },
            { default: () => h(Probe, { handlerRef }) },
          ),
      }),
    );

    // Reassign AFTER mount. In React/Preact this would take effect on the
    // next render; in Vue the closure has already captured `originalHandler`,
    // so the swap is a no-op for the subscription.
    handlerRef.current = replacementHandler;

    await router.navigate("about");
    await flushPromises();

    // Original handler fired (subscription bound to the captured reference).
    expect(originalHandler).toHaveBeenCalledTimes(1);
    // Replacement never wired up — Vue's setup-time capture is final.
    expect(replacementHandler).not.toHaveBeenCalled();
  });

  it("skips the handler when signal is already aborted (reentrant abort)", () => {
    // Stub the router with a controllable subscribeLeave so we can inject
    // a pre-aborted signal — exercises the early-return branch that's
    // hard to reproduce via real navigation timing.
    const handler = vi.fn();
    const leaveListeners: ((payload: {
      route: { name: string };
      nextRoute: { name: string };
      signal: AbortSignal;
    }) => void)[] = [];

    const fakeRouter = Object.create(router) as Router;

    Object.assign(fakeRouter, {
      subscribeLeave(
        listener: (payload: {
          route: { name: string };
          nextRoute: { name: string };
          signal: AbortSignal;
        }) => void,
      ) {
        leaveListeners.push(listener);

        return () => {
          const index = leaveListeners.indexOf(listener);

          if (index !== -1) {
            leaveListeners.splice(index, 1);
          }
        };
      },
    });

    mountProbe(fakeRouter, handler);

    expect(leaveListeners).toHaveLength(1);

    const leave = (signal: AbortSignal) => {
      for (const listener of leaveListeners) {
        listener({
          route: { name: "test" },
          nextRoute: { name: "about" },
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

// #3138 — the leave window is the component's mounted, awake life: a component
// that was never shown, or sleeps under <KeepAlive>, is not left.
describe("useRouteExit — a component that is not mounted and awake is never left (#3138)", () => {
  let router: Router;
  let log: string[];

  beforeEach(async () => {
    router = createTestRouterWithADefaultRouter();
    log = [];
    await router.start("/");
  });

  afterEach(() => {
    router.stop();
  });

  function exiting(name: string, alsoInSetup?: () => void): Component {
    return defineComponent({
      name,
      setup() {
        useRouteExit(({ route, nextRoute }) => {
          log.push(`${name}(${route.name}->${nextRoute.name})`);
        });
        alsoInSetup?.();

        return () => h("div", name);
      },
    });
  }

  /** An async component whose chunk loads when the test says so. */
  function lazyChunk() {
    let resolveChunk: ((component: Component) => void) | undefined;
    const component = defineAsyncComponent(
      () =>
        new Promise<Component>((resolve) => {
          resolveChunk = resolve;
        }),
    );

    return {
      component,
      load: (loaded: Component) => resolveChunk?.(loaded),
    };
  }

  function mountIn(content: () => VNodeChild) {
    return mount(
      defineComponent({
        setup: () => () => h(RouterProvider, { router }, { default: content }),
      }),
    );
  }

  const withFallback = (segment: string, content: Component) =>
    h(
      RouteView.Match,
      { segment, fallback: () => h("p", "loading") },
      { default: () => h(content) },
    );

  const entriesOf = (name: string) =>
    log.filter((entry) => entry.startsWith(`${name}(`));

  it("a page left while its <Suspense> holds the mount back runs no exit handler", async () => {
    const chunk = lazyChunk();
    let created = 0;
    const users = exiting("users", () => {
      created += 1;
    });
    const Page = defineComponent({
      setup: () => () => [h(users), h(chunk.component)],
    });

    mountIn(() =>
      h(
        RouteView,
        { nodeName: "" },
        { default: () => [withFallback("users", Page)] },
      ),
    );

    await router.navigate("users.list"); // the chunk is pending
    await flushPromises();

    expect(created).toBe(1);

    await router.navigate("about");
    await flushPromises();

    expect(log).toStrictEqual([]);

    chunk.load(defineComponent({ setup: () => () => h("i", "chunk") }));
    await flushPromises();
    await router.navigate("users.list");
    await flushPromises();
    await router.navigate("about");
    await flushPromises();

    expect(log).toStrictEqual(["users(users.list->about)"]);
  });

  it("a component that mounts inside a sleeping kept-alive page runs no exit handler until it is awake", async () => {
    const chunk = lazyChunk();
    const about = exiting("about");

    // Every Match has a fallback, so one <Suspense> holds the <KeepAlive>;
    // resolved on `about` first, it does not hold the lazy page's mount back.
    mountIn(() =>
      h(
        RouteView,
        { nodeName: "", keepAlive: true },
        {
          default: () => [
            withFallback("about", about),
            withFallback("users", chunk.component),
          ],
        },
      ),
    );

    await router.navigate("about");
    await flushPromises();
    await router.navigate("users.list"); // the chunk is pending
    await flushPromises();
    await router.navigate("about");
    await flushPromises();
    chunk.load(exiting("users")); // it mounts while its page sleeps
    await flushPromises();
    await router.navigate("home");
    await flushPromises();

    expect(entriesOf("users")).toStrictEqual([]);

    await router.navigate("users.list");
    await flushPromises();
    await router.navigate("about");
    await flushPromises();

    expect(entriesOf("users")).toStrictEqual(["users(users.list->about)"]);
  });

  it("a lazy kept-alive page whose chunk loaded while its page slept runs no exit handler for a redirect in the flush that first shows it", async () => {
    const chunk = lazyChunk();
    const about = exiting("about");
    let armed = false;
    const Guard = defineComponent({
      setup() {
        const { route } = useRoute();

        watch(route, (current) => {
          if (armed && current.name === "users.list") {
            void router.navigate("home");
          }
        });

        return () => null;
      },
    });

    // Every Match has a fallback, so one <Suspense> holds the <KeepAlive>;
    // resolved on `about` first, it does not hold the lazy page's mount back.
    mountIn(() => [
      h(
        RouteView,
        { nodeName: "", keepAlive: true },
        {
          default: () => [
            withFallback("about", about),
            withFallback("users", chunk.component),
          ],
        },
      ),
      h(Guard),
    ]);

    await router.navigate("about");
    await flushPromises();
    await router.navigate("users.list"); // the chunk is pending
    await flushPromises();
    await router.navigate("about");
    await flushPromises();
    chunk.load(exiting("users")); // it mounts while its page sleeps
    await flushPromises();
    armed = true;
    await router.navigate("users.list"); // shows it; the guard sends the user on
    await flushPromises();

    expect(router.getState()?.name).toBe("home");
    expect(entriesOf("users")).toStrictEqual([]);

    armed = false;
    await router.navigate("users.list");
    await flushPromises();
    await router.navigate("about");
    await flushPromises();

    expect(entriesOf("users")).toStrictEqual(["users(users.list->about)"]);
  });

  it.each([
    { from: "a child's onMounted", keepAlive: false, own: "none", left: false },
    { from: "a child's onMounted", keepAlive: true, own: "none", left: false },
    {
      from: "an earlier sibling's onMounted",
      keepAlive: false,
      own: "sibling",
      left: false,
    },
    {
      from: "its own earlier onMounted",
      keepAlive: false,
      own: "before",
      left: false,
    },
    {
      from: "a post-flush watcher",
      keepAlive: false,
      own: "post",
      left: false,
    },
    {
      from: "its own later onMounted",
      keepAlive: false,
      own: "after",
      left: true,
    },
  ])(
    "a page left from $from in the flush that mounts it (kept alive: $keepAlive) runs its exit handler only once its own onMounted has run",
    async ({ keepAlive, own, left }) => {
      const leave = () => {
        void router.navigate("about");
      };
      const Redirect = defineComponent({
        setup() {
          onMounted(leave);

          return () => h("i");
        },
      });
      const Page = defineComponent({
        setup() {
          if (own === "before") {
            onMounted(leave);
          }

          useRouteExit(({ route, nextRoute }) => {
            log.push(`page(${route.name}->${nextRoute.name})`);
          });

          if (own === "after") {
            onMounted(leave);
          }

          return () => h("div", own === "none" ? [h(Redirect)] : []);
        },
      });
      const layout = exiting("layout");
      const Host = defineComponent({
        setup() {
          const { route } = useRoute();

          if (own === "post") {
            watch(
              route,
              (current) => {
                if (current.name === "users") {
                  leave();
                }
              },
              { flush: "post" },
            );
          }

          return () => {
            const page = own === "sibling" ? [h(Redirect), h(Page)] : [h(Page)];
            const shown = route.value.name === "users" ? page : [];

            return [h(layout), keepAlive ? h(KeepAlive, null, shown) : shown];
          };
        },
      });

      mountIn(() => h(Host));
      await router.navigate("users");
      await flushPromises();

      expect(router.getState()?.name).toBe("about");
      // The layout is mounted through both navigations: the leave cycle ran.
      expect(entriesOf("layout")).toStrictEqual([
        "layout(test->users)",
        "layout(users->about)",
      ]);
      expect(entriesOf("page")).toStrictEqual(
        left ? ["page(users->about)"] : [],
      );
    },
  );

  it.each([
    { from: "a post-flush watcher", flush: "post" as const, before: true },
    {
      from: "a pre-flush watcher after the view",
      flush: "pre" as const,
      before: false,
    },
  ])(
    "a kept-alive page left by a navigation runs no exit handler for a redirect from $from in that flush",
    async ({ flush, before }) => {
      const home = exiting("home");
      const about = exiting("about");
      const users = exiting("users");
      const Guard = defineComponent({
        setup() {
          const { route } = useRoute();

          watch(
            route,
            (current) => {
              if (current.name === "about") {
                void router.navigate("users.list");
              }
            },
            { flush },
          );

          return () => null;
        },
      });
      const view = () =>
        h(
          RouteView,
          { nodeName: "", keepAlive: true },
          {
            default: () => [
              h(
                RouteView.Match,
                { segment: "home" },
                { default: () => h(home) },
              ),
              h(
                RouteView.Match,
                { segment: "about" },
                { default: () => h(about) },
              ),
              h(
                RouteView.Match,
                { segment: "users" },
                { default: () => h(users) },
              ),
            ],
          },
        );

      mountIn(() => (before ? [h(Guard), view()] : [view(), h(Guard)]));

      await router.navigate("home");
      await flushPromises();
      await router.navigate("about");
      await flushPromises();

      expect(router.getState()?.name).toBe("users.list");
      expect(entriesOf("home")).toStrictEqual(["home(home->about)"]);
    },
  );

  it.each([
    { root: "a comment", suspense: false },
    { root: "a <Suspense>", suspense: true },
  ])(
    "a page that a hand-written <KeepAlive> stops showing, its root $root, runs no exit handler for a redirect from a post-flush watcher in that flush",
    async ({ suspense }) => {
      const home = exiting("home");
      const about = exiting("about");
      const blank = defineComponent({ render: () => null });
      const pages: Record<string, Component> = { home, about };
      const View = defineComponent({
        setup() {
          const { route } = useRoute();

          return () => {
            const current = pages[route.value.name] as Component | undefined;

            if (suspense) {
              return h(KeepAlive, null, [
                h(Suspense, null, { default: () => h(current ?? blank) }),
              ]);
            }

            return h(KeepAlive, null, current ? [h(current)] : []);
          };
        },
      });
      const Guard = defineComponent({
        setup() {
          const { route } = useRoute();

          watch(
            route,
            (current) => {
              if (current.name === "users.list") {
                void router.navigate("about");
              }
            },
            { flush: "post" },
          );

          return () => null;
        },
      });

      mountIn(() => [h(Guard), h(View)]);

      await router.navigate("home");
      await flushPromises();
      await router.navigate("users.list");
      await flushPromises();

      expect(router.getState()?.name).toBe("about");
      expect(entriesOf("home")).toStrictEqual(["home(home->users.list)"]);
    },
  );

  it("a page that a hand-written <KeepAlive><Suspense> keeps on screen while the next page loads runs no exit handler for a redirect from a post-flush watcher", async () => {
    const chunk = lazyChunk();
    const home = exiting("home");
    const about = exiting("about");
    const blank = defineComponent({ render: () => null });
    const pages: Record<string, Component> = {
      home,
      about,
      "users.list": chunk.component,
    };
    const View = defineComponent({
      setup() {
        const { route } = useRoute();

        return () =>
          h(KeepAlive, null, [
            h(Suspense, null, {
              default: () =>
                h((pages[route.value.name] as Component | undefined) ?? blank),
            }),
          ]);
      },
    });
    const Guard = defineComponent({
      setup() {
        const { route } = useRoute();

        watch(
          route,
          (current) => {
            if (current.name === "users.list") {
              void router.navigate("about");
            }
          },
          { flush: "post" },
        );

        return () => null;
      },
    });

    mountIn(() => [h(Guard), h(View)]);

    await router.navigate("home");
    await flushPromises();
    await router.navigate("users.list"); // its chunk is pending
    await flushPromises();

    expect(router.getState()?.name).toBe("about");
    expect(entriesOf("home")).toStrictEqual(["home(home->users.list)"]);
  });

  it.each([
    { where: "outside any <KeepAlive>", keepAlive: false },
    { where: "inside a hand-written <KeepAlive>", keepAlive: true },
  ])(
    "a component that a <Suspense> $where shows as its fallback runs its exit handler when the user leaves while it shows",
    async ({ keepAlive }) => {
      const chunk = lazyChunk();
      const spinner = exiting("spinner");
      const blank = defineComponent({ render: () => null });
      const View = defineComponent({
        setup() {
          const { route } = useRoute();
          const suspense = () =>
            h(
              Suspense,
              { timeout: 0 },
              {
                default: () =>
                  h(
                    route.value.name === "users.list" ? chunk.component : blank,
                  ),
                fallback: () => h(spinner),
              },
            );

          return () =>
            keepAlive ? h(KeepAlive, null, [suspense()]) : suspense();
        },
      });

      mountIn(() => h(View));
      await router.navigate("users.list"); // its chunk is pending
      await flushPromises();
      await router.navigate("home");
      await flushPromises();

      expect(entriesOf("spinner")).toStrictEqual(["spinner(users.list->home)"]);
    },
  );

  it('a kept-alive page that a <Transition mode="out-in"> is still leaving while its <Suspense> waits to show the fallback runs no exit handler for a redirect from a post-flush watcher', async () => {
    const leaves: (() => void)[] = [];
    const chunk = lazyChunk();
    const pages: Record<string, Component> = {
      home: exiting("home"),
      about: exiting("about"),
      "users.list": chunk.component,
    };
    // Every branch renders an element: a leave runs only on an element.
    const start = exiting("start");
    const View = defineComponent({
      setup() {
        const { route } = useRoute();

        return () =>
          h(
            Transition,
            {
              mode: "out-in",
              css: false,
              onLeave: (_element: Element, done: () => void) => {
                leaves.push(done);
              },
            },
            {
              default: () =>
                h(KeepAlive, null, [
                  h(
                    Suspense,
                    { timeout: 0 },
                    {
                      default: () =>
                        h(
                          (pages[route.value.name] as Component | undefined) ??
                            start,
                        ),
                      fallback: () => h("p", "loading"),
                    },
                  ),
                ]),
            },
          );
      },
    });
    const Guard = defineComponent({
      setup() {
        const { route } = useRoute();

        watch(
          route,
          (current) => {
            if (current.name === "users.list") {
              void router.navigate("about");
            }
          },
          { flush: "post" },
        );

        return () => null;
      },
    });

    mount(
      defineComponent({
        setup: () => () =>
          h(RouterProvider, { router }, { default: () => [h(Guard), h(View)] }),
      }),
      { global: { stubs: { transition: false } } },
    );

    await router.navigate("home");
    await flushPromises();
    for (const done of leaves.splice(0)) {
      done();
    }

    await flushPromises();
    await router.navigate("users.list"); // home leaves before the fallback mounts
    await flushPromises();

    expect(router.getState()?.name).toBe("about");
    expect(entriesOf("home")).toStrictEqual(["home(home->users.list)"]);
  });
});
