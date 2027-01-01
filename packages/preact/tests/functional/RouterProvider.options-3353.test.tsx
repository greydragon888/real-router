/**
 * `RouterProvider` makes its helpers from the options that it mounts with. A helper
 * made again for a new option has not heard the navigation that the last one was to
 * scroll for, or to announce, in a later frame (#3353).
 *
 * jsdom lays nothing out: `y` is where the window stands.
 */
import { browserPluginFactory } from "@real-router/browser-plugin";
import { createRouter } from "@real-router/core";
import { act, render } from "@testing-library/preact";
import { lazy, Suspense } from "preact/compat";
import { useEffect, useState } from "preact/hooks";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { RouterProvider, useRoute } from "@real-router/preact";

import type { Router } from "@real-router/core";
import type { ComponentProps, FunctionComponent, VNode } from "preact";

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

/** An app that chooses the options by the page that it shows. */
const App: FunctionComponent<{
  router: Router;
  optionsOf: (page: string) => Options;
}> = ({ router, optionsOf }) => {
  const [page, setPage] = useState("home");

  useEffect(
    () =>
      router.subscribe(({ route }) => {
        setPage(route.name);
      }),
    [router],
  );

  return (
    <RouterProvider router={router} {...optionsOf(page)}>
      <h1>{page}</h1>
    </RouterProvider>
  );
};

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

/** A page whose code comes later. */
function lazyPage(): { Page: FunctionComponent; arrive: () => void } {
  let arrive!: () => void;
  const loaded = new Promise<{ default: FunctionComponent }>((resolve) => {
    arrive = () => {
      resolve({ default: () => <h1>chat</h1> });
    };
  });

  return { Page: lazy(() => loaded), arrive };
}

describe("RouterProvider keeps the options that it mounts with", () => {
  let y: number;
  let router: Router;

  const rest = () =>
    act(async () => {
      await vi.advanceTimersByTimeAsync(REST_MS);
    });

  const provider = (of: Router, options: Options, page: VNode = <p />) => (
    <RouterProvider router={of} {...options}>
      {page}
    </RouterProvider>
  );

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
      render(<App router={router} optionsOf={optionsOf} />);
      await rest();
    }

    /** Leaves the page at `at`, and tells where the next one opens. */
    async function leave(at: number, go: () => unknown): Promise<number> {
      y = at;
      await act(async () => {
        await go();
      });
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
    ["on", NONE, EVERY],
    ["off", EVERY, NONE],
    ["to other values", EVERY, OTHERS],
  ])("makes no helper again as the options go %s", async (_, from, to) => {
    const listeners = countListeners(router);
    const { rerender } = render(provider(router, from));
    const atMount = { ...listeners };

    rerender(provider(router, to));
    await rest();

    expect(listeners).toStrictEqual(atMount);
  });

  // The view layer keeps a provider that another one takes the place of.
  it.each<[had: string, options: Options, helpers: number]>([
    ["no helper", NONE, 0],
    ["every helper", { ...EVERY, scrollRestoration: { storageKey: "one" } }, 4],
  ])(
    "makes the helpers of another router from the options that come with it: the last one had %s",
    async (_had, options, helpers) => {
      const other = createPages();

      await other.start("/");

      const ofLast = countListeners(router);
      const ofOther = countListeners(other);
      const { rerender } = render(provider(router, options));
      const atMount = living(ofLast);

      rerender(
        provider(other, { ...EVERY, scrollRestoration: { storageKey: "two" } }),
      );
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
        ofLast: 0,
        ofOther: { came: 5, went: 0 },
        stored: ["two"],
        browser: "manual",
      });

      other.stop();
    },
  );

  // Preact takes the effects of the provider away while a page under it loads, and
  // runs them again as it shows the page.
  describe("under a `<Suspense>`", () => {
    const app = (options: Options, page?: VNode) => (
      <Suspense fallback={null}>{provider(router, options, page)}</Suspense>
    );

    it.each<[change: string, from: Options, to: Options, helpers: number]>([
      ["on", NONE, EVERY, 0],
      ["off", EVERY, NONE, 4],
    ])(
      "makes the same helpers when the options have gone %s before a lazy page is shown",
      async (_, from, to, helpers) => {
        const { Page, arrive } = lazyPage();
        const listeners = countListeners(router);
        const { rerender } = render(app(from));

        rerender(app(to, <Page />));

        const loading = living(listeners);

        arrive();
        await rest();

        expect({ loading, shown: living(listeners) }).toStrictEqual({
          loading: 0,
          shown: helpers + 1,
        });
      },
    );

    it("takes the options as they are when its first page is shown", async () => {
      const { Page, arrive } = lazyPage();
      const listeners = countListeners(router);
      const { rerender } = render(app(NONE, <Page />));

      rerender(app(EVERY, <Page />));

      const loading = living(listeners);

      arrive();
      await rest();

      expect({ loading, shown: living(listeners) }).toStrictEqual({
        loading: 0,
        shown: 5,
      });
    });

    it("announces again after a lazy page that opened with announcements off", async () => {
      const { Page: Chat, arrive } = lazyPage();
      const Page: FunctionComponent = () => {
        const { name } = useRoute().route;

        return name === "chat" ? <Chat /> : <h1>{name}</h1>;
      };
      const { rerender } = render(app({ announceNavigation: true }, <Page />));

      rerender(app({ announceNavigation: false }, <Page />));
      await act(async () => {
        await router.navigate("chat");
      });
      arrive();
      await rest();
      rerender(app({ announceNavigation: true }, <Page />));
      await act(async () => {
        await router.navigate("help");
      });
      await rest();

      expect(announced()).toBe("Navigated to help");
    });
  });
});
