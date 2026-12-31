/**
 * `RouterProvider`'s `scrollRestoration` over a real router: its options, a
 * failing `sessionStorage`, the restore that waits for the page to grow, the
 * commits that end that wait, the fragment a navigation scrolls to, and the
 * unmount. A cell runs the frames itself, after the commit's listeners, as a
 * browser does.
 *
 * jsdom lays nothing out: the page's scroll range is `max`, reported as the
 * root's `scrollHeight` (its `clientHeight` is 0), and the window's `scrollTo`
 * lands clamped to it.
 */
import { browserPluginFactory } from "@real-router/browser-plugin";
import { createRouter } from "@real-router/core";
import { memoryPluginFactory } from "@real-router/memory-plugin";
import { render } from "@testing-library/react";
import { useLayoutEffect } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { RouterProvider } from "@real-router/react";

import type { Router } from "@real-router/core";
import type { ComponentProps } from "react";
import type { Mock } from "vitest";

type Options = NonNullable<
  ComponentProps<typeof RouterProvider>["scrollRestoration"]
>;

const STORAGE_KEY = "real-router:scroll";

const listing = [
  { name: "cars", path: "/cars?page" },
  { name: "car", path: "/cars/:id" },
];

const pages = [
  { name: "home", path: "/" },
  { name: "about", path: "/about" },
];

// The real `sessionStorage` is not spyable under vitest + jsdom
// (IMPLEMENTATION_NOTES.md § "Adapter scroll tests mock `sessionStorage`").
function createMockStorage(): Storage {
  const store = new Map<string, string>();

  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.get(key) ?? null;
    },
    key(index: number) {
      return [...store.keys()][index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, value);
    },
  };
}

// Throws when the navigation a cell waits for never lands.
async function until(predicate: () => boolean): Promise<void> {
  for (let i = 0; i < 100; i++) {
    if (predicate()) {
      return;
    }

    await new Promise((resolve) => setTimeout(resolve, 5));
  }

  throw new Error("the awaited navigation did not land");
}

/** The positions saved, by key. */
const saved = (key = STORAGE_KEY): unknown =>
  JSON.parse(sessionStorage.getItem(key) ?? "null");

describe("RouterProvider scrollRestoration over a real router", () => {
  let y: number;
  // The page's scroll range.
  let max: number;
  let frames: FrameRequestCallback[];
  let scrollTo: Mock<(opts: ScrollToOptions) => void>;
  let router: Router;
  const placed: HTMLElement[] = [];

  /** Runs one frame: the callbacks queued so far. */
  const frame = (): void => {
    for (const cb of frames.splice(0)) {
      cb(0);
    }
  };

  /** Runs the queued frames, and the frames they queue in turn. */
  const flush = (): void => {
    for (let i = 0; i < 50 && frames.length > 0; i++) {
      frame();
    }
  };

  const RESTORE: Options = { mode: "restore" };

  const provider = (options: Options) => (
    <RouterProvider router={router} scrollRestoration={options}>
      <div />
    </RouterProvider>
  );

  const mount = (options: Options = RESTORE) => render(provider(options));

  /** A memory-plugin router started at `at`. */
  const memoryRouter = async (at: string): Promise<void> => {
    router = createRouter(listing, { defaultRoute: "cars" });
    router.usePlugin(memoryPluginFactory());
    await router.start(at);
  };

  /** Back, and the commit it makes onto `path`. */
  const back = async (path: string): Promise<void> => {
    router.back();
    await until(() => router.getState()?.path === path);
  };

  /** An element of the app, on the page until the end of the cell. */
  const place = (): HTMLElement => {
    const element = document.createElement("div");

    document.body.append(element);
    placed.push(element);

    return element;
  };

  /** An element with `id`, whose `scrollIntoView` the cell reads. */
  const anchor = (id: string): Mock => {
    const element = place();
    const scrollIntoView = vi.fn();

    element.id = id;
    element.scrollIntoView = scrollIntoView;

    return scrollIntoView;
  };

  beforeEach(() => {
    y = 0;
    max = 5000;
    frames = [];
    scrollTo = vi.fn((opts: ScrollToOptions) => {
      y = Math.min(opts.top ?? 0, max);
    });
    vi.stubGlobal("sessionStorage", createMockStorage());
    vi.stubGlobal("scrollTo", scrollTo);
    vi.stubGlobal(
      "requestAnimationFrame",
      (cb: FrameRequestCallback): number => {
        frames.push(cb);

        return frames.length;
      },
    );
    Object.defineProperty(globalThis, "scrollY", {
      get: () => y,
      configurable: true,
    });
    Object.defineProperty(document.documentElement, "scrollHeight", {
      get: () => max,
      configurable: true,
    });
  });

  afterEach(() => {
    router.dispose();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    Object.defineProperty(globalThis, "scrollY", {
      value: 0,
      configurable: true,
      writable: true,
    });
    Reflect.deleteProperty(document.documentElement, "scrollHeight");

    for (const element of placed.splice(0)) {
      element.remove();
    }

    history.scrollRestoration = "auto";
    history.replaceState(null, "", "/");
  });

  describe("options", () => {
    it("an options object with no mode restores the position on Back", async () => {
      await memoryRouter("/cars");
      mount({});
      y = 1200;
      await router.navigate("car", { id: "x" });
      flush();
      await back("/cars");
      flush();

      expect(y).toBe(1200);
    });

    it("mode 'top' lands at the top on Back too", async () => {
      await memoryRouter("/cars");
      mount({ mode: "top" });
      y = 1200;
      await router.navigate("car", { id: "x" });
      flush();
      await back("/cars");
      flush();

      expect(y).toBe(0);
    });

    it("storageKey: the positions go under the given key, and none under the default one", async () => {
      await memoryRouter("/cars");
      mount({ mode: "restore", storageKey: "app-a:scroll" });
      y = 1200;
      await router.navigate("car", { id: "x" });

      expect({
        own: saved("app-a:scroll"),
        shared: saved(),
      }).toStrictEqual({ own: { "/cars": 1200 }, shared: null });
    });

    it("scrollContainer: a push lands the container at the top and leaves the window", async () => {
      const pane = place();
      const paneScrollTo = vi.fn();

      pane.scrollTo = paneScrollTo;
      await memoryRouter("/cars");
      mount({ mode: "restore", scrollContainer: () => pane });
      await router.navigate("car", { id: "x" });
      flush();

      expect({
        pane: paneScrollTo.mock.calls,
        window: scrollTo.mock.calls,
      }).toStrictEqual({
        pane: [[{ top: 0, left: 0, behavior: "auto" }]],
        window: [],
      });
    });

    it("scrollContainer: Back restores the position of the container that the app gives now (#3335)", async () => {
      const createPane = (): HTMLElement => {
        const pane = place();

        pane.scrollTo = (opts?: ScrollToOptions | number) => {
          pane.scrollTop = (opts as ScrollToOptions).top ?? 0;
        };

        return pane;
      };
      const first = createPane();
      const last = createPane();

      await memoryRouter("/cars");

      const { rerender } = mount({ scrollContainer: () => first });

      rerender(provider({ scrollContainer: () => last }));
      last.scrollTop = 1200;
      await router.navigate("car", { id: "x" });
      flush();

      const opened = last.scrollTop;

      await back("/cars");
      flush();

      expect({
        opened,
        back: last.scrollTop,
        first: first.scrollTop,
      }).toStrictEqual({ opened: 0, back: 1200, first: 0 });
    });

    it("scrollContainer: a card that puts itself into the URL as it opens leaves the list's position to the list (#3494)", async () => {
      const list = place();
      const card = place();

      function Card(): null {
        useLayoutEffect(() => {
          void router.navigate("car", { id: "x" });
        }, []);

        return null;
      }

      await memoryRouter("/cars");

      const { rerender } = mount({ scrollContainer: () => list });

      list.scrollTop = 1200;
      // One commit opens the card and names its box.
      rerender(
        <RouterProvider
          router={router}
          scrollRestoration={{ scrollContainer: () => card }}
        >
          <Card />
        </RouterProvider>,
      );
      await until(() => router.getState()?.name === "car");

      expect(saved()).toStrictEqual({ "/cars": 1200 });
    });
  });

  describe("a sessionStorage that fails", () => {
    it("a stored record that is not JSON is replaced, and Back returns to the position the page was left at", async () => {
      sessionStorage.setItem(STORAGE_KEY, "{not json");
      await memoryRouter("/cars");
      mount();
      y = 1200;
      await router.navigate("car", { id: "x" });
      flush();
      await back("/cars");
      flush();

      expect({ y, saved: saved() }).toStrictEqual({
        y: 1200,
        saved: { "/cars": 1200, "/cars/x": 0 },
      });
    });

    it("a sessionStorage that refuses writes keeps the positions for the life of the page", async () => {
      await memoryRouter("/cars");
      vi.spyOn(sessionStorage, "setItem").mockImplementation(() => {
        throw new DOMException(
          "The quota has been exceeded.",
          "QuotaExceededError",
        );
      });
      mount();
      y = 1200;
      await router.navigate("car", { id: "x" });
      flush();

      const landed = y;

      await back("/cars");
      flush();

      expect({ landed, y }).toStrictEqual({ landed: 0, y: 1200 });
    });
  });

  describe("the restore waits for the page to hold the position", () => {
    it.each([
      ["taller than the position", 5000, 1200],
      ["exactly as tall as the position", 1200, 1200],
      // The pixel of tolerance: a position read at a rounded offset.
      ["a pixel short of the position", 1200, 1201],
    ])("a restore onto a page %s writes once", async (_label, range, top) => {
      await memoryRouter("/cars");
      mount();
      y = top;
      await router.navigate("car", { id: "x" });
      flush();
      max = range;
      scrollTo.mockClear();
      await back("/cars");
      flush();

      expect({ y, writes: scrollTo.mock.calls.length }).toStrictEqual({
        y: Math.min(top, range),
        writes: 1,
      });
    });

    // The container is rendered by the route a frame after the restore
    // starts; meanwhile the window takes the scroll.
    it.each([
      ["the mount", false],
      ["a later render (#3335)", true],
    ])(
      "a container getter of %s that resolves nothing yet keeps the restore running until the container mounts",
      async (_from, later) => {
        let pane: HTMLElement | null = null;
        const paneScrollTo = vi.fn();
        const options: Options = { ...RESTORE, scrollContainer: () => pane };

        await memoryRouter("/cars");

        const { rerender } = mount(later ? RESTORE : options);

        rerender(provider(options));
        y = 1200;
        await router.navigate("car", { id: "x" });
        flush();
        await back("/cars");
        frame();

        expect(y, "the window stands in, and the page holds 1200").toBe(1200);

        pane = place();
        pane.scrollTo = paneScrollTo;
        flush();

        expect(paneScrollTo).toHaveBeenLastCalledWith({
          top: 1200,
          left: 0,
          behavior: "auto",
        });
      },
    );
  });

  describe("a commit while the restore still waits", () => {
    /**
     * Back onto `/cars?page=2`, left at 1200, while the listing is laid out
     * 300 tall: the restore lands clamped and keeps re-applying.
     */
    const retryingRestore = async (): Promise<void> => {
      await memoryRouter("/cars?page=1");
      mount();
      await router.navigate("cars", {}, { page: 2 });
      flush();
      y = 1200;
      await router.navigate("car", { id: "x" });
      flush();
      max = 300;
      await back("/cars?page=2");
      frame();

      expect(y, "clamped").toBe(300);
      expect(frames, "so it re-applies on the next frame").toHaveLength(1);
    };

    it("a push ends it, and lands at the top", async () => {
      await retryingRestore();
      await router.navigate("car", { id: "y" });
      frame();
      max = 5000;
      flush();

      expect(y).toBe(0);
    });

    it("a second Back, onto another page of the same route, ends it", async () => {
      await retryingRestore();
      await back("/cars?page=1");
      frame();
      max = 5000;
      flush();

      // Where page 1 was left.
      expect(y).toBe(0);
    });

    it("a reload that replaces onto another page of the same route ends it", async () => {
      await retryingRestore();
      await router.navigate(
        "cars",
        {},
        { page: 3 },
        { reload: true, replace: true },
      );
      frame();
      max = 5000;
      flush();

      // Page 3 has no saved position.
      expect(y).toBe(0);
    });

    // A redirect after landing.
    it("a replace onto another route ends it, and leaves the scroll where it is", async () => {
      await retryingRestore();
      await router.navigate("car", { id: "y" }, {}, { replace: true });
      frame();
      max = 5000;
      flush();

      expect(y).toBe(300);
    });

    it("a replace on the same route, a query synced into the URL, leaves it running", async () => {
      await retryingRestore();
      await router.navigate(
        "cars",
        {},
        { page: 2, sort: "price" },
        { replace: true },
      );
      frame();
      max = 5000;
      flush();

      expect(y).toBe(1200);
    });
  });

  // A memory-routed widget on a page whose in-page anchors fire `popstate`.
  it("Back restores after a fragment navigation of the page, whose popstate carries no state", async () => {
    await memoryRouter("/cars");
    mount();
    y = 1200;
    await router.navigate("car", { id: "x" });
    flush();

    let popped = false;

    globalThis.addEventListener(
      "popstate",
      () => {
        popped = true;
      },
      { once: true },
    );
    location.hash = "#part";
    await until(() => popped);
    await back("/cars");
    flush();

    expect(y).toBe(1200);
  });

  describe("the fragment of a navigation under browser-plugin", () => {
    beforeEach(async () => {
      history.replaceState(null, "", "/");
      router = createRouter(pages, { defaultRoute: "home" });
      router.usePlugin(browserPluginFactory());
      await router.start();
    });

    it("a push to a fragment scrolls its element into view, and not the window", async () => {
      const part = anchor("part");

      mount();
      await router.navigate("about", {}, {}, { hash: "part" });
      flush();

      expect({
        part: part.mock.calls,
        window: scrollTo.mock.calls,
      }).toStrictEqual({ part: [[{ behavior: "auto" }]], window: [] });
    });

    // A replace on the same route, as scroll spy writes the section in view,
    // can commit before the frame of the push it follows.
    it("the frame of a push to a fragment scrolls to that fragment, though a replace before it ran moved the address to another", async () => {
      const intro = anchor("intro");
      const details = anchor("details");

      mount();
      await router.navigate("about", {}, {}, { hash: "intro" });
      await router.navigate(
        "about",
        {},
        {},
        { hash: "details", replace: true, force: true, hashChange: true },
      );
      flush();

      expect({
        intro: intro.mock.calls.length,
        details: details.mock.calls.length,
      }).toStrictEqual({ intro: 1, details: 0 });
    });

    it("the frame of a push without a fragment lands at the top, though a replace before it ran wrote one", async () => {
      const details = anchor("details");

      mount();
      await router.navigate("about");
      await router.navigate(
        "about",
        {},
        {},
        { hash: "details", replace: true, force: true, hashChange: true },
      );
      flush();

      expect({
        window: scrollTo.mock.calls,
        details: details.mock.calls.length,
      }).toStrictEqual({
        window: [[{ top: 0, left: 0, behavior: "auto" }]],
        details: 0,
      });
    });
  });

  describe("the address's fragment, without a URL plugin", () => {
    /** A router without a URL plugin, on a page the browser shows at `address`. */
    const plainRouter = async (address: string): Promise<void> => {
      history.replaceState(null, "", address);
      router = createRouter(pages, { defaultRoute: "home" });
      await router.start("/");
    };

    it("a push scrolls the element the fragment names into view, and not the window", async () => {
      await plainRouter("/#part");

      const part = anchor("part");

      mount();
      await router.navigate("about");
      flush();

      expect({
        part: part.mock.calls,
        window: scrollTo.mock.calls,
      }).toStrictEqual({ part: [[{ behavior: "auto" }]], window: [] });
    });

    it("the fragment is percent-decoded before it names the element", async () => {
      await plainRouter("/#price%20list");

      const list = anchor("price list");

      mount();
      await router.navigate("about");
      flush();

      expect(list).toHaveBeenCalledWith({ behavior: "auto" });
    });

    it("anchorScrolling: false lands at the top, though the fragment names an element", async () => {
      await plainRouter("/#part");

      const part = anchor("part");

      mount({ mode: "restore", anchorScrolling: false });
      await router.navigate("about");
      flush();

      expect({
        part: part.mock.calls.length,
        window: scrollTo.mock.calls,
      }).toStrictEqual({
        part: 0,
        window: [[{ top: 0, left: 0, behavior: "auto" }]],
      });
    });
  });

  describe("unmount", () => {
    it("an unmounted provider saves no position and scrolls nothing on a later navigation", async () => {
      await memoryRouter("/cars");
      mount().unmount();
      y = 1200;
      await router.navigate("car", { id: "x" });
      flush();

      expect({ saved: saved(), y }).toStrictEqual({ saved: null, y: 1200 });
    });

    it("unmount removes every window listener the provider added", async () => {
      await memoryRouter("/cars");

      const added = vi.spyOn(globalThis, "addEventListener");
      const removed = vi.spyOn(globalThis, "removeEventListener");

      mount().unmount();

      const left = added.mock.calls.filter(([type, listener]) =>
        removed.mock.calls.every(
          ([removedType, removedListener]) =>
            removedType !== type || removedListener !== listener,
        ),
      );

      expect(added).toHaveBeenCalled();
      expect(left).toStrictEqual([]);
    });
  });
});
