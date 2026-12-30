import { createRouter } from "@real-router/core";
import { getTransitionSource } from "@real-router/sources";
import { enableAutoUnmount, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSSRApp, defineComponent, h, nextTick, ref } from "vue";
import { renderToString } from "vue/server-renderer";

import { RouterProvider } from "@real-router/vue";

import { createTestRouterWithADefaultRouter } from "../helpers";

import type { Router } from "@real-router/core";
import type { Ref } from "vue";

// Controllable IntersectionObserver — captures the callback so tests can
// `trigger(entries)` to exercise scroll-spy's pickTopmost / debounce / emit
// logic through the real RouterProvider wiring (parity with the shared
// scroll-spy suite + the react/preact adapters, but driven via
// `<RouterProvider scrollSpy>` mounted through @vue/test-utils).
interface FakeIO {
  trigger: (entries: IntersectionObserverEntry[]) => void;
  disconnect: ReturnType<typeof vi.fn>;
  observed: Set<Element>;
  options: IntersectionObserverInit | undefined;
}

interface FakeMO {
  trigger: (mutations: MutationRecord[]) => void;
  disconnect: ReturnType<typeof vi.fn>;
}

const ioInstances: FakeIO[] = [];
const moInstances: FakeMO[] = [];

function installFakeIntersectionObserver(): void {
  ioInstances.length = 0;

  const FakeIOClass = class implements IntersectionObserver {
    public readonly root: Element | Document | null = null;
    public readonly rootMargin: string = "";
    public readonly scrollMargin: string = "";
    public readonly thresholds: readonly number[] = [];

    public disconnect = vi.fn((): void => {
      this.#observed.clear();
    });

    readonly #callback: IntersectionObserverCallback;
    readonly #observed = new Set<Element>();

    constructor(
      cb: IntersectionObserverCallback,
      opts?: IntersectionObserverInit,
    ) {
      this.#callback = cb;
      ioInstances.push({
        trigger: (entries: IntersectionObserverEntry[]): void => {
          this.#callback(entries, this);
        },
        disconnect: this.disconnect,
        observed: this.#observed,
        options: opts,
      });
    }

    public observe(element: Element): void {
      this.#observed.add(element);
    }

    public unobserve(element: Element): void {
      this.#observed.delete(element);
    }

    public takeRecords(): IntersectionObserverEntry[] {
      return [];
    }
  };

  vi.stubGlobal("IntersectionObserver", FakeIOClass);
}

function installFakeMutationObserver(): void {
  moInstances.length = 0;

  const FakeMOClass = class implements MutationObserver {
    public disconnect = vi.fn();

    readonly #callback: MutationCallback;

    constructor(cb: MutationCallback) {
      this.#callback = cb;
      moInstances.push({
        trigger: (mutations: MutationRecord[]): void => {
          this.#callback(mutations, this);
        },
        disconnect: this.disconnect,
      });
    }

    public observe(): void {
      /* no-op */
    }

    public takeRecords(): MutationRecord[] {
      return [];
    }
  };

  vi.stubGlobal("MutationObserver", FakeMOClass);
}

function buildEntry(
  target: HTMLElement,
  top: number,
  isIntersecting = true,
): IntersectionObserverEntry {
  const rect = {
    top,
    bottom: top + 100,
    left: 0,
    right: 100,
    height: 100,
  } as DOMRect;

  target.getBoundingClientRect = () => rect;

  return {
    target,
    isIntersecting,
    intersectionRatio: isIntersecting ? 1 : 0,
    boundingClientRect: rect,
    intersectionRect: {
      top,
      bottom: top + 100,
      height: 100,
    } as DOMRectReadOnly,
    rootBounds: null,
    time: 0,
  };
}

// Variant that pins `rootBounds.top` — exercises the rootMargin-aware
// distance-to-zoneTop selection path in scroll-spy's `pickTopmost`.
function buildEntryWithZone(
  target: HTMLElement,
  top: number,
  height: number,
  zoneTop: number,
): IntersectionObserverEntry {
  const rect = {
    top,
    bottom: top + height,
    left: 0,
    right: 100,
    height,
  } as DOMRect;

  target.getBoundingClientRect = () => rect;

  return {
    target,
    isIntersecting: true,
    intersectionRatio: 1,
    boundingClientRect: rect,
    intersectionRect: {
      top: zoneTop,
      bottom: zoneTop,
      height: 0,
    } as DOMRectReadOnly,
    rootBounds: {
      top: zoneTop,
      bottom: zoneTop,
      height: 0,
    } as DOMRectReadOnly,
    time: 0,
  };
}

// What a browser reports while nothing scrolls: a section once, soon after
// `observe()`, and no more until it is observed anew.
function installRestingObserver(inZone: HTMLElement): void {
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      readonly #report: (entries: IntersectionObserverEntry[]) => void;
      readonly #observed = new Set<Element>();

      constructor(report: (entries: IntersectionObserverEntry[]) => void) {
        this.#report = report;
      }

      public observe(target: HTMLElement): void {
        if (this.#observed.has(target)) {
          return;
        }

        this.#observed.add(target);
        setTimeout(() => {
          this.#report([buildEntry(target, 130, target === inZone)]);
        }, 0);
      }

      public unobserve(target: Element): void {
        this.#observed.delete(target);
      }

      public disconnect(): void {
        this.#observed.clear();
      }
    },
  );
}

function setupAnchors(ids: readonly string[]): HTMLElement[] {
  const elements: HTMLElement[] = [];

  for (const id of ids) {
    const element = document.createElement("section");

    element.id = id;
    document.body.append(element);
    elements.push(element);
  }

  return elements;
}

/** A scroll container of an app that has two. */
type Box = "first" | "last";

/** The `scrollSpy` prop of the public `RouterProvider`. */
type ScrollSpyOptions = NonNullable<
  InstanceType<typeof RouterProvider>["$props"]["scrollSpy"]
>;

// A spy that stays hears the scroll of the next cell.
// eslint-disable-next-line vitest/require-hook -- the call registers a hook
enableAutoUnmount(afterEach);

describe("RouterProvider — scrollSpy", () => {
  let router: Router;

  // Mount `<RouterProvider scrollSpy>` through a render-function component —
  // the vue analogue of react's `render(<RouterProvider …/>)`. No `act`
  // wrapper: the IO callback → scroll-spy → `router.navigate` path is
  // synchronous under `vi.runAllTimers()` (navigate is spied at the call site,
  // not awaited), so there is no vue reactivity to flush before asserting.
  function mountSpy(props: Record<string, unknown> = {}) {
    return mount(
      defineComponent({
        setup: () => () =>
          h(RouterProvider, { router, ...props }, { default: () => h("div") }),
      }),
    );
  }

  beforeEach(async () => {
    document.body.innerHTML = "";
    // Reset jsdom's shared URL. The real browser-plugin persists the hash into
    // window.location, which otherwise leaks across tests — a prior scroll-spy
    // emit of `#section-N` makes the next `router.start("/")` read a dirty hash
    // and the same-hash skip gate suppresses the emit under assertion.
    globalThis.history.replaceState(null, "", "/");
    installFakeIntersectionObserver();
    installFakeMutationObserver();
    router = createTestRouterWithADefaultRouter();
    await router.start("/");

    // Fake timers AFTER start (start resolves on microtasks, not timers).
    // scroll-spy debounces via rAF + setTimeout(150); shim rAF → setTimeout(0)
    // so `vi.runAllTimers()` flushes the whole debounce chain deterministically.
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
      /* cancelled via vi.clearAllTimers in afterEach */
    });
  });

  afterEach(() => {
    // Discard (do NOT fire) any leftover debounce timers — firing a stale
    // scroll-spy debounce on the about-to-be-stopped router pollutes the next
    // test's IntersectionObserver instance list.
    vi.clearAllTimers();
    vi.useRealTimers();
    router.stop();
    vi.unstubAllGlobals();
    document.body.innerHTML = "";
  });

  // ── wiring (no IO callback fired) ─────────────────────────────────────────

  it("no scrollSpy prop — IntersectionObserver not instantiated", () => {
    mountSpy();

    expect(ioInstances).toHaveLength(0);
  });

  it("scrollSpy with empty selector — no observer", () => {
    mountSpy({ scrollSpy: { selector: "" } });

    expect(ioInstances).toHaveLength(0);
  });

  it("scrollSpy with selector — creates IntersectionObserver, disposes on unmount", () => {
    const wrapper = mountSpy({ scrollSpy: { selector: "[id]" } });

    expect(ioInstances.length).toBeGreaterThanOrEqual(1);

    wrapper.unmount();

    for (const inst of ioInstances) {
      expect(inst.disconnect).toHaveBeenCalled();
    }
  });

  // ── behavioral (IO callback fired through the wired utility) ───────────────

  it("emits forced same-route transition (hash/replace/force/hashChange) on intersection", () => {
    const [s1] = setupAnchors(["section-1", "section-2", "section-3"]);
    const navigateSpy = vi.spyOn(router, "navigate");

    mountSpy({ scrollSpy: { selector: "[id]" } });

    expect(ioInstances.length).toBeGreaterThanOrEqual(1);

    ioInstances.at(-1)?.trigger([buildEntry(s1, 50)]);
    vi.runAllTimers();

    expect(navigateSpy).toHaveBeenCalledTimes(1);
    expect(navigateSpy.mock.calls[0]?.[3]).toMatchObject({
      hash: "section-1",
      replace: true,
      force: true,
      hashChange: true,
    });
  });

  it("picks the topmost-visible (smallest non-negative top) anchor", () => {
    const [s1, s2, s3] = setupAnchors(["section-1", "section-2", "section-3"]);
    const navigateSpy = vi.spyOn(router, "navigate");

    mountSpy({ scrollSpy: { selector: "[id]" } });

    ioInstances
      .at(-1)
      ?.trigger([buildEntry(s1, 200), buildEntry(s2, 50), buildEntry(s3, 400)]);
    vi.runAllTimers();

    expect(navigateSpy.mock.calls[0]?.[3]).toMatchObject({ hash: "section-2" });
  });

  it("picks anchor closest to rootBounds.top (rootMargin-aware, centered zone)", () => {
    const [s1, s2] = setupAnchors(["section-1", "section-2"]);
    const navigateSpy = vi.spyOn(router, "navigate");

    mountSpy({
      scrollSpy: { selector: "[id]", rootMargin: "-50% 0px -50% 0px" },
    });

    // zoneTop = 500. s1 straddles from far above (dist −300); s2 sits at the
    // line (dist −10, least-negative → picked).
    ioInstances
      .at(-1)
      ?.trigger([
        buildEntryWithZone(s1, 200, 600, 500),
        buildEntryWithZone(s2, 490, 20, 500),
      ]);
    vi.runAllTimers();

    expect(navigateSpy).toHaveBeenCalledTimes(1);
    expect(navigateSpy.mock.calls[0]?.[3]).toMatchObject({ hash: "section-2" });
  });

  it("prefers smallest non-negative distance to zoneTop over least-negative", () => {
    const [s1, s2] = setupAnchors(["section-1", "section-2"]);
    const navigateSpy = vi.spyOn(router, "navigate");

    mountSpy({
      scrollSpy: { selector: "[id]", rootMargin: "-50% 0px -50% 0px" },
    });

    // s1 above zone (dist −200); s2 just below (dist +20 → picked).
    ioInstances
      .at(-1)
      ?.trigger([
        buildEntryWithZone(s1, 300, 100, 500),
        buildEntryWithZone(s2, 520, 100, 500),
      ]);
    vi.runAllTimers();

    expect(navigateSpy.mock.calls[0]?.[3]).toMatchObject({ hash: "section-2" });
  });

  it("falls back to last-above-zone when no entry has top >= 0", () => {
    const [s1, s2] = setupAnchors(["section-1", "section-2"]);
    const navigateSpy = vi.spyOn(router, "navigate");

    mountSpy({ scrollSpy: { selector: "[id]" } });

    ioInstances.at(-1)?.trigger([buildEntry(s1, -300), buildEntry(s2, -100)]);
    vi.runAllTimers();

    expect(navigateSpy.mock.calls[0]?.[3]).toMatchObject({ hash: "section-2" });
  });

  it("keeps the least-negative anchor when a more-negative one follows", () => {
    const [s1, s2] = setupAnchors(["section-1", "section-2"]);
    const navigateSpy = vi.spyOn(router, "navigate");

    mountSpy({ scrollSpy: { selector: "[id]" } });

    // Both above the zone: s1 (-100) is closer than s2 (-300). s2 must NOT
    // beat bestNegative → exercises the `distance > bestNegativeDist` false arm.
    ioInstances.at(-1)?.trigger([buildEntry(s1, -100), buildEntry(s2, -300)]);
    vi.runAllTimers();

    expect(navigateSpy.mock.calls[0]?.[3]).toMatchObject({ hash: "section-1" });
  });

  it("skips emit when no entries are intersecting", () => {
    const [s1] = setupAnchors(["section-1"]);
    const navigateSpy = vi.spyOn(router, "navigate");

    mountSpy({ scrollSpy: { selector: "[id]" } });

    ioInstances.at(-1)?.trigger([buildEntry(s1, 50, false)]);
    vi.runAllTimers();

    expect(navigateSpy).not.toHaveBeenCalled();
  });

  it("skips emit when the resolved hash equals the current hash", async () => {
    // No `act` wrapper: navigate resolves on microtasks, and there is no vue
    // reactivity to flush before the spy reads state.context.url.hash.
    await router.navigate("test", {}, undefined, {
      hash: "section-1",
      force: true,
      hashChange: true,
    });

    const [s1] = setupAnchors(["section-1"]);
    const navigateSpy = vi.spyOn(router, "navigate");

    mountSpy({ scrollSpy: { selector: "[id]" } });

    ioInstances.at(-1)?.trigger([buildEntry(s1, 50)]);
    vi.runAllTimers();

    expect(navigateSpy).not.toHaveBeenCalled();
  });

  it("skips emit when the intersecting anchor has no id", () => {
    const target = document.createElement("section");

    target.dataset.anchor = "";
    document.body.append(target);

    const navigateSpy = vi.spyOn(router, "navigate");

    mountSpy({ scrollSpy: { selector: "[data-anchor]" } });

    ioInstances.at(-1)?.trigger([buildEntry(target, 50)]);
    vi.runAllTimers();

    expect(navigateSpy).not.toHaveBeenCalled();
  });

  // ── anti-flicker gates ────────────────────────────────────────────────────

  it("skips emit while a transition is in flight (isTransitioning gate)", () => {
    const [s1] = setupAnchors(["section-1"]);
    const navigateSpy = vi.spyOn(router, "navigate");

    mountSpy({ scrollSpy: { selector: "[id]" } });

    // Cached source — the same instance the wired spy reads.
    const source = getTransitionSource(router);
    const original = source.getSnapshot();

    vi.spyOn(source, "getSnapshot").mockReturnValue({
      ...original,
      isTransitioning: true,
    });

    ioInstances.at(-1)?.trigger([buildEntry(s1, 50)]);
    vi.runAllTimers();

    expect(navigateSpy).not.toHaveBeenCalled();

    vi.mocked(source.getSnapshot).mockRestore();

    ioInstances.at(-1)?.trigger([buildEntry(s1, 50)]);
    vi.runAllTimers();

    expect(navigateSpy).toHaveBeenCalledTimes(1);
  });

  it("user-driven hash change sets cooldown; spy skips intermediate IO events", async () => {
    const [s1, s2] = setupAnchors(["section-1", "section-2"]);

    mountSpy({ scrollSpy: { selector: "[id]" } });

    // A user-driven Link click updates the hash — the spy's subscribe callback
    // must set coolingDown so the ensuing scroll IO events don't fight it.
    await router.navigate("test", {}, undefined, {
      hash: "section-2",
      force: true,
      hashChange: true,
    });

    const navigateSpy = vi.spyOn(router, "navigate");

    ioInstances.at(-1)?.trigger([buildEntry(s1, 50), buildEntry(s2, 200)]);
    vi.runAllTimers();

    expect(navigateSpy).not.toHaveBeenCalled();
  });

  it("cooldown clears after the 500ms safety timeout", async () => {
    const [s1] = setupAnchors(["section-1"]);

    mountSpy({ scrollSpy: { selector: "[id]" } });

    await router.navigate("test", {}, undefined, {
      hash: "renamed",
      force: true,
      hashChange: true,
    });

    const navigateSpy = vi.spyOn(router, "navigate");

    vi.advanceTimersByTime(550);
    ioInstances.at(-1)?.trigger([buildEntry(s1, 50)]);
    vi.runAllTimers();

    expect(navigateSpy).toHaveBeenCalledTimes(1);
    expect(navigateSpy.mock.calls[0]?.[3]).toMatchObject({ hash: "section-1" });
  });

  it("spy's own emit does NOT set cooldown (selfEmitting guard)", async () => {
    const [s1, s2] = setupAnchors(["section-1", "section-2"]);
    const navigateSpy = vi.spyOn(router, "navigate");

    mountSpy({ scrollSpy: { selector: "[id]" } });

    // Two await microtask flushes drain the spy's `.catch().finally()` chain so
    // `selfEmitting` is reset before the next IO trigger (the vue analogue of
    // react's `await act(async () => { … await Promise.resolve() x2 })`).
    ioInstances.at(-1)?.trigger([buildEntry(s1, 50)]);
    vi.runAllTimers();
    await Promise.resolve();
    await Promise.resolve();

    ioInstances.at(-1)?.trigger([buildEntry(s2, 50)]);
    vi.runAllTimers();
    await Promise.resolve();
    await Promise.resolve();

    // Both emits land — a broken selfEmitting guard would cooldown-suppress the
    // second.
    expect(navigateSpy).toHaveBeenCalledTimes(2);
    expect(navigateSpy.mock.calls[0]?.[3]).toMatchObject({ hash: "section-1" });
    expect(navigateSpy.mock.calls[1]?.[3]).toMatchObject({ hash: "section-2" });
  });

  // ── debounce coalescing ───────────────────────────────────────────────────

  it("names the section in the zone after a link that leaves none in the address (#3369)", async () => {
    const [section] = setupAnchors(["section-1", "section-2"]);

    installRestingObserver(section);
    mountSpy({ scrollSpy: { selector: "[id]" } });
    await vi.runAllTimersAsync();

    expect(globalThis.location.hash).toBe("#section-1");

    await router.navigate("test", {}, undefined, {
      hash: "",
      force: true,
      hashChange: true,
    });
    await vi.runAllTimersAsync();

    expect(globalThis.location.hash).toBe("#section-1");
  });

  it("names a section that comes to a page which never stops changing (#3428)", async () => {
    const [section] = setupAnchors(["section-1"]);

    installRestingObserver(section);
    section.remove();
    mountSpy({ scrollSpy: { selector: "[id]" } });
    document.body.append(section);

    // A clock on the page shows tenths of a second.
    for (let tenths = 0; tenths < 10; tenths++) {
      moInstances.at(-1)?.trigger([]);
      await vi.advanceTimersByTimeAsync(100);
    }

    expect(globalThis.location.hash).toBe("#section-1");
  });

  it("keeps the section of a link until the reader scrolls (#3370)", async () => {
    const [picked, next] = setupAnchors(["section-1", "section-2"]);
    let scrolled = 0;

    picked.getBoundingClientRect = () =>
      ({
        top: -scrolled,
        bottom: 40 - scrolled,
        left: 0,
        right: 100,
      }) as DOMRect;
    vi.spyOn(document.documentElement, "scrollTop", "get").mockImplementation(
      () => scrolled,
    );
    mountSpy({ scrollSpy: { selector: "[id]" } });
    await router.navigate("test", {}, undefined, {
      hash: "section-1",
      force: true,
      hashChange: true,
    });
    // The page comes to the section, and the next one comes into the zone.
    document.dispatchEvent(new Event("scroll"));
    ioInstances.at(-1)?.trigger([buildEntryWithZone(next, 180, 40, 120)]);
    document.dispatchEvent(new Event("scrollend", { bubbles: true }));
    await vi.runAllTimersAsync();

    expect(globalThis.location.hash).toBe("#section-1");

    scrolled = 10;
    document.dispatchEvent(new Event("scroll"));
    ioInstances.at(-1)?.trigger([buildEntryWithZone(next, 170, 40, 120)]);
    await vi.runAllTimersAsync();

    expect(globalThis.location.hash).toBe("#section-2");
  });

  it("coalesces N intersection events into <= 1 navigate (rAF + 150ms debounce)", () => {
    const [s1, s2, s3] = setupAnchors(["section-1", "section-2", "section-3"]);
    const navigateSpy = vi.spyOn(router, "navigate");

    mountSpy({ scrollSpy: { selector: "[id]" } });

    for (let i = 0; i < 10; i++) {
      ioInstances
        .at(-1)
        ?.trigger([
          buildEntry(s1, 50 + i),
          buildEntry(s2, 200 + i),
          buildEntry(s3, 400 + i),
        ]);
    }

    vi.runAllTimers();

    expect(navigateSpy).toHaveBeenCalledTimes(1);
  });

  // ── destroy lifecycle ─────────────────────────────────────────────────────

  it("unmount disconnects observers and clears the pending debounce", () => {
    const [s1] = setupAnchors(["section-1"]);
    const navigateSpy = vi.spyOn(router, "navigate");

    const wrapper = mountSpy({ scrollSpy: { selector: "[id]" } });

    ioInstances.at(-1)?.trigger([buildEntry(s1, 50)]);
    wrapper.unmount();
    vi.runAllTimers();

    expect(navigateSpy).not.toHaveBeenCalled();
  });

  // ── custom options ────────────────────────────────────────────────────────

  it("passes a custom rootMargin to the IntersectionObserver", () => {
    setupAnchors(["section-1"]);

    mountSpy({
      scrollSpy: { selector: "[id]", rootMargin: "-10% 0px -50% 0px" },
    });

    expect(ioInstances.at(-1)?.options?.rootMargin).toBe("-10% 0px -50% 0px");
  });

  it("defaults rootMargin to '-20% 0px -60% 0px'", () => {
    setupAnchors(["section-1"]);

    mountSpy({ scrollSpy: { selector: "[id]" } });

    expect(ioInstances.at(-1)?.options?.rootMargin).toBe("-20% 0px -60% 0px");
  });

  it("uses a custom scrollContainer as the IntersectionObserver root", () => {
    const container = document.createElement("div");

    document.body.append(container);
    const anchor = document.createElement("section");

    anchor.id = "scoped";
    container.append(anchor);

    mountSpy({
      scrollSpy: { selector: "[id]", scrollContainer: () => container },
    });

    expect(ioInstances.at(-1)?.options?.root).toBe(container);
  });

  it("falls back to the viewport (root: null) when scrollContainer returns null", () => {
    setupAnchors(["section-1"]);

    mountSpy({
      scrollSpy: { selector: "[id]", scrollContainer: () => null },
    });

    expect(ioInstances.at(-1)?.options?.root).toBeNull();
  });

  // ── options that the app replaces (#3336) ─────────────────────────────────

  describe.each<
    [
      where: string,
      give: (
        options: Ref<ScrollSpyOptions>,
        scrollContainer: ScrollSpyOptions["scrollContainer"],
      ) => void,
    ]
  >([
    [
      "in a new options object",
      (options, scrollContainer) => {
        options.value = { selector: "section", scrollContainer };
      },
    ],
    [
      "in its reactive options",
      (options, scrollContainer) => {
        options.value.scrollContainer = scrollContainer;
      },
    ],
  ])("watches what the app names now, given %s", (_where, give) => {
    it.each<
      [
        form: string,
        from: Box | undefined,
        to: Box | undefined,
        watches: string,
      ]
    >([
      ["another function", "first", "last", "last"],
      ["a function given later", undefined, "last", "last"],
      ["no function any more", "first", undefined, "the window"],
    ])("%s", async (_form, from, to, expected) => {
      const box = (id: Box) => {
        const element = document.createElement("div");

        element.id = id;
        document.body.append(element);

        return () => element;
      };
      const boxes = { first: box("first"), last: box("last") };
      const options = ref<ScrollSpyOptions>({
        selector: "section",
        scrollContainer: from && boxes[from],
      });

      mount(
        defineComponent({
          setup: () => () =>
            h(
              RouterProvider,
              { router, scrollSpy: options.value },
              { default: () => h("div") },
            ),
        }),
      );
      // The spy has asked for the container that it was made with.
      vi.advanceTimersByTime(20);

      give(options, to && boxes[to]);
      await nextTick();
      vi.advanceTimersByTime(20);

      const watched = ioInstances.at(-1)?.options;
      const root = watched?.root as HTMLElement | null | undefined;

      expect(watched && (root?.id ?? "the window")).toBe(expected);
    });
  });

  it("comes to the last section of a page that renders as it scrolls, with the options in the template (#3346)", async () => {
    const root = document.documentElement;
    const progress = ref(0);
    // Blocks of 145 px in a window of 600 px: the page ends with section 10 in
    // the zone, and section 9 above it.
    const sections = setupAnchors(
      Array.from({ length: 12 }, (_, i) => `section-${i + 1}`),
    );
    const scrollPage = async (y: number): Promise<string> => {
      root.scrollTop = y;
      progress.value = y;
      document.dispatchEvent(new Event("scroll"));
      await nextTick();

      const observer = ioInstances.at(-1);

      observer?.trigger(
        sections.map((section, i) => {
          const top = i * 145 - y;

          return buildEntry(section, top, top < 240 && top + 100 > 120);
        }),
      );
      await vi.advanceTimersByTimeAsync(1000);

      return globalThis.location.hash;
    };

    vi.spyOn(root, "scrollHeight", "get").mockReturnValue(12 * 145);
    vi.spyOn(root, "clientHeight", "get").mockReturnValue(600);
    mount(
      defineComponent({
        setup: () => () => [
          h("progress", { value: progress.value }),
          h(
            RouterProvider,
            { router, scrollSpy: { selector: "section" } },
            { default: () => h("div") },
          ),
        ],
      }),
    );

    const hashes = [await scrollPage(1050), await scrollPage(1140)];

    root.scrollTop = 0;

    expect(hashes).toStrictEqual(["#section-9", "#section-10"]);
  });

  it("watches by the selector and the margin that the app gives now", async () => {
    const options = ref<ScrollSpyOptions>({ selector: "h2" });

    setupAnchors(["section-1"]);
    mount(
      defineComponent({
        setup: () => () =>
          h(
            RouterProvider,
            { router, scrollSpy: options.value },
            { default: () => h("div") },
          ),
      }),
    );

    options.value = { selector: "section", rootMargin: "10px" };
    await nextTick();

    const observer = ioInstances.at(-1);

    expect({
      anchors: Array.from(observer?.observed ?? [], ({ id }) => id),
      rootMargin: observer?.options?.rootMargin,
    }).toStrictEqual({ anchors: ["section-1"], rootMargin: "10px" });
  });

  // ── MutationObserver reconciliation ───────────────────────────────────────

  it("re-observes newly added matching elements", () => {
    const [s1] = setupAnchors(["section-1"]);

    mountSpy({ scrollSpy: { selector: "[id]" } });

    expect(ioInstances.at(-1)?.observed.has(s1)).toBe(true);

    const newAnchor = document.createElement("section");

    newAnchor.id = "section-new";
    document.body.append(newAnchor);

    moInstances.at(-1)?.trigger([]);
    vi.advanceTimersByTime(300);

    expect(ioInstances.at(-1)?.observed.has(newAnchor)).toBe(true);
  });

  it("unobserves elements removed from the DOM", () => {
    const [s1, s2] = setupAnchors(["section-1", "section-2"]);

    mountSpy({ scrollSpy: { selector: "[id]" } });

    s2.remove();

    moInstances.at(-1)?.trigger([]);
    vi.advanceTimersByTime(300);

    expect(ioInstances.at(-1)?.observed.has(s1)).toBe(true);
    expect(ioInstances.at(-1)?.observed.has(s2)).toBe(false);
  });

  it("debounces multiple mutations into a single reconcile", () => {
    const [s1] = setupAnchors(["section-1"]);

    mountSpy({ scrollSpy: { selector: "[id]" } });

    moInstances.at(-1)?.trigger([]);
    moInstances.at(-1)?.trigger([]);
    moInstances.at(-1)?.trigger([]);
    vi.advanceTimersByTime(300);

    expect(ioInstances.at(-1)?.observed.has(s1)).toBe(true);
  });

  // ── #780: late-mounted / changed scrollContainer (rebuild) ────────────────
  // NOTE: asserted count-relative — vue mounts once (no StrictMode double), so
  // `base` is 1 and a rebuild is `base + 1`; the relative form ports unchanged.

  it("recreates the IO rooted at a container that mounts after creation", () => {
    let container: HTMLElement | null = null;

    mountSpy({
      scrollSpy: { selector: "[id]", scrollContainer: () => container },
    });

    const base = ioInstances.length;

    expect(ioInstances.at(-1)?.options?.root).toBeNull();

    container = document.createElement("div");
    document.body.append(container);
    const anchor = document.createElement("section");

    anchor.id = "scoped";
    container.append(anchor);

    moInstances.at(-1)?.trigger([]);
    vi.advanceTimersByTime(300);

    // One for the anchors, and one for the container itself.
    expect(ioInstances).toHaveLength(base + 2);
    expect(ioInstances.at(-1)?.options?.root).toBe(container);
    expect(ioInstances.at(-1)?.observed.has(anchor)).toBe(true);
  });

  it("recreates the IO when the resolved container identity changes", () => {
    const containerA = document.createElement("div");
    const containerB = document.createElement("div");

    document.body.append(containerA, containerB);

    let current: HTMLElement = containerA;

    mountSpy({
      scrollSpy: { selector: "[id]", scrollContainer: () => current },
    });

    const base = ioInstances.length;

    expect(ioInstances.at(-1)?.options?.root).toBe(containerA);

    current = containerB;

    moInstances.at(-1)?.trigger([]);
    vi.advanceTimersByTime(300);

    expect(ioInstances).toHaveLength(base + 1);
    expect(ioInstances.at(-1)?.options?.root).toBe(containerB);
  });

  it("rebuilds rooted at the viewport when the container unmounts (→ null)", () => {
    const container = document.createElement("div");

    document.body.append(container);

    let current: HTMLElement | null = container;

    mountSpy({
      scrollSpy: { selector: "[id]", scrollContainer: () => current },
    });

    const base = ioInstances.length;

    expect(ioInstances.at(-1)?.options?.root).toBe(container);

    current = null;

    moInstances.at(-1)?.trigger([]);
    vi.advanceTimersByTime(300);

    expect(ioInstances).toHaveLength(base + 1);
    expect(ioInstances.at(-1)?.options?.root).toBeNull();
  });

  it("does NOT recreate the IO when the container is unchanged across reconciles", () => {
    const container = document.createElement("div");

    document.body.append(container);

    mountSpy({
      scrollSpy: { selector: "[id]", scrollContainer: () => container },
    });

    const base = ioInstances.length;

    moInstances.at(-1)?.trigger([]);
    vi.advanceTimersByTime(300);
    moInstances.at(-1)?.trigger([]);
    vi.advanceTimersByTime(300);

    expect(ioInstances).toHaveLength(base);
    expect(ioInstances.at(-1)?.options?.root).toBe(container);
  });

  // ── URL plugin detection / warnings ───────────────────────────────────────

  it("warns and disables when there is no URL plugin (state.context.url absent)", async () => {
    const plain = createRouter([
      { name: "home", path: "/" },
      { name: "docs", path: "/docs" },
    ]);

    await plain.start("/docs");

    const warnSpy = vi
      .spyOn(console, "warn")
      .mockImplementation(() => undefined);
    const navigateSpy = vi.spyOn(plain, "navigate");
    const [s1] = setupAnchors(["section-1"]);

    mountSpy({ router: plain, scrollSpy: { selector: "[id]" } });

    ioInstances.at(-1)?.trigger([buildEntry(s1, 50)]);
    vi.runAllTimers();

    expect(warnSpy).toHaveBeenCalled();
    expect(warnSpy.mock.calls[0]?.[0]).toContain(
      "state.context.url is not claimed",
    );
    expect(navigateSpy).not.toHaveBeenCalled();

    plain.stop();
  });

  it("swallows a rejected router.navigate (fire-and-forget) and keeps working", async () => {
    const [s1] = setupAnchors(["section-1"]);
    const navigateSpy = vi
      .spyOn(router, "navigate")
      .mockRejectedValue(new Error("test rejection"));

    mountSpy({ scrollSpy: { selector: "[id]" } });

    ioInstances.at(-1)?.trigger([buildEntry(s1, 50)]);
    vi.runAllTimers();
    await Promise.resolve();
    await Promise.resolve();

    expect(navigateSpy).toHaveBeenCalledTimes(1);
  });

  it("warns once and stays silent on an invalid selector", () => {
    const warnSpy = vi
      .spyOn(console, "warn")
      .mockImplementation(() => undefined);
    const navigateSpy = vi.spyOn(router, "navigate");

    mountSpy({ scrollSpy: { selector: ":::not a real selector::" } });

    expect(warnSpy).toHaveBeenCalled();
    expect(warnSpy.mock.calls[0]?.[0]).toContain("invalid selector");
    expect(navigateSpy).not.toHaveBeenCalled();
  });

  it("warns when duplicate ids are observed", () => {
    const warnSpy = vi
      .spyOn(console, "warn")
      .mockImplementation(() => undefined);

    const dup1 = document.createElement("section");

    dup1.id = "section-dup";
    const dup2 = document.createElement("section");

    dup2.id = "section-dup";
    document.body.append(dup1, dup2);

    mountSpy({ scrollSpy: { selector: "[id]" } });

    expect(warnSpy).toHaveBeenCalled();
    expect(warnSpy.mock.calls[0]?.[0]).toContain("duplicate id");
  });

  it("returns a no-op when IntersectionObserver is unavailable", () => {
    vi.stubGlobal("IntersectionObserver", undefined);
    setupAnchors(["section-1"]);

    mountSpy({ scrollSpy: { selector: "[id]" } });

    expect(ioInstances).toHaveLength(0);
  });

  it("skips emit when the router has no active state (stopped mid-debounce)", () => {
    const [s1] = setupAnchors(["section-1"]);
    const navigateSpy = vi.spyOn(router, "navigate");

    mountSpy({ scrollSpy: { selector: "[id]" } });

    ioInstances.at(-1)?.trigger([buildEntry(s1, 50)]);
    // Stop between the IO event and the debounce flush → the pending emit
    // reads getState() === null.
    router.stop();
    vi.runAllTimers();

    expect(navigateSpy).not.toHaveBeenCalled();
  });

  it("clears a pending trailing debounce timeout on unmount", () => {
    const [s1] = setupAnchors(["section-1"]);
    const navigateSpy = vi.spyOn(router, "navigate");

    const wrapper = mountSpy({ scrollSpy: { selector: "[id]" } });

    ioInstances.at(-1)?.trigger([buildEntry(s1, 50)]);
    // Fire the rAF shim so the trailing setTimeout is now armed, then destroy
    // (unmount) before it fires → debouncer.destroy clears the pending timeout.
    vi.advanceTimersByTime(1);
    wrapper.unmount();
    vi.runAllTimers();

    expect(navigateSpy).not.toHaveBeenCalled();
  });

  it("clears a pending mutation-reconcile timer on unmount", () => {
    setupAnchors(["section-1"]);

    const wrapper = mountSpy({ scrollSpy: { selector: "[id]" } });

    const activeIo = ioInstances.at(-1);

    // Arm the mutation-reconcile debounce, then destroy mid-flight.
    moInstances.at(-1)?.trigger([]);
    vi.advanceTimersByTime(50);
    wrapper.unmount();
    vi.runAllTimers();

    expect(activeIo?.disconnect).toHaveBeenCalled();
  });

  it("clears a superseded trailing timeout across debounce batches", () => {
    const [s1] = setupAnchors(["section-1"]);
    const navigateSpy = vi.spyOn(router, "navigate");

    mountSpy({ scrollSpy: { selector: "[id]" } });

    ioInstances.at(-1)?.trigger([buildEntry(s1, 50)]);
    vi.advanceTimersByTime(1); // rAF #1 fires → trailing timeout #1 armed
    ioInstances.at(-1)?.trigger([buildEntry(s1, 60)]);
    vi.advanceTimersByTime(1); // rAF #2 fires → clears superseded timeout #1
    vi.runAllTimers();

    expect(navigateSpy).toHaveBeenCalledTimes(1);
  });

  it("does not warn of an invalid selector again when the page changes", () => {
    const warnSpy = vi
      .spyOn(console, "warn")
      .mockImplementation(() => undefined);

    mountSpy({ scrollSpy: { selector: ":::not a real selector::" } });

    const afterMount = warnSpy.mock.calls.length;

    // A spy that has disabled itself does not read the page again.
    moInstances.at(-1)?.trigger([]);
    vi.advanceTimersByTime(300);

    expect(warnSpy).toHaveBeenCalledTimes(afterMount);
  });

  it("defers URL-plugin detection when wired before the router has state", async () => {
    const plain = createRouter([
      { name: "home", path: "/" },
      { name: "docs", path: "/docs" },
    ]);

    // Wire scroll-spy BEFORE starting → createScrollSpy sees getState() === null
    // and defers detection via a router.subscribe.
    mountSpy({ router: plain, scrollSpy: { selector: "[id]" } });

    const warnSpy = vi
      .spyOn(console, "warn")
      .mockImplementation(() => undefined);

    // First navigation fires the deferred detector → verify() runs (no URL
    // plugin here → warns) and unsubscribes.
    await plain.start("/docs");

    expect(warnSpy).toHaveBeenCalled();

    plain.stop();
  });

  it("SSR renderToString renders children (createScrollSpy runs in the immediate watcher, but its own SSR/no-document guard disables it in a real server env)", async () => {
    // vue.server-renderer runs `watch(..., { immediate: true })` callbacks once
    // during renderToString (unlike react, where effects are skipped), so
    // createScrollSpy IS invoked here and then torn down by the SSR watch-stop.
    // In a real server (node, no `document`) the utility's
    // `typeof document === "undefined"` guard returns a NOOP; under jsdom that
    // guard is bypassed, so the meaningful cross-adapter assertion is that the
    // child slot renders — the "renders children" parity intent.
    const view = await renderToString(
      createSSRApp(
        defineComponent({
          render: () =>
            h(
              RouterProvider,
              { router, scrollSpy: { selector: "[id]" } },
              { default: () => h("div", "server content") },
            ),
        }),
      ),
    );

    expect(view).toContain("server content");
  });
});
