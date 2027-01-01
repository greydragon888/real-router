/**
 * `RouterProvider` makes its helpers from the options that it mounts with. A helper
 * made again for a new option has not heard the navigation that the last one was to
 * scroll for, or to announce, in a later frame (#3353).
 *
 * jsdom lays nothing out: `y` is where the window stands.
 */
import { browserPluginFactory } from "@real-router/browser-plugin";
import { createRouter } from "@real-router/core";
import { render } from "@testing-library/svelte";
import { flushSync } from "svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import RouterProviderReplacedOptions from "../helpers/RouterProviderReplacedOptions.svelte";

import type { Router } from "@real-router/core";
import type { RouterProvider } from "@real-router/svelte";
import type { ComponentProps } from "svelte";

type Options = Omit<
  ComponentProps<typeof RouterProvider>,
  "router" | "children"
>;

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
const OTHERS: Options = {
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
};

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
    async function open(optionsOf: (page: string) => Options): Promise<void> {
      const { component } = render(RouterProviderReplacedOptions, {
        router,
        options: () => optionsOf(router.getState()!.name),
      });

      await rest();
      // The app hears a navigation after the helpers of its provider.
      router.subscribe(component.next);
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
      await open((page) =>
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
      await open((page) =>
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
    ["stay as they are in another object", EVERY, structuredClone(EVERY)],
    ["go on", NONE, EVERY],
    ["go off", EVERY, NONE],
    ["go to other values", EVERY, OTHERS],
  ])("makes no helper again as the options %s", async (_, from, to) => {
    const listeners = countListeners(router);
    const { component } = render(RouterProviderReplacedOptions, {
      router,
      options: (step) => (step === 0 ? from : to),
    });

    await rest();

    const atMount = { ...listeners };

    component.next();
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

      await other.start("/");

      const { component } = render(RouterProviderReplacedOptions, {
        router,
        options: (step) =>
          step === 0 ? options : { router: other, ...others },
      });

      await rest();

      const atMount = living(ofLast);

      component.next();
      flushSync();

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
