import { createRouter } from "@real-router/core";
import { getPluginApi } from "@real-router/core/api";
import { render } from "@solidjs/testing-library";
import { createMemo, createSignal, flush, Loading } from "solid-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { RouterProvider, RouteView } from "@real-router/solid";

import { createTestRouterWithADefaultRouter } from "../helpers";

import type { Router } from "@real-router/core";
import type { ComponentProps, ParentProps } from "solid-js";

type ScrollRestorationProps = Pick<
  ComponentProps<typeof RouterProvider>,
  "scrollRestoration"
>;

type ScrollRestorationOptions = NonNullable<
  ScrollRestorationProps["scrollRestoration"]
>;

/** The content of a page whose data does not come. */
const Waiting = () => {
  const text = createMemo(() => new Promise<string>(() => {}));

  return <p>{text()}</p>;
};

// The boxes of an app with two scrolled panes.
type Box = "first" | "last";

// Options whose field is on the prototype.
class Container {
  readonly box: () => HTMLElement;

  get scrollContainer(): () => HTMLElement {
    return this.box;
  }

  constructor(box: () => HTMLElement) {
    this.box = box;
  }
}

// A router whose navigation metadata (`state.context.navigation`) is written by
// a minimal test plugin — exactly how navigation-plugin publishes direction /
// navigationType, but without the Navigation API that jsdom lacks. Lets the
// back/traverse restore branch run through real integration (real router + real
// plugin + real navigate), not a hand-built fake state.
function createNavRouter(nav: {
  direction?: "forward" | "back" | "unknown";
  navigationType?: "push" | "replace" | "traverse" | "reload";
}): Router {
  const r = createRouter(
    [
      { name: "test", path: "/" },
      { name: "about", path: "/about" },
    ],
    { defaultRoute: "test", queryParamsMode: "loose" },
  );

  r.usePlugin((rt) => {
    const claim = getPluginApi(rt).claimContextNamespace("navigation");

    return {
      onTransitionSuccess: (toState) => {
        claim.write(toState, nav);
      },
    };
  });

  return r;
}

// A router with NO URL plugin → `state.context.url` is undefined, so
// scrollToHashOrTop takes the DOM fallback path (reads `location.hash`).
function createPlainRouter(): Router {
  return createRouter(
    [
      { name: "home", path: "/" },
      { name: "about", path: "/about" },
    ],
    { defaultRoute: "home", queryParamsMode: "loose" },
  );
}

const STORAGE_KEY = "real-router:scroll";

function setScrollY(y: number): void {
  Object.defineProperty(globalThis, "scrollY", {
    value: y,
    configurable: true,
  });
}

// `sessionStorage` here is a plain-object mock, not jsdom's Storage. A spy on the
// live object fails: Web Storage is a Proxy whose named-property setter swallows the
// spy as a stored *item*. The mock is spyable AND controllable (make
// `setItem`/`getItem` throw for the failure paths), whichever Storage the host provides.
// Why, in full: IMPLEMENTATION_NOTES.md § "Adapter scroll tests mock `sessionStorage`".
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

describe("RouterProvider — scrollRestoration", () => {
  let router: Router;

  beforeEach(async () => {
    vi.stubGlobal("sessionStorage", createMockStorage());
    sessionStorage.clear();
    history.scrollRestoration = "auto";
    vi.stubGlobal(
      "requestAnimationFrame",
      (cb: FrameRequestCallback): number => {
        cb(0);

        return 0;
      },
    );
    router = createTestRouterWithADefaultRouter();
    await router.start("/");
  });

  afterEach(() => {
    router.stop();
    sessionStorage.clear();
    history.scrollRestoration = "auto";
    document.body.replaceChildren();
    vi.unstubAllGlobals();
  });

  it("no scrollRestoration prop — history.scrollRestoration unchanged", () => {
    render(() => (
      <RouterProvider router={router}>
        <div />
      </RouterProvider>
    ));

    expect(history.scrollRestoration).toBe("auto");
  });

  it("scrollRestoration provided — flips history.scrollRestoration to 'manual'", () => {
    render(() => (
      <RouterProvider router={router} scrollRestoration={{ mode: "restore" }}>
        <div />
      </RouterProvider>
    ));

    expect(history.scrollRestoration).toBe("manual");
  });

  it("unmount restores history.scrollRestoration", () => {
    const { unmount } = render(() => (
      <RouterProvider router={router} scrollRestoration={{ mode: "restore" }}>
        <div />
      </RouterProvider>
    ));

    expect(history.scrollRestoration).toBe("manual");

    unmount();

    expect(history.scrollRestoration).toBe("auto");
  });

  it("pagehide captures position when enabled", () => {
    Object.defineProperty(globalThis, "scrollY", {
      value: 250,
      configurable: true,
    });

    const { unmount } = render(() => (
      <RouterProvider router={router} scrollRestoration={{ mode: "restore" }}>
        <div />
      </RouterProvider>
    ));

    globalThis.dispatchEvent(new Event("pagehide"));
    flush();

    const raw = sessionStorage.getItem(STORAGE_KEY);

    expect(raw).not.toBeNull(); // scroll position must have been saved

    const saved = JSON.parse(raw!) as Record<string, number>;

    expect(Object.values(saved)).toContain(250);

    unmount();
  });

  // The utility subscribes to the router as it is created. The provider reads
  // `scrollRestoration` once, as it mounts, so a new object makes no other one.
  it("replacing the options ref with same fields — does NOT re-create the utility", () => {
    const [opts, setOpts] = createSignal<ScrollRestorationOptions>({
      mode: "restore",
    });

    render(() => (
      <RouterProvider router={router} scrollRestoration={opts()}>
        <div />
      </RouterProvider>
    ));
    const subscribe = vi.spyOn(router, "subscribe");

    setOpts({ mode: "restore" });
    flush();

    expect(subscribe).not.toHaveBeenCalled();
  });

  // ── mode branches ─────────────────────────────────────────────────────────

  it("mode 'native' — no flip, no scroll on navigation", async () => {
    const scrollTo = vi.spyOn(globalThis, "scrollTo");

    render(() => (
      <RouterProvider router={router} scrollRestoration={{ mode: "native" }}>
        <div />
      </RouterProvider>
    ));

    expect(history.scrollRestoration).toBe("auto");

    await router.navigate("about");

    expect(scrollTo).not.toHaveBeenCalled();
  });

  it("mode 'top' — scrolls to top on navigation", async () => {
    const scrollTo = vi.spyOn(globalThis, "scrollTo");

    render(() => (
      <RouterProvider router={router} scrollRestoration={{ mode: "top" }}>
        <div />
      </RouterProvider>
    ));

    await router.navigate("about");

    expect(scrollTo).toHaveBeenCalledWith({
      top: 0,
      left: 0,
      behavior: "auto",
    });
  });

  // ── capture / restore ─────────────────────────────────────────────────────

  it("captures the previous route's position on navigation", async () => {
    setScrollY(250);
    flush();

    render(() => (
      <RouterProvider router={router} scrollRestoration={{ mode: "restore" }}>
        <div />
      </RouterProvider>
    ));

    await router.navigate("about");

    const saved = JSON.parse(sessionStorage.getItem(STORAGE_KEY)!) as Record<
      string,
      number
    >;

    expect(Object.values(saved)).toContain(250);
  });

  it("in-place replace navigation leaves scroll untouched (restore skipped)", async () => {
    const scrollTo = vi.spyOn(globalThis, "scrollTo");

    setScrollY(120);
    flush();

    render(() => (
      <RouterProvider router={router} scrollRestoration={{ mode: "restore" }}>
        <div />
      </RouterProvider>
    ));

    await router.navigate("about", {}, undefined, { replace: true });

    // Capture still runs, but the restore arm is skipped for a genuine replace.
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it("restores the saved position on a reload navigation", async () => {
    const scrollTo = vi.spyOn(globalThis, "scrollTo");

    setScrollY(0);
    flush();

    render(() => (
      <RouterProvider router={router} scrollRestoration={{ mode: "restore" }}>
        <div />
      </RouterProvider>
    ));

    await router.navigate("about");

    scrollTo.mockClear();
    setScrollY(180);
    flush(); // user scrolled within "about"

    await router.navigate("about", {}, undefined, { reload: true });

    // reload → capture about@180, then restore about@180.
    expect(scrollTo).toHaveBeenCalledWith({
      top: 180,
      left: 0,
      behavior: "auto",
    });
  });

  it("scrolls to the hash anchor on a push navigation", async () => {
    const anchor = document.createElement("div");

    anchor.id = "section-2";
    document.body.append(anchor);
    const scrollIntoView = vi.fn();

    anchor.scrollIntoView = scrollIntoView;

    render(() => (
      <RouterProvider router={router} scrollRestoration={{ mode: "restore" }}>
        <div />
      </RouterProvider>
    ));

    await router.navigate("about", {}, undefined, { hash: "section-2" });

    expect(scrollIntoView).toHaveBeenCalledWith({ behavior: "auto" });

    anchor.remove();
  });

  // ── scrollContainer ───────────────────────────────────────────────────────

  it("captures and restores through a scroll container (instant early-stop)", async () => {
    const container = document.createElement("div");

    document.body.append(container);

    let top = 0;

    Object.defineProperty(container, "scrollTop", {
      get: () => top,
      configurable: true,
    });
    // Reflect the write so restorePos' instant early-stop (|scrollTop-top|<=1)
    // triggers instead of running the whole retry budget.
    const containerScrollTo = vi.fn((opts: { top: number }) => {
      top = opts.top;
    });

    container.scrollTo =
      containerScrollTo as unknown as typeof container.scrollTo;

    render(() => (
      <RouterProvider
        router={router}
        scrollRestoration={{
          mode: "restore",
          scrollContainer: () => container,
        }}
      >
        <div />
      </RouterProvider>
    ));

    top = 140; // user scrolled the container on "home"

    await router.navigate("about");

    // readPos read the container's scrollTop (140), not window.scrollY.
    const saved = JSON.parse(sessionStorage.getItem(STORAGE_KEY)!) as Record<
      string,
      number
    >;

    expect(Object.values(saved)).toContain(140);

    // The push restore above reset the container to 0; now the user scrolls
    // "about" to 220 before reloading it.
    containerScrollTo.mockClear();
    top = 220;

    await router.navigate("about", {}, undefined, { reload: true });

    // reload → capture about@220, then restorePos through the container; the
    // reflected write makes the instant early-stop fire on the first frame.
    expect(containerScrollTo).toHaveBeenCalledWith({
      top: 220,
      left: 0,
      behavior: "auto",
    });

    container.remove();
  });

  it("restore falls back to window while the container is absent, then retries", async () => {
    const scrollTo = vi.spyOn(globalThis, "scrollTo");
    let container: HTMLElement | null = null;

    render(() => (
      <RouterProvider
        router={router}
        scrollRestoration={{
          mode: "restore",
          scrollContainer: () => container,
        }}
      >
        <div />
      </RouterProvider>
    ));

    setScrollY(60);
    flush();

    await router.navigate("about");

    scrollTo.mockClear();

    await router.navigate("about", {}, undefined, { reload: true });

    // Container getter returns null → restorePos falls back to window across the
    // retry budget (harmless clamp) — window scrollTo is invoked.
    expect(scrollTo).toHaveBeenCalledWith(
      expect.objectContaining({ left: 0, behavior: "auto" }),
    );
  });

  // Solid leaves the element of a page that has gone in the variable of its
  // `ref`.
  it("scrolls the window on a page without a container, once the one of a `ref` has left the page", async () => {
    const scrollTo = vi.spyOn(globalThis, "scrollTo");
    let container: HTMLElement | null = null;

    render(() => (
      <RouterProvider
        router={router}
        scrollRestoration={{ scrollContainer: () => container }}
      >
        <RouteView nodeName="">
          <RouteView.Match segment="test">
            <main
              ref={(element) => {
                element.scrollTo = () => undefined;
                container = element;
              }}
            />
          </RouteView.Match>
        </RouteView>
      </RouterProvider>
    ));
    await router.navigate("about");
    scrollTo.mockClear();
    setScrollY(900);
    await router.navigate("home");

    expect({
      saved: JSON.parse(sessionStorage.getItem(STORAGE_KEY)!) as unknown,
      scrolls: scrollTo.mock.calls,
    }).toStrictEqual({
      saved: { "/": 0, "/about": 900 },
      scrolls: [[{ top: 0, left: 0, behavior: "auto" }]],
    });
  });

  // It writes the element of a page there before that page has it, too.
  it("leaves the window alone while the container of a `ref` waits for its data", async () => {
    const scrollTo = vi.spyOn(globalThis, "scrollTo");
    let container: HTMLElement | null = null;

    render(() => (
      <RouterProvider
        router={router}
        scrollRestoration={{ scrollContainer: () => container }}
      >
        <RouteView nodeName="">
          <RouteView.Match segment="about">
            <Loading fallback="…">
              <main
                ref={(element) => {
                  element.scrollTo = () => undefined;
                  container = element;
                }}
              >
                <Waiting />
              </main>
            </Loading>
          </RouteView.Match>
        </RouteView>
      </RouterProvider>
    ));
    await router.navigate("about");

    expect(container).toHaveProperty("isConnected", false);
    expect(scrollTo).not.toHaveBeenCalled();

    // The reader goes on to a page without a container.
    await router.navigate("home");

    expect(scrollTo.mock.calls).toStrictEqual([
      [{ top: 0, left: 0, behavior: "auto" }],
    ]);
  });

  it("leaves the window alone when the query changes meanwhile, at an address that had a slash at the end", async () => {
    let container: HTMLElement | undefined;

    router.stop();
    router = createRouter([{ name: "list", path: "/list?sort" }]);
    await router.start("/list/");
    render(() => (
      <RouterProvider
        router={router}
        scrollRestoration={{ scrollContainer: () => container ?? null }}
      >
        <Loading fallback="…">
          <main ref={container}>
            <Waiting />
          </main>
        </Loading>
      </RouterProvider>
    ));
    container!.scrollTo = () => undefined;

    const scrollTo = vi.spyOn(globalThis, "scrollTo");

    await router.navigate("list", {}, { sort: "price" });

    expect(container).toHaveProperty("isConnected", false);
    expect(scrollTo).not.toHaveBeenCalled();
  });

  // ── options that the app replaces ─────────────────────────────────────────

  // The signals of an app are ahead of the listener that saves the position, so
  // a function read there would be the one of the page that comes.
  it.each<
    [
      form: string,
      props: (
        boxes: Record<Box, () => HTMLElement>,
        name: () => Box,
      ) => ScrollRestorationProps,
    ]
  >([
    [
      "another function",
      (boxes, name) => ({
        scrollRestoration: { scrollContainer: boxes[name()] },
      }),
    ],
    [
      "no option any more",
      (boxes, name) =>
        name() === "first"
          ? { scrollRestoration: { scrollContainer: boxes.first } }
          : {},
    ],
    [
      "a getter, as omit() and a store give",
      (boxes, name) => ({
        scrollRestoration: {
          get scrollContainer() {
            return boxes[name()];
          },
        },
      }),
    ],
    [
      "an instance of a class",
      (boxes, name) => ({ scrollRestoration: new Container(boxes[name()]) }),
    ],
  ])(
    "saves the position of the container it was mounted with — %s",
    async (_form, props) => {
      const elements = {
        first: document.createElement("div"),
        last: document.createElement("div"),
      };
      const boxes = { first: () => elements.first, last: () => elements.last };
      const [name, setName] = createSignal<Box>("first");
      const windowScrollTo = vi.spyOn(globalThis, "scrollTo");

      document.body.append(elements.first, elements.last);
      elements.first.scrollTo = () => undefined;
      router.subscribe(() => {
        setName("last");
      });
      render(() => (
        <RouterProvider router={router} {...props(boxes, name)}>
          <div />
        </RouterProvider>
      ));

      elements.first.scrollTop = 700;
      await router.navigate("about");

      expect({
        saved: JSON.parse(
          sessionStorage.getItem(STORAGE_KEY) ?? "null",
        ) as unknown,
        scrolledWindow: windowScrollTo.mock.calls.length,
      }).toStrictEqual({ saved: { "/": 700 }, scrolledWindow: 0 });
    },
  );

  it("reads nothing but its options from the props that a component of the app hands over", async () => {
    const list = document.createElement("div");
    let pagesBuilt = 0;

    document.body.append(list);

    const Page = () => {
      pagesBuilt += 1;

      return <div />;
    };

    const Scrolled = (props: ParentProps<ScrollRestorationOptions>) => (
      <RouterProvider router={router} scrollRestoration={props}>
        {props.children}
      </RouterProvider>
    );

    render(() => (
      <Scrolled scrollContainer={() => list}>
        <Page />
      </Scrolled>
    ));

    list.scrollTop = 700;
    list.scrollTo = () => undefined;
    await router.navigate("about");

    expect({
      pagesBuilt,
      saved: sessionStorage.getItem(STORAGE_KEY),
    }).toStrictEqual({ pagesBuilt: 1, saved: JSON.stringify({ "/": 700 }) });
  });

  // ── options ───────────────────────────────────────────────────────────────

  it("anchorScrolling: false — hash navigation scrolls to top instead of the anchor", async () => {
    const anchor = document.createElement("div");

    anchor.id = "section-3";
    document.body.append(anchor);
    const scrollIntoView = vi.fn();

    anchor.scrollIntoView = scrollIntoView;
    const scrollTo = vi.spyOn(globalThis, "scrollTo");

    render(() => (
      <RouterProvider
        router={router}
        scrollRestoration={{ mode: "restore", anchorScrolling: false }}
      >
        <div />
      </RouterProvider>
    ));

    await router.navigate("about", {}, undefined, { hash: "section-3" });

    expect(scrollIntoView).not.toHaveBeenCalled();
    expect(scrollTo).toHaveBeenCalledWith({
      top: 0,
      left: 0,
      behavior: "auto",
    });

    anchor.remove();
  });

  it("behavior: 'smooth' is forwarded to scrollTo", async () => {
    const scrollTo = vi.spyOn(globalThis, "scrollTo");

    render(() => (
      <RouterProvider
        router={router}
        scrollRestoration={{ mode: "top", behavior: "smooth" }}
      >
        <div />
      </RouterProvider>
    ));

    await router.navigate("about");

    expect(scrollTo).toHaveBeenCalledWith({
      top: 0,
      left: 0,
      behavior: "smooth",
    });
  });

  it("storageKey: the positions go under the given key, and none under the default one", async () => {
    setScrollY(1200);
    flush();
    render(() => (
      <RouterProvider
        router={router}
        scrollRestoration={{ storageKey: "app-a:scroll" }}
      >
        <div />
      </RouterProvider>
    ));

    await router.navigate("about");

    expect({
      own: sessionStorage.getItem("app-a:scroll"),
      shared: sessionStorage.getItem(STORAGE_KEY),
    }).toStrictEqual({ own: JSON.stringify({ "/": 1200 }), shared: null });
  });

  // ── hash fallback (no URL plugin → location.hash) ─────────────────────────

  it("scrolls to the location.hash anchor when no URL plugin is installed", async () => {
    const plain = createPlainRouter();

    await plain.start("/");

    const anchor = document.createElement("div");

    anchor.id = "frag";
    document.body.append(anchor);
    const scrollIntoView = vi.fn();

    anchor.scrollIntoView = scrollIntoView;
    globalThis.location.hash = "#frag";

    render(() => (
      <RouterProvider router={plain} scrollRestoration={{ mode: "restore" }}>
        <div />
      </RouterProvider>
    ));

    await plain.navigate("about");

    expect(scrollIntoView).toHaveBeenCalledWith({ behavior: "auto" });

    anchor.remove();
    globalThis.location.hash = "";
    plain.stop();
  });

  it("tolerates a malformed location.hash (decode throws → raw slice)", async () => {
    const plain = createPlainRouter();

    await plain.start("/");

    // "%E0%A4%A" is an incomplete escape — decodeURIComponent throws, so the
    // code falls back to the raw slice "%E0%A4%A" as the id.
    const anchor = document.createElement("div");

    anchor.id = "%E0%A4%A";
    document.body.append(anchor);
    const scrollIntoView = vi.fn();

    anchor.scrollIntoView = scrollIntoView;
    globalThis.location.hash = "#%E0%A4%A";

    render(() => (
      <RouterProvider router={plain} scrollRestoration={{ mode: "restore" }}>
        <div />
      </RouterProvider>
    ));

    await plain.navigate("about");

    expect(scrollIntoView).toHaveBeenCalled();

    anchor.remove();
    globalThis.location.hash = "";
    plain.stop();
  });

  it("scrolls to top when the location.hash anchor is not found", async () => {
    const plain = createPlainRouter();

    await plain.start("/");
    const scrollTo = vi.spyOn(globalThis, "scrollTo");

    globalThis.location.hash = "#missing";

    render(() => (
      <RouterProvider router={plain} scrollRestoration={{ mode: "restore" }}>
        <div />
      </RouterProvider>
    ));

    await plain.navigate("about");

    // No matching element → writePos(0).
    expect(scrollTo).toHaveBeenCalledWith({
      top: 0,
      left: 0,
      behavior: "auto",
    });

    globalThis.location.hash = "";
    plain.stop();
  });

  // ── putPos skip-same-value ────────────────────────────────────────────────

  it("does not re-serialize when a route is left at its already-stored position", async () => {
    setScrollY(75);
    flush();

    render(() => (
      <RouterProvider router={router} scrollRestoration={{ mode: "restore" }}>
        <div />
      </RouterProvider>
    ));

    // Router starts on "test" (path "/"). First leave captures test@75.
    await router.navigate("about");

    // Back to "test", still at scroll 75.
    await router.navigate("test");

    const setItem = vi.spyOn(sessionStorage, "setItem");

    setScrollY(75);
    flush();

    // Leave "test" AGAIN at the same 75 → putPos sees cached[test] === 75 and
    // skips both the in-memory write and the setItem.
    await router.navigate("about");

    expect(setItem).not.toHaveBeenCalled();
  });

  it("tolerates a sessionStorage read failure (loadStore falls back to {})", async () => {
    vi.spyOn(sessionStorage, "getItem").mockImplementation(() => {
      throw new Error("storage blocked");
    });
    setScrollY(50);
    flush();

    render(() => (
      <RouterProvider router={router} scrollRestoration={{ mode: "restore" }}>
        <div />
      </RouterProvider>
    ));

    // Capture → loadStore → getItem throws → store defaults to {}; no crash.
    await expect(router.navigate("about")).resolves.not.toThrow();
  });

  // ── back / traverse restore (navigation-plugin metadata) ──────────────────

  it("restores the saved position on a back navigation", async () => {
    const navRouter = createNavRouter({ direction: "back" });

    await navRouter.start("/");
    const scrollTo = vi.spyOn(globalThis, "scrollTo");

    setScrollY(200);
    flush();

    render(() => (
      <RouterProvider
        router={navRouter}
        scrollRestoration={{ mode: "restore" }}
      >
        <div />
      </RouterProvider>
    ));

    // First leave captures test@200.
    await navRouter.navigate("about");

    scrollTo.mockClear();
    setScrollY(0);
    flush();

    // Back to "test" → nav.direction === "back" → restore the saved test@200.
    await navRouter.navigate("test");

    expect(scrollTo).toHaveBeenCalledWith({
      top: 200,
      left: 0,
      behavior: "auto",
    });

    navRouter.stop();
  });

  it("restores the saved position on a traverse navigation", async () => {
    const navRouter = createNavRouter({ navigationType: "traverse" });

    await navRouter.start("/");
    const scrollTo = vi.spyOn(globalThis, "scrollTo");

    setScrollY(310);
    flush();

    render(() => (
      <RouterProvider
        router={navRouter}
        scrollRestoration={{ mode: "restore" }}
      >
        <div />
      </RouterProvider>
    ));

    await navRouter.navigate("about");

    scrollTo.mockClear();
    setScrollY(0);
    flush();

    // navigationType === "traverse" → restore the saved test@310.
    await navRouter.navigate("test");

    expect(scrollTo).toHaveBeenCalledWith({
      top: 310,
      left: 0,
      behavior: "auto",
    });

    navRouter.stop();
  });

  // ── exotic param values (the key is state.path) ───────────────────────────

  it("captures a route whose params hold a function and a nested object", async () => {
    const plain = createPlainRouter();

    await plain.start("/");
    setScrollY(140);
    flush();

    render(() => (
      <RouterProvider router={plain} scrollRestoration={{ mode: "restore" }}>
        <div />
      </RouterProvider>
    ));

    // Land on a route carrying exotic param values (kept verbatim in
    // state.params — navigate does not coerce them). `about` declares none
    // of them, so its path stays `/about`.
    await plain.navigate("about", {
      fn: (() => 1) as unknown as string,
      obj: { b: 2, a: 1 } as unknown as string,
      str: "x",
    });

    const setItem = vi.spyOn(sessionStorage, "setItem");

    setScrollY(140);
    flush();

    // Leaving it captures the route under its path, `/about`: no param value
    // reaches the key.
    await plain.navigate("home");

    expect(setItem).toHaveBeenCalled(); // capture succeeded

    plain.stop();
  });

  // ⚠ Inverted by #1923, not deleted. These pinned a DEGRADATION: the key went
  // through `JSON.stringify`, so a `BigInt` param threw, capture and restore
  // were skipped for that route and the provider warned once. The key is
  // `state.path` now — a string that cannot reach a serializer — so the failure
  // mode does not exist and these assert the working behaviour instead.
  it("captures normally for a route with a BigInt param, and does not warn", async () => {
    const errorSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    const plain = createPlainRouter();

    await plain.start("/");
    setScrollY(90);
    flush();

    render(() => (
      <RouterProvider router={plain} scrollRestoration={{ mode: "restore" }}>
        <div />
      </RouterProvider>
    ));

    await plain.navigate("about", { big: 1n as unknown as string });

    // Leaving the BigInt route: the key is its path, so capture is ordinary.
    await plain.navigate("home");

    expect(errorSpy).not.toHaveBeenCalled();

    plain.stop();
  });

  // ── option / store / edge coverage ────────────────────────────────────────

  it("defaults to mode 'restore' when the mode field is omitted", async () => {
    const scrollTo = vi.spyOn(globalThis, "scrollTo");

    render(() => (
      <RouterProvider router={router} scrollRestoration={{}}>
        <div />
      </RouterProvider>
    ));

    // Default "restore" mode still flips history + drives scrollToHashOrTop.
    expect(history.scrollRestoration).toBe("manual");

    await router.navigate("about");

    expect(scrollTo).toHaveBeenCalledWith({
      top: 0,
      left: 0,
      behavior: "auto",
    });
  });

  it("loads an existing scroll store from sessionStorage and merges into it", async () => {
    sessionStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ "preexisting:{}": 300 }),
    );
    setScrollY(120);
    flush();

    render(() => (
      <RouterProvider router={router} scrollRestoration={{ mode: "restore" }}>
        <div />
      </RouterProvider>
    ));

    // Capture → putPos → loadStore parses the pre-existing raw JSON.
    await router.navigate("about");

    const saved = JSON.parse(sessionStorage.getItem(STORAGE_KEY)!) as Record<
      string,
      number
    >;

    expect(saved["preexisting:{}"]).toBe(300); // pre-existing entry preserved
    expect(Object.values(saved)).toContain(120); // new capture merged in
  });

  it.each([
    // jsdom lays nothing out, so `scrollHeight` is 0 unless a cell sets it.
    // Initial attempt + the retry budget.
    ["re-applies while the content cannot hold the position", 0, 11],
    ["applies once when the content holds the position", 5000, 1],
  ])("smooth container restore %s", async (_label, scrollHeight, calls) => {
    const container = document.createElement("div");

    document.body.append(container);
    // The position the reload captures, and then restores.
    Object.defineProperty(container, "scrollTop", {
      get: () => 900,
      configurable: true,
    });
    Object.defineProperty(container, "scrollHeight", {
      value: scrollHeight,
      configurable: true,
    });
    const containerScrollTo = vi.fn();

    container.scrollTo = containerScrollTo;

    render(() => (
      <RouterProvider
        router={router}
        scrollRestoration={{
          mode: "restore",
          behavior: "smooth",
          scrollContainer: () => container,
        }}
      >
        <div />
      </RouterProvider>
    ));

    containerScrollTo.mockClear();

    await router.navigate("test", {}, undefined, { reload: true });

    expect(containerScrollTo).toHaveBeenCalledTimes(calls);
    expect(containerScrollTo).toHaveBeenLastCalledWith({
      top: 900,
      left: 0,
      behavior: "smooth",
    });

    container.remove();
  });

  // ⚠ This one pins the COST of keying by location: `big` is undeclared, so it
  // never reaches the URL and both navigations describe one location.
  it("two states differing only by an undeclared param share one bucket", async () => {
    const errorSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    const plain = createPlainRouter();

    await plain.start("/");

    render(() => (
      <RouterProvider router={plain} scrollRestoration={{ mode: "restore" }}>
        <div />
      </RouterProvider>
    ));

    await plain.navigate("about", { big: 1n as unknown as string });
    await plain.navigate("home");
    await plain.navigate("about", { big: 2n as unknown as string });
    await plain.navigate("home");

    expect(errorSpy).not.toHaveBeenCalled();

    const stored = JSON.parse(
      sessionStorage.getItem(STORAGE_KEY) ?? "{}",
    ) as Record<string, number>;

    expect(
      Object.keys(stored).filter((k) => k.startsWith("/about")),
      "one location, one bucket",
    ).toHaveLength(1);

    plain.stop();
  });

  it("reload of a route with a BigInt param restores its saved position", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const scrollTo = vi.spyOn(globalThis, "scrollTo");
    const plain = createPlainRouter();

    await plain.start("/");

    render(() => (
      <RouterProvider router={plain} scrollRestoration={{ mode: "restore" }}>
        <div />
      </RouterProvider>
    ));

    await plain.navigate("about", { big: 1n as unknown as string });

    // Store a position for /about by leaving it, then come back.
    setScrollY(90);
    flush();
    await plain.navigate("home");
    await plain.navigate("about", { big: 1n as unknown as string });

    scrollTo.mockClear();

    // Reload: the key is the path, so the stored position is found and applied.
    await plain.navigate("about", { big: 1n as unknown as string }, undefined, {
      reload: true,
    });

    expect(scrollTo).toHaveBeenCalledWith({
      top: 90,
      left: 0,
      behavior: "auto",
    });

    plain.stop();
  });

  it("reload restores to 0 when the target has no stored position", async () => {
    const scrollTo = vi.spyOn(globalThis, "scrollTo");

    setScrollY(50);
    flush();

    render(() => (
      <RouterProvider router={router} scrollRestoration={{ mode: "restore" }}>
        <div />
      </RouterProvider>
    ));

    await router.navigate("about");

    scrollTo.mockClear();

    // reload-navigate to a never-visited route → loadStore()[key] is undefined
    // → the `?? 0` fallback restores to top.
    await router.navigate("home", {}, undefined, { reload: true });

    expect(scrollTo).toHaveBeenCalledWith({
      top: 0,
      left: 0,
      behavior: "auto",
    });
  });

  it("back navigation to a BigInt-param route with nothing saved restores to 0", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const scrollTo = vi.spyOn(globalThis, "scrollTo");
    const navRouter = createNavRouter({ direction: "back" });

    await navRouter.start("/");

    render(() => (
      <RouterProvider
        router={navRouter}
        scrollRestoration={{ mode: "restore" }}
      >
        <div />
      </RouterProvider>
    ));

    scrollTo.mockClear();

    // back arm → nothing is saved under `/about` yet → restorePos(0).
    await navRouter.navigate("about", { big: 1n as unknown as string });

    expect(scrollTo).toHaveBeenCalledWith({
      top: 0,
      left: 0,
      behavior: "auto",
    });

    navRouter.stop();
  });

  it("pagehide captures a route with a BigInt param like any other", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const plain = createPlainRouter();

    await plain.start("/");

    render(() => (
      <RouterProvider router={plain} scrollRestoration={{ mode: "restore" }}>
        <div />
      </RouterProvider>
    ));

    await plain.navigate("about", { big: 1n as unknown as string });

    const setItem = vi.spyOn(sessionStorage, "setItem");

    globalThis.dispatchEvent(new Event("pagehide"));
    flush();

    // onPageHide keys by path, so an unserializable param no longer skips
    // the capture.
    expect(setItem).toHaveBeenCalledTimes(1);

    plain.stop();
  });

  it("pagehide is a no-op when the router has no active state", () => {
    render(() => (
      <RouterProvider router={router} scrollRestoration={{ mode: "restore" }}>
        <div />
      </RouterProvider>
    ));

    router.stop(); // getState() now returns undefined
    const setItem = vi.spyOn(sessionStorage, "setItem");

    globalThis.dispatchEvent(new Event("pagehide"));
    flush();

    expect(setItem).not.toHaveBeenCalled();
  });
});

// A separate suite with a DEFERRED rAF (setTimeout-backed) so the navigation's
// scroll effect can be interrupted (provider destroyed) before its frame runs.
describe("RouterProvider — scrollRestoration (destroyed guard)", () => {
  let router: Router;

  beforeEach(async () => {
    vi.stubGlobal("sessionStorage", createMockStorage());
    sessionStorage.clear();
    history.scrollRestoration = "auto";
    vi.useFakeTimers();
    vi.stubGlobal(
      "requestAnimationFrame",
      (cb: FrameRequestCallback): number => {
        setTimeout(() => {
          cb(0);
        }, 0);

        return 0;
      },
    );
    vi.stubGlobal("cancelAnimationFrame", (): void => {
      /* cleared via vi.clearAllTimers */
    });
    router = createTestRouterWithADefaultRouter();
    await router.start("/");
  });

  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
    router.stop();
    sessionStorage.clear();
    vi.unstubAllGlobals();
  });

  it("the navigation rAF bails when the provider is destroyed before the frame runs", async () => {
    const scrollTo = vi.spyOn(globalThis, "scrollTo");

    const { unmount } = render(() => (
      <RouterProvider router={router} scrollRestoration={{ mode: "restore" }}>
        <div />
      </RouterProvider>
    ));

    // Capture runs synchronously; the restore is deferred into the rAF.
    await router.navigate("about");

    // Destroy before the deferred rAF fires → the callback sees `destroyed`
    // and returns without restoring.
    unmount();
    scrollTo.mockClear();

    vi.advanceTimersByTime(10);

    expect(scrollTo).not.toHaveBeenCalled();
  });

  it("skips capture for a second navigation before the first frame settles (#782)", async () => {
    setScrollY(100);
    flush();

    render(() => (
      <RouterProvider router={router} scrollRestoration={{ mode: "restore" }}>
        <div />
      </RouterProvider>
    ));

    // First navigation captures test@100 and leaves scrollSettled=false (its
    // restore rAF is still pending under the deferred shim).
    await router.navigate("about");

    const setItem = vi.spyOn(sessionStorage, "setItem");

    // Second navigation lands in the same unsettled window → capture is skipped
    // so it cannot store a foreign position under "about"'s key.
    await router.navigate("home");

    expect(setItem).not.toHaveBeenCalled();

    vi.advanceTimersByTime(10);
  });

  it("restorePos retry bails when the provider is destroyed mid-budget", async () => {
    const navRouter = createNavRouter({ direction: "back" });

    await navRouter.start("/");
    // A position the container cannot hold — jsdom lays it out at no height —
    // so restorePos keeps retrying.
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ "/about": 200 }));

    const container = document.createElement("div");

    document.body.append(container);
    Object.defineProperty(container, "scrollTop", {
      get: () => 0,
      configurable: true,
    });
    const containerScrollTo = vi.fn();

    container.scrollTo = containerScrollTo;

    const { unmount } = render(() => (
      <RouterProvider
        router={navRouter}
        scrollRestoration={{
          mode: "restore",
          scrollContainer: () => container,
        }}
      >
        <div />
      </RouterProvider>
    ));

    // back → schedules the main restore rAF.
    await navRouter.navigate("about");

    // One frame: the first attempt writes 200 and schedules the next retry.
    vi.advanceTimersToNextTimer();

    expect(containerScrollTo).toHaveBeenLastCalledWith({
      top: 200,
      left: 0,
      behavior: "auto",
    });

    const callsBeforeDestroy = containerScrollTo.mock.calls.length;

    unmount(); // destroy mid-budget

    // Next scheduled retry frame sees `destroyed` and returns without writing.
    vi.advanceTimersToNextTimer();

    expect(containerScrollTo).toHaveBeenCalledTimes(callsBeforeDestroy);

    container.remove();
    navRouter.stop();
  });
});
