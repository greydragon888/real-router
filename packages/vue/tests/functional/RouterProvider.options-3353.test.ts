/**
 * `RouterProvider` makes its helpers from the options that it mounts with. A helper
 * made again for a new option has not heard the navigation that the last one was to
 * scroll for, or to announce, in a later frame (#3353).
 *
 * jsdom lays nothing out: `y` is where the window stands.
 */
import { browserPluginFactory } from "@real-router/browser-plugin";
import { createRouter } from "@real-router/core";
import { mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { h, reactive, ref, shallowRef } from "vue";

import { RouterProvider } from "@real-router/vue";

import type { Router } from "@real-router/core";
import type { VueWrapper } from "@vue/test-utils";

type Options = Omit<InstanceType<typeof RouterProvider>["$props"], "router">;

// Longer than the announcer waits for Safari, with the frames of a restore.
const REST_MS = 400;

const NONE: Options = {};

const EVERY = {
  announceNavigation: {},
  scrollRestoration: { mode: "restore" },
  scrollSpy: { selector: "h2" },
  viewTransitions: true,
} satisfies Options;

/** Every value of `EVERY` is another one here. */
const OTHERS = {
  announceNavigation: { prefix: "Now on " },
  scrollRestoration: {
    mode: "top",
    behavior: "smooth",
    anchorScrolling: false,
    storageKey: "mine",
    scrollContainer: () => null,
  },
  scrollSpy: {
    selector: "h3",
    rootMargin: "0px",
    scrollContainer: () => null,
  },
  viewTransitions: false,
} satisfies Options;

function announced(): string | null | undefined {
  return document.querySelector("[data-real-router-announcer]")?.textContent;
}

const createPages = (): Router =>
  createRouter([
    { name: "home", path: "/" },
    { name: "chat", path: "/chat" },
    { name: "help", path: "/help" },
  ]);

const rest = () => vi.advanceTimersByTimeAsync(REST_MS);

/**
 * The listeners of a router. A helper brings one as it is made, and takes it away
 * as it goes.
 */
function countListeners(router: Router): { came: number; went: number } {
  const counted = { came: 0, went: 0 };
  const subscribe = router.subscribe;

  vi.spyOn(router, "subscribe").mockImplementation((listener) => {
    const unsubscribe = subscribe(listener);

    counted.came += 1;

    return () => {
      counted.went += 1;
      unsubscribe();
    };
  });

  return counted;
}

/** The helpers, and the route source of the provider. */
const living = ({ came, went }: ReturnType<typeof countListeners>): number =>
  came - went;

describe("RouterProvider keeps the options that it mounts with", () => {
  let y: number;
  let router: Router;
  let mounted: VueWrapper;

  /** The app, which draws its provider again when what `given` reads changes. */
  async function open(
    given: () => Options & { router?: Router },
    page: () => string = () => "",
  ): Promise<void> {
    mounted = mount(
      () =>
        h(
          RouterProvider,
          { router, ...given() },
          { default: () => h("h1", page()) },
        ),
      { attachTo: document.body },
    );
    await rest();
  }

  beforeEach(async () => {
    y = 0;
    vi.useFakeTimers();
    vi.stubGlobal("scrollTo", ({ top }: { top: number }) => {
      y = top;
    });
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        observe = vi.fn();
        unobserve = vi.fn();
        disconnect = vi.fn();
      },
    );
    Object.defineProperty(globalThis, "scrollY", {
      get: () => y,
      configurable: true,
    });
    Object.assign(document, { startViewTransition: vi.fn() });
    history.replaceState(null, "", "/");
    router = createPages();
    router.usePlugin(browserPluginFactory());
    await router.start();
  });

  afterEach(() => {
    mounted.unmount();
    router.stop();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    Object.defineProperty(globalThis, "scrollY", {
      value: 0,
      configurable: true,
      writable: true,
    });
    Reflect.deleteProperty(document, "startViewTransition");
    sessionStorage.clear();
  });

  describe("in an app that gives one page options of its own", () => {
    async function openByPage(
      optionsOf: (page: string) => Options,
    ): Promise<void> {
      const page = ref("home");

      router.subscribe(({ route }) => {
        page.value = route.name;
      });
      await open(
        () => optionsOf(page.value),
        () => page.value,
      );
    }

    /** Leaves the page at `at`, and tells where the next one opens. */
    async function leave(at: number, go: () => unknown): Promise<number> {
      y = at;
      await go();
      await rest();

      return y;
    }

    const back = () => {
      history.back();
    };

    it.each<[own: string, chat: Options]>([
      ["none", { scrollRestoration: { mode: "restore" } }],
      ["`mode: top`", { scrollRestoration: { mode: "top" } }],
      ["`mode: native`", { scrollRestoration: { mode: "native" } }],
      ["`behavior`", { scrollRestoration: { behavior: "instant" } }],
      ["`anchorScrolling`", { scrollRestoration: { anchorScrolling: false } }],
      ["`storageKey`", { scrollRestoration: { storageKey: "chat" } }],
      ["no `scrollRestoration`", {}],
    ])("opens every page where it belongs: %s", async (_own, chat) => {
      await openByPage((page) =>
        page === "chat" ? chat : { scrollRestoration: { mode: "restore" } },
      );

      const opened = {
        chat: await leave(700, () => router.navigate("chat")),
        help: await leave(500, () => router.navigate("help")),
        backToChat: await leave(1200, back),
        backToHome: await leave(500, back),
      };

      expect(opened).toStrictEqual({
        chat: 0,
        help: 0,
        backToChat: 500,
        backToHome: 700,
      });
    });

    it.each<[own: string, chat: Options]>([
      ["`false`", { announceNavigation: false }],
      ["no `announceNavigation`", {}],
    ])("announces the page after a silent one: %s", async (_own, chat) => {
      await openByPage((page) =>
        page === "chat" ? chat : { announceNavigation: true },
      );
      await leave(0, () => router.navigate("chat"));

      const said = announced();

      await leave(0, () => router.navigate("help"));

      expect({ chat: said, help: announced() }).toStrictEqual({
        chat: "",
        help: "Navigated to help",
      });
    });
  });

  it.each<[change: string, from: Options, to: Options]>([
    ["on", NONE, EVERY],
    ["off", EVERY, NONE],
    ["to other values", EVERY, OTHERS],
  ])("makes no helper again as the options go %s", async (_, from, to) => {
    const options = shallowRef(from);
    const listeners = countListeners(router);

    await open(() => options.value);

    const atMount = { ...listeners };

    options.value = to;
    await rest();

    expect(listeners).toStrictEqual(atMount);
  });

  it("makes no helper again for other values in the same reactive object", async () => {
    const options = reactive<Options>(structuredClone(EVERY));
    const listeners = countListeners(router);

    await open(() => options);

    const atMount = { ...listeners };

    Object.assign(options.scrollRestoration!, OTHERS.scrollRestoration);
    Object.assign(options.scrollSpy!, OTHERS.scrollSpy);
    await rest();

    expect(listeners).toStrictEqual(atMount);
  });

  it.each<[had: string, options: Options, helpers: number]>([
    ["no helper", NONE, 0],
    ["every helper", { ...EVERY, scrollRestoration: { storageKey: "one" } }, 4],
  ])(
    "makes the helpers of another router from the options that come with it: the last one had %s",
    async (_had, options, helpers) => {
      const other = createPages();
      const others: Options = {
        ...EVERY,
        scrollRestoration: { storageKey: "two" },
      };
      const ofLast = countListeners(router);
      const ofOther = countListeners(other);
      const given = shallowRef<Options & { router?: Router }>(options);

      await other.start("/");
      await open(() => given.value);

      const atMount = living(ofLast);

      given.value = { router: other, ...others };
      await rest();

      // The scroll restoration stores the position of the page that is unloaded.
      dispatchEvent(new Event("pagehide"));

      expect({
        atMount,
        ofLast: living(ofLast),
        ofOther,
        stored: Object.keys(sessionStorage),
        browser: history.scrollRestoration,
      }).toStrictEqual({
        atMount: helpers + 1,
        // The route source: the views stay on the router that they mounted with.
        ofLast: 1,
        ofOther: { came: 4, went: 0 },
        stored: ["two"],
        browser: "manual",
      });

      other.stop();
    },
  );
});
