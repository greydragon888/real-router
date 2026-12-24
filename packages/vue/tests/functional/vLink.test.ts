import { createRouter, errorCodes } from "@real-router/core";
import { flushPromises, mount } from "@vue/test-utils";
import {
  describe,
  it,
  expect,
  beforeEach,
  afterEach,
  onTestFinished,
  vi,
} from "vitest";
import {
  cloneVNode,
  createApp,
  createSSRApp,
  defineComponent,
  Fragment,
  getCurrentInstance,
  h,
  KeepAlive,
  nextTick,
  onBeforeUnmount,
  onMounted,
  provide,
  ref,
  render,
  shallowRef,
  Suspense,
  Teleport,
  Transition,
  withDirectives,
} from "vue";
import { renderToString } from "vue/server-renderer";

import {
  createRouterPlugin,
  Link,
  RouterKey,
  RouterProvider,
  vLink,
} from "@real-router/vue";

import { createTestRouterWithADefaultRouter } from "../helpers";

import type { Router } from "@real-router/core";
import type { LinkDirectiveValue } from "@real-router/vue";
import type { VueWrapper } from "@vue/test-utils";
import type {
  App,
  Component,
  Directive,
  Plugin,
  PropType,
  Ref,
  VNode,
} from "vue";

// The directive's value as a template can hand it: a valid target, or the
// shapes it refuses.
type BindingValue = LinkDirectiveValue | Record<string, unknown> | null;

const NO_PROVIDER =
  "v-link directive requires a RouterProvider ancestor. Make sure RouterProvider is mounted.";

// `mountVLink` and `mountPage` record what they mount, and the suite unmounts
// it after each test.
const mounted: VueWrapper[] = [];

/**
 * One element carrying `v-link` inside a `RouterProvider`. `setValue` hands
 * the directive a new value (Vue runs `updated` with the old one beside it);
 * `rerender` re-renders the element with the value it already has.
 */
function mountVLink(
  router: Router,
  value: BindingValue,
  {
    tag = "div",
    attrs: attributes = {},
  }: { tag?: string; attrs?: Record<string, unknown> } = {},
) {
  const binding = shallowRef<BindingValue>(value);
  const renders = ref(0);
  const wrapper = mount(
    defineComponent({
      setup: () => () =>
        h(
          RouterProvider,
          { router },
          {
            default: () =>
              withDirectives(
                h(
                  tag,
                  {
                    "data-testid": "link",
                    "data-renders": renders.value,
                    ...attributes,
                  },
                  "Go",
                ),
                [[vLink, binding.value]],
              ),
          },
        ),
    }),
  );

  mounted.push(wrapper);

  return {
    wrapper,
    element: wrapper.get("[data-testid='link']").element as HTMLElement,
    async setValue(next: BindingValue) {
      binding.value = next;
      await nextTick();
    },
    async rerender() {
      renders.value++;
      await nextTick();
    },
  };
}

function click(element: HTMLElement, init: MouseEventInit = {}): MouseEvent {
  const event = new MouseEvent("click", {
    bubbles: true,
    cancelable: true,
    button: 0,
    ...init,
  });

  element.dispatchEvent(event);

  return event;
}

function pressKey(element: HTMLElement, key: string): KeyboardEvent {
  const event = new KeyboardEvent("keydown", {
    key,
    bubbles: true,
    cancelable: true,
  });

  element.dispatchEvent(event);

  return event;
}

/** The names of the routes that the router was told to open. */
const openedBy = (router: Router): string[] =>
  vi.mocked(router.navigate).mock.calls.map(([name]) => name);

const callOff = (event: Event): void => {
  event.preventDefault();
};
const stop = (event: Event): void => {
  event.stopPropagation();
};

const ABOUT: LinkDirectiveValue = { name: "about" };

/** The hooks of the directive, as a directive of the application calls them. */
const hooks = vLink as {
  mounted: (
    element: HTMLElement,
    binding: { value: BindingValue; oldValue?: BindingValue },
  ) => void;
  updated: (
    element: HTMLElement,
    binding: { value: BindingValue; oldValue: BindingValue },
  ) => void;
  beforeUnmount: (element: HTMLElement) => void;
};

/** An element with `v-link`, on its way to "about" unless told otherwise. */
const link = (id: string, value = ABOUT): VNode =>
  withDirectives(h("a", { "data-testid": id }, id), [[vLink, value]]);

const providerOf = (router: Router, content: () => unknown): VNode =>
  h(RouterProvider, { router }, { default: content });

/** Made outside a render, as Vue before 3.5 makes the static elements of a template. */
const STATIC = h("a", { "data-testid": "static" });

/** Renders its slot inside an element of its own. */
const Card = defineComponent({
  name: "Card",
  setup: (_props, { slots }) => {
    return () => h("section", slots.default?.());
  },
});

/** `Outlet` shows, in a `Frame`, the slot that `Portal` is given. */
function createPortal(Frame: Component) {
  const content = shallowRef<() => unknown>();

  return {
    Portal: defineComponent({
      setup(_props, { slots }) {
        content.value = slots.default;

        return () => null;
      },
    }),
    Outlet: defineComponent({
      setup: () => () => h(Frame, null, { default: () => content.value?.() }),
    }),
  };
}

/** Vue calls it for a page that starts to leave. */
const startedToLeave = vi.fn();

/** Plays the page before `next` out for as long as the test runs. */
const playedOut = (next: VNode): VNode =>
  h(
    Transition,
    {
      mode: "out-in",
      css: false,
      // Vue ends the animation with the hook, unless the hook takes `done`.
      onLeave: (_element, _done) => {
        startedToLeave();
      },
    },
    { default: () => h(KeepAlive, null, [next]) },
  );

/** Mounts its slot in an app of its own and takes the nodes, as grids do. */
const GridCell = defineComponent({
  name: "GridCell",
  setup(_props, { slots }) {
    const cell = shallowRef<HTMLElement>();
    let app: App | undefined;

    onMounted(() => {
      const host = document.createElement("div");

      app = createApp({ render: () => slots.default?.() });
      app.mount(host);
      cell.value!.append(...host.childNodes);
    });
    onBeforeUnmount(() => {
      app!.unmount();
    });

    return () => h("div", { ref: cell });
  },
});

/** Renders into its element, as the tooltips of component libraries do. */
const vTooltip: Directive<HTMLElement> = {
  mounted(element) {
    render(h("em"), element);
  },
};

function boxIn(parent: Element): HTMLElement {
  const box = document.createElement("div");

  parent.append(box);

  return box;
}

/** `render()`s its slot into the container, as overlays of libraries do. */
const Overlay = defineComponent({
  name: "Overlay",
  props: {
    container: {
      type: Function as PropType<() => HTMLElement>,
      default: () => boxIn(document.body),
    },
  },
  setup(props, { slots }) {
    let root: HTMLElement;

    onMounted(() => {
      root = props.container();
      render(h("div", slots.default?.()), root);
    });
    onBeforeUnmount(() => {
      render(null, root);
      root.remove();
    });

    return () => null;
  },
});

/**
 * An element with an application in it, or in what `into` makes of it; the slot
 * stands beside a shadow root.
 */
const Island = defineComponent({
  name: "Island",
  props: {
    create: { type: Function as PropType<() => App>, required: true },
    into: {
      // Vue's types take an element or a selector.
      type: Function as PropType<(host: HTMLElement) => Element>,
      default: (host: HTMLElement) => host,
    },
  },
  setup(props, { slots }) {
    const host = shallowRef<HTMLElement>();
    const app = props.create();

    onMounted(() => {
      app.mount(props.into(host.value!));
    });
    onBeforeUnmount(() => {
      app.unmount();
    });

    return () => h("div", { ref: host }, slots.default?.());
  },
});

/** Attached to the document, where the content of a `<Teleport>` lands too. */
function mountPage(content: () => unknown, plugins: Plugin[] = []): void {
  mounted.push(
    mount(defineComponent({ setup: () => content as () => VNode }), {
      attachTo: document.body,
      global: { plugins, stubs: { transition: false } },
    }),
  );
}

describe("v-link directive", () => {
  let router: Router;

  beforeEach(async () => {
    router = createTestRouterWithADefaultRouter();
    await router.start("/");
  });

  afterEach(() => {
    for (const wrapper of mounted.splice(0)) {
      wrapper.unmount();
    }

    router.stop();
  });

  describe("the router it navigates", () => {
    // `mount` of @vue/test-utils rethrows what the app reported while mounting.
    it("refuses to mount a v-link outside any RouterProvider", () => {
      expect(() => {
        mountPage(() => link("nowhere"));
      }).toThrow(NO_PROVIDER);
    });

    // A toast that a library mounts outside the app can have such a link in its own
    // template. No provider is nearest to it, and it keeps the router it found.
    it("a v-link that no provider is above navigates the router of the provider mounted last before it", async () => {
      const earlier = createTestRouterWithADefaultRouter();
      const later = createTestRouterWithADefaultRouter();
      const showLater = ref(false);

      vi.spyOn(router, "navigate");
      mountPage(() => [
        link("beside"),
        h(Overlay, null, { default: () => link("in an overlay") }),
        h(Island, {
          create: () => createApp({ render: () => link("in an element") }),
        }),
        providerOf(earlier, () => h("i")),
        providerOf(router, () => h("i")),
        showLater.value ? providerOf(later, () => h("i")) : null,
      ]);
      mountPage(() => link("in another app"));
      // Vue leaves what mounts inside `onMounted` its own hooks for the next flush.
      await nextTick();
      showLater.value = true;
      await nextTick();

      expect(document.querySelectorAll("i")).toHaveLength(3);

      for (const id of [
        "beside",
        "in an overlay",
        "in an element",
        "in another app",
      ]) {
        click(document.querySelector<HTMLElement>(`[data-testid="${id}"]`)!);
      }

      expect(router.navigate).toHaveBeenCalledTimes(4);

      earlier.dispose();
      later.dispose();
    });

    it("navigates through the router of createRouterPlugin; once the app unmounts, a v-link outside refuses to mount", async () => {
      vi.spyOn(router, "navigate");

      const App = defineComponent({
        setup: () => () =>
          withDirectives(h("div", { "data-testid": "link" }, "Go"), [
            [vLink, { name: "home" }],
          ]),
      });
      const wrapper = mount(App, {
        global: { plugins: [createRouterPlugin(router)] },
      });

      click(wrapper.get("[data-testid='link']").element as HTMLElement);

      expect(router.navigate).toHaveBeenCalledWith("home", {}, undefined, {});

      wrapper.unmount();

      expect(() => mount(App)).toThrow(NO_PROVIDER);
    });

    it("a v-link inside an inner RouterProvider navigates the inner router; once the inner unmounts, one mounted in the outer navigates the outer", async () => {
      const outer = createTestRouterWithADefaultRouter();
      const inner = createTestRouterWithADefaultRouter();

      await outer.start("/");
      await inner.start("/");
      vi.spyOn(outer, "navigate");
      vi.spyOn(inner, "navigate");

      const showInner = ref(true);
      const link = (id: string) =>
        withDirectives(h("div", { "data-testid": id }, "Go"), [
          [vLink, { name: "home" }],
        ]);

      const wrapper = mount(
        defineComponent({
          setup: () => () =>
            h(
              RouterProvider,
              { router: outer },
              {
                default: () =>
                  showInner.value
                    ? h(
                        RouterProvider,
                        { router: inner },
                        { default: () => link("inner") },
                      )
                    : link("outer"),
              },
            ),
        }),
      );

      click(wrapper.get("[data-testid='inner']").element as HTMLElement);

      expect(inner.navigate).toHaveBeenCalledTimes(1);
      expect(outer.navigate).not.toHaveBeenCalled();

      showInner.value = false;
      await nextTick();

      click(wrapper.get("[data-testid='outer']").element as HTMLElement);

      expect(outer.navigate).toHaveBeenCalledTimes(1);
      expect(inner.navigate).toHaveBeenCalledTimes(1);

      wrapper.unmount();
      outer.stop();
      inner.stop();
    });

    it("a provider unmounted beside one that stays leaves that one's router to a v-link mounted inside it, and to one that no provider is above", async () => {
      const first = createRouter([{ name: "home", path: "/" }]);
      const second = createRouter([{ name: "home", path: "/" }]);

      await first.start("/");
      await second.start("/");
      vi.spyOn(first, "navigate");
      vi.spyOn(second, "navigate");

      const showFirst = ref(true);
      const showLink = ref(false);

      const wrapper = mount(
        defineComponent({
          setup: () => () => [
            showFirst.value
              ? h(RouterProvider, { router: first }, { default: () => null })
              : null,
            h(
              RouterProvider,
              { router: second },
              {
                default: () =>
                  showLink.value
                    ? withDirectives(
                        h("div", { "data-testid": "link" }, "Go"),
                        [[vLink, { name: "home" }]],
                      )
                    : null,
              },
            ),
          ],
        }),
      );

      // `first` leaves while `second`, pushed after it, stays.
      showFirst.value = false;
      await nextTick();
      showLink.value = true;
      await nextTick();
      mountPage(() => link("elsewhere", { name: "home" }));

      click(wrapper.get("[data-testid='link']").element as HTMLElement);
      click(document.querySelector<HTMLElement>('[data-testid="elsewhere"]')!);

      expect(second.navigate).toHaveBeenCalledTimes(2);
      expect(first.navigate).not.toHaveBeenCalled();

      wrapper.unmount();
      first.stop();
      second.stop();
    });
  });

  // A page and a widget on it, each with a router and a `RouterProvider` of its
  // own. A v-link navigates the router `useRouter()` returns to a component at
  // the same place, whatever else the page mounted and in whatever order.
  describe("the router it navigates on a page with two providers (#3306)", () => {
    let page: Router;
    let widget: Router;
    let Widget: Component;

    beforeEach(async () => {
      const routes = [
        { name: "home", path: "/" },
        { name: "about", path: "/about" },
      ];

      page = createRouter(routes);
      widget = createRouter(routes);
      await page.start("/");
      await widget.start("/");
      vi.spyOn(page, "navigate");
      vi.spyOn(widget, "navigate");

      Widget = defineComponent({
        name: "Widget",
        setup: () => () => providerOf(widget, () => link("in the widget")),
      });
    });

    afterEach(() => {
      page.dispose();
      widget.dispose();
    });

    /**
     * The router of each navigation that a click, or a key, on the link starts;
     * on each of its copies when the page shows several.
     */
    function navigatedBy(
      id: string,
      key?: string,
      root: ParentNode = document,
    ): string[] {
      vi.mocked(page.navigate).mockClear();
      vi.mocked(widget.navigate).mockClear();

      for (const element of root.querySelectorAll<HTMLElement>(
        `[data-testid="${id}"]`,
      )) {
        if (key === undefined) {
          click(element);
        } else {
          pressKey(element, key);
        }
      }

      return Object.entries({ page, widget }).flatMap(([name, { navigate }]) =>
        vi.mocked(navigate).mock.calls.map(() => name),
      );
    }

    const vGo: Directive<HTMLElement, string> = {
      mounted(element, { value }) {
        hooks.mounted(element, { value: { name: value } });
      },
    };

    const layouts: Record<
      string,
      { render: () => unknown; expected: Record<string, string> }
    > = {
      "a header written in the provider's slot, before and after the widget": {
        render: () =>
          providerOf(page, () => [link("before"), h(Widget), link("after")]),
        expected: { before: "page", "in the widget": "widget", after: "page" },
      },
      "two providers written in one template": {
        render: () =>
          providerOf(page, () => [
            link("outer"),
            providerOf(widget, () => link("inner")),
          ]),
        expected: { outer: "page", inner: "widget" },
      },
      "a component and a functional component below the provider": {
        render: () =>
          providerOf(page, () => [
            h(defineComponent({ setup: () => () => link("own") })),
            h(() => link("functional")),
            h(Widget),
          ]),
        expected: { own: "page", functional: "page" },
      },
      "a slot of a component that wraps it in a provider of its own": {
        render: () =>
          providerOf(page, () => [
            h(
              defineComponent({
                setup: (_props, { slots }) => {
                  return () =>
                    providerOf(widget, () =>
                      h(Card, null, { default: () => slots.default?.() }),
                    );
                },
              }),
              null,
              { default: () => link("wrapped") },
            ),
            link("beside"),
          ]),
        expected: { wrapped: "widget", beside: "page" },
      },
      "a <Teleport> inside each provider": {
        render: () => [
          providerOf(page, () => [
            h(Teleport, { to: "body" }, [link("page modal")]),
            providerOf(widget, () =>
              h(Teleport, { to: "body" }, [link("widget modal")]),
            ),
          ]),
        ],
        expected: { "page modal": "page", "widget modal": "widget" },
      },
      "the fallback of a <Suspense> that waits": {
        render: () =>
          providerOf(page, () => [
            h(Suspense, null, {
              default: () =>
                h(
                  defineComponent({
                    setup: () => new Promise<() => null>(() => {}),
                  }),
                ),
              fallback: () => h("p", [link("fallback")]),
            }),
            h(Widget),
          ]),
        expected: { fallback: "page" },
      },
      "an element right in a <Suspense>, and a <Teleport> in it, in a slot of the widget's provider":
        {
          render: () =>
            providerOf(page, () => [
              h(
                defineComponent({
                  setup: () => () =>
                    providerOf(widget, () =>
                      h(Suspense, null, {
                        default: () =>
                          h("p", [
                            link("suspended"),
                            h(Teleport, { to: "body" }, [link("its modal")]),
                          ]),
                      }),
                    ),
                }),
              ),
            ]),
          expected: { suspended: "widget", "its modal": "widget" },
        },
      // Both mounts share the array of the vnode's children, and Vue keeps the
      // vnodes of the last one in it: the tree of the first has no link of its own.
      "one vnode that two providers show, as a v-once in a v-for makes": {
        render: () => {
          const once = h("nav", [link("once")]);

          return [providerOf(page, () => once), providerOf(widget, () => once)];
        },
        expected: { once: "page,widget" },
      },
      "a slide that such a vnode shows twice": {
        render: () => {
          const slide = h("figure", [link("twice")]);
          const once = h("nav", [h("div", [cloneVNode(slide), slide])]);

          return [providerOf(page, () => once), providerOf(widget, () => once)];
        },
        expected: { twice: "page,page,widget,widget" },
      },
      // The first card is in no tree, and Vue keeps the vnode of its second link in
      // the content of its first provider too.
      "a slide shown twice, with such a vnode in the slot of a card": {
        render: () => {
          const pair = () => {
            const once = h("nav", [link("nested")]);

            return [
              providerOf(page, () => once),
              providerOf(widget, () => once),
            ];
          };
          const slide = h("figure", [h(Card, null, { default: pair })]);

          return h("div", [cloneVNode(slide), slide]);
        },
        expected: { nested: "page,page,widget,widget" },
      },
      "a link that a tooltip renders into": {
        render: () =>
          providerOf(page, () => [
            providerOf(widget, () =>
              withDirectives(h("a", { "data-testid": "with a tooltip" }), [
                [vTooltip],
                [vLink, ABOUT],
              ]),
            ),
            providerOf(page, () => h(Card)),
          ]),
        expected: { "with a tooltip": "widget" },
      },
      "a grid cell, which the grid mounts in an app of its own": {
        render: () =>
          providerOf(page, () => [
            h(GridCell, null, { default: () => link("cell") }),
            h(Widget),
          ]),
        expected: { cell: "page" },
      },
      "a widget written in the slot of a grid cell": {
        render: () =>
          providerOf(page, () => [
            h(GridCell, null, {
              default: () => providerOf(widget, () => link("widget cell")),
            }),
            h(Widget),
          ]),
        expected: { "widget cell": "widget" },
      },
      "a card around a widget, clicked inside the widget": {
        render: () =>
          providerOf(page, () => [
            withDirectives(
              h("div", [
                providerOf(widget, () =>
                  h("button", { "data-testid": "inside the card" }),
                ),
              ]),
              [[vLink, ABOUT]],
            ),
          ]),
        expected: { "inside the card": "page" },
      },
      "a directive of the application that hands v-link an element and a value":
        {
          render: () =>
            providerOf(page, () => [
              withDirectives(h("a", { "data-testid": "own directive" }), [
                [vGo, "about"],
              ]),
              h(Widget),
            ]),
          expected: { "own directive": "page" },
        },
      "a component that provides RouterKey itself": {
        render: () =>
          providerOf(page, () => [
            h(
              defineComponent({
                setup: (_props, { slots }) => {
                  provide(RouterKey, widget);

                  return () => h("div", slots.default?.());
                },
              }),
              null,
              { default: () => link("provided") },
            ),
          ]),
        expected: { provided: "widget" },
      },
    };

    it.each(Object.keys(layouts))("%s", async (name) => {
      const { render, expected } = layouts[name];

      mountPage(render);
      await flushPromises();

      const actual = Object.fromEntries(
        Object.keys(expected).map((id) => [id, navigatedBy(id).join(",")]),
      );

      expect(actual).toStrictEqual(expected);
    });

    it("Enter navigates the router a click does", () => {
      mountPage(() => providerOf(page, () => [link("header"), h(Widget)]));

      expect(navigatedBy("header", "Enter")).toStrictEqual(["page"]);
      expect(navigatedBy("in the widget", "Enter")).toStrictEqual(["widget"]);
    });

    it("the router of createRouterPlugin, beside a widget and a modal that provides RouterKey itself, also for a component with a static root in a modal", () => {
      const Modal = defineComponent({
        setup: (_props, { slots }) => {
          provide(RouterKey, widget);

          return () => slots.default?.();
        },
      });

      mountPage(
        () => [
          link("header"),
          h(() => link("functional")),
          h(Widget),
          h(Teleport, { to: "body" }, [
            h(Modal, null, { default: () => link("in the modal") }),
            withDirectives(
              h(() => cloneVNode(STATIC)),
              [[vLink, ABOUT]],
            ),
          ]),
        ],
        [createRouterPlugin(page)],
      );

      expect(navigatedBy("header")).toStrictEqual(["page"]);
      expect(navigatedBy("functional")).toStrictEqual(["page"]);
      expect(navigatedBy("in the widget")).toStrictEqual(["widget"]);
      expect(navigatedBy("in the modal")).toStrictEqual(["widget"]);
      expect(navigatedBy("static")).toStrictEqual(["page"]);
    });

    it.each([
      { after: "the widget mounts", widgetShown: true },
      { after: "the kept-alive widget is switched away", widgetShown: false },
    ])(
      "a header after $after, with the value it had and with a new one",
      async ({ widgetShown }) => {
        const shown = ref(!widgetShown);
        const target = shallowRef<LinkDirectiveValue>({ name: "home" });
        const widgets = () =>
          document.querySelectorAll('[data-testid="in the widget"]');

        mountPage(() =>
          providerOf(page, () => [
            link("header", target.value),
            h(KeepAlive, null, {
              default: () => (shown.value ? h(Widget) : h(Card)),
            }),
          ]),
        );

        expect(widgets()).toHaveLength(widgetShown ? 0 : 1);

        shown.value = widgetShown;
        await nextTick();

        expect(widgets()).toHaveLength(widgetShown ? 1 : 0);
        expect(navigatedBy("header")).toStrictEqual(["page"]);
        expect(page.navigate).toHaveBeenCalledWith("home", {}, undefined, {});

        target.value = { name: "about" };
        await nextTick();

        expect(navigatedBy("header")).toStrictEqual(["page"]);
        expect(page.navigate).toHaveBeenCalledWith("about", {}, undefined, {});
      },
    );

    it("a link that mounts while its <KeepAlive> branch sleeps, once the branch wakes", async () => {
      const shown = ref(true);
      const loaded = ref(false);
      let shownAtMount: boolean | undefined;

      const Late = defineComponent({
        setup() {
          onMounted(() => {
            shownAtMount = shown.value;
          });

          return () => null;
        },
      });

      mountPage(() =>
        providerOf(page, () => [
          h(KeepAlive, null, {
            default: () =>
              shown.value
                ? h(Card, null, {
                    default: () =>
                      loaded.value ? [link("late"), h(Late)] : null,
                  })
                : h("i"),
          }),
          h(Widget),
        ]),
      );
      shown.value = false;
      await nextTick();
      loaded.value = true;
      await nextTick();
      shown.value = true;
      await nextTick();

      expect(shownAtMount).toBe(false);
      expect(navigatedBy("late")).toStrictEqual(["page"]);
    });

    it("a page that hydrates while a <Suspense> on it waits", async () => {
      let onServer = true;
      let waits = false;
      const Slow = defineComponent({
        setup() {
          if (onServer) {
            return () => h("p", "slow");
          }

          waits = true;

          return new Promise<() => VNode>(() => {});
        },
      });
      const App = defineComponent({
        setup: () => () =>
          providerOf(page, () => [
            link("header"),
            h(Suspense, null, { default: () => h(Slow) }),
            h(Widget),
          ]),
      });
      const host = document.createElement("div");

      document.body.append(host);
      vi.stubGlobal("document", undefined);
      host.innerHTML = await renderToString(createSSRApp(App));
      vi.unstubAllGlobals();
      onServer = false;

      const header = host.querySelector("a");
      const app = createSSRApp(App);

      onTestFinished(() => {
        app.unmount();
        host.remove();
      });
      app.mount(host);

      expect(host.querySelector("a")).toBe(header);
      expect(waits).toBe(true);
      expect(navigatedBy("header")).toStrictEqual(["page"]);
    });

    const asleep: {
      where: string;
      content: (shown: Ref<boolean>) => VNode;
      expected?: string;
    }[] = [
      {
        where: "a provider around the animation",
        content: (shown) => {
          const Step = defineComponent({
            setup: () => () => h("p", [link("leaving")]),
          });

          return providerOf(widget, () =>
            playedOut(shown.value ? h(Step) : h("i")),
          );
        },
      },
      {
        where: "a provider around the animation, the link written above it",
        content: (shown) =>
          providerOf(widget, () =>
            playedOut(
              shown.value
                ? h(Card, null, { default: () => link("leaving") })
                : h("i"),
            ),
          ),
      },
      {
        where: "a provider inside the page",
        content: (shown) => {
          const Step = defineComponent({
            setup: (_props, { slots }) => {
              return () => providerOf(widget, () => h("p", slots.default?.()));
            },
          });

          return playedOut(
            shown.value
              ? h(Step, null, { default: () => link("leaving") })
              : h("i"),
          );
        },
      },
      {
        where: "an element of the page that a tooltip renders into",
        content: (shown) =>
          providerOf(widget, () =>
            playedOut(
              shown.value
                ? h(Card, null, {
                    default: () =>
                      withDirectives(h("span", [link("leaving")]), [
                        [vTooltip],
                      ]),
                  })
                : h("i"),
            ),
          ),
      },
      {
        where: "the animation right in a <Teleport>",
        content: (shown) =>
          h(Teleport, { to: "body" }, [
            playedOut(
              shown.value
                ? h(Card, null, { default: () => link("leaving") })
                : h("i"),
            ),
          ]),
        expected: "page",
      },
      {
        where: "a modal of a widget, as another modal opens over it",
        content: (shown) =>
          h(Fragment, null, [
            shown.value ? null : h(Teleport, { to: "body" }, [h(Card)]),
            providerOf(widget, () =>
              h(Teleport, { to: "body" }, [
                playedOut(
                  shown.value
                    ? h(Card, null, { default: () => link("leaving") })
                    : h("i"),
                ),
              ]),
            ),
          ]),
      },
      {
        where: "a page of a widget between two others with a <KeepAlive>",
        content: (shown) => {
          const Playing = defineComponent({
            setup: () => () =>
              providerOf(widget, () =>
                playedOut(
                  shown.value
                    ? h(Card, null, { default: () => link("leaving") })
                    : h("i"),
                ),
              ),
          });
          const Other = defineComponent({
            setup: () => () =>
              providerOf(page, () => h(KeepAlive, null, [h(Card)])),
          });

          return h(Fragment, null, [h(Other), h(Playing), h(Other)]);
        },
      },
    ];

    // The second click of a double click finds the link here: the first one
    // started the animation, and the page it plays out has left the rendered tree.
    describe.each<{
      at: string;
      show: (content: () => VNode[]) => void;
    }>([
      {
        at: "in an element of the page",
        show: (content) => {
          mountPage(() => providerOf(page, () => h("main", content())));
        },
      },
      {
        at: "right in the container of an app with createRouterPlugin",
        show: (content) => {
          mountPage(content, [createRouterPlugin(page)]);
        },
      },
    ])(
      "a kept-alive page that a <Transition> is playing out $at",
      ({ show }) => {
        it.each(asleep)("$where", async ({ content, expected = "widget" }) => {
          const shown = ref(true);
          // A provider with the router that would be wrong, on both sides.
          const beside = () =>
            providerOf(expected === "page" ? widget : page, () => h(Card));

          show(() => [beside(), content(shown), beside()]);
          shown.value = false;
          await nextTick();

          expect(startedToLeave).toHaveBeenCalledTimes(1);
          expect(document.querySelector("i")).toBeNull();
          expect(navigatedBy("leaving")).toStrictEqual([expected]);
        });
      },
    );

    it("a link whose own handler puts its page to sleep", () => {
      const Page = defineComponent({
        setup() {
          const shown = ref(true);
          const instance = getCurrentInstance()!;

          // A browser lets Vue render before the next listener of the click runs.
          // jsdom does not, so the handler renders at once.
          const leave = () => {
            shown.value = false;
            instance.update();
          };

          return () => [
            providerOf(widget, () =>
              h(KeepAlive, null, [
                shown.value
                  ? h(Card, null, {
                      default: () =>
                        withDirectives(
                          h("a", { "data-testid": "step", onClick: leave }),
                          [[vLink, ABOUT]],
                        ),
                    })
                  : h("i"),
              ]),
            ),
            providerOf(page, () => h(Card)),
          ];
        },
      });

      mountPage(() => providerOf(page, () => h(Page)));

      expect(navigatedBy("step")).toStrictEqual(["widget"]);
      expect(document.querySelector('[data-testid="step"]')).toBeNull();
    });

    // Vue marks the near end since 3.4.32; the package supports 3.3 too.
    it("a <Teleport> on a Vue that marks only its far end", () => {
      let modal: VNode | undefined;

      mountPage(() =>
        providerOf(page, () => {
          modal = h(Teleport, { to: "body" }, [link("modal")]);

          return [modal, h(Widget)];
        }),
      );

      const { targetStart } = modal!;

      modal!.targetStart = null;

      const navigated = navigatedBy("modal");

      // This Vue needs it to unmount the modal.
      modal!.targetStart = targetStart;

      expect(targetStart).not.toBeNull();
      expect(navigated).toStrictEqual(["page"]);
    });

    it("a link in a form that is not on the page and has a field named host", () => {
      const form = document.createElement("form");
      const app = createApp({
        render: () => providerOf(page, () => [h("input"), link("in the form")]),
      });

      // A browser answers with the field of that name; jsdom does not.
      Object.defineProperty(form, "host", {
        get: () => form.querySelector("input"),
      });
      onTestFinished(() => {
        app.unmount();
      });
      app.mount(form);

      expect(navigatedBy("in the form", undefined, form)).toStrictEqual([
        "page",
      ]);
    });

    it("an app without a router, right in a component that provides RouterKey itself", async () => {
      const Panel = defineComponent({
        setup() {
          provide(RouterKey, widget);

          return () =>
            h(Island, {
              create: () => createApp({ render: () => link("panel") }),
            });
        },
      });

      mountPage(() => providerOf(page, () => h("main", [h(Panel)])));
      await nextTick();

      expect(navigatedBy("panel")).toStrictEqual(["widget"]);
    });

    it("a slot that a component elsewhere in the tree shows", () => {
      const { Portal, Outlet } = createPortal(Card);
      const Page = defineComponent({
        setup: () => () => h(Portal, null, { default: () => link("shown") }),
      });

      mountPage(() => [
        providerOf(page, () => h(Page)),
        providerOf(widget, () => h(Outlet)),
      ]);

      expect(navigatedBy("shown")).toStrictEqual(["widget"]);
    });

    it("a modal that a component right in an app with createRouterPlugin shows for a page of a widget", () => {
      const { Portal, Outlet } = createPortal(
        defineComponent({
          setup: (_props, { slots }) => {
            return () => h(Teleport, { to: "body" }, slots.default!());
          },
        }),
      );
      const Page = defineComponent({
        setup: () => () => h(Portal, null, { default: () => link("modal") }),
      });

      mountPage(
        () => [providerOf(widget, () => h(Page)), h(Outlet)],
        [createRouterPlugin(page)],
      );

      expect(navigatedBy("modal")).toStrictEqual(["page"]);
    });

    // `useRouter()` finds no router in the content of a bare `render()`; a v-link
    // takes the one that its author had above.
    it.each<{ where: string; container: () => HTMLElement }>([
      { where: "outside the app", container: () => boxIn(document.body) },
      {
        where: "in an element of another provider",
        container: () => boxIn(document.querySelector("main")!),
      },
    ])(
      "a slot that a library renders $where: the router of the component that wrote it",
      async ({ container }) => {
        const Author = defineComponent({
          setup: () => () =>
            h(Overlay, { container }, { default: () => link("overlay") }),
        });

        mountPage(() => [
          providerOf(widget, () => h(Author)),
          providerOf(page, () => h("main")),
        ]);
        await nextTick();

        expect(navigatedBy("overlay")).toStrictEqual(["widget"]);
      },
    );

    it("an element that a component of another provider takes over with the same value", async () => {
      const container = boxIn(document.body);
      const Toast = defineComponent({
        setup(_props, { slots }) {
          onMounted(() => {
            render(h("div", slots.default?.()), container);
          });

          return () => null;
        },
      });
      const Author = defineComponent({
        setup: () => () => h(Toast, null, { default: () => link("toast") }),
      });
      const takenOver = ref(false);

      onTestFinished(() => {
        render(null, container);
        container.remove();
      });
      mountPage(() => [
        providerOf(widget, () => (takenOver.value ? h(Author) : null)),
        providerOf(page, () => h(Author)),
      ]);
      await nextTick();

      const element = container.querySelector("a");

      expect(navigatedBy("toast")).toStrictEqual(["page"]);

      takenOver.value = true;
      await nextTick();

      expect(container.querySelector("a")).toBe(element);
      expect(navigatedBy("toast")).toStrictEqual(["widget"]);
    });

    it.each<{
      of: string;
      expected: string;
      create: () => App;
      inShadow?: boolean;
    }>([
      {
        of: "an app without a router: the router of the provider around it",
        expected: "page",
        create: () => createApp({ render: () => link("island") }),
      },
      {
        of: "an app without a router in a shadow root, with a widget beside the root: the router of the provider around it",
        expected: "page",
        create: () => createApp({ render: () => link("island") }),
        inShadow: true,
      },
      {
        of: "an app with a provider beside the link: the router mounted last before it",
        expected: "widget",
        create: () => createApp({ render: () => [link("island"), h(Widget)] }),
      },
      {
        of: "an app whose own provider has unmounted: the router of the provider around it",
        expected: "page",
        create: () => {
          const shown = ref(true);

          return createApp({
            mounted: () => {
              shown.value = false;
            },
            render: () => [link("island"), shown.value ? h(Widget) : null],
          });
        },
      },
      {
        of: "an app with createRouterPlugin: its own router",
        expected: "widget",
        create: () =>
          createApp({ render: () => link("island") }).use(
            createRouterPlugin(widget),
          ),
      },
      {
        of: "an app with createRouterPlugin, whose page a <Transition> plays out: its own router",
        expected: "widget",
        create: () => {
          const shown = ref(true);

          return createApp({
            mounted: () => {
              shown.value = false;
            },
            render: () =>
              playedOut(
                shown.value
                  ? h(Card, null, { default: () => link("island") })
                  : h("i"),
              ),
          }).use(createRouterPlugin(widget));
        },
      },
    ])(
      "in an element of the page, $of",
      async ({ create, inShadow, expected }) => {
        let root: ParentNode = document;
        const into = (host: HTMLElement) => {
          root = inShadow ? host.attachShadow({ mode: "open" }) : host;

          return root as Element;
        };

        mountPage(() =>
          providerOf(widget, () =>
            h("main", [
              providerOf(page, () => [
                h(Island, { create, into }, () =>
                  inShadow ? h(Widget) : undefined,
                ),
                h(Widget),
              ]),
            ]),
          ),
        );
        await nextTick();

        expect(navigatedBy("island", undefined, root)).toStrictEqual([
          expected,
        ]);
      },
    );
  });

  describe("invalid binding values", () => {
    it.each([
      [null, "received null/undefined value"],
      [undefined, "received null/undefined value"],
      [{}, "value is missing a string `name` field"],
      [{ name: 42 }, "value is missing a string `name` field"],
    ])(
      "logs, still marks the element as a link, and wires no navigation for %o",
      (value, reason) => {
        const consoleError = vi
          .spyOn(console, "error")
          .mockImplementation(() => {});

        vi.spyOn(router, "navigate");

        const { element } = mountVLink(router, value as BindingValue);

        expect(consoleError).toHaveBeenCalledWith(
          `[real-router] v-link directive ${reason}. The element will not be wired for navigation.`,
        );
        expect(element.style.cursor).toBe("pointer");
        expect(element.getAttribute("role")).toBe("link");

        click(element);
        pressKey(element, "Enter");

        expect(router.navigate).not.toHaveBeenCalled();

        consoleError.mockRestore();
      },
    );

    it("a value switched to null logs and leaves the element unwired", async () => {
      const consoleError = vi
        .spyOn(console, "error")
        .mockImplementation(() => {});

      vi.spyOn(router, "navigate");

      const { element, setValue } = mountVLink(router, {
        name: "one-more-test",
      });

      await setValue(null);

      expect(consoleError).toHaveBeenCalledWith(
        "[real-router] v-link directive received null/undefined value. The element will not be wired for navigation.",
      );

      click(element);

      expect(router.navigate).not.toHaveBeenCalled();

      consoleError.mockRestore();
    });

    it("a value that becomes a route, null and a route again navigates while it is a route, once a click", async () => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      vi.spyOn(router, "navigate");

      const { element, setValue } = mountVLink(router, null);
      const clicks: number[] = [];

      for (const value of [{ name: "about" }, null, { name: "home" }]) {
        await setValue(value);
        vi.mocked(router.navigate).mockClear();
        click(element);
        clicks.push(vi.mocked(router.navigate).mock.calls.length);
      }

      expect(clicks).toStrictEqual([1, 0, 1]);
    });

    // Vue rethrows an error of a directive hook in development.
    it("unmounts an element left unwired", () => {
      vi.spyOn(console, "error").mockImplementation(() => {});

      const { wrapper } = mountVLink(router, null);

      expect(() => {
        wrapper.unmount();
      }).not.toThrow();
    });
  });

  describe("the element", () => {
    it("gives a div role=link, tabindex=0 and a pointer cursor", () => {
      const { element } = mountVLink(router, { name: "test" });

      expect(element.getAttribute("role")).toBe("link");
      expect(element.getAttribute("tabindex")).toBe("0");
      expect(element.style.cursor).toBe("pointer");
    });

    it.each(["a", "button"])("gives a <%s> no role", (tag) => {
      const { element } = mountVLink(router, { name: "test" }, { tag });

      expect(element.getAttribute("role")).toBeNull();
    });

    it("keeps a role and a tabindex the element already has", () => {
      const { element } = mountVLink(
        router,
        { name: "test" },
        { attrs: { role: "button", tabindex: "1" } },
      );

      expect(element.getAttribute("role")).toBe("button");
      expect(element.getAttribute("tabindex")).toBe("1");
    });
  });

  describe("activation", () => {
    it.each(["div", "a", "button"])(
      "a click on a <%s> navigates with the value's name and empty params and options",
      (tag) => {
        vi.spyOn(router, "navigate");

        const { element } = mountVLink(
          router,
          { name: "one-more-test" },
          { tag },
        );

        const event = click(element);

        expect(event.defaultPrevented).toBe(true);
        expect(router.navigate).toHaveBeenCalledWith(
          "one-more-test",
          {},
          undefined,
          {},
        );
      },
    );

    it("passes the value's params and options to the navigation", () => {
      vi.spyOn(router, "navigate");

      const { element } = mountVLink(router, {
        name: "users.view",
        params: { id: "1" },
        options: { replace: true },
      });

      click(element);

      expect(router.navigate).toHaveBeenCalledWith(
        "users.view",
        { id: "1" },
        undefined,
        { replace: true },
      );
    });

    it.each(["_blank", "_BLANK", "_top", "_parent", "_unfencedTop", "myframe"])(
      "leaves the click to the browser when the anchor targets %s (#1834)",
      (target) => {
        vi.spyOn(router, "navigate");

        const { element } = mountVLink(
          router,
          { name: "one-more-test" },
          { tag: "a", attrs: { href: "/test", target } },
        );

        const event = click(element);

        expect(event.defaultPrevented).toBe(false);
        expect(router.navigate).not.toHaveBeenCalled();
      },
    );

    // Controls: an anchor naming the CURRENT browsing context navigates in-app,
    // and so does a non-anchor carrying the attribute, because `target` has no
    // browsing-context meaning off an `<a>`.
    it.each([
      { tag: "a", attrs: { href: "/test" } },
      { tag: "a", attrs: { target: "" } },
      { tag: "a", attrs: { target: "_self" } },
      { tag: "div", attrs: { target: "_blank" } },
      { tag: "button", attrs: { target: "_blank" } },
    ])("navigates in-app on <$tag $attrs> (#1834)", ({ tag, attrs }) => {
      vi.spyOn(router, "navigate");

      const { element } = mountVLink(
        router,
        { name: "one-more-test" },
        { tag, attrs },
      );

      const event = click(element);

      expect(event.defaultPrevented).toBe(true);
      expect(router.navigate).toHaveBeenCalledTimes(1);
    });

    it.each([
      { button: 2 },
      { ctrlKey: true },
      { metaKey: true },
      { shiftKey: true },
      { altKey: true },
    ])("leaves a click with %o to the browser", (init) => {
      vi.spyOn(router, "navigate");

      const { element } = mountVLink(router, { name: "one-more-test" });

      const event = click(element, init);

      expect(event.defaultPrevented).toBe(false);
      expect(router.navigate).not.toHaveBeenCalled();
    });

    it("Enter on a div navigates with the value's params", () => {
      vi.spyOn(router, "navigate");

      const { element } = mountVLink(router, {
        name: "users.view",
        params: { id: "1" },
      });

      pressKey(element, "Enter");

      expect(router.navigate).toHaveBeenCalledWith(
        "users.view",
        { id: "1" },
        undefined,
        {},
      );
    });

    // Between two listeners of one click a browser lets Vue render, and Vue calls
    // the hooks of the directive. jsdom does not, so the handlers call them.
    describe("a handler that runs before the navigation", () => {
      const HOME: LinkDirectiveValue = { name: "home" };
      const giveHome = (element: HTMLElement) => {
        hooks.updated(element, { value: HOME, oldValue: ABOUT });
      };
      const takeOff = (element: HTMLElement) => {
        hooks.beforeUnmount(element);
        element.remove();
      };

      it.each<{
        on: "the link" | "its child";
        does: string;
        value?: LinkDirectiveValue | null;
        change: (element: HTMLElement, event: Event) => void;
        to: string[];
      }>([
        {
          on: "the link",
          does: "gives it a new value",
          change: giveHome,
          to: ["about"],
        },
        {
          on: "the link",
          does: "gives it a value in place of null",
          value: null,
          change: giveHome,
          to: [],
        },
        {
          on: "the link",
          does: "takes its route away",
          change: (element) => {
            hooks.updated(element, { value: null, oldValue: ABOUT });
          },
          to: [],
        },
        {
          on: "the link",
          does: "takes it off the page",
          change: takeOff,
          to: ["about"],
        },
        {
          on: "the link",
          does: "stops the click",
          change: (_element, event) => {
            stop(event);
          },
          to: ["about"],
        },
        {
          on: "the link",
          does: "sends it to a new tab",
          change: (element) => {
            element.setAttribute("target", "_blank");
          },
          to: [],
        },
        {
          on: "its child",
          does: "gives the link a new value",
          change: giveHome,
          to: ["home"],
        },
        {
          on: "its child",
          does: "gives the link a value in place of null",
          value: null,
          change: giveHome,
          to: ["home"],
        },
        {
          on: "its child",
          does: "stops the click",
          change: (_element, event) => {
            stop(event);
          },
          to: [],
        },
        {
          on: "its child",
          does: "takes the link off the page",
          change: takeOff,
          to: [],
        },
      ])(
        "on $on, that $does: the click navigates to $to",
        ({ on, value = ABOUT, change, to }) => {
          vi.spyOn(console, "error").mockImplementation(() => {});
          vi.spyOn(router, "navigate");

          const { element } = mountVLink(router, value, {
            tag: "a",
            attrs: {
              onClick: (event: Event) => {
                if (on === "the link") {
                  change(element, event);
                }
              },
            },
          });
          const child = document.createElement("b");

          child.addEventListener("click", (event) => {
            if (on === "its child") {
              change(element, event);
            }
          });
          element.append(child);

          const event = click(child);

          expect(
            vi.mocked(router.navigate).mock.calls.map(([name]) => name),
          ).toStrictEqual(to);
          expect(event.defaultPrevented).toBe(to.length > 0);
        },
      );

      // The browser follows an `<a href>` off the page too, unless it leads nowhere.
      it.each([
        { href: "/about", to: ["about"] },
        { href: "#", to: [] },
        { href: "javascript:", to: [] },
      ])(
        "on its child, that takes the link (href: $href) off the page: the click navigates to $to",
        ({ href, to }) => {
          vi.spyOn(router, "navigate");

          const { element } = mountVLink(router, ABOUT, {
            tag: "a",
            attrs: { href },
          });
          const child = document.createElement("b");

          child.addEventListener("click", () => {
            takeOff(element);
          });
          element.append(child);

          const event = click(child);

          expect(openedBy(router)).toStrictEqual(to);
          expect(event.defaultPrevented).toBe(to.length > 0);
        },
      );

      it("on a link, that clicks another link: both navigate, the other one first", () => {
        vi.spyOn(router, "navigate");

        const { element: other } = mountVLink(router, HOME);
        const { element } = mountVLink(router, ABOUT, {
          attrs: {
            onClick: () => {
              click(other);
            },
          },
        });

        click(element);

        expect(
          vi.mocked(router.navigate).mock.calls.map(([name]) => name),
        ).toStrictEqual(["home", "about"]);
      });

      it("on an element around a link, that makes the element a link again: the link alone navigates", async () => {
        vi.spyOn(console, "error").mockImplementation(() => {});
        vi.spyOn(router, "navigate");

        const { element: around, setValue } = mountVLink(router, HOME, {
          attrs: {
            onClick: () => {
              giveHome(around);
            },
          },
        });
        const { element } = mountVLink(router, ABOUT);

        await setValue(null);
        around.append(element);
        click(element);

        expect(
          vi.mocked(router.navigate).mock.calls.map(([name]) => name),
        ).toStrictEqual(["about"]);
      });
    });

    // A card that is a link to "about". Of the links that a click or Enter comes
    // to, the one nearest to it takes it, or leaves it to the browser.
    describe("what is inside a link", () => {
      const HOME: LinkDirectiveValue = { name: "home" };

      function mountCard(content: () => VNode): HTMLElement {
        mountPage(() =>
          providerOf(router, () =>
            withDirectives(h("div", [content()]), [[vLink, ABOUT]]),
          ),
        );
        vi.spyOn(router, "navigate");

        return document.querySelector<HTMLElement>("[data-testid='inside']")!;
      }

      const inside = { "data-testid": "inside" };

      it.each<{ what: string; content: () => VNode; to: string[] }>([
        {
          what: "a button",
          content: () => h("button", inside),
          to: ["about"],
        },
        {
          what: "a button that calls the click off",
          content: () => h("button", { ...inside, onClick: callOff }),
          to: [],
        },
        {
          what: "a button that is a link",
          content: () => withDirectives(h("button", inside), [[vLink, HOME]]),
          to: ["home"],
        },
        {
          what: "a <Link>",
          content: () => h(Link, { ...inside, routeName: "home" }),
          to: ["home"],
        },
        {
          what: "an <a href>",
          content: () => h("a", { ...inside, href: "/home" }),
          to: ["about"],
        },
        {
          what: "an <a> to a new tab that has no href",
          content: () => h("a", { ...inside, target: "_blank" }),
          to: ["about"],
        },
      ])("a click on $what opens $to", ({ content, to }) => {
        const event = click(mountCard(content));

        expect(openedBy(router)).toStrictEqual(to);
        // The browser follows no link that the page has dealt with.
        expect(event.defaultPrevented).toBe(true);
      });

      const toNewTab = { href: "/home", target: "_blank" };

      it.each<{ what: string; content: () => VNode }>([
        {
          what: "an <a href> to a new tab",
          content: () => h("a", toNewTab, h("b", inside)),
        },
        {
          what: "a v-link to a new tab",
          content: () =>
            withDirectives(h("a", toNewTab, h("b", inside)), [[vLink, HOME]]),
        },
        {
          what: "a <Link> to a new tab",
          content: () =>
            h(Link, { routeName: "home", target: "_blank" }, () =>
              h("b", inside),
            ),
        },
        {
          what: "an <a href> of a drawing to a new tab",
          content: () => h("svg", h("a", toNewTab, h("text", inside))),
        },
        {
          what: "an <area> to a new tab",
          content: () => h("map", h("area", { ...inside, ...toNewTab })),
        },
      ])("a click on $what is left to the browser", ({ content }) => {
        const event = click(mountCard(content));

        expect(openedBy(router)).toStrictEqual([]);
        expect(event.defaultPrevented).toBe(false);
      });

      it.each(["button", "input", "a"])(
        "Enter in a <%s> is left to it",
        (tag) => {
          const event = pressKey(
            mountCard(() => h(tag, { ...inside, href: "/home" })),
            "Enter",
          );

          expect(openedBy(router)).toStrictEqual([]);
          expect(event.defaultPrevented).toBe(false);
        },
      );
    });

    it.each(["_self", "_blank"])(
      "a click on a v-link inside a <Link target=%s> opens the inner route alone",
      (target) => {
        mountPage(() =>
          providerOf(router, () =>
            h(Link, { routeName: "about", target }, () =>
              withDirectives(h("button"), [[vLink, { name: "home" }]]),
            ),
          ),
        );
        vi.spyOn(router, "navigate");

        const event = click(document.querySelector("button")!);

        expect(openedBy(router)).toStrictEqual(["home"]);
        // The browser would follow the `<a href>` around it.
        expect(event.defaultPrevented).toBe(true);
      },
    );

    // Firefox clicks the `<a href>` around a focused element for Enter, unless the
    // key is prevented.
    it.each([
      { around: "div", closes: false, prevented: false },
      { around: "a", closes: false, prevented: true },
      { around: "a", closes: true, prevented: true },
    ])(
      "Enter on a v-link in <$around href> (its handler closes it: $closes): the key is prevented: $prevented",
      ({ around, closes, prevented }) => {
        const onKeydown = ({ currentTarget }: KeyboardEvent) => {
          if (closes) {
            (currentTarget as HTMLElement).remove();
          }
        };

        mountPage(() =>
          providerOf(router, () =>
            h(around, { href: "/home" }, [
              withDirectives(h("div", { "data-testid": "link", onKeydown }), [
                [vLink, ABOUT],
              ]),
            ]),
          ),
        );
        vi.spyOn(router, "navigate");

        const event = pressKey(
          document.querySelector<HTMLElement>("[data-testid='link']")!,
          "Enter",
        );

        expect(openedBy(router)).toStrictEqual(["about"]);
        expect(event.defaultPrevented).toBe(prevented);
      },
    );

    it("a handler of the link itself calls the click off", () => {
      vi.spyOn(router, "navigate");

      const { element } = mountVLink(router, ABOUT, {
        attrs: { onClick: callOff },
      });

      click(element);

      expect(router.navigate).not.toHaveBeenCalled();
    });

    it("a handler of the link itself calls Enter off", () => {
      vi.spyOn(router, "navigate");

      const { element } = mountVLink(router, ABOUT, {
        attrs: { onKeydown: callOff },
      });

      pressKey(element, "Enter");

      expect(router.navigate).not.toHaveBeenCalled();
    });

    // The router refuses to navigate to the state it shows; the directive
    // settles the refusal and reports nothing of its own.
    it.each([
      ["click", (element: HTMLElement) => click(element)],
      [
        "Enter",
        (element: HTMLElement) => {
          pressKey(element, "Enter");
        },
      ],
    ])(
      "a %s on a v-link to the route shown leaves the router's refusal settled",
      async (_how, activate) => {
        vi.spyOn(router, "navigate");

        const { element } = mountVLink(router, { name: "test" });

        activate(element);

        expect(router.navigate).toHaveBeenCalledTimes(1);
        await expect(
          vi.mocked(router.navigate).mock.results[0].value,
        ).rejects.toMatchObject({ code: errorCodes.SAME_STATES });
      },
    );

    it.each([" ", "Space", "a"])("the %o key does not navigate", (key) => {
      vi.spyOn(router, "navigate");

      const { element } = mountVLink(router, { name: "one-more-test" });

      pressKey(element, key);

      expect(router.navigate).not.toHaveBeenCalled();
    });

    // The browser clicks these elements for Enter, unless the key is prevented,
    // and the click navigates: a navigation from the key would be a second one.
    it.each([
      { tag: "button", attrs: {} },
      { tag: "input", attrs: { type: "button" } },
      { tag: "input", attrs: { type: "color" } },
      { tag: "input", attrs: { type: "file" } },
      { tag: "input", attrs: { type: "image" } },
      { tag: "input", attrs: { type: "reset" } },
      { tag: "input", attrs: { type: "submit" } },
      { tag: "a", attrs: { href: "/about" } },
      { tag: "area", attrs: { href: "/about" } },
    ])(
      "Enter on <$tag $attrs> does not navigate from the key",
      ({ tag, attrs }) => {
        vi.spyOn(router, "navigate");

        const { element } = mountVLink(router, ABOUT, { tag, attrs });

        const event = pressKey(element, "Enter");

        expect(router.navigate).not.toHaveBeenCalled();
        expect(event.defaultPrevented).toBe(false);
      },
    );

    it.each([
      { tag: "input", attrs: { readonly: true } },
      { tag: "input", attrs: { type: "checkbox" } },
      { tag: "a", attrs: {} },
      { tag: "area", attrs: {} },
    ])(
      "Enter on <$tag $attrs>, which the browser does not click, navigates",
      ({ tag, attrs }) => {
        vi.spyOn(router, "navigate");

        const { element } = mountVLink(router, ABOUT, { tag, attrs });

        pressKey(element, "Enter");

        expect(openedBy(router)).toStrictEqual(["about"]);
      },
    );

    // The browser clicks the first `<summary>` of a `<details>`.
    it.each([
      { around: "details", before: "", to: [] },
      { around: "details", before: "<summary></summary>", to: ["about"] },
      { around: "div", before: "", to: ["about"] },
    ])(
      "Enter on a <summary> in a <$around>, after '$before', navigates to $to",
      ({ around, before, to }) => {
        vi.spyOn(router, "navigate");

        const { element } = mountVLink(router, ABOUT, { tag: "summary" });
        const parent = document.createElement(around);

        parent.innerHTML = before;
        parent.append(element);
        pressKey(element, "Enter");

        expect(openedBy(router)).toStrictEqual(to);
      },
    );

    // A button of a component library is a custom element with a `<button>` inside,
    // which the browser clicks.
    it("Enter in the shadow root of the link is left to it, a click navigates", () => {
      vi.spyOn(router, "navigate");

      const { element } = mountVLink(router, ABOUT, { tag: "x-button" });
      const button = document.createElement("button");
      const init = { bubbles: true, cancelable: true, composed: true };

      element.attachShadow({ mode: "open" }).append(button);
      button.dispatchEvent(
        new KeyboardEvent("keydown", { ...init, key: "Enter" }),
      );

      expect(openedBy(router)).toStrictEqual([]);

      button.dispatchEvent(new MouseEvent("click", init));

      expect(openedBy(router)).toStrictEqual(["about"]);
    });

    it("Enter on an anchor targeting another context leaves the activation to the browser (#1834)", () => {
      vi.spyOn(router, "navigate");

      const { element } = mountVLink(
        router,
        { name: "one-more-test" },
        { tag: "a", attrs: { href: "/test", target: "_blank" } },
      );

      pressKey(element, "Enter");

      expect(router.navigate).not.toHaveBeenCalled();
    });

    it.each([
      { tag: "a", attrs: { target: "_self" } },
      { tag: "div", attrs: { target: "_blank" } },
    ])("Enter still navigates on <$tag $attrs> (#1834)", ({ tag, attrs }) => {
      vi.spyOn(router, "navigate");

      const { element } = mountVLink(
        router,
        { name: "one-more-test" },
        { tag, attrs },
      );

      pressKey(element, "Enter");

      expect(router.navigate).toHaveBeenCalledTimes(1);
    });
  });

  describe("updates and unmount", () => {
    it("a new value rebinds the click to it", async () => {
      vi.spyOn(router, "navigate");

      const { element, setValue } = mountVLink(router, { name: "home" });

      click(element);

      expect(router.navigate).toHaveBeenLastCalledWith(
        "home",
        {},
        undefined,
        {},
      );

      await setValue({ name: "users.view", params: { id: "42" } });
      click(element);

      expect(router.navigate).toHaveBeenCalledTimes(2);
      expect(router.navigate).toHaveBeenLastCalledWith(
        "users.view",
        { id: "42" },
        undefined,
        {},
      );
    });

    // Vue runs `updated` on every re-render of the element, the value the same
    // or not.
    it("a re-render, with the same value or a new one, neither removes nor adds a listener", async () => {
      const { element, rerender, setValue } = mountVLink(router, {
        name: "home",
      });
      const removeEventListener = vi.spyOn(element, "removeEventListener");
      const addEventListener = vi.spyOn(element, "addEventListener");

      await rerender();
      await setValue({ name: "about" });

      expect(element.dataset.renders).toBe("1");
      expect(removeEventListener).not.toHaveBeenCalled();
      expect(addEventListener).not.toHaveBeenCalled();
    });

    it.each(["mounted", "updated"] as const)(
      "a directive of the application that calls %s alone, on each render, makes a link that navigates once a click",
      async (hook) => {
        const renders = ref(0);
        const vGo = (element: HTMLElement) => {
          hooks[hook](element, { value: { name: "about" }, oldValue: null });
        };

        mountPage(() =>
          h(RouterProvider, { router }, () =>
            withDirectives(h("button", { "data-renders": renders.value }), [
              [vGo],
            ]),
          ),
        );
        renders.value++;
        await nextTick();
        vi.spyOn(router, "navigate");
        click(document.querySelector("button")!);

        expect(router.navigate).toHaveBeenCalledTimes(1);
      },
    );

    it("a click or Enter on the element navigates nowhere after an unmount", () => {
      vi.spyOn(router, "navigate");

      const { wrapper, element } = mountVLink(router, { name: "home" });

      wrapper.unmount();
      click(element);
      pressKey(element, "Enter");

      expect(router.navigate).not.toHaveBeenCalled();
    });

    // A button inside the link closes the menu that the link stands in, or a leave
    // transition plays the page out. The browser follows an `<a href>` all the same.
    it("a click that comes to an <a href> after an unmount opens its route", () => {
      vi.spyOn(router, "navigate");

      const { wrapper, element } = mountVLink(router, ABOUT, {
        tag: "a",
        attrs: { href: "/about" },
      });

      wrapper.unmount();

      const event = click(element);

      expect(openedBy(router)).toStrictEqual(["about"]);
      expect(event.defaultPrevented).toBe(true);
    });
  });
});
