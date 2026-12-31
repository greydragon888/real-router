import { createRouter, getNavigator, UNKNOWN_ROUTE } from "@real-router/core";
import { getRoutesApi } from "@real-router/core/api";
import { mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  defineComponent,
  h,
  KeepAlive,
  provide,
  ref,
  render,
  watch,
} from "vue";

import {
  createRouterPlugin,
  NavigatorKey,
  RouterKey,
  RouterProvider,
  RouteView,
  useRoute,
  useRouteExit,
  useRouteNode,
} from "@real-router/vue";

import type { Router } from "@real-router/core";
import type { RouteExitContext } from "@real-router/vue";
import type { VueWrapper } from "@vue/test-utils";
import type { VNodeChild } from "vue";

// Vue shows the next page in a microtask of its own, and the router may leave that
// page before it: a listener that has registered ahead of the provider defers its
// redirect by a microtask too, and its own comes first. The page on the screen is the
// one before, which has had its exit (#3484).

let router: Router;
let app: VueWrapper;
/** Whose handler has run, and for which navigations. */
let heard: Record<string, string[]>;
/** End what the handler of `Saving` waits for. */
let saved: () => void;
let failed: (error: Error) => void;

const hear = (id: string, { route, nextRoute }: RouteExitContext): void => {
  const from = route.name.replace(UNKNOWN_ROUTE, "404");

  heard[id] = [...(heard[id] ?? []), `${from} to ${nextRoute.name}`];
};

const go = (name: string): void => {
  void router.navigate(name).catch(() => {});
};

/** What a listener of the app does, one that has registered before it renders. */
const sendOn = (from: string, to: string): void => {
  router.subscribe(({ route }) => {
    if (route.name === from) {
      queueMicrotask(() => {
        go(to);
      });
    }
  });
};

/** Vue has shown the route by the next task. */
const shown = () => new Promise((resolve) => setTimeout(resolve));

const open = async (view: () => VNodeChild, on = router): Promise<void> => {
  app = mount(RouterProvider, {
    props: { router: on },
    slots: { default: view },
  });
  await shown();
};

const openWithPlugin = async (view: () => VNodeChild): Promise<void> => {
  app = mount(
    defineComponent(() => view),
    { global: { plugins: [createRouterPlugin(router)] } },
  );
  await shown();
};

/** Gives the router by keys of the app. */
const byKeys = (view: () => VNodeChild) =>
  defineComponent(() => {
    provide(RouterKey, router);
    provide(NavigatorKey, getNavigator(router));

    return view;
  });

const openByKeys = async (view: () => VNodeChild): Promise<void> => {
  app = mount(byKeys(view));
  await shown();
};

const openByKeysUnderAnother = async (
  view: () => VNodeChild,
): Promise<void> => {
  const other = createRouter([{ name: "one", path: "/one" }]);

  await other.start("/one");
  await open(() => h(byKeys(view)), other);
};

const on = () => router.getState()?.name;

const comesTo = (name: string) =>
  vi.waitFor(() => {
    expect(on()).toBe(name);
  });

/** Its handler waits for nothing. */
const Part = defineComponent({
  props: { id: { type: String, required: true } },
  setup(props, { slots }) {
    useRouteExit((exit) => {
      hear(props.id, exit);
    });

    return () => h("section", [props.id, slots.default?.()]);
  },
});

/** Plays its exit in its own markup, and says when it is over. */
const Animated = defineComponent({
  props: { id: { type: String, required: true } },
  setup(props) {
    const isLeaving = ref(false);
    let over = (): void => {};

    useRouteExit((exit) => {
      hear(props.id, exit);
      isLeaving.value = true;

      return new Promise<void>((resolve) => {
        over = resolve;
      });
    });
    watch(
      isLeaving,
      () => {
        over();
      },
      { flush: "post" },
    );

    return () => h("p", { class: { leaving: isLeaving.value } }, props.id);
  },
});

/** Saves what the visitor has typed as they leave page B. */
const Saving = defineComponent(() => {
  useRouteExit(({ route }) =>
    route.name === "b"
      ? new Promise<void>((resolve, reject) => {
          saved = resolve;
          failed = reject;
        })
      : undefined,
  );

  return () => null;
});

const match = (segment: string, page: () => VNodeChild, props = {}) =>
  h(RouteView.Match, { segment, ...props }, { default: page });

const view = (nodeName: string, ...matches: VNodeChild[]) =>
  h(RouteView, { nodeName }, { default: () => matches });

const Views = (a?: () => VNodeChild) => () => [
  h(Part, { id: "header" }),
  view(
    "",
    match("a", () => a?.()),
    match("b", () => h(Part, { id: "b" })),
    match("users.list.edit", () => h(Part, { id: "edit" })),
    match("users", () =>
      h(Part, { id: "section" }, () =>
        view(
          "users",
          match("list", () => h(Part, { id: "list" })),
          match("view", () => h(Part, { id: "view" })),
        ),
      ),
    ),
  ),
];

/** Shows page A by a condition of the application's own. */
const Condition = defineComponent(() => {
  const { route } = useRoute();

  return () => (route.value.name === "a" ? h(Animated, { id: "a" }) : null);
});

/** Does the same and keeps the page, asleep. */
const KeptByTheApp = defineComponent(() => {
  const { route } = useRoute();

  return () =>
    h(KeepAlive, () =>
      route.value.name === "a" ? h(Animated, { id: "a" }) : null,
    );
});

/** Sends the visitor on from page B, in the update that shows it. */
const Guard = defineComponent(() => {
  const { route } = useRoute();

  watch(route, ({ name }) => {
    if (name === "b") {
      go("c");
    }
  });

  return () => null;
});

/** Does the same by the node of all the routes, which has a source of its own. */
const NodeGuard = defineComponent(() => {
  const { route } = useRouteNode("");

  watch(route, (next) => {
    if (next?.name === "b") {
      go("c");
    }
  });

  return () => null;
});

/** Shows the section that the router is in. On a 404 its node is the 404 itself. */
const Section = defineComponent(() => {
  const { route } = useRoute();

  return () => {
    const nodeName = route.value.name.replace(/\..*/, "");

    return h(
      RouteView,
      { key: nodeName, nodeName },
      {
        default: () => [
          match("list", () => h(Part, { id: "list" })),
          h(RouteView.NotFound, () => h(Part, { id: "404" })),
        ],
      },
    );
  };
});

describe("the exit of a page before the next one is shown (#3484)", () => {
  beforeEach(async () => {
    heard = {};
    router = createRouter([
      { name: "a", path: "/a" },
      { name: "b", path: "/b" },
      { name: "c", path: "/c" },
      {
        name: "users",
        path: "/users",
        children: [
          {
            name: "list",
            path: "/list",
            children: [{ name: "edit", path: "/edit" }],
          },
          { name: "view", path: "/view" },
        ],
      },
    ]);
    await router.start("/a");
  });

  afterEach(() => {
    app.unmount();
    router.dispose();
  });

  it.each([
    ["RouterProvider", open],
    ["createRouterPlugin", openWithPlugin],
  ])(
    "a page hears its own alone, and what is around the view hears each one, under %s",
    async (_name, openApp) => {
      sendOn("b", "c");
      await openApp(Views(() => h(Animated, { id: "a" })));
      go("b");

      await comesTo("c");

      expect(heard).toStrictEqual({
        a: ["a to b"],
        header: ["a to b", "b to c"],
      });
    },
  );

  it.each([
    ["useRoute()", Guard],
    ["useRouteNode()", NodeGuard],
  ])(
    "a page hears its own alone as a component beside the view, with %s, sends the visitor on",
    async (_name, Beside) => {
      await open(() => [h(Beside), Views(() => h(Animated, { id: "a" }))()]);
      go("b");

      await comesTo("c");

      expect(heard).toStrictEqual({
        a: ["a to b"],
        header: ["a to b", "b to c"],
      });
    },
  );

  // Vue runs what waits for the next update of the page in that render.
  it("a page hears its own alone as a listener renders a message and sends the visitor on", async () => {
    const box = document.createElement("div");

    render(h("p", "one"), box);
    router.subscribe(({ route }) => {
      if (route.name === "b") {
        queueMicrotask(() => {
          render(h("p", "two"), box);
          go("c");
        });
      }
    });
    await open(Views(() => h(Animated, { id: "a" })));
    go("b");

    await comesTo("c");

    expect(heard).toStrictEqual({
      a: ["a to b"],
      header: ["a to b", "b to c"],
    });
  });

  it.each([
    [
      "replace()",
      () => {
        getRoutesApi(router).replace([{ name: "c", path: "/c" }]);
      },
    ],
    [
      "navigateToNotFound()",
      () => {
        router.navigateToNotFound("/nowhere");
      },
    ],
  ])(
    "a page hears its own once %s has taken its route away, and holds the visitor no longer than it is there",
    async (_call, takeAway) => {
      await open(Views(() => h(Animated, { id: "a" })));
      takeAway();
      go("c");

      expect(on()).toBe(UNKNOWN_ROUTE);

      await comesTo("c");

      expect(heard).toStrictEqual({ a: ["404 to c"], header: ["404 to c"] });
    },
  );

  it.each([
    ["removes", Condition],
    ["puts to sleep", KeptByTheApp],
  ])(
    "a page that a condition of the app %s does not hold the visitor",
    async (_way, Page) => {
      sendOn("b", "c");
      await open(() => h(Page));
      go("b");

      await comesTo("c");

      expect(heard).toStrictEqual({ a: ["a to b", "b to c"] });
    },
  );

  it.each([
    [
      "a section hears what happens in it and its own",
      ["users.view", "c", "b"],
      {
        list: ["users.list to users.view"],
        section: ["users.list to users.view", "users.view to c"],
        header: ["users.list to users.view", "users.view to c", "c to b"],
      },
    ],
    [
      "a section hears its own alone as a view around it opens the next page",
      ["users.list.edit", "c"],
      {
        list: ["users.list to users.list.edit"],
        section: ["users.list to users.list.edit"],
        header: ["users.list to users.list.edit", "users.list.edit to c"],
      },
    ],
  ])("%s", async (_name, path, exits) => {
    await router.navigate("users.list");
    await open(Views());

    for (const name of path) {
      go(name);
    }

    await comesTo(path.at(-1)!);

    expect(heard).toStrictEqual(exits);
  });

  it.each([
    [
      "a section",
      () => {
        go("users.list");
      },
      { list: ["users.list to c"] },
    ],
    [
      "a 404",
      () => {
        router.navigateToNotFound("/nowhere");
      },
      { "404": ["404 to c"] },
    ],
  ])(
    "a page of %s hears its own alone in a view whose node follows the route",
    async (_name, begin, exits) => {
      begin();
      await open(() => h(Section));
      go("c");
      go("b");

      await comesTo("b");

      expect(heard).toStrictEqual(exits);
    },
  );

  it.each([
    [
      "goes on inside a page of a section",
      "users.list",
      ["users.list.edit", "c"],
      { list: ["users.list to users.list.edit", "users.list.edit to c"] },
    ],
    [
      "is sent back to the page of the section itself",
      "users",
      ["b", "users"],
      { self: ["users to b", "b to users"] },
    ],
  ])(
    "a page hears both navigations as the visitor %s",
    async (_what, start, path, exits) => {
      await router.navigate(start);
      await open(() =>
        view(
          "users",
          match("list", () => h(Part, { id: "list" })),
          h(RouteView.Self, () => h(Part, { id: "self" })),
        ),
      );

      for (const name of path) {
        go(name);
      }

      await comesTo(path.at(-1)!);

      expect(heard).toStrictEqual(exits);
    },
  );

  it("a page hears that the visitor is sent back to it, and its next exit", async () => {
    await open(Views(() => h(Part, { id: "a" })));
    go("b");
    go("a");
    await shown();
    go("c");

    await comesTo("c");

    expect(heard).toStrictEqual({
      a: ["a to b", "b to a", "a to c"],
      header: ["a to b", "b to a", "a to c"],
    });
  });

  // It has played its exit, and what it waits for once more never comes: the router
  // waits until the page goes, and opens a new one.
  it("a page that the visitor is sent back to opens anew, and lets them go on", async () => {
    sendOn("b", "a");
    await open(Views(() => h(Animated, { id: "a" })));
    go("b");
    await vi.waitFor(() => {
      expect(heard.header).toStrictEqual(["a to b", "b to a"]);
    });
    await comesTo("a");
    await shown();

    expect(app.get("p").text()).toBe("a");
    expect(app.get("p").classes()).toStrictEqual([]);

    go("c");

    await comesTo("c");

    expect(heard.a).toStrictEqual(["a to b", "b to a", "a to c"]);
  });

  it.each([
    ["", open],
    [", under createRouterPlugin", openWithPlugin],
    [", by keys of the app", openByKeys],
  ])(
    "the router waits for the handler of a component that the app removes, once its route has been shown%s",
    async (_name, openApp) => {
      const isOpen = ref(true);

      await openApp(() => isOpen.value && h(Saving));
      go("b");
      await shown();
      go("c");
      isOpen.value = false;
      await shown();

      expect(on()).toBe("b");

      saved();

      await comesTo("c");
    },
  );

  it("a late error of a component that the app has removed refuses nothing, unless its route had been shown", async () => {
    const isOpen = ref(true);

    await open(() => isOpen.value && h(Saving));
    go("b");
    const navigation = router.navigate("c");

    isOpen.value = false;
    await shown();
    failed(new Error("not saved"));

    await expect(navigation).resolves.toHaveProperty("name", "c");
  });

  // A nested view is not told of a navigation below the page that it shows (#3434).
  it.each([
    ["", open],
    [", by keys of the app", openByKeys],
    [
      ", by keys of the app in a provider of another router",
      openByKeysUnderAnother,
    ],
  ])(
    "a page that stays on the screen hears the next one%s",
    async (_name, openApp) => {
      await router.navigate("users.list");
      await openApp(() =>
        view(
          "users",
          match("list", () => h(Part, { id: "list" }), { exact: true }),
        ),
      );
      go("users.list.edit");
      await shown();

      expect(app.text()).toBe("list");

      go("c");

      await comesTo("c");

      expect(heard).toStrictEqual({
        list: ["users.list to users.list.edit", "users.list.edit to c"],
      });
    },
  );

  it("a widget on the page, in a provider of its own for the same router, hears the exit from the page alone", async () => {
    await open(
      Views(() =>
        h(RouterProvider, { router }, () => h(Part, { id: "widget" })),
      ),
    );
    go("b");
    go("c");

    await comesTo("c");

    expect(heard).toStrictEqual({
      widget: ["a to b"],
      header: ["a to b", "b to c"],
    });
  });

  it("a widget on the page, with a router of its own, hears each one of that router", async () => {
    const page = router;

    router = createRouter([
      { name: "one", path: "/one" },
      { name: "two", path: "/two" },
      { name: "three", path: "/three" },
    ]);
    await router.start("/one");
    await open(
      Views(() =>
        h(RouterProvider, { router }, () => h(Part, { id: "widget" })),
      ),
      page,
    );
    go("two");
    go("three");

    await comesTo("three");

    expect(heard).toStrictEqual({ widget: ["one to two", "two to three"] });

    page.dispose();
  });
});
