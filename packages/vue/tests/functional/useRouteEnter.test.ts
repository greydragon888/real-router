// Vue useRouteEnter tests
//
// Test scope vs React reference (`packages/react/tests/functional/useRouteEnter.test.tsx`):
//
//   - **Excluded**: "uses the latest handler reference without resubscribing".
//     Vue composables run **once** during `setup()`; the handler is captured
//     in closure at the call site. Reactivity in Vue happens through
//     refs/computeds consumed inside the handler body.
//   - StrictMode test is React-only — Vue has no equivalent.
//
// All other tests mirror the React suite 1:1.

import { getRoutesApi } from "@real-router/core/api";
import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  KeepAlive,
  Suspense,
  Transition,
  createApp,
  defineAsyncComponent,
  defineComponent,
  h,
  onMounted,
  ref,
  watch,
} from "vue";

import {
  createRouterPlugin,
  RouterProvider,
  RouteView,
  useRoute,
  useRouteEnter,
  useRouteExit,
} from "@real-router/vue";

import { createTestRouterWithADefaultRouter } from "../helpers";

import type { Router } from "@real-router/core";
import type {
  RouteEnterContext,
  RouteEnterHandler,
  UseRouteEnterOptions,
} from "@real-router/vue";
import type { Component, VNodeChild } from "vue";

/** What a logging handler accepts, so that a call the gate should have stopped still reaches the log. */
type AnyContext = Partial<RouteEnterContext> | null;

function mountProbe(
  router: Router,
  handler: RouteEnterHandler,
  options?: UseRouteEnterOptions,
) {
  const Probe = defineComponent({
    setup() {
      useRouteEnter(handler, options);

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

describe("useRouteEnter", () => {
  let router: Router;

  beforeEach(async () => {
    router = createTestRouterWithADefaultRouter();
    await router.start("/");
  });

  afterEach(() => {
    router.stop();
  });

  it("does not fire on initial mount when there is no previousRoute", async () => {
    const handler = vi.fn();

    mountProbe(router, handler);
    await flushPromises();

    expect(handler).not.toHaveBeenCalled();
  });

  it("fires once after a navigation when component is already mounted", async () => {
    const handler = vi.fn();

    mountProbe(router, handler);

    await router.navigate("about");
    await flushPromises();

    expect(handler).toHaveBeenCalledTimes(1);

    const ctx = handler.mock.calls[0][0];

    expect(ctx.route.name).toBe("about");
    expect(ctx.previousRoute.name).toBe("test");
  });

  it("fires again on each subsequent navigation", async () => {
    const handler = vi.fn();

    mountProbe(router, handler);

    await router.navigate("about");
    await flushPromises();
    await router.navigate("home");
    await flushPromises();
    await router.navigate("users.list");
    await flushPromises();

    expect(handler).toHaveBeenCalledTimes(3);
    expect(handler.mock.calls[0][0].route.name).toBe("about");
    expect(handler.mock.calls[1][0].route.name).toBe("home");
    expect(handler.mock.calls[2][0].route.name).toBe("users.list");
  });

  it("provides previousRoute and route at mount time", async () => {
    const handler = vi.fn();

    mountProbe(router, handler);

    await router.navigate("users.view", { id: "42" });
    await flushPromises();

    expect(handler).toHaveBeenCalledTimes(1);

    const ctx = handler.mock.calls[0][0];

    expect(ctx.route.name).toBe("users.view");
    expect(ctx.route.params.id).toBe("42");
    expect(ctx.previousRoute.name).toBe("test");
  });

  it("skips the handler on same-route navigation by default", async () => {
    const handler = vi.fn();

    mountProbe(router, handler);

    await router.navigate("users.view", { id: "1" });
    await flushPromises();

    expect(handler).toHaveBeenCalledTimes(1);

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

  it("does not fire on unmount", async () => {
    const handler = vi.fn();

    const wrapper = mountProbe(router, handler);

    wrapper.unmount();

    await router.navigate("about");
    await flushPromises();

    expect(handler).not.toHaveBeenCalled();
  });

  // CLAUDE.md gotcha #1 — Handler captured at init (Vue-specific contract)
  //
  // Symmetric with the `useRouteExit` regression: Vue captures the handler
  // closure-style in `setup()`; the inner `watch(route)` reads `route.value`
  // (reactive) but always invokes the original handler reference. Mutating
  // a parent-supplied wrapper object after mount must not swap which function
  // the watcher invokes.
  it("CLAUDE.md gotcha #1: handler is captured at setup() — late reassignment has no effect", async () => {
    const originalHandler = vi.fn();
    const replacementHandler = vi.fn();

    const Probe = defineComponent({
      props: {
        handlerRef: {
          type: Object as () => { current: RouteEnterHandler },
          required: true,
        },
      },
      setup(probeProps) {
        // Capture the function reference at setup-time. Vue does NOT re-run
        // setup() when the parent's prop value mutates (the prop object
        // identity is itself stable here — only its `.current` property is
        // reassigned).
        useRouteEnter(probeProps.handlerRef.current);

        return () => h("div", { "data-testid": "probe" });
      },
    });

    const handlerRef = { current: originalHandler as RouteEnterHandler };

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

    // Reassign before any navigation — but AFTER setup() has captured the
    // original. The watcher inside useRouteEnter holds the original closure.
    handlerRef.current = replacementHandler;

    await router.navigate("about");
    await flushPromises();

    expect(originalHandler).toHaveBeenCalledTimes(1);
    expect(replacementHandler).not.toHaveBeenCalled();
  });
});

// #3138 — the navigation that mounts a component is that component's entry,
// and the navigation that unmounts or deactivates it is not. A `page()`
// component logs each entry as `page(previous->route)`, with `[no-dom]`
// appended when its element is not yet rendered at the moment the handler runs.
describe("useRouteEnter — the navigation that mounts the component (#3138)", () => {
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

  /**
   * One handler call as `name(previous->route)`. Total on purpose: a call the
   * gate should have stopped is logged, not thrown before the push.
   */
  const entry = (name: string, context: AnyContext): string =>
    `${name}(${context?.previousRoute?.name}->${context?.route?.name})`;

  function page(
    name: string,
    options?: UseRouteEnterOptions,
    alsoInSetup?: () => void,
  ): Component {
    return defineComponent({
      name,
      setup() {
        const element = ref<HTMLElement | null>(null);

        useRouteEnter((context: AnyContext) => {
          log.push(`${entry(name, context)}${element.value ? "" : "[no-dom]"}`);
        }, options);
        alsoInSetup?.();

        return () => h("div", { ref: element, "data-page": name }, name);
      },
    });
  }

  /** The entries one component logged, in order. */
  const entriesOf = (name: string) =>
    log.filter((entry) => entry.startsWith(`${name}(`));

  function mountIn(content: () => VNodeChild) {
    return mount(
      defineComponent({
        setup: () => () => h(RouterProvider, { router }, { default: content }),
      }),
    );
  }

  /** Renders the page registered for the route's name, or nothing. */
  function byRouteName(
    pages: Record<string, Component>,
    keepAlive: boolean,
  ): Component {
    return defineComponent({
      setup() {
        const { route } = useRoute();

        return () => {
          const current = pages[route.value.name] as Component | undefined;
          const children = current ? [h(current)] : [];

          return keepAlive ? h(KeepAlive, null, children) : children;
        };
      },
    });
  }

  const match = (segment: string, content: Component, keepAlive = false) =>
    h(RouteView.Match, keepAlive ? { segment, keepAlive } : { segment }, {
      default: () => h(content),
    });

  /**
   * The `users` section, written as the slot of its Match: KeepAlive's
   * activation patches it, so its page mounts inside the waking patch.
   */
  const usersSection = (list: Component, view: Component) => () =>
    h(
      RouteView,
      { nodeName: "users" },
      { default: () => [match("list", list), match("view", view)] },
    );

  const REMOUNTS = [
    "home(test->home)",
    "about(home->about)",
    "home(about->home)",
  ];
  // Waking a kept-alive page is not a mount (#1221).
  const KEPT_ALIVE = ["home(test->home)", "about(home->about)"];

  it.each([
    {
      container: "<RouteView>",
      content: (home: Component, about: Component) => () =>
        h(
          RouteView,
          { nodeName: "" },
          {
            default: () => [match("home", home), match("about", about)],
          },
        ),
      expected: REMOUNTS,
    },
    {
      container: "<RouteView keepAlive>",
      content: (home: Component, about: Component) => () =>
        h(
          RouteView,
          { nodeName: "", keepAlive: true },
          {
            default: () => [match("home", home), match("about", about)],
          },
        ),
      expected: KEPT_ALIVE,
    },
    {
      container: "<RouteView.Match keepAlive> on home",
      content: (home: Component, about: Component) => () =>
        h(
          RouteView,
          { nodeName: "" },
          {
            default: () => [match("home", home, true), match("about", about)],
          },
        ),
      expected: KEPT_ALIVE,
    },
    {
      container: "a component chosen by route name",
      content: (home: Component, about: Component) => {
        const chooser = byRouteName({ home, about }, false);

        return () => h(chooser);
      },
      expected: REMOUNTS,
    },
    {
      container: "<KeepAlive> around a component chosen by route name",
      content: (home: Component, about: Component) => {
        const chooser = byRouteName({ home, about }, true);

        return () => h(chooser);
      },
      expected: KEPT_ALIVE,
    },
  ])(
    "$container: the navigation that mounts a page fires its handler once the page is rendered; leaving it fires nothing",
    async ({ content, expected }) => {
      mountIn(content(page("home"), page("about")));

      for (const target of ["home", "about", "home"]) {
        await router.navigate(target);
        await flushPromises();
      }

      expect(log).toStrictEqual(expected);
    },
  );

  it("a reactivated kept-alive page fires again on a navigation it stays active through", async () => {
    const users = page("users");
    const about = page("about");

    mountIn(() =>
      h(
        RouteView,
        { nodeName: "", keepAlive: true },
        {
          default: () => [match("users", users), match("about", about)],
        },
      ),
    );

    await router.navigate("users.list");
    await flushPromises();
    await router.navigate("about");
    await flushPromises();
    await router.navigate("users.list"); // reactivation: not a mount (#1221)
    await flushPromises();
    await router.navigate("users.view", { id: "1" });
    await flushPromises();

    expect(log).toStrictEqual([
      "users(test->users.list)",
      "about(users.list->about)",
      "users(users.list->users.view)",
    ]);
  });

  const wake = () => {
    void router.navigate("users.list");
  };

  it.each([
    { skipSameRoute: true, by: "a navigation", wakeUsers: wake },
    { skipSameRoute: false, by: "a navigation", wakeUsers: wake },
    {
      skipSameRoute: false,
      by: "a navigation and its reload in one flush",
      wakeUsers: () => {
        wake();
        void router.navigate("users.list", undefined, undefined, {
          reload: true,
        });
      },
    },
  ])(
    "a kept-alive page woken by $by is not entered by the routes.replace() it stays through (skipSameRoute $skipSameRoute, #2946)",
    async ({ skipSameRoute, wakeUsers }) => {
      const users = page("users", { skipSameRoute });
      const about = page("about", { skipSameRoute });

      mountIn(() =>
        h(
          RouteView,
          { nodeName: "", keepAlive: true },
          {
            default: () => [match("users", users), match("about", about)],
          },
        ),
      );

      await router.navigate("users.list");
      await flushPromises();
      await router.navigate("about");
      await flushPromises();
      wakeUsers();
      await flushPromises();
      getRoutesApi(router).replace([
        {
          name: "users",
          path: "/users",
          children: [
            { name: "list", path: "/list" },
            { name: "view", path: "/:id" },
          ],
        },
      ]);
      await flushPromises();
      await router.navigate("users.view", { id: "1" });
      await flushPromises();

      expect(log).toStrictEqual([
        "users(test->users.list)",
        "about(users.list->about)",
        "users(users.list->users.view)",
      ]);
    },
  );

  it("a component mounted without a navigation fires once for the route the router shows", async () => {
    const shown = ref(false);
    const panel = page("panel");

    mountIn(() => (shown.value ? h(panel) : null));

    await router.navigate("about");
    await flushPromises();
    shown.value = true;
    await flushPromises();

    expect(log).toStrictEqual(["panel(test->about)"]);
  });

  it("a component that a same-route navigation remounts follows skipSameRoute", async () => {
    const mounts: string[] = [];
    const counted = (name: string, options?: UseRouteEnterOptions) =>
      page(name, options, () => {
        onMounted(() => {
          mounts.push(name);
        });
      });
    const byDefault = counted("default");
    const everyTime = counted("every", { skipSameRoute: false });

    // Keyed by the path, so a navigation to another id remounts both pages.
    const Keyed = defineComponent({
      setup() {
        const { route } = useRoute();

        return () => {
          const path = route.value.path;

          return [
            h(byDefault, { key: `default:${path}` }),
            h(everyTime, { key: `every:${path}` }),
          ];
        };
      },
    });

    mountIn(() =>
      h(
        RouteView,
        { nodeName: "" },
        {
          default: () => [match("users", Keyed)],
        },
      ),
    );

    await router.navigate("users.view", { id: "1" });
    await flushPromises();
    await router.navigate("users.view", { id: "2" });
    await flushPromises();

    // Both pages mounted twice: the second navigation remounted them.
    expect(mounts.filter((name) => name === "default")).toHaveLength(2);
    expect(mounts.filter((name) => name === "every")).toHaveLength(2);
    expect(log).toStrictEqual([
      "default(test->users.view)",
      "every(test->users.view)",
      "every(users.view->users.view)",
    ]);
  });

  it("a component mounted by a provider that missed the navigation does not fire: there is no previousRoute (#1218)", async () => {
    const shown = ref(false);
    const control = page("control");

    // This provider sees the navigation; the next one is mounted after it.
    mountIn(() => (shown.value ? h(control) : null));
    await router.navigate("about");

    const about = page("about");
    const late = mountIn(() => h(about));

    shown.value = true;
    await flushPromises();

    expect(late.find('[data-page="about"]').exists()).toBe(true);
    expect(log).toStrictEqual(["control(test->about)"]);
  });

  it("a component that stays mounted runs its handler once the navigation's DOM is rendered", async () => {
    const home = page("home");
    const about = page("about");
    const Layout = defineComponent({
      setup() {
        const element = ref<HTMLElement | null>(null);

        useRouteEnter((context: AnyContext) => {
          const rendered = element.value?.querySelector(
            `[data-page="${context?.route?.name}"]`,
          );

          log.push(
            `${entry("layout", context)}${rendered ? "" : "[stale-dom]"}`,
          );
        });

        return () =>
          h("main", { ref: element }, [
            h(
              RouteView,
              { nodeName: "" },
              {
                default: () => [match("home", home), match("about", about)],
              },
            ),
          ]);
      },
    });

    mountIn(() => h(Layout));

    await router.navigate("home");
    await flushPromises();
    await router.navigate("about");
    await flushPromises();

    expect(entriesOf("layout")).toStrictEqual([
      "layout(test->home)",
      "layout(home->about)",
    ]);
    expect(entriesOf("home")).toStrictEqual(["home(test->home)"]);
    expect(entriesOf("about")).toStrictEqual(["about(home->about)"]);
  });

  it("the handler has run by the time router.navigate() settles", async () => {
    const about = page("about");
    const Layout = defineComponent({
      setup() {
        useRouteEnter((context: AnyContext) => {
          log.push(entry("layout", context));
        });

        return () =>
          h(
            RouteView,
            { nodeName: "" },
            { default: () => [match("about", about)] },
          );
      },
    });

    mountIn(() => h(Layout));
    await flushPromises();

    await router.navigate("about");

    expect(entriesOf("layout")).toStrictEqual(["layout(test->about)"]);
    expect(entriesOf("about")).toStrictEqual(["about(test->about)"]);
  });

  const bounceHome = (): void => {
    void router.navigate("home");
  };

  it.each([
    {
      source: "the onMounted of the page it mounts",
      about: () =>
        page("about", undefined, () => {
          onMounted(bounceHome);
        }),
      guard: () => undefined,
    },
    {
      source: "a post-flush watcher",
      about: () => page("about"),
      guard: () => {
        const { route } = useRoute();

        watch(
          route,
          (current) => {
            if (current.name === "about") {
              bounceHome();
            }
          },
          { flush: "post" },
        );
      },
    },
  ])(
    "a kept-alive page that a redirect from $source brings back in the same flush fires nothing",
    async ({ about, guard }) => {
      const home = page("home");
      const aboutPage = about();
      const Guard = defineComponent({
        setup() {
          guard();

          return () => null;
        },
      });

      mountIn(() => [
        h(Guard),
        h(
          RouteView,
          { nodeName: "", keepAlive: true },
          {
            default: () => [match("home", home), match("about", aboutPage)],
          },
        ),
      ]);

      await router.navigate("home");
      await flushPromises();
      await router.navigate("about");
      await flushPromises();

      expect(router.getState()?.name).toBe("home");
      expect(log).toStrictEqual(["home(test->home)", "about(home->about)"]);
    },
  );

  it.each([
    { view: "<RouteView keepAlive>", keepAlive: true },
    { view: "<RouteView>", keepAlive: false },
  ])(
    "a page under $view that a pre-flush watcher brings back before the render fires for the navigation that brought it back",
    async ({ keepAlive }) => {
      const home = page("home");
      const aboutPage = page("about");
      const Guard = defineComponent({
        setup() {
          const { route } = useRoute();

          watch(route, (current) => {
            if (current.name === "about") {
              bounceHome();
            }
          });

          return () => null;
        },
      });

      mountIn(() => [
        h(Guard),
        h(
          RouteView,
          { nodeName: "", keepAlive },
          {
            default: () => [match("home", home), match("about", aboutPage)],
          },
        ),
      ]);

      await router.navigate("home");
      await flushPromises();
      await router.navigate("about");
      await flushPromises();

      expect(router.getState()?.name).toBe("home");
      expect(log).toStrictEqual(["home(test->home)", "home(about->home)"]);
    },
  );

  it("navigations that land inside one flush reach a component that stays mounted in order", async () => {
    const users = page("users", undefined, () => {
      onMounted(() => {
        void router.navigate("users.list");
      });
    });
    const Layout = defineComponent({
      setup() {
        useRouteEnter((context: AnyContext) => {
          log.push(entry("layout", context));
        });

        return () =>
          h(
            RouteView,
            { nodeName: "" },
            { default: () => [match("users", users)] },
          );
      },
    });

    mountIn(() => h(Layout));

    await router.navigate("users");
    await flushPromises();

    expect(router.getState()?.name).toBe("users.list");
    expect(entriesOf("layout")).toStrictEqual([
      "layout(test->users)",
      "layout(users->users.list)",
    ]);
    expect(entriesOf("users")).toStrictEqual([
      "users(test->users)",
      "users(users->users.list)",
    ]);
  });

  it.each([
    {
      // A route no Match covers drops the kept-alive cache.
      back: "a route that drops the page",
      targets: ["about", "home", "one-more-test", "about"],
      expected: ["inner(test->about)", "inner(one-more-test->about)"],
    },
    {
      // The page's own render, after the waking patch, unmounts the child it
      // mounted for `home` while it slept.
      back: "a page that wakes",
      targets: ["about", "home", "about"],
      expected: ["inner(test->about)", "inner(home->about)"],
    },
  ])(
    "a component that mounts inside a sleeping kept-alive page fires nothing until it mounts awake, back through $back",
    async ({ targets, expected }) => {
      const inner = page("inner");
      // Keyed by the path, so every navigation remounts it — inside the page
      // while the page sleeps.
      const About = defineComponent({
        setup() {
          const { route } = useRoute();

          return () => h(inner, { key: route.value.path });
        },
      });

      mountIn(() =>
        h(
          RouteView,
          { nodeName: "", keepAlive: true },
          {
            default: () => [match("about", About), match("home", page("home"))],
          },
        ),
      );

      for (const target of targets) {
        await router.navigate(target);
        await flushPromises();
      }

      expect(entriesOf("inner")).toStrictEqual(expected);
    },
  );

  it("a lazy kept-alive page whose chunk loads after the user left fires when a navigation first shows it", async () => {
    let load!: (component: Component) => void;
    const LazyUsers = defineAsyncComponent(
      () =>
        new Promise<Component>((resolve) => {
          load = resolve;
        }),
    );
    const about = page("about");
    // Every Match has a fallback, so one <Suspense> holds the <KeepAlive>
    // across both pages; resolved on `about` first, it does not hold the lazy
    // page's mount back.
    const lazyMatch = (segment: string, content: Component) =>
      h(
        RouteView.Match,
        { segment, fallback: () => h("p", "loading") },
        { default: () => h(content) },
      );

    mountIn(() =>
      h(
        RouteView,
        { nodeName: "", keepAlive: true },
        {
          default: () => [
            lazyMatch("users", LazyUsers),
            lazyMatch("about", about),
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
    load(page("users")); // it mounts while its page sleeps
    await flushPromises();
    await router.navigate("users.list"); // it shows the page for the first time
    await flushPromises();
    await router.navigate("users.view", { id: "1" });
    await flushPromises();

    expect(entriesOf("about")).toStrictEqual(["about(test->about)"]);
    expect(entriesOf("users")).toStrictEqual([
      "users(about->users.list)",
      "users(users.list->users.view)",
    ]);
  });

  it("a navigation that lands while a <Suspense> holds the mount back is the one the page fires for at mount", async () => {
    let load!: (component: Component) => void;
    const LazyPart = defineAsyncComponent(
      () =>
        new Promise<Component>((resolve) => {
          load = resolve;
        }),
    );
    let created = 0;
    const users = page("users", undefined, () => {
      created += 1;
    });
    const Page = defineComponent({
      setup: () => () => [h(users), h(LazyPart)],
    });

    mountIn(() =>
      h(
        RouteView,
        { nodeName: "" },
        {
          default: () => [
            h(
              RouteView.Match,
              { segment: "users", fallback: () => h("p", "loading") },
              { default: () => h(Page) },
            ),
          ],
        },
      ),
    );

    await router.navigate("users.list"); // the lazy part is pending
    await flushPromises();

    expect(created).toBe(1);

    await router.navigate("users.view", { id: "1" }); // still held back
    await flushPromises();

    expect(entriesOf("users")).toStrictEqual([]);

    load(defineComponent({ setup: () => () => h("i", "lazy part") }));
    await flushPromises();

    expect(entriesOf("users")).toStrictEqual(["users(users.list->users.view)"]);
  });

  it("a page mounted by a navigation fires for it even when a child rewrites the URL from its own onMounted", async () => {
    const Pager = defineComponent({
      setup() {
        const { route } = useRoute();

        onMounted(() => {
          if (route.value.search.page === undefined) {
            void router.navigate(
              route.value.name,
              route.value.params,
              { page: "1" },
              { replace: true },
            );
          }
        });

        return () => h("nav");
      },
    });
    const List = defineComponent({
      setup() {
        useRouteEnter((context: AnyContext) => {
          log.push(entry("list", context));
        });

        return () => h("div", [h(Pager)]);
      },
    });

    mountIn(() =>
      h(RouteView, { nodeName: "" }, { default: () => [match("users", List)] }),
    );

    await router.navigate("users.list");
    await flushPromises();

    expect(router.getState()?.search).toStrictEqual({ page: "1" });
    expect(log).toStrictEqual(["list(test->users.list)"]);
  });

  it.each([
    { holder: "<RouteView.Match keepAlive>", onRoot: false },
    { holder: "<RouteView keepAlive>", onRoot: true },
  ])(
    "a page that a nested <RouteView> mounts as its $holder section wakes fires for the waking navigation",
    async ({ onRoot }) => {
      const list = page("list");
      const view = page("view");
      const about = page("about");
      const section = usersSection(list, view);

      mountIn(() =>
        h(
          RouteView,
          onRoot ? { nodeName: "", keepAlive: true } : { nodeName: "" },
          {
            default: () => [
              h(
                RouteView.Match,
                onRoot
                  ? { segment: "users" }
                  : { segment: "users", keepAlive: true },
                { default: section },
              ),
              match("about", about),
            ],
          },
        ),
      );

      await router.navigate("users.list");
      await flushPromises();
      await router.navigate("about"); // the section sleeps; its RouteView drops the list page
      await flushPromises();
      await router.navigate("users.view", { id: "1" }); // it wakes and mounts the view page
      await flushPromises();

      expect(log).toStrictEqual([
        "list(test->users.list)",
        "about(users.list->about)",
        "view(about->users.view)",
      ]);
    },
  );

  it.each([
    { written: "as the slot of its Match", inComponent: false, to: "home" },
    {
      written: "as the slot of its Match",
      inComponent: false,
      to: "users.list",
    },
    { written: "inside a component", inComponent: true, to: "home" },
    { written: "inside a component", inComponent: true, to: "users.list" },
  ])(
    "a page that a nested <RouteView> written $written mounts as its kept-alive section wakes fires for the waking navigation even when it leaves for $to from its own onMounted",
    async ({ inComponent, to }) => {
      let redirect = true;
      const list = page("list");
      const view = page("view", undefined, () => {
        onMounted(() => {
          if (redirect) {
            redirect = false;
            void router.navigate(to);
          }
        });
      });
      const about = page("about");
      const home = page("home");
      const section = usersSection(list, view);
      // Not re-rendered by the waking patch: the page mounts in its
      // RouteView's own render, after the callback that wakes the section.
      const Users = defineComponent({ setup: () => section });

      mountIn(() =>
        h(
          RouteView,
          { nodeName: "", keepAlive: true },
          {
            default: () => [
              inComponent
                ? match("users", Users)
                : h(
                    RouteView.Match,
                    { segment: "users" },
                    { default: section },
                  ),
              match("about", about),
              match("home", home),
            ],
          },
        ),
      );

      await router.navigate("users.list");
      await flushPromises();
      await router.navigate("about");
      await flushPromises();
      await router.navigate("users.view", { id: "1" });
      await flushPromises();

      expect(router.getState()?.name).toBe(to);
      expect(log).toStrictEqual([
        "list(test->users.list)",
        "about(users.list->about)",
        "view(about->users.view)",
        to === "home"
          ? "home(users.view->home)"
          : "list(users.view->users.list)",
      ]);
    },
  );

  it("a page that a nested <RouteView> mounts as its kept-alive section wakes fires its entry before the exit that a later component's onMounted causes", async () => {
    const list = page("list");
    const view = page("view", undefined, () => {
      useRouteExit(({ route, nextRoute }) => {
        log.push(`exit:view(${route.name}->${nextRoute.name})`);
      });
    });
    const about = page("about");
    const home = page("home");
    const Redirect = defineComponent({
      setup() {
        onMounted(() => {
          void router.navigate("home");
        });

        return () => null;
      },
    });
    // Rendered after the RouteView: its child mounts after the waking patch.
    const Banner = defineComponent({
      setup() {
        const { route } = useRoute();

        return () => (route.value.name === "users.view" ? h(Redirect) : null);
      },
    });

    mountIn(() => [
      h(
        RouteView,
        { nodeName: "", keepAlive: true },
        {
          default: () => [
            h(
              RouteView.Match,
              { segment: "users" },
              { default: usersSection(list, view) },
            ),
            match("about", about),
            match("home", home),
          ],
        },
      ),
      h(Banner),
    ]);

    await router.navigate("users.list");
    await flushPromises();
    await router.navigate("about");
    await flushPromises();
    await router.navigate("users.view", { id: "1" });
    await flushPromises();

    expect(router.getState()?.name).toBe("home");
    expect(log).toStrictEqual([
      "list(test->users.list)",
      "about(users.list->about)",
      "view(about->users.view)",
      "exit:view(users.view->home)",
      "home(users.view->home)",
    ]);
  });

  it("a page that a nested <RouteView> mounts as its kept-alive section wakes fires for the waking navigation even when it rewrites the URL from its own onMounted", async () => {
    const list = page("list");
    const view = page("view", undefined, () => {
      const { route } = useRoute();

      onMounted(() => {
        if (route.value.search.page === undefined) {
          void router.navigate(
            route.value.name,
            route.value.params,
            { page: "1" },
            { replace: true },
          );
        }
      });
    });
    const about = page("about");
    const section = usersSection(list, view);

    mountIn(() =>
      h(
        RouteView,
        { nodeName: "", keepAlive: true },
        {
          default: () => [
            h(RouteView.Match, { segment: "users" }, { default: section }),
            match("about", about),
          ],
        },
      ),
    );

    await router.navigate("users.list");
    await flushPromises();
    await router.navigate("about");
    await flushPromises();
    await router.navigate("users.view", { id: "1" });
    await flushPromises();

    expect(router.getState()?.search).toStrictEqual({ page: "1" });
    expect(log).toStrictEqual([
      "list(test->users.list)",
      "about(users.list->about)",
      "view(about->users.view)",
    ]);
  });

  /**
   * A kept-alive `users` page whose card is keyed by the id the host passes
   * down, so a navigation to a new id mounts a new card inside the waking
   * patch. A sibling of the card rewrites `me` to `42` from its `onMounted`.
   */
  function cardHost(card: Component, about: Component): Component {
    const Canonical = defineComponent({
      setup() {
        const { route } = useRoute<{ id: string }>();

        onMounted(() => {
          if (route.value.params.id === "me") {
            void router.navigate(
              "users.view",
              { id: "42" },
              {},
              { replace: true },
            );
          }
        });

        return () => null;
      },
    });
    const Users = defineComponent({
      props: { id: { type: String, required: true } },
      setup: (props) => () => [
        h(card, { key: props.id }),
        h(Canonical, { key: `canonical:${props.id}` }),
      ],
    });

    return defineComponent({
      setup() {
        const { route } = useRoute<{ id: string }>();

        return () =>
          h(
            RouteView,
            { nodeName: "", keepAlive: true },
            {
              default: () => [
                h(
                  RouteView.Match,
                  { segment: "users" },
                  { default: () => h(Users, { id: route.value.params.id }) },
                ),
                match("about", about),
              ],
            },
          );
      },
    });
  }

  it.each([
    { wake: "2", shown: "2" },
    { wake: "me", shown: "42" },
  ])(
    "a component that a waking kept-alive page mounts from a prop the waking navigation changed fires for that navigation (id $wake, shown as $shown)",
    async ({ wake, shown }) => {
      const card = page("card");
      const Host = cardHost(card, page("about"));

      mountIn(() => h(Host));

      await router.navigate("users.view", { id: "1" });
      await flushPromises();
      await router.navigate("about");
      await flushPromises();
      await router.navigate("users.view", { id: wake });
      await flushPromises();

      expect(router.getState()?.params.id).toBe(shown);
      expect(entriesOf("card")).toStrictEqual([
        "card(test->users.view)",
        "card(about->users.view)",
      ]);
    },
  );

  it("a component that a waking kept-alive page mounts fires nothing when a pre-flush watcher sends the user back out in that flush", async () => {
    const card = page("card");
    const Guard = defineComponent({
      setup() {
        const { route } = useRoute<{ id: string }>();

        watch(route, (current) => {
          if (current.name === "users.view" && current.params.id === "2") {
            void router.navigate("about");
          }
        });

        return () => null;
      },
    });

    const Host = cardHost(card, page("about"));

    mountIn(() => [h(Host), h(Guard)]);

    await router.navigate("users.view", { id: "1" });
    await flushPromises();
    await router.navigate("about");
    await flushPromises();
    await router.navigate("users.view", { id: "2" });
    await flushPromises();

    expect(router.getState()?.name).toBe("about");
    expect(entriesOf("card")).toStrictEqual(["card(test->users.view)"]);
  });

  it.each([
    { detour: [], entry: "card(test->about)" },
    { detour: ["home"], entry: "card(about->home)" },
  ])(
    "a component that mounts while local state keeps its <KeepAlive> branch asleep fires when local state wakes it, for the last navigation that landed: $entry",
    async ({ detour, entry }) => {
      const card = page("card");
      const shown = ref(true);
      const withCard = ref(false);
      const Branch = defineComponent({
        setup: () => () => (withCard.value ? h(card) : h("p", "empty")),
      });
      const Other = defineComponent({ setup: () => () => h("p", "other") });

      mountIn(() => h(KeepAlive, null, [shown.value ? h(Branch) : h(Other)]));
      await router.navigate("about");
      await flushPromises();
      shown.value = false;
      await flushPromises();
      withCard.value = true; // the card mounts inside the sleeping branch
      await flushPromises();

      for (const name of detour) {
        await router.navigate(name);
        await flushPromises();
      }

      expect(log).toStrictEqual([]);

      shown.value = true; // no navigation wakes it
      await flushPromises();

      expect(log).toStrictEqual([entry]);
    },
  );

  it("navigations that land inside one flush pass reach a component that stays mounted as one call, for the last of them", async () => {
    const Redirect = defineComponent({
      setup() {
        void router.navigate("users.list");

        return () => h("i", "redirecting");
      },
    });
    const Layout = defineComponent({
      setup() {
        const { route } = useRoute();

        useRouteEnter((context: AnyContext) => {
          log.push(entry("layout", context));
        });

        return () =>
          h("main", route.value.name === "users" ? [h(Redirect)] : []);
      },
    });

    mountIn(() => h(Layout));
    await router.navigate("users");
    await flushPromises();

    expect(router.getState()?.name).toBe("users.list");
    expect(log).toStrictEqual(["layout(users->users.list)"]);
  });

  it("two navigations that commit before Vue flushes reach a component that stays mounted once, with the last one's own pair", async () => {
    const committed: string[] = [];
    const off = router.subscribe(({ route }) => {
      committed.push(route.name);
    });
    const Layout = defineComponent({
      setup() {
        useRouteEnter((context: AnyContext) => {
          log.push(entry("layout", context));
        });

        return () => h("main");
      },
    });

    mountIn(() => h(Layout));
    await flushPromises();

    void router.navigate("about");
    await router.navigate("home");
    await flushPromises();
    off();

    expect(committed).toStrictEqual(["about", "home"]);
    expect(log).toStrictEqual(["layout(about->home)"]);
  });

  it("a component whose async setup is pending when a navigation lands fires once, at mount, for that navigation", async () => {
    let release!: () => void;
    const pending = new Promise<void>((resolve) => {
      release = resolve;
    });
    const Slow = defineComponent({
      name: "slow",
      async setup() {
        const element = ref<HTMLElement | null>(null);

        useRouteEnter((context: AnyContext) => {
          log.push(
            `${entry("slow", context)}${element.value ? "" : "[no-dom]"}`,
          );
        });
        await pending;

        return () => h("div", { ref: element }, "slow");
      },
    });
    const shown = ref(false);

    mountIn(() =>
      h(Suspense, null, {
        default: () => h("section", [shown.value ? h(Slow) : null]),
      }),
    );
    await router.navigate("about");
    await flushPromises();
    shown.value = true;
    await flushPromises();
    await router.navigate("home");
    await flushPromises();

    expect(entriesOf("slow")).toStrictEqual([]);

    release();
    await flushPromises();

    expect(entriesOf("slow")).toStrictEqual(["slow(about->home)"]);
  });

  it("with createRouterPlugin, a navigation made between app.use() and app.mount() is the one the first render's pages fire for", async () => {
    const app = createApp(page("about"));

    app.use(createRouterPlugin(router));
    await router.navigate("about");
    app.mount(document.createElement("div"));
    await flushPromises();

    expect(log).toStrictEqual(["about(test->about)"]);

    app.unmount();
  });

  it("the page a hand-written <Suspense> keeps on screen does not fire for the navigation that replaces it with an async page", async () => {
    let resolveChunk!: (component: Component) => void;
    const AsyncUsers = defineAsyncComponent(
      () =>
        new Promise<Component>((resolve) => {
          resolveChunk = resolve;
        }),
    );
    const about = page("about");
    const Host = defineComponent({
      setup() {
        const { route } = useRoute();

        return () =>
          h(Suspense, null, {
            default: () => {
              if (route.value.name === "about") {
                return h(about);
              }

              return route.value.name.startsWith("users")
                ? h(AsyncUsers)
                : h("span", "start");
            },
          });
      },
    });

    mountIn(() => h(Host));
    await router.navigate("about");
    await flushPromises();
    await router.navigate("users.list");
    await flushPromises();
    resolveChunk(page("users"));
    await flushPromises();

    expect(log).toStrictEqual([
      "about(test->about)",
      "users(about->users.list)",
    ]);
  });

  it.each([
    { where: "outside any <KeepAlive>", keepAlive: false },
    { where: "inside a hand-written <KeepAlive>", keepAlive: true },
  ])(
    "a component that a <Suspense> $where shows as its fallback fires as any mounted component",
    async ({ keepAlive }) => {
      let resolveChunk!: (component: Component) => void;
      const AsyncUsers = defineAsyncComponent(
        () =>
          new Promise<Component>((resolve) => {
            resolveChunk = resolve;
          }),
      );
      const start = page("start");
      const spinner = page("spinner");
      const Host = defineComponent({
        setup() {
          const { route } = useRoute();
          const suspense = () =>
            h(
              Suspense,
              { timeout: 0 },
              {
                default: () =>
                  route.value.name.startsWith("users")
                    ? h(AsyncUsers)
                    : h(start),
                fallback: () => h(spinner),
              },
            );

          return () =>
            keepAlive ? h(KeepAlive, null, [suspense()]) : suspense();
        },
      });

      mountIn(() => h(Host));
      await router.navigate("users.list"); // the chunk is pending
      await flushPromises();
      resolveChunk(page("users"));
      await flushPromises();

      expect(entriesOf("spinner")).toStrictEqual(["spinner(test->users.list)"]);
      expect(entriesOf("users")).toStrictEqual(["users(test->users.list)"]);
    },
  );

  it("a kept-alive page that leaves from its own setup in the flush that mounts it fires at its next mount and after it", async () => {
    let redirect = true;
    const users = page("users", undefined, () => {
      if (redirect) {
        redirect = false;
        void router.navigate("about");
      }
    });
    const about = page("about");

    mountIn(() =>
      h(
        RouteView,
        { nodeName: "", keepAlive: true },
        { default: () => [match("users", users), match("about", about)] },
      ),
    );

    await router.navigate("users.list");
    await flushPromises();

    expect(router.getState()?.name).toBe("about");

    await router.navigate("users.view", { id: "1" });
    await flushPromises();
    await router.navigate("users.list");
    await flushPromises();

    expect(log).toStrictEqual([
      "about(users.list->about)",
      "users(about->users.view)",
      "users(users.view->users.list)",
    ]);
  });

  it.each([
    { via: "a wake", detour: ["about"] },
    { via: "a navigation it stays shown through", detour: [] },
  ])(
    "a component that a kept-alive page mounts after the page's own watcher sent the user out fires nothing, reached through $via",
    async ({ detour }) => {
      const card = page("card");
      const about = page("about");
      const Users = defineComponent({
        props: { id: { type: String, required: true } },
        setup(props) {
          watch(
            () => props.id,
            (id) => {
              if (id === "2") {
                void router.navigate("about");
              }
            },
          );

          return () => h(card, { key: props.id });
        },
      });
      const Host = defineComponent({
        setup() {
          const { route } = useRoute<{ id: string }>();

          return () =>
            h(
              RouteView,
              { nodeName: "", keepAlive: true },
              {
                default: () => [
                  h(
                    RouteView.Match,
                    { segment: "users" },
                    { default: () => h(Users, { id: route.value.params.id }) },
                  ),
                  match("about", about),
                ],
              },
            );
        },
      });

      mountIn(() => h(Host));
      await router.navigate("users.view", { id: "1" });
      await flushPromises();

      for (const name of detour) {
        await router.navigate(name);
        await flushPromises();
      }

      await router.navigate("users.view", { id: "2" });
      await flushPromises();

      expect(router.getState()?.name).toBe("about");
      expect(entriesOf("card")).toStrictEqual(["card(test->users.view)"]);
    },
  );

  it("a component that a waking kept-alive page mounts fires once for a pre-flush redirect that keeps it on screen", async () => {
    const list = page("list");
    const detail = page("detail");
    const about = page("about");
    const Guard = defineComponent({
      setup() {
        const { route } = useRoute<{ id: string }>();

        watch(route, (current) => {
          if (current.name === "users.view") {
            void router.navigate("users.edit", { id: current.params.id });
          }
        });

        return () => null;
      },
    });

    mountIn(() => [
      h(
        RouteView,
        { nodeName: "", keepAlive: true },
        {
          default: () => [
            h(
              RouteView.Match,
              { segment: "users" },
              {
                default: () =>
                  h(
                    RouteView,
                    { nodeName: "users" },
                    {
                      default: () => [
                        match("list", list),
                        match("view", detail),
                        match("edit", detail),
                      ],
                    },
                  ),
              },
            ),
            match("about", about),
          ],
        },
      ),
      h(Guard),
    ]);

    await router.navigate("users.list");
    await flushPromises();
    await router.navigate("about");
    await flushPromises();
    await router.navigate("users.view", { id: "1" });
    await flushPromises();

    expect(router.getState()?.name).toBe("users.edit");
    expect(entriesOf("detail")).toStrictEqual([
      "detail(users.view->users.edit)",
    ]);
  });

  it("with skipSameRoute: false, a component that a waking kept-alive page mounts fires for a pre-flush rewrite of its URL in that flush", async () => {
    const list = page("list");
    const view = page("view", { skipSameRoute: false });
    const about = page("about");
    const Guard = defineComponent({
      setup() {
        const { route } = useRoute<{ id: string }>();

        watch(route, (current) => {
          if (current.name === "users.view" && current.params.id === "me") {
            void router.navigate(
              "users.view",
              { id: "42" },
              {},
              { replace: true },
            );
          }
        });

        return () => null;
      },
    });

    mountIn(() => [
      h(
        RouteView,
        { nodeName: "", keepAlive: true },
        {
          default: () => [
            h(
              RouteView.Match,
              { segment: "users" },
              { default: usersSection(list, view) },
            ),
            match("about", about),
          ],
        },
      ),
      h(Guard),
    ]);

    await router.navigate("users.list");
    await flushPromises();
    await router.navigate("about");
    await flushPromises();
    await router.navigate("users.view", { id: "me" });
    await flushPromises();

    expect(router.getState()?.params.id).toBe("42");
    expect(entriesOf("view")).toStrictEqual(["view(users.view->users.view)"]);
  });

  it.each([{ keepAlive: true }, { keepAlive: false }])(
    "a page that the navigation mounts in its section fires its entry, then its exit, when a later child of the page leaves from its onMounted (keepAlive: $keepAlive)",
    async ({ keepAlive }) => {
      const card = page("card", undefined, () => {
        useRouteExit(({ route, nextRoute }) => {
          log.push(`exit:card(${route.name}->${nextRoute.name})`);
        });
      });
      const Leaver = defineComponent({
        setup() {
          onMounted(() => {
            void router.navigate("home");
          });

          return () => null;
        },
      });
      // Mounted afresh, so its children mount in order: the card, then Leaver.
      const view = defineComponent({
        setup: () => () => [h(card), h(Leaver)],
      });
      const list = page("list");
      const about = page("about");
      const home = page("home");

      mountIn(() =>
        h(
          RouteView,
          { nodeName: "", keepAlive },
          {
            default: () => [
              h(
                RouteView.Match,
                { segment: "users" },
                { default: usersSection(list, view) },
              ),
              match("about", about),
              match("home", home),
            ],
          },
        ),
      );

      await router.navigate("users.list");
      await flushPromises();
      await router.navigate("about");
      await flushPromises();
      await router.navigate("users.view", { id: "1" });
      await flushPromises();

      expect(router.getState()?.name).toBe("home");
      expect(log.filter((entry) => entry.includes("card("))).toStrictEqual([
        "card(about->users.view)",
        "exit:card(users.view->home)",
      ]);
    },
  );

  it.each([
    {
      mounted: "as it wakes the page",
      before: ["about"],
      entries: ["card(test->users.view)", "card(about->users.view)"],
    },
    {
      mounted: "while the page is awake",
      before: [],
      entries: ["card(test->users.view)"],
    },
  ])(
    "a component that a kept-alive page mounted $mounted fires nothing for a later navigation that wakes the page",
    async ({ before, entries }) => {
      const card = page("card");
      const about = page("about");
      const Users = defineComponent({
        props: { id: { type: String, required: true } },
        setup: (props) => () => h(card, { key: props.id }),
      });
      const Host = defineComponent({
        setup() {
          const { route } = useRoute<{ id: string }>();

          return () =>
            h(
              RouteView,
              { nodeName: "", keepAlive: true },
              {
                default: () => [
                  h(
                    RouteView.Match,
                    { segment: "users" },
                    { default: () => h(Users, { id: route.value.params.id }) },
                  ),
                  match("about", about),
                ],
              },
            );
        },
      });

      mountIn(() => h(Host));
      await router.navigate("users.view", { id: "1" });
      await flushPromises();

      for (const name of before) {
        await router.navigate(name);
        await flushPromises();
      }

      await router.navigate("users.view", { id: "2" }); // mounts card 2
      await flushPromises();
      await router.navigate("about");
      await flushPromises();
      await router.navigate("users.view", { id: "2" }); // wakes card 2
      await flushPromises();

      expect(entriesOf("card")).toStrictEqual(entries);
    },
  );

  it("under a hand-written <KeepAlive><Suspense>, a component that a page renders after its own watcher sent the user out fires nothing", async () => {
    const card = page("card");
    const about = page("about");
    const Users = defineComponent({
      props: { id: { type: String, default: "" } },
      setup(props) {
        watch(
          () => props.id,
          (id) => {
            if (id === "2") {
              void router.navigate("about");
            }
          },
        );

        return () => h(card, { key: props.id });
      },
    });
    const View = defineComponent({
      setup() {
        const { route } = useRoute<{ id: string }>();

        return () =>
          h(KeepAlive, null, [
            h(Suspense, null, {
              default: () =>
                route.value.name === "about"
                  ? h(about)
                  : h(Users, { id: route.value.params.id }),
            }),
          ]);
      },
    });

    mountIn(() => h(View));
    await router.navigate("users.view", { id: "1" });
    await flushPromises();
    await router.navigate("users.view", { id: "2" });
    await flushPromises();

    expect(router.getState()?.name).toBe("about");
    expect(entriesOf("card")).toStrictEqual(["card(test->users.view)"]);
  });

  it("a page under a <KeepAlive> that renders an element fires at mount and after, as without one", async () => {
    const about = page("about");
    const View = defineComponent({
      setup() {
        const { route } = useRoute();

        return () =>
          h(KeepAlive, null, () =>
            h("div", route.value.name === "test" ? [] : [h(about)]),
          );
      },
    });

    mountIn(() => h(View));
    await router.navigate("about");
    await flushPromises();
    await router.navigate("home");
    await flushPromises();

    expect(log).toStrictEqual(["about(test->about)", "about(about->home)"]);
  });

  describe("under <KeepAlive>, mounted into the document", () => {
    let host: HTMLElement;
    let unmount: (() => void) | undefined;

    beforeEach(() => {
      host = document.createElement("div");
      document.body.append(host);
    });

    afterEach(() => {
      unmount?.();
      unmount = undefined;
      host.remove();
    });

    /**
     * Whether the named component's element is in the document: `wrapper.find`
     * also reaches the active branch of a `<Suspense>` while an out-in leave
     * still holds it in the hidden container.
     */
    const inDocument = (name: string) =>
      host.querySelector(`[data-page="${name}"]`) !== null;

    function mountAttached(content: Component) {
      const wrapper = mount(
        defineComponent({
          setup: () => () =>
            h(RouterProvider, { router }, { default: () => h(content) }),
        }),
        { attachTo: host, global: { stubs: { transition: false } } },
      );

      unmount = () => {
        wrapper.unmount();
      };
    }

    /** A leave ends when the test calls the `done` it pushed. */
    function guideNesting(
      pick: (name: string) => Component,
      leaves: (() => void)[],
    ): Component {
      return defineComponent({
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
                        default: () => h(pick(route.value.name)),
                        fallback: () => h("p", "loading"),
                      },
                    ),
                  ]),
              },
            );
        },
      });
    }

    async function endLeaves(leaves: (() => void)[]) {
      while (leaves.length > 0) {
        leaves.shift()?.();
        await flushPromises();
      }
    }

    /**
     * A component logging both hooks as `E:name(previous->route)` and
     * `X:name(route->next)`, an entry tagged `[no-dom]` while its element is
     * not in the document.
     */
    function bothHooks(name: string): Component {
      return defineComponent({
        name,
        setup() {
          useRouteEnter(({ route, previousRoute }) => {
            log.push(
              `E:${name}(${previousRoute.name}->${route.name})${inDocument(name) ? "" : "[no-dom]"}`,
            );
          });
          useRouteExit(({ route, nextRoute }) => {
            log.push(`X:${name}(${route.name}->${nextRoute.name})`);
          });

          return () => h("div", { "data-page": name }, name);
        },
      });
    }

    /**
     * `Users` renders a `bothHooks` card named after the last `users.view` id:
     * a new id unmounts the card and mounts another.
     */
    function usersWithCards(): Component {
      const cards = new Map<string, Component>();
      const cardFor = (id: string): Component => {
        const known = cards.get(id);

        if (known) {
          return known;
        }

        const card = bothHooks(`card${id}`);

        cards.set(id, card);

        return card;
      };

      return defineComponent({
        name: "Users",
        setup() {
          const { route } = useRoute<{ id: string }>();
          let lastId = "";

          return () => {
            if (route.value.name === "users.view") {
              lastId = route.value.params.id;
            }

            return h("section", [h(cardFor(lastId))]);
          };
        },
      });
    }

    const of = (name: string) =>
      log.filter((entry) => entry.includes(`:${name}(`));

    const ofCards = () => log.filter((entry) => entry.includes(":card"));

    it('under <Transition mode="out-in"> around <KeepAlive><Suspense>, a child mounted as its kept-alive page wakes fires at its onMounted, once its element is in the document', async () => {
      const leaves: (() => void)[] = [];
      const pages: Record<string, Component> = {
        about: bothHooks("about"),
        "users.view": usersWithCards(),
      };
      const start = bothHooks("start");

      mountAttached(
        guideNesting(
          (name) => (pages[name] as Component | undefined) ?? start,
          leaves,
        ),
      );
      await router.navigate("users.view", { id: "1" });
      await flushPromises();
      await endLeaves(leaves);
      await router.navigate("about");
      await flushPromises();
      await endLeaves(leaves);
      await router.navigate("users.view", { id: "2" }); // a fresh card as Users wakes
      await flushPromises();
      await endLeaves(leaves);

      expect(ofCards()).toStrictEqual([
        "E:card1(test->users.view)",
        "X:card1(users.view->about)",
        "E:card2(about->users.view)",
      ]);
    });

    it("a child whose async setup a <Suspense> in a kept-alive page still waits for fires at its mount, not when the page wakes before it", async () => {
      let release!: () => void;
      const pending = new Promise<void>((resolve) => {
        release = resolve;
      });
      const Data = defineComponent({
        name: "Data",
        async setup() {
          useRouteEnter(({ route, previousRoute }) => {
            log.push(
              `E:data(${previousRoute.name}->${route.name})${inDocument("data") ? "" : "[no-dom]"}`,
            );
          });
          await pending;

          return () => h("p", { "data-page": "data" }, "data");
        },
      });
      const About = defineComponent({
        name: "About",
        setup: () => () =>
          h("section", [
            h(Suspense, null, {
              default: () => h(Data),
              fallback: () => h("i", "loading"),
            }),
          ]),
      });
      const Other = defineComponent({
        name: "Other",
        setup: () => () => h("div", "other"),
      });
      const View = defineComponent({
        setup() {
          const { route } = useRoute();

          return () =>
            h(KeepAlive, null, [
              route.value.name === "about" ? h(About) : h(Other),
            ]);
        },
      });

      mountAttached(View);
      await router.navigate("about");
      await flushPromises();
      await router.navigate("home"); // the page sleeps, its child still pending
      await flushPromises();
      await router.navigate("about"); // the page wakes before the child
      await flushPromises();

      expect(log).toStrictEqual([]);

      release();
      await flushPromises();

      expect(log).toStrictEqual(["E:data(home->about)"]);
    });

    it("a child whose onMounted a <Suspense> in its kept-alive page holds while the page sleeps and wakes fires at that onMounted, once its element is in the document", async () => {
      let release!: () => void;
      const pending = new Promise<void>((resolve) => {
        release = resolve;
      });
      const Slow = defineComponent({
        name: "Slow",
        async setup() {
          await pending;

          return () => h("p", "slow");
        },
      });
      const Other = defineComponent({
        name: "Other",
        setup: () => () => h("div", "other"),
      });
      const X = bothHooks("x");
      const Users = defineComponent({
        name: "Users",
        setup: () => () =>
          h("section", [
            h(Suspense, null, {
              default: () => h("div", [h(X), h(Slow)]),
              fallback: () => h("i", "loading"),
            }),
          ]),
      });
      const View = defineComponent({
        setup() {
          const { route } = useRoute();

          return () =>
            h(KeepAlive, null, [
              route.value.name.startsWith("users.") ? h(Users) : h(Other),
            ]);
        },
      });

      mountAttached(View);
      await router.navigate("users.list");
      await flushPromises();
      await router.navigate("home");
      await flushPromises();
      await router.navigate("users.list");
      await flushPromises();

      expect(of("x")).toStrictEqual([]);

      release();
      await flushPromises();
      await flushPromises();

      expect(of("x")).toStrictEqual(["E:x(home->users.list)"]);
    });

    it("a child whose onMounted a <Suspense> in its kept-alive page holds is not left while it is held after the page wakes", async () => {
      let release!: () => void;
      const pending = new Promise<void>((resolve) => {
        release = resolve;
      });
      const Slow = defineComponent({
        name: "Slow",
        async setup() {
          await pending;

          return () => h("p", "slow");
        },
      });
      const Other = defineComponent({
        name: "Other",
        setup: () => () => h("div", "other"),
      });
      const X = bothHooks("x");
      const Users = defineComponent({
        name: "Users",
        setup: () => () =>
          h("section", [
            h(Suspense, null, {
              default: () => h("div", [h(X), h(Slow)]),
              fallback: () => h("i", "loading"),
            }),
          ]),
      });
      const View = defineComponent({
        setup() {
          const { route } = useRoute();

          return () =>
            h(KeepAlive, null, [
              route.value.name.startsWith("users.") ? h(Users) : h(Other),
            ]);
        },
      });

      mountAttached(View);
      await router.navigate("users.list");
      await flushPromises();
      await router.navigate("home");
      await flushPromises();
      await router.navigate("users.list");
      await flushPromises();
      await router.navigate("users.view", { id: "1" }); // still held
      await flushPromises();

      expect(of("x")).toStrictEqual([]);

      release();
      await flushPromises();
      await flushPromises();

      expect(of("x")).toStrictEqual(["E:x(users.list->users.view)"]);
    });

    it("route hooks called from the onMounted of a kept-alive page run nothing, also after the page sleeps and wakes", async () => {
      const Other = defineComponent({
        name: "Other",
        setup: () => () => h("div", "other"),
      });
      const Late = defineComponent({
        name: "Late",
        setup() {
          onMounted(() => {
            useRouteEnter(({ route, previousRoute }) => {
              log.push(`E:late(${previousRoute.name}->${route.name})`);
            });
            useRouteExit(({ route, nextRoute }) => {
              log.push(`X:late(${route.name}->${nextRoute.name})`);
            });
          });

          return () => h("div", { "data-page": "late" }, "late");
        },
      });
      const View = defineComponent({
        setup() {
          const { route } = useRoute();

          return () =>
            h(KeepAlive, null, [
              route.value.name.startsWith("users.") ? h(Late) : h(Other),
            ]);
        },
      });

      mountAttached(View);
      await router.navigate("users.list");
      await flushPromises();
      await router.navigate("home");
      await flushPromises();
      await router.navigate("users.list");
      await flushPromises();
      await router.navigate("users.view", { id: "1" });
      await flushPromises();
      await router.navigate("about");
      await flushPromises();

      expect(of("late")).toStrictEqual([]);
    });
  });
});
