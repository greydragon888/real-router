import { mount, flushPromises } from "@vue/test-utils";
import { describe, beforeEach, afterEach, it, expect, vi } from "vitest";
import {
  defineComponent,
  h,
  inject,
  nextTick,
  reactive,
  ref,
  shallowRef,
} from "vue";

import { RouteKey, RouterKey, RouterProvider } from "@real-router/vue";

import { createTestRouterWithADefaultRouter } from "../helpers";

import type { Router } from "@real-router/core";
import type { RouteContext } from "@real-router/vue";
import type { VueWrapper } from "@vue/test-utils";

describe("RouterProvider component", () => {
  let router: Router;

  beforeEach(async () => {
    router = createTestRouterWithADefaultRouter();
    await router.start("/");
  });

  afterEach(() => {
    router.stop();
  });

  it("should provide value from context correctly", () => {
    let capturedRouter: Router | undefined;

    const Child = defineComponent({
      setup() {
        capturedRouter = inject(RouterKey);

        return () => h("div");
      },
    });

    mount(
      defineComponent({
        setup: () => () =>
          h(RouterProvider, { router }, { default: () => h(Child) }),
      }),
    );

    expect(capturedRouter).toBe(router);
  });

  it("should render child component", () => {
    const wrapper = mount(
      defineComponent({
        setup: () => () =>
          h(
            RouterProvider,
            { router },
            {
              default: () => h("div", { "data-testid": "child" }, "Test"),
            },
          ),
      }),
    );

    expect(wrapper.find("[data-testid='child']").text()).toBe("Test");
  });

  it("should provide initial state from context", () => {
    let routeContext: RouteContext | undefined;

    const Child = defineComponent({
      setup() {
        routeContext = inject(RouteKey);

        return () => h("div");
      },
    });

    mount(
      defineComponent({
        setup: () => () =>
          h(RouterProvider, { router }, { default: () => h(Child) }),
      }),
    );

    expect(routeContext?.route.value?.name).toBe("test");
  });

  it("should update context on router state change", async () => {
    let routeContext: RouteContext | undefined;

    const Child = defineComponent({
      setup() {
        routeContext = inject(RouteKey);

        return () => h("div");
      },
    });

    mount(
      defineComponent({
        setup: () => () =>
          h(RouterProvider, { router }, { default: () => h(Child) }),
      }),
    );

    expect(routeContext?.route.value?.name).toBe("test");

    await router.navigate("one-more-test");
    await flushPromises();

    expect(routeContext?.route.value?.name).toBe("one-more-test");
    expect(routeContext?.previousRoute.value?.name).toBe("test");
  });

  it("should call unsubscribe on unmount", () => {
    const unsubscribe = vi.fn();

    vi.spyOn(router, "subscribe").mockImplementation(() => unsubscribe);

    const wrapper = mount(
      defineComponent({
        setup: () => () =>
          h(RouterProvider, { router }, { default: () => h("div") }),
      }),
    );

    expect(router.subscribe).toHaveBeenCalledTimes(1);

    wrapper.unmount();

    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });

  it("should not resubscribe on rerender with same router", async () => {
    vi.spyOn(router, "subscribe");

    const tick = ref(0);

    const wrapper = mount(
      defineComponent({
        setup: () => () =>
          h(
            RouterProvider,
            { router },
            { default: () => h("div", `tick=${tick.value}`) },
          ),
      }),
    );

    expect(router.subscribe).toHaveBeenCalledTimes(1);

    // Force a parent re-render by mutating a reactive ref the render function
    // depends on. Without a real rerender the original test was a tautology
    // (it only verified mount-time subscribe count).
    tick.value++;
    await wrapper.vm.$nextTick();
    tick.value++;
    await wrapper.vm.$nextTick();

    expect(wrapper.text()).toBe("tick=2");
    expect(router.subscribe).toHaveBeenCalledTimes(1);
  });
});

/** The options of `RouterProvider` that turn its utilities on. */
type Utilities = Omit<InstanceType<typeof RouterProvider>["$props"], "router">;

/** Every utility on, by objects that the app has made once. */
const EVERY = {
  announceNavigation: {},
  scrollRestoration: {},
  scrollSpy: { selector: "h2" },
  viewTransitions: true,
} satisfies Utilities;

/** `EVERY` with one of them off. */
function without(name: keyof typeof EVERY): Utilities {
  const others: Utilities = { ...EVERY };

  Reflect.deleteProperty(others, name);

  return others;
}

// A utility that is made again has not heard the navigation that the last one
// was to announce, or to scroll, in a later frame (#3336).
describe("RouterProvider makes a utility again for a change of its own alone", () => {
  let router: Router;
  let other: Router;
  let mounted: VueWrapper;

  beforeEach(async () => {
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        observe = vi.fn();
        unobserve = vi.fn();
        disconnect = vi.fn();
      },
    );
    Object.assign(document, { startViewTransition: vi.fn() });
    router = createTestRouterWithADefaultRouter();
    other = createTestRouterWithADefaultRouter();
    await router.start("/");
    await other.start("/");
  });

  // A spy that stays looks for its anchors again a moment after the page has
  // changed, and by then the file can be over and its document gone.
  afterEach(() => {
    mounted.unmount();
    router.stop();
    other.stop();
    vi.unstubAllGlobals();
    Reflect.deleteProperty(document, "startViewTransition");
  });

  // A utility subscribes to its router as it is made, and leaves it as it is
  // destroyed.
  function countUtilities(of: Router): { made: number; destroyed: number } {
    const counted = { made: 0, destroyed: 0 };
    const subscribe = of.subscribe;

    vi.spyOn(of, "subscribe").mockImplementation((listener) => {
      const unsubscribe = subscribe(listener);

      counted.made += 1;

      return () => {
        counted.destroyed += 1;
        unsubscribe();
      };
    });

    return counted;
  }

  async function countedFor(
    given: () => Utilities & { router: Router },
    change: () => void,
  ): Promise<{ made: number; destroyed: number }> {
    const counted = countUtilities(router);

    mounted = mount(
      defineComponent({
        setup: () => () =>
          h(RouterProvider, given(), { default: () => h("div") }),
      }),
    );
    const atMount = counted.made;

    change();
    await nextTick();

    return { made: counted.made - atMount, destroyed: counted.destroyed };
  }

  it.each<
    [
      change: string,
      from: Utilities,
      to: Utilities,
      made: number,
      destroyed: number,
    ]
  >([
    ["announceNavigation on", without("announceNavigation"), EVERY, 1, 0],
    ["announceNavigation off", EVERY, without("announceNavigation"), 0, 1],
    [
      "announceNavigation, another object",
      EVERY,
      { ...EVERY, announceNavigation: { prefix: "Now on " } },
      0,
      0,
    ],
    ["scrollRestoration on", without("scrollRestoration"), EVERY, 1, 0],
    ["scrollRestoration off", EVERY, without("scrollRestoration"), 0, 1],
    [
      "scrollRestoration, an object with the same fields",
      EVERY,
      { ...EVERY, scrollRestoration: {} },
      0,
      0,
    ],
    [
      "scrollRestoration, another scrollContainer",
      EVERY,
      { ...EVERY, scrollRestoration: { scrollContainer: () => null } },
      0,
      0,
    ],
    ["scrollSpy on", without("scrollSpy"), EVERY, 1, 0],
    ["scrollSpy off", EVERY, without("scrollSpy"), 0, 1],
    // A page that Vue has patched in place, `/products/1` into `/products/2`,
    // keeps its anchors, and the observer that watches them has nothing to
    // report until the user scrolls. A new one reports them as it starts.
    [
      "scrollSpy, an object with the same fields",
      EVERY,
      { ...EVERY, scrollSpy: { selector: "h2" } },
      1,
      1,
    ],
    ["viewTransitions on", without("viewTransitions"), EVERY, 1, 0],
    ["viewTransitions off", EVERY, without("viewTransitions"), 0, 1],
  ])("%s", async (_change, from, to, made, destroyed) => {
    const given = shallowRef(from);

    await expect(
      countedFor(
        () => ({ router, ...given.value }),
        () => {
          given.value = to;
        },
      ),
    ).resolves.toStrictEqual({ made, destroyed });
  });

  it.each<
    [
      change: string,
      option: "scrollRestoration" | "scrollSpy",
      from: object,
      to: object,
    ]
  >([
    [
      "scrollRestoration, another mode",
      "scrollRestoration",
      { mode: "restore" },
      { mode: "top" },
    ],
    [
      "scrollRestoration, another anchorScrolling",
      "scrollRestoration",
      {},
      { anchorScrolling: false },
    ],
    [
      "scrollRestoration, another behavior",
      "scrollRestoration",
      {},
      { behavior: "smooth" },
    ],
    [
      "scrollRestoration, another storageKey",
      "scrollRestoration",
      {},
      { storageKey: "mine" },
    ],
    [
      "scrollRestoration, another mode and another behavior",
      "scrollRestoration",
      {},
      { mode: "top", behavior: "smooth" },
    ],
    [
      "scrollSpy, another selector",
      "scrollSpy",
      { selector: "h2" },
      { selector: "h3" },
    ],
    [
      "scrollSpy, another rootMargin",
      "scrollSpy",
      { selector: "h2" },
      { rootMargin: "0px" },
    ],
    [
      "scrollSpy, another scrollContainer",
      "scrollSpy",
      { selector: "h2" },
      { scrollContainer: () => null },
    ],
  ])("%s in the same object", async (_change, option, from, to) => {
    const options = reactive(from);

    await expect(
      countedFor(
        () => ({ router, ...EVERY, [option]: options }),
        () => {
          Object.assign(options, to);
        },
      ),
    ).resolves.toStrictEqual({ made: 1, destroyed: 1 });
  });

  it.each<[on: Utilities]>([
    [{ announceNavigation: true }],
    [{ scrollRestoration: {} }],
    [{ scrollSpy: { selector: "h2" } }],
    [{ viewTransitions: true }],
  ])("%o, another router", async (on) => {
    const given = shallowRef(router);
    const onTheOther = countUtilities(other);

    await expect(
      countedFor(
        () => ({ router: given.value, ...on }),
        () => {
          given.value = other;
        },
      ),
    ).resolves.toStrictEqual({ made: 0, destroyed: 1 });
    expect(onTheOther).toStrictEqual({ made: 1, destroyed: 0 });
  });
});
