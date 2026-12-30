import { createRouter } from "@real-router/core";
import { getPluginApi } from "@real-router/core/api";
import { mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createApp,
  defineComponent,
  h,
  nextTick,
  onMounted,
  ref,
  Suspense,
  watch,
  watchEffect,
} from "vue";

import { RouterProvider } from "@real-router/vue";

import { createTestRouterWithADefaultRouter } from "../helpers";

import type { Router } from "@real-router/core";
import type { Component, Ref } from "vue";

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

// Track every mounted provider so leftover instances (their pagehide listener +
// router subscription) are torn down in afterEach — @vue/test-utils has no
// automatic per-test cleanup like @testing-library/react's `render`.
const mountedWrappers: { unmount: () => void }[] = [];

// Mount `<RouterProvider>` through a render-function component — the vue
// analogue of react's `render(<RouterProvider …/>)`. No `act` wrapper: with the
// synchronous rAF shim the capture / scrollTo spies fire synchronously inside
// `router.navigate`, so there is no vue reactivity to flush before asserting.
function mountRouterProvider(
  routerInstance: Router,
  props: Record<string, unknown> = {},
) {
  const wrapper = mount(
    defineComponent({
      setup: () => () =>
        h(
          RouterProvider,
          { router: routerInstance, ...props },
          { default: () => h("div") },
        ),
    }),
  );

  mountedWrappers.push(wrapper);

  return wrapper;
}

function unmountAll(): void {
  for (const wrapper of mountedWrappers) {
    try {
      wrapper.unmount();
    } catch {
      // Already unmounted by the test itself — idempotent teardown.
    }
  }

  mountedWrappers.length = 0;
}

/** A scroll container of an app that has two. */
type Box = "first" | "last";

/** The `scrollRestoration` prop of the public `RouterProvider`. */
type ScrollRestorationOptions = NonNullable<
  InstanceType<typeof RouterProvider>["$props"]["scrollRestoration"]
>;

describe("RouterProvider — scrollRestoration", () => {
  let router: Router;

  beforeEach(async () => {
    vi.stubGlobal("sessionStorage", createMockStorage());
    sessionStorage.clear();
    history.scrollRestoration = "auto";
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      cb(0);

      return 0;
    });
    router = createTestRouterWithADefaultRouter();
    await router.start("/");
  });

  afterEach(() => {
    unmountAll();
    router.stop();
    sessionStorage.clear();
    history.scrollRestoration = "auto";
    document.body.innerHTML = "";
    vi.unstubAllGlobals();
  });

  // An app that changes the options of its provider. `setup` is its own code,
  // `page` the component that it shows.
  function mountShell(
    options: () => ScrollRestorationOptions | undefined,
    {
      setup,
      page = "div",
    }: { setup?: () => void; page?: Component | "div" } = {},
  ): void {
    mountedWrappers.push(
      mount(
        defineComponent({
          setup: () => {
            setup?.();

            return () => {
              const scrollRestoration = options();

              return h(
                RouterProvider,
                { router, ...(scrollRestoration && { scrollRestoration }) },
                { default: () => h(page) },
              );
            };
          },
        }),
      ),
    );
  }

  it("no scrollRestoration prop — history.scrollRestoration unchanged", () => {
    mountRouterProvider(router);

    expect(history.scrollRestoration).toBe("auto");
  });

  it("scrollRestoration provided — flips history.scrollRestoration to 'manual'", () => {
    mountRouterProvider(router, { scrollRestoration: { mode: "restore" } });

    expect(history.scrollRestoration).toBe("manual");
  });

  it("unmount restores history.scrollRestoration", () => {
    const wrapper = mountRouterProvider(router, {
      scrollRestoration: { mode: "restore" },
    });

    expect(history.scrollRestoration).toBe("manual");

    wrapper.unmount();

    expect(history.scrollRestoration).toBe("auto");
  });

  it("pagehide captures position when enabled", () => {
    setScrollY(250);

    mountRouterProvider(router, { scrollRestoration: { mode: "restore" } });

    globalThis.dispatchEvent(new Event("pagehide"));

    const raw = sessionStorage.getItem(STORAGE_KEY);

    expect(raw).not.toBeNull(); // scroll position must have been saved

    const saved = JSON.parse(raw!) as Record<string, number>;

    expect(Object.values(saved)).toContain(250);
  });

  // The utility subscribes to the router as it is created.
  it("replacing the options ref with same fields — does NOT re-create the utility", async () => {
    const opts = ref<ScrollRestorationOptions>({ mode: "restore" });

    mountShell(() => opts.value);
    const subscribe = vi.spyOn(router, "subscribe");

    opts.value = { mode: "restore" };
    await nextTick();
    const withSameFields = subscribe.mock.calls.length;

    opts.value = { mode: "top" };
    await nextTick();

    // One that leaves gives the browser its mode back, so it leaves first.
    expect({
      withSameFields,
      withAnotherMode: subscribe.mock.calls.length,
      browser: history.scrollRestoration,
    }).toStrictEqual({
      withSameFields: 0,
      withAnotherMode: 1,
      browser: "manual",
    });
  });

  it("works by the values that the app gives now", async () => {
    const anchor = Object.assign(document.createElement("div"), {
      id: "section-3",
      scrollIntoView: vi.fn(),
    });
    const scrollTo = vi.spyOn(globalThis, "scrollTo").mockReturnValue();
    const options = ref<ScrollRestorationOptions>({ mode: "native" });

    document.body.append(anchor);
    setScrollY(250);
    mountShell(() => options.value);

    options.value = {
      mode: "restore",
      anchorScrolling: false,
      behavior: "smooth",
      storageKey: "mine",
    };
    await nextTick();
    await router.navigate("about", {}, undefined, { hash: "section-3" });

    expect({
      saved: sessionStorage.getItem("mine"),
      scrolledTo: scrollTo.mock.calls,
    }).toStrictEqual({
      saved: JSON.stringify({ "/": 250 }),
      scrolledTo: [[{ top: 0, left: 0, behavior: "smooth" }]],
    });
  });

  // ── mode branches ─────────────────────────────────────────────────────────

  it("mode 'native' — no flip, no scroll on navigation", async () => {
    const scrollTo = vi.spyOn(globalThis, "scrollTo");

    mountRouterProvider(router, { scrollRestoration: { mode: "native" } });

    expect(history.scrollRestoration).toBe("auto");

    await router.navigate("about");

    expect(scrollTo).not.toHaveBeenCalled();
  });

  it("mode 'top' — scrolls to top on navigation", async () => {
    const scrollTo = vi.spyOn(globalThis, "scrollTo");

    mountRouterProvider(router, { scrollRestoration: { mode: "top" } });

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

    mountRouterProvider(router, { scrollRestoration: { mode: "restore" } });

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

    mountRouterProvider(router, { scrollRestoration: { mode: "restore" } });

    await router.navigate("about", {}, undefined, { replace: true });

    // Capture still runs, but the restore arm is skipped for a genuine replace.
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it("restores the saved position on a reload navigation", async () => {
    const scrollTo = vi.spyOn(globalThis, "scrollTo");

    setScrollY(0);

    mountRouterProvider(router, { scrollRestoration: { mode: "restore" } });

    await router.navigate("about");

    scrollTo.mockClear();
    setScrollY(180); // user scrolled within "about"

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

    mountRouterProvider(router, { scrollRestoration: { mode: "restore" } });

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

    mountRouterProvider(router, {
      scrollRestoration: {
        mode: "restore",
        scrollContainer: () => container,
      },
    });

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
    const container: HTMLElement | null = null;

    mountRouterProvider(router, {
      scrollRestoration: {
        mode: "restore",
        scrollContainer: () => container,
      },
    });

    setScrollY(60);

    await router.navigate("about");

    scrollTo.mockClear();

    await router.navigate("about", {}, undefined, { reload: true });

    // Container getter returns null → restorePos falls back to window across the
    // retry budget (harmless clamp) — window scrollTo is invoked.
    expect(scrollTo).toHaveBeenCalledWith(
      expect.objectContaining({ left: 0, behavior: "auto" }),
    );
  });

  it("scrolls the window once the container has left with its page (#3346)", async () => {
    const scrollTo = vi.spyOn(globalThis, "scrollTo");
    const container = document.createElement("div");

    container.scrollTo = () => undefined;
    document.body.append(container);
    mountRouterProvider(router, {
      scrollRestoration: { scrollContainer: () => container },
    });
    // It leaves with its page, once the position there has been saved.
    router.subscribe(() => {
      container.remove();
    });
    await router.navigate("about");
    setScrollY(900);
    scrollTo.mockClear();
    await router.navigate("home");

    expect({
      saved: JSON.parse(sessionStorage.getItem(STORAGE_KEY)!) as unknown,
      scrolls: scrollTo.mock.calls,
    }).toStrictEqual({
      saved: { "/": 0, "/about": 900 },
      scrolls: [[{ top: 0, left: 0, behavior: "auto" }]],
    });
  });

  // ── scrollContainer that the app replaces (#3336) ─────────────────────────

  describe.each<
    [
      where: string,
      give: (
        options: Ref<ScrollRestorationOptions>,
        scrollContainer: ScrollRestorationOptions["scrollContainer"],
      ) => void,
    ]
  >([
    [
      "in a new options object",
      (options, scrollContainer) => {
        options.value = { scrollContainer };
      },
    ],
    [
      "in its reactive options",
      (options, scrollContainer) => {
        options.value.scrollContainer = scrollContainer;
      },
    ],
  ])("scrolls what the app names now, given %s", (_where, give) => {
    it.each<
      [
        form: string,
        from: Box | undefined,
        to: Box | undefined,
        scrolls: string,
      ]
    >([
      ["another function", "first", "last", "last"],
      ["a function given later", undefined, "last", "last"],
      ["no function any more", "first", undefined, "window"],
    ])("%s", async (_form, from, to, expected) => {
      const scrolled: string[] = [];
      const box = (name: Box) => {
        const element = document.createElement("div");

        element.scrollTo = () => {
          scrolled.push(name);
        };
        document.body.append(element);

        return () => element;
      };
      const boxes = { first: box("first"), last: box("last") };
      const options = ref<ScrollRestorationOptions>({
        scrollContainer: from && boxes[from],
      });

      vi.spyOn(globalThis, "scrollTo").mockImplementation(() => {
        scrolled.push("window");
      });
      mountShell(() => options.value);

      give(options, to && boxes[to]);
      await nextTick();
      await router.navigate("about");

      expect(scrolled).toStrictEqual([expected]);
    });
  });

  // While it waits, a <Suspense> holds the callbacks that Vue would run after a
  // patch, and it drops them when the app takes back what it waits for.
  it("scrolls what the app names while a <Suspense> above the provider waits in vain", async () => {
    const element = Object.assign(document.createElement("div"), {
      scrollTo: vi.fn(),
    });
    const waits = vi.fn();
    const tab = ref<"pages" | "report">("pages");
    const options = ref<ScrollRestorationOptions>({});

    document.body.append(element);

    const Pages = defineComponent({
      setup: () => () =>
        h(RouterProvider, { router, scrollRestoration: options.value }),
    });
    const Report = defineComponent({
      setup: () => new Promise<never>(() => undefined),
    });

    vi.spyOn(globalThis, "scrollTo").mockImplementation(() => undefined);
    mountedWrappers.push(
      mount(
        defineComponent({
          setup: () => () =>
            h(
              Suspense,
              { onPending: waits },
              { default: () => h(tab.value === "pages" ? Pages : Report) },
            ),
        }),
      ),
    );

    tab.value = "report";
    await nextTick();
    options.value = { scrollContainer: () => element };
    await nextTick();
    tab.value = "pages";
    await nextTick();
    await router.navigate("about");

    expect(waits).toHaveBeenCalledTimes(1);
    expect(element.scrollTo).toHaveBeenCalledTimes(1);
  });

  describe("saves the position of the page on the screen", () => {
    const list = document.createElement("div");
    const item = document.createElement("div");
    const showsList = () => list;
    const savedPositions = (): unknown =>
      JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? "null");

    beforeEach(() => {
      document.body.append(list, item);
      list.scrollTop = 700;
      item.scrollTop = 11;
    });

    it("the app writes the next container into its options, then navigates", async () => {
      const options = ref<ScrollRestorationOptions>({
        scrollContainer: () => list,
      });

      mountShell(() => options.value);

      options.value.scrollContainer = () => item;
      await router.navigate("about");
      await nextTick();
      await router.navigate("test");

      expect(savedPositions()).toStrictEqual({ "/": 700, "/about": 11 });
    });

    it.each<[names: string, next: ScrollRestorationOptions]>([
      ["the next container", {}],
      ["the next container and another mode", { mode: "top" }],
    ])(
      "the page navigates on the change that names %s",
      async (_names, next) => {
        const showsItem = ref(false);

        mountShell(
          () =>
            showsItem.value
              ? { ...next, scrollContainer: () => item }
              : { scrollContainer: showsList },
          {
            page: defineComponent({
              setup: () => {
                watch(showsItem, () => {
                  void router.navigate("about");
                });

                return () => h("div");
              },
            }),
          },
        );

        showsItem.value = true;
        await nextTick();
        await router.navigate("test");

        expect(savedPositions()).toStrictEqual({ "/": 700, "/about": 11 });
      },
    );

    it("the next page navigates as it appears", async () => {
      const showsItem = ref(false);
      const Item = defineComponent({
        setup: () => {
          onMounted(() => {
            void router.navigate("about");
          });

          return () => h("div");
        },
      });

      mountShell(
        () => ({ scrollContainer: showsItem.value ? () => item : showsList }),
        {
          page: defineComponent({
            setup: () => () => (showsItem.value ? h(Item) : h("div")),
          }),
        },
      );

      showsItem.value = true;
      await nextTick();

      expect(savedPositions()).toStrictEqual({ "/": 11 });
    });

    it("the page navigates on the change that turns the restoration on", async () => {
      const signedIn = ref(false);

      mountShell(
        () => (signedIn.value ? { scrollContainer: showsList } : undefined),
        {
          page: defineComponent({
            setup: () => {
              watch(signedIn, () => {
                void router.navigate("about");
              });

              return () => h("div");
            },
          }),
        },
      );

      signedIn.value = true;
      await nextTick();

      expect(savedPositions()).toStrictEqual({ "/": 700 });
    });
  });

  // `mount` of the test utils throws an error that Vue has reported.
  it("shows the page when the app cannot tell its container yet", () => {
    const user = ref<{ wide: boolean }>();
    const host = document.createElement("div");
    const app = createApp(
      defineComponent({
        setup: () => () =>
          h(
            RouterProvider,
            {
              router,
              scrollRestoration: {
                get scrollContainer() {
                  return user.value!.wide ? () => host : () => null;
                },
              },
            },
            { default: () => h("p", "page") },
          ),
      }),
    );
    const reported: unknown[] = [];

    app.config.errorHandler = (error) => {
      reported.push(String(error));
    };
    app.mount(host);
    const page = host.textContent;

    app.unmount();

    expect({ page, reported: reported[0] }).toStrictEqual({
      page: "page",
      reported: expect.stringContaining("'wide'"),
    });
  });

  it("does not run an effect of the app that navigates again for another function", async () => {
    const element = document.createElement("div");
    const options = ref({ scrollContainer: () => element });
    const signedIn = ref(true);
    const runs = vi.fn();

    mountShell(() => options.value, {
      setup: () => {
        watchEffect(() => {
          runs();

          if (!signedIn.value) {
            void router.navigate("about");
          }
        });
      },
    });

    signedIn.value = false;
    await nextTick();
    const signedOut = {
      page: router.getState()?.name,
      runs: runs.mock.calls.length,
    };

    options.value.scrollContainer = () => element;
    await nextTick();

    expect({ signedOut, runs: runs.mock.calls.length }).toStrictEqual({
      signedOut: { page: "about", runs: 2 },
      runs: 2,
    });
  });

  // ── options ───────────────────────────────────────────────────────────────

  it("anchorScrolling: false — hash navigation scrolls to top instead of the anchor", async () => {
    const anchor = document.createElement("div");

    anchor.id = "section-3";
    document.body.append(anchor);
    const scrollIntoView = vi.fn();

    anchor.scrollIntoView = scrollIntoView;
    const scrollTo = vi.spyOn(globalThis, "scrollTo");

    mountRouterProvider(router, {
      scrollRestoration: { mode: "restore", anchorScrolling: false },
    });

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

    mountRouterProvider(router, {
      scrollRestoration: { mode: "top", behavior: "smooth" },
    });

    await router.navigate("about");

    expect(scrollTo).toHaveBeenCalledWith({
      top: 0,
      left: 0,
      behavior: "smooth",
    });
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

    mountRouterProvider(plain, { scrollRestoration: { mode: "restore" } });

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

    mountRouterProvider(plain, { scrollRestoration: { mode: "restore" } });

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

    mountRouterProvider(plain, { scrollRestoration: { mode: "restore" } });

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

    mountRouterProvider(router, { scrollRestoration: { mode: "restore" } });

    // Router starts on "test" (path "/"). First leave captures test@75.
    await router.navigate("about");

    // Back to "test", still at scroll 75.
    await router.navigate("test");

    const setItem = vi.spyOn(sessionStorage, "setItem");

    setScrollY(75);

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

    mountRouterProvider(router, { scrollRestoration: { mode: "restore" } });

    // Capture → loadStore → getItem throws → store defaults to {}; no crash.
    await expect(router.navigate("about")).resolves.not.toThrow();
  });

  // ── back / traverse restore (navigation-plugin metadata) ──────────────────

  it("restores the saved position on a back navigation", async () => {
    const navRouter = createNavRouter({ direction: "back" });

    await navRouter.start("/");
    const scrollTo = vi.spyOn(globalThis, "scrollTo");

    setScrollY(200);

    mountRouterProvider(navRouter, { scrollRestoration: { mode: "restore" } });

    // First leave captures test@200.
    await navRouter.navigate("about");

    scrollTo.mockClear();
    setScrollY(0);

    // Back to "test" → nav.direction === "back" → restore the saved test@200.
    await navRouter.navigate("test");

    expect(scrollTo).toHaveBeenCalledWith({
      top: 200,
      left: 0,
      behavior: "auto",
    });

    navRouter.stop();
  });

  // With no `scrollContainer` the window is the target, and the first scroll
  // that it can hold is the last one.
  it("scrolls the window once on a back navigation when the app names no container", async () => {
    const navRouter = createNavRouter({ direction: "back" });
    const scrollTo = vi.spyOn(globalThis, "scrollTo").mockReturnValue();

    await navRouter.start("/");
    setScrollY(0);
    mountRouterProvider(navRouter, { scrollRestoration: { mode: "restore" } });
    await navRouter.navigate("about");
    scrollTo.mockClear();

    await navRouter.navigate("test");
    navRouter.stop();

    expect(scrollTo).toHaveBeenCalledTimes(1);
  });

  it("restores the saved position on a traverse navigation", async () => {
    const navRouter = createNavRouter({ navigationType: "traverse" });

    await navRouter.start("/");
    const scrollTo = vi.spyOn(globalThis, "scrollTo");

    setScrollY(310);

    mountRouterProvider(navRouter, { scrollRestoration: { mode: "restore" } });

    await navRouter.navigate("about");

    scrollTo.mockClear();
    setScrollY(0);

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

    mountRouterProvider(plain, { scrollRestoration: { mode: "restore" } });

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

    mountRouterProvider(plain, { scrollRestoration: { mode: "restore" } });

    await plain.navigate("about", { big: 1n as unknown as string });

    // Leaving the BigInt route: the key is its path, so capture is ordinary.
    await plain.navigate("home");

    expect(errorSpy).not.toHaveBeenCalled();

    plain.stop();
  });

  // ── option / store / edge coverage ────────────────────────────────────────

  it("defaults to mode 'restore' when the mode field is omitted", async () => {
    const scrollTo = vi.spyOn(globalThis, "scrollTo");

    mountRouterProvider(router, { scrollRestoration: {} });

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

    mountRouterProvider(router, { scrollRestoration: { mode: "restore" } });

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

    mountRouterProvider(router, {
      scrollRestoration: {
        mode: "restore",
        behavior: "smooth",
        scrollContainer: () => container,
      },
    });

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

    mountRouterProvider(plain, { scrollRestoration: { mode: "restore" } });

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

    mountRouterProvider(plain, { scrollRestoration: { mode: "restore" } });

    await plain.navigate("about", { big: 1n as unknown as string });

    // Store a position for /about by leaving it, then come back.
    setScrollY(90);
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

    mountRouterProvider(router, { scrollRestoration: { mode: "restore" } });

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

    mountRouterProvider(navRouter, { scrollRestoration: { mode: "restore" } });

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

    mountRouterProvider(plain, { scrollRestoration: { mode: "restore" } });

    await plain.navigate("about", { big: 1n as unknown as string });

    const setItem = vi.spyOn(sessionStorage, "setItem");

    globalThis.dispatchEvent(new Event("pagehide"));

    // onPageHide keys by path, so an unserializable param no longer skips
    // the capture.
    expect(setItem).toHaveBeenCalledTimes(1);

    plain.stop();
  });

  it("pagehide is a no-op when the router has no active state", () => {
    mountRouterProvider(router, { scrollRestoration: { mode: "restore" } });

    router.stop(); // getState() now returns undefined
    const setItem = vi.spyOn(sessionStorage, "setItem");

    globalThis.dispatchEvent(new Event("pagehide"));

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
    unmountAll();
    vi.clearAllTimers();
    vi.useRealTimers();
    router.stop();
    sessionStorage.clear();
    document.body.innerHTML = "";
    vi.unstubAllGlobals();
  });

  it("the navigation rAF bails when the provider is destroyed before the frame runs", async () => {
    const scrollTo = vi.spyOn(globalThis, "scrollTo");

    const wrapper = mountRouterProvider(router, {
      scrollRestoration: { mode: "restore" },
    });

    // Capture runs synchronously; the restore is deferred into the rAF.
    await router.navigate("about");

    // Destroy before the deferred rAF fires → the callback sees `destroyed`
    // and returns without restoring.
    wrapper.unmount();
    scrollTo.mockClear();

    vi.advanceTimersByTime(10);

    expect(scrollTo).not.toHaveBeenCalled();
  });

  it("scrolls a new page to its top when the shell renders before the frame runs (#3336)", async () => {
    const list = document.createElement("div");
    const listScrollTo = vi.fn();
    const page = ref("home");

    document.body.append(list);
    list.scrollTo = listScrollTo;
    router.subscribe(({ route }) => {
      page.value = route.name;
    });
    const shell = mount(
      defineComponent({
        setup: () => () => [
          h("header", page.value),
          h(
            RouterProvider,
            { router, scrollRestoration: { scrollContainer: () => list } },
            { default: () => h("div") },
          ),
        ],
      }),
    );

    mountedWrappers.push(shell);

    await router.navigate("about");
    await nextTick();
    const header = shell.get("header").text();

    vi.advanceTimersByTime(10);

    expect({ header, scrolledTo: listScrollTo.mock.calls }).toStrictEqual({
      header: "about",
      scrolledTo: [[{ top: 0, left: 0, behavior: "auto" }]],
    });
  });

  it("skips capture for a second navigation before the first frame settles (#782)", async () => {
    setScrollY(100);

    mountRouterProvider(router, { scrollRestoration: { mode: "restore" } });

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

  it("a page unloaded in the frame after a navigation saves the position of the route on screen", async () => {
    const unloadAt = (y: number): unknown => {
      setScrollY(y);
      globalThis.dispatchEvent(new Event("pagehide"));

      return JSON.parse(sessionStorage.getItem(STORAGE_KEY)!);
    };

    mountRouterProvider(router, { scrollRestoration: { mode: "restore" } });

    await router.navigate("about");

    expect(unloadAt(100)).toStrictEqual({ "/": 100 });

    vi.advanceTimersByTime(10);

    expect(unloadAt(40)).toStrictEqual({ "/": 100, "/about": 40 });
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

    const wrapper = mountRouterProvider(navRouter, {
      scrollRestoration: {
        mode: "restore",
        scrollContainer: () => container,
      },
    });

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

    wrapper.unmount(); // destroy mid-budget

    // Next scheduled retry frame sees `destroyed` and returns without writing.
    vi.advanceTimersToNextTimer();

    expect(containerScrollTo).toHaveBeenCalledTimes(callsBeforeDestroy);

    container.remove();
    navRouter.stop();
  });
});
