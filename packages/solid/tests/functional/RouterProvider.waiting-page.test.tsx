// A page that reads its data outside a `<Loading>` waits for it: Solid keeps the
// page before it on screen, while the router has moved on. What the provider does
// for a page is done once that page is there.

import { render } from "@solidjs/testing-library";
import {
  createEffect,
  createMemo,
  createSignal,
  flush,
  onCleanup,
  Show,
} from "solid-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { RouterProvider, useRoute } from "@real-router/solid";

import { createTestRouterWithADefaultRouter } from "../helpers";

import type { NavigationOptions, Router } from "@real-router/core";
import type { JSX } from "@solidjs/web";
import type { ComponentProps, ParentProps } from "solid-js";

type Options = Omit<
  ComponentProps<typeof RouterProvider>,
  "router" | "children"
>;

const ANNOUNCER = "[data-real-router-announcer]";
const STORAGE_KEY = "real-router:scroll";

/** The page that waits, and one higher than the window. */
const WAITS = "about";
const LONG = "home";
const SHORT = "one-more-test";

function createStorage(): Pick<Storage, "getItem" | "setItem"> {
  const items = new Map<string, string>();

  return {
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => {
      items.set(key, value);
    },
  };
}

describe("RouterProvider and a page that waits for its data", () => {
  let router: Router;
  let frames: (() => void)[];
  let position: number;

  /** Runs the frames that the page has asked for, and those that they ask for. */
  function runFrames(): void {
    while (frames.length > 0) {
      for (const run of frames.splice(0)) {
        run();
      }
    }
  }

  const titleOnScreen = (): string | null | undefined =>
    document.querySelector("h1")?.textContent;

  /** How far the page on screen scrolls. */
  const limit = (): number => (titleOnScreen() === LONG ? 2000 : 0);

  const scrollByUser = (top: number): void => {
    position = top;
  };

  const saved = (): unknown =>
    JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? "null") as unknown;

  /** Mounts the app. Its page `WAITS` comes when `finish()` is called. */
  function mountApp(
    options: Options,
    Around: (props: ParentProps) => JSX.Element = (props) => props.children,
  ): { finish: () => Promise<void>; unmount: () => void } {
    let resolveData: (title: string) => void = () => {};
    const data = new Promise<string>((resolve) => {
      resolveData = resolve;
    });

    const Page = (): JSX.Element => {
      const routeState = useRoute();
      const title = createMemo(() => {
        const { name } = routeState().route;

        return name === WAITS ? data : name;
      });

      return (
        <Show when={title()} keyed>
          {(name) => (
            <main id={`box-of-${name}`}>
              <h1 id={`top-of-${name}`}>{name}</h1>
              <h2 id={`end-of-${name}`}>end</h2>
            </main>
          )}
        </Show>
      );
    };

    const { unmount } = render(() => (
      <Around>
        <RouterProvider router={router} {...options}>
          <Page />
        </RouterProvider>
      </Around>
    ));

    return {
      unmount,
      finish: async () => {
        resolveData(WAITS);
        await data;
        flush();
      },
    };
  }

  /**
   * An app that leaves the page `SHORT` for `WAITS`. Its effect is ahead of the
   * provider's: its navigation comes between the page and what the provider does
   * for it.
   */
  const Redirects = (props: ParentProps): JSX.Element => {
    const [name, setName] = createSignal("", { ownedWrite: true });

    onCleanup(
      router.subscribe(({ route }) => {
        setName(route.name);
      }),
    );
    createEffect(name, (shown) => {
      if (shown === SHORT) {
        void router.navigate(WAITS);
      }
    });

    return props.children;
  };

  /** Navigates, and lets the page and its frames come. */
  async function open(
    name: string,
    options?: NavigationOptions,
  ): Promise<void> {
    await router.navigate(name, {}, undefined, options);
    flush();
    runFrames();
  }

  beforeEach(async () => {
    frames = [];
    position = 0;
    vi.stubGlobal("requestAnimationFrame", (run: () => void) =>
      frames.push(run),
    );
    vi.stubGlobal("sessionStorage", createStorage());
    Object.defineProperty(globalThis, "scrollY", {
      configurable: true,
      get: () => Math.min(position, limit()),
    });
    vi.spyOn(globalThis, "scrollTo").mockImplementation(((
      options: ScrollToOptions,
    ) => {
      position = Math.min(options.top ?? 0, limit());
    }) as typeof globalThis.scrollTo);
    history.replaceState(null, "", "/home");
    router = createTestRouterWithADefaultRouter();
    await router.start("/home");
  });

  afterEach(() => {
    router.stop();
    vi.unstubAllGlobals();
    vi.useRealTimers();
    Reflect.deleteProperty(globalThis, "scrollY");
    history.scrollRestoration = "auto";
    document.querySelector(ANNOUNCER)?.remove();
  });

  describe("scrollRestoration", () => {
    const scrollRestoration = { mode: "restore" } as const;

    it("saves a position while its page is on screen", async () => {
      mountApp({ scrollRestoration });
      scrollByUser(900);

      await open(SHORT);

      expect(titleOnScreen()).toBe(SHORT);
      expect(saved()).toStrictEqual({ "/home": 900 });
    });

    it("scrolls once the page is there", async () => {
      const { finish } = mountApp({ scrollRestoration });

      scrollByUser(900);
      await open(WAITS);

      expect(titleOnScreen()).toBe(LONG);
      expect(globalThis.scrollY).toBe(900);

      await finish();
      runFrames();

      expect(titleOnScreen()).toBe(WAITS);
      expect(globalThis.scrollTo).toHaveBeenCalledTimes(1);
    });

    it("takes the position of the page on screen for none that has not come", async () => {
      mountApp({ scrollRestoration });
      scrollByUser(900);

      await open(WAITS);
      await open(SHORT);

      expect(titleOnScreen()).toBe(SHORT);
      expect(saved()).toStrictEqual({ "/home": 900 });
    });

    it("a Back before the page has come leaves the one on screen where it is", async () => {
      mountApp({ scrollRestoration });
      scrollByUser(900);
      await open(WAITS);

      history.back();
      await vi.waitFor(() => {
        expect(router.getState()?.name).toBe(LONG);
      });
      flush();
      runFrames();

      expect(titleOnScreen()).toBe(LONG);
      expect(globalThis.scrollY).toBe(900);
    });

    it("a page unloaded before the next has come saves its own position", async () => {
      mountApp({ scrollRestoration });
      scrollByUser(900);
      await open(WAITS);
      scrollByUser(700);

      globalThis.dispatchEvent(new Event("pagehide"));

      expect(saved()).toStrictEqual({ "/home": 700 });
    });

    it("a page unloaded after the next has come saves the next one's", async () => {
      const { finish } = mountApp({ scrollRestoration });

      scrollByUser(900);
      await open(WAITS);
      await finish();
      runFrames();

      globalThis.dispatchEvent(new Event("pagehide"));

      expect(saved()).toStrictEqual({ "/home": 900, "/about": 0 });
    });

    it("a scrollContainer that throws leaves the page following the router", async () => {
      mountApp({
        scrollRestoration: {
          scrollContainer: () => {
            if (titleOnScreen() === SHORT) {
              throw new Error("no container");
            }

            return null;
          },
        },
      });
      await router.navigate(SHORT);
      flush();

      expect(runFrames).toThrow("no container");

      await router.navigate(LONG);
      flush();

      expect(titleOnScreen()).toBe(LONG);
    });
  });

  describe("announceNavigation", () => {
    const announced = (): string | null | undefined =>
      document.querySelector(ANNOUNCER)?.textContent;

    beforeEach(() => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    });

    it("announces the page once it is there, and moves the focus to it", async () => {
      const { finish } = mountApp({ announceNavigation: true });

      vi.advanceTimersByTime(100);
      await open(WAITS);

      expect(announced()).toBe("");
      expect(document.activeElement).toBe(document.body);

      await finish();
      runFrames();

      expect(announced()).toBe("Navigated to about");
      expect(document.activeElement).toBe(document.querySelector("h1"));
    });

    it("announces the page of a navigation that a component starts as it renders", async () => {
      const [shown, setShown] = createSignal(false);
      const Redirect = (): null => {
        void router.navigate(SHORT);

        return null;
      };

      mountApp({ announceNavigation: { prefix: "" } }, (props) => (
        <>
          {props.children}
          <Show when={shown()}>
            <Redirect />
          </Show>
        </>
      ));
      vi.advanceTimersByTime(100);

      setShown(true);
      flush();
      await Promise.resolve();
      flush();
      runFrames();

      expect(announced()).toBe(SHORT);
    });

    it("announces no page that has not come", async () => {
      mountApp({ announceNavigation: { prefix: "" } });
      vi.advanceTimersByTime(100);

      await open(WAITS);
      await open(SHORT);

      expect(announced()).toBe(SHORT);
    });

    it("announces a page that a redirect has left, and the next once it is there", async () => {
      const said: string[] = [];
      const { finish } = mountApp(
        {
          announceNavigation: {
            getAnnouncementText: (route) => {
              said.push(`${route.name} over ${titleOnScreen()}`);

              return route.name;
            },
          },
        },
        Redirects,
      );

      vi.advanceTimersByTime(100);
      await open("items");
      await open(SHORT);

      expect(router.getState()?.name).toBe(WAITS);
      expect(said).toStrictEqual([
        "items over items",
        `${SHORT} over ${SHORT}`,
      ]);

      await finish();
      runFrames();

      expect(said).toStrictEqual([
        "items over items",
        `${SHORT} over ${SHORT}`,
        `${WAITS} over ${WAITS}`,
      ]);
    });
  });

  describe("viewTransitions", () => {
    afterEach(() => {
      Reflect.deleteProperty(document, "startViewTransition");
    });

    it("plays at the commit, and the page comes after it", async () => {
      let played: string | null | undefined;

      Object.assign(document, {
        startViewTransition: (update: () => Promise<void>) => {
          void update().then(() => {
            played = titleOnScreen();
          });

          return { skipTransition: () => {} };
        },
      });

      const { finish } = mountApp({ viewTransitions: true });

      await open(WAITS);
      await vi.waitFor(() => {
        expect(played).toBe(LONG);
      });
      await finish();

      expect(titleOnScreen()).toBe(WAITS);
    });
  });

  describe("scrollSpy", () => {
    // Each page has a container of its own.
    const scrollSpy = {
      selector: "h1[id]",
      scrollContainer: () => document.querySelector("main"),
    };
    let observers: {
      options: IntersectionObserverInit;
      see: (anchor: Element) => void;
    }[];

    beforeEach(() => {
      observers = [];
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      vi.stubGlobal(
        "IntersectionObserver",
        class {
          observe = vi.fn();
          unobserve = vi.fn();
          disconnect = vi.fn();

          constructor(
            tell: (entries: Partial<IntersectionObserverEntry>[]) => void,
            options: IntersectionObserverInit = {},
          ) {
            observers.push({
              options,
              see: (target) => {
                tell([
                  {
                    target,
                    isIntersecting: true,
                    boundingClientRect: { top: 0 } as DOMRectReadOnly,
                    rootBounds: null,
                  },
                ]);
              },
            });
          }
        },
      );
    });

    /** The user scrolls to the heading on screen, and stops there. */
    const seeHeading = async (): Promise<void> => {
      observers.at(-1)?.see(document.querySelector("h1")!);
      runFrames();
      await vi.advanceTimersByTimeAsync(150);
    };
    const address = (): string => location.pathname + location.hash;
    /** The containers whose anchors have been watched, one after another. */
    const watched = (): (string | undefined)[] =>
      observers
        // The one that watches a container itself has no margin.
        .filter(({ options }) => options.rootMargin !== undefined)
        .map(({ options }) => (options.root as Element | null)?.id);

    it("goes over to the container of a page once that page is there", async () => {
      const { finish } = mountApp({ scrollSpy });

      await open(WAITS);

      expect(watched()).toStrictEqual(["box-of-home"]);

      await finish();
      runFrames();

      expect(watched()).toStrictEqual(["box-of-home", "box-of-about"]);

      // Until then the navigation may take the page to its top.
      vi.advanceTimersByTime(500);
      await seeHeading();

      expect(address()).toBe("/about#top-of-about");
    });

    it("writes no anchor of the page on screen into the address of the next", async () => {
      mountApp({ scrollSpy });
      await open(WAITS);
      await seeHeading();

      expect(address()).toBe("/about");
    });

    it("writes no anchor of a page that a redirect has left into the address of the next", async () => {
      mountApp({ scrollSpy }, Redirects);
      await open(SHORT);

      expect(titleOnScreen()).toBe(SHORT);

      await seeHeading();

      expect(address()).toBe("/about");
    });

    // A link to an anchor of the page: its scroll passes other anchors on the way.
    it("lets the scroll to an anchor end once its page is there", async () => {
      const { finish } = mountApp({ scrollSpy });

      await open(WAITS, { hash: "end" });
      vi.advanceTimersByTime(1000);
      await finish();
      runFrames();
      await seeHeading();

      expect(address()).toBe("/about#end");

      vi.advanceTimersByTime(500);
      await seeHeading();

      expect(address()).toBe("/about#top-of-about");
    });

    it("keeps the section of a link to a page that comes late, until the user scrolls (#3370)", async () => {
      let scrolled = 0;
      const place = (selector: string, top: number): Element => {
        const element = document.querySelector(selector)!;

        element.getBoundingClientRect = () =>
          ({
            top: top - scrolled,
            bottom: top + 40 - scrolled,
            left: 0,
            right: 100,
          }) as DOMRect;

        return element;
      };
      const scrollTo = (top: number): void => {
        const box = document.querySelector("main")!;

        scrolled = top;
        box.scrollTop = top;
        box.dispatchEvent(new Event("scroll"));
      };
      const { finish } = mountApp({
        scrollSpy: { ...scrollSpy, selector: "h1[id], h2[id]" },
      });

      await open(WAITS, { hash: "top-of-about" });
      scrollTo(300);
      vi.advanceTimersByTime(1000);
      await finish();
      runFrames();
      // The page comes to the section, and the next one comes into the zone.
      place("h1", 0);
      scrollTo(0);
      observers.at(-1)?.see(place("h2", 60));
      document.querySelector("main")!.dispatchEvent(new Event("scrollend"));
      runFrames();
      await vi.advanceTimersByTimeAsync(1000);

      expect(address()).toBe("/about#top-of-about");

      scrollTo(50);
      runFrames();
      await vi.advanceTimersByTimeAsync(150);

      expect(address()).toBe("/about#end-of-about");
    });

    it("names the section the user has come to before the app rewrites the address", async () => {
      mountApp({ scrollSpy });
      observers.at(-1)?.see(document.querySelector("h1")!);
      runFrames();
      await router.navigate(LONG, {}, undefined, {
        replace: true,
        force: true,
      });
      flush();
      // The spy looks before it has heard that the page of the commit is there.
      await vi.advanceTimersByTimeAsync(150);

      expect(address()).toBe("/home");

      runFrames();
      await vi.advanceTimersByTimeAsync(150);

      expect(address()).toBe("/home#top-of-home");
    });

    it("does nothing for a page that has come as the app is taken down", async () => {
      const { unmount } = mountApp({ scrollSpy });

      await router.navigate(SHORT, {}, undefined, { hash: "end" });
      flush();
      unmount();

      const listen = vi.spyOn(globalThis, "addEventListener");

      runFrames();

      expect(watched()).toStrictEqual(["box-of-home"]);
      expect(listen).not.toHaveBeenCalled();
    });
  });
});
