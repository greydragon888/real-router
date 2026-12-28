/**
 * `RouterProvider`'s `scrollSpy` driven the way a page drives it: a real router
 * with browser-plugin, `<Link hash>` clicks, DOM changes seen by jsdom's own
 * `MutationObserver`, and `scrollend` events. jsdom has no
 * `IntersectionObserver`, so a fake one hands the spy the entries a browser
 * would report. An animation frame runs as a timer, so fake timers drive the
 * whole debounce chain and `vi.getTimerCount()` sees what is left scheduled.
 */
import { browserPluginFactory } from "@real-router/browser-plugin";
import { createRouter } from "@real-router/core";
import { getLifecycleApi } from "@real-router/core/api";
import { memoryPluginFactory } from "@real-router/memory-plugin";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Link, RouterProvider } from "@real-router/react";

import { createTestRouterWithADefaultRouter } from "../helpers";

import type { Router } from "@real-router/core";
import type { ComponentProps, ReactNode } from "react";

type ScrollSpyProp = NonNullable<
  ComponentProps<typeof RouterProvider>["scrollSpy"]
>;

interface FakeIO {
  trigger: (entries: IntersectionObserverEntry[]) => void;
  observed: Set<Element>;
  options: IntersectionObserverInit | undefined;
}

const ioInstances: FakeIO[] = [];

function installFakeIntersectionObserver(): void {
  ioInstances.length = 0;

  const FakeIOClass = class implements IntersectionObserver {
    public readonly root: Element | Document | null = null;
    public readonly rootMargin: string = "";
    public readonly scrollMargin: string = "";
    public readonly thresholds: readonly number[] = [];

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
        observed: this.#observed,
        options: opts,
      });
    }

    public disconnect(): void {
      this.#observed.clear();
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

// A frame is a 16ms timer that `cancelAnimationFrame` clears.
const FRAME_MS = 16;
// A frame plus the spy's trailing debounce, with room to spare.
const EMIT_MS = 200;
// The time in which the spy learns of a change of the page, with room to spare.
const RECONCILE_MS = 260;
// The cooldown's safety timeout.
const COOLDOWN_MS = 500;
// What is left of the cooldown once the page has stopped.
const STOP_MS = 150;

const frameLog = { requests: 0 };

function installFrames(): void {
  frameLog.requests = 0;

  const timers = new Map<number, ReturnType<typeof setTimeout>>();
  let nextId = 1;

  vi.stubGlobal(
    "requestAnimationFrame",
    (callback: FrameRequestCallback): number => {
      const id = nextId++;

      frameLog.requests += 1;
      timers.set(
        id,
        setTimeout(() => {
          timers.delete(id);
          callback(0);
        }, FRAME_MS),
      );

      return id;
    },
  );
  vi.stubGlobal("cancelAnimationFrame", (id: number): void => {
    clearTimeout(timers.get(id));
    timers.delete(id);
  });
}

function entry(
  target: Element,
  top: number,
  zoneTop: number | null = null,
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
    isIntersecting: true,
    intersectionRatio: 1,
    boundingClientRect: rect,
    intersectionRect: rect,
    rootBounds:
      zoneTop === null
        ? null
        : ({ top: zoneTop, bottom: zoneTop, height: 0 } as DOMRectReadOnly),
    time: 0,
  };
}

function section(id: string): HTMLElement {
  const element = document.createElement("section");

  if (id) {
    element.id = id;
  }

  return element;
}

function anchor(id: string, parent: Element = document.body): HTMLElement {
  const element = section(id);

  parent.append(element);

  return element;
}

function latestIo(): FakeIO {
  const io = ioInstances.at(-1);

  if (!io) {
    throw new Error("no IntersectionObserver was created");
  }

  return io;
}

function intersect(
  entries: IntersectionObserverEntry[],
  io: FakeIO = latestIo(),
): void {
  act(() => {
    io.trigger(entries);
  });
}

// Runs the timers and the microtasks between them: frames, debounces, the
// navigations they start and the MutationObserver callbacks of DOM changes.
async function advance(ms: number): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

// A DOM change, then the MutationObserver callbacks it queues.
async function domChange(change: () => void): Promise<void> {
  await act(async () => {
    change();
    await Promise.resolve();
  });
}

// The document's bubbles to the window, a box's does not.
function scrollend(target: Node): void {
  act(() => {
    target.dispatchEvent(
      new Event("scrollend", { bubbles: target === document }),
    );
  });
}

// A scroll of the page or of a box in it: no navigation takes a page away from
// the section that its address names.
function readerScrolls(box: Element = document.documentElement): void {
  box.scrollTop += 100;
  act(() => {
    (box === document.documentElement ? document : box).dispatchEvent(
      new Event("scroll"),
    );
  });
}

/** A click on a link of the browser to `href`, which goes nowhere. */
function clickNativeLink(href: string): void {
  const link = document.createElement("a");

  link.href = href;
  link.addEventListener("click", (event) => {
    event.preventDefault();
  });
  document.body.append(link);
  fireEvent.click(link);
  link.remove();
}

function renderSpy(
  router: Router,
  scrollSpy: ScrollSpyProp,
  children: ReactNode = <div />,
) {
  return render(
    <RouterProvider router={router} scrollSpy={scrollSpy}>
      {children}
    </RouterProvider>,
  );
}

function hashLinks(...hashes: string[]): ReactNode {
  return hashes.map((hash) => (
    <Link key={hash} routeName="test" hash={hash}>
      {`to ${hash}`}
    </Link>
  ));
}

function clickLink(hash: string): void {
  fireEvent.click(screen.getByText(`to ${hash}`));
}

function currentHash(): string {
  return globalThis.location.hash;
}

// Starts a navigation that waits for its guard, and gives the way to refuse it.
function startHeldNavigation(router: Router): () => void {
  let answer: (allowed: boolean) => void = () => {};

  getLifecycleApi(router).addActivateGuard("home", () => () => {
    return new Promise<boolean>((resolve) => {
      answer = resolve;
    });
  });
  router.navigate("home").catch(() => {});

  return () => {
    answer(false);
  };
}

describe("RouterProvider — scrollSpy behaviour", () => {
  let router: Router;

  beforeEach(async () => {
    document.body.innerHTML = "";
    globalThis.history.replaceState(null, "", "/");
    installFakeIntersectionObserver();
    router = createTestRouterWithADefaultRouter();
    await router.start("/");

    vi.useFakeTimers();
    installFrames();
  });

  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
    router.stop();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    document.body.innerHTML = "";
    document.documentElement.scrollTop = 0;
  });

  describe("which anchor it picks", () => {
    it("picks an anchor level with the zone top over one below it", async () => {
      const level = anchor("level");
      const below = anchor("below");

      renderSpy(router, { selector: "[id]" });

      intersect([entry(level, 200, 200), entry(below, 240, 200)]);
      await advance(EMIT_MS);

      expect(currentHash()).toBe("#level");
    });

    it("picks the first in document order of two anchors at the same distance", async () => {
      const left = anchor("left");
      const right = anchor("right");

      renderSpy(router, { selector: "[id]" });

      intersect([entry(left, 50), entry(right, 50)]);
      await advance(EMIT_MS);

      expect(currentHash()).toBe("#left");
    });

    it("leaves the hash alone when the intersecting anchor has no id", async () => {
      await act(async () => {
        await router.navigate("test", {}, undefined, {
          hash: "intro",
          force: true,
          hashChange: true,
        });
      });

      const plain = anchor("");

      renderSpy(router, { selector: "section" });

      intersect([entry(plain, 50)]);
      await advance(EMIT_MS);

      expect(currentHash()).toBe("#intro");
    });
  });

  describe("what the emit navigates to", () => {
    it("keeps the page's query when it moves the hash", async () => {
      const pages = createRouter([
        { name: "home", path: "/" },
        { name: "docs", path: "/docs?tab" },
      ]);

      pages.usePlugin(browserPluginFactory());
      await pages.start("/docs?tab=api");

      const target = anchor("section-1");

      renderSpy(pages, { selector: "[id]" });

      intersect([entry(target, 50)]);
      await advance(EMIT_MS);

      const { pathname, search, hash } = globalThis.location;

      expect({
        search: pages.getState()?.search,
        url: `${pathname}${search}${hash}`,
      }).toStrictEqual({
        search: { tab: "api" },
        url: "/docs?tab=api#section-1",
      });

      pages.stop();
    });

    it("leaves no unhandled rejection when the router refuses the emit", async () => {
      const unhandled: unknown[] = [];
      const record = (reason: unknown): void => {
        unhandled.push(reason);
      };

      process.on("unhandledRejection", record);

      try {
        const navigateSpy = vi
          .spyOn(router, "navigate")
          .mockRejectedValue(new Error("refused"));
        const target = anchor("section-1");

        renderSpy(router, { selector: "[id]" });

        intersect([entry(target, 50)]);
        await advance(EMIT_MS);

        // Node reports an unhandled rejection once a macrotask has run.
        vi.useRealTimers();
        await new Promise((resolve) => {
          setTimeout(resolve, 0);
        });

        expect({
          emits: navigateSpy.mock.calls.length,
          unhandled,
        }).toStrictEqual({ emits: 1, unhandled: [] });
      } finally {
        process.off("unhandledRejection", record);
      }
    });
  });

  describe("debouncing", () => {
    it("asks for one animation frame for a burst of intersections", async () => {
      const first = anchor("section-1");
      const second = anchor("section-2");

      renderSpy(router, { selector: "[id]" });

      const before = frameLog.requests;

      for (let i = 0; i < 5; i++) {
        intersect([entry(first, 50 + i), entry(second, 300 + i)]);
      }

      await advance(EMIT_MS);

      expect(frameLog.requests - before).toBe(1);
    });

    it("emits once the intersections pause, not while they keep coming", async () => {
      const first = anchor("section-1");
      const second = anchor("section-2");
      const navigateSpy = vi.spyOn(router, "navigate");

      renderSpy(router, { selector: "[id]" });

      intersect([entry(first, 50)]);
      await advance(100);
      intersect([entry(second, 20)]);
      await advance(100);

      const whileScrolling = navigateSpy.mock.calls.length;

      await advance(100);

      expect({ whileScrolling, after: currentHash() }).toStrictEqual({
        whileScrolling: 0,
        after: "#section-2",
      });
    });
  });

  describe("cooldown after a navigation", () => {
    it("emits soon after a scrollend on the window", async () => {
      const target = anchor("section-1");

      anchor("section-2");
      renderSpy(router, { selector: "[id]" }, hashLinks("section-2"));

      clickLink("section-2");
      scrollend(document);
      await advance(STOP_MS);
      readerScrolls();
      intersect([entry(target, 50)]);
      await advance(EMIT_MS);

      expect(currentHash()).toBe("#section-1");
    });

    it("emits soon after a scrollend on the scroll container", async () => {
      const container = document.createElement("div");

      document.body.append(container);

      const target = anchor("section-1", container);

      anchor("section-2", container);
      renderSpy(
        router,
        { selector: "[id]", scrollContainer: () => container },
        hashLinks("section-2"),
      );

      clickLink("section-2");
      scrollend(container);
      await advance(STOP_MS);
      readerScrolls(container);
      intersect([entry(target, 50)]);
      await advance(EMIT_MS);

      expect(currentHash()).toBe("#section-1");
    });

    it("holds through a scrollend that comes before the section does", async () => {
      const target = anchor("section-1");

      renderSpy(router, { selector: "[id]" }, hashLinks("section-2"));

      clickLink("section-2");
      // An app may bring a page to its top first.
      scrollend(document);
      intersect([entry(target, 50)]);
      await advance(EMIT_MS);

      expect(currentHash()).toBe("#section-2");
    });

    it("restarts its window on a second hash navigation", async () => {
      const target = anchor("section-1");

      renderSpy(
        router,
        { selector: "[id]" },
        hashLinks("section-2", "section-3"),
      );

      clickLink("section-2");
      await advance(300);
      clickLink("section-3");
      await advance(250);

      // Past the first click's window, inside the second's.
      intersect([entry(target, 50)]);
      await advance(EMIT_MS);

      const insideSecondWindow = currentHash();

      await advance(COOLDOWN_MS);
      intersect([entry(target, 60)]);
      await advance(EMIT_MS);

      expect({ insideSecondWindow, after: currentHash() }).toStrictEqual({
        insideSecondWindow: "#section-3",
        after: "#section-1",
      });
    });

    it("does not cool down after its own emit", async () => {
      const first = anchor("section-1");
      const second = anchor("section-2");
      const navigateSpy = vi.spyOn(router, "navigate");

      renderSpy(router, { selector: "[id]" });

      intersect([entry(first, 50)]);
      await advance(EMIT_MS);
      intersect([entry(second, 50)]);
      await advance(EMIT_MS);

      expect(
        navigateSpy.mock.calls.map(
          (call) => (call[3] as { hash?: string } | undefined)?.hash,
        ),
      ).toStrictEqual(["section-1", "section-2"]);
    });

    it("still cools down on a hash navigation that follows its own emit", async () => {
      const first = anchor("section-1");
      const second = anchor("section-2");

      renderSpy(router, { selector: "[id]" }, hashLinks("section-3"));

      intersect([entry(first, 50)]);
      await advance(EMIT_MS);

      const ownEmit = currentHash();

      clickLink("section-3");
      intersect([entry(second, 50)]);
      await advance(EMIT_MS);

      expect({ ownEmit, afterClick: currentHash() }).toStrictEqual({
        ownEmit: "#section-1",
        afterClick: "#section-3",
      });
    });

    it("cools down on a navigation that leaves the hash alone, too: it may take the page to its top", async () => {
      const target = anchor("section-1");

      renderSpy(router, { selector: "[id]" });

      await act(async () => {
        await router.navigate("about");
      });

      intersect([entry(target, 50)]);
      await advance(EMIT_MS);

      const cooling = currentHash();

      await advance(COOLDOWN_MS);

      expect({ cooling, after: currentHash() }).toStrictEqual({
        cooling: "",
        after: "#section-1",
      });
    });
  });

  describe("anchors and DOM changes", () => {
    it("observes with threshold 0, so an anchor counts as soon as it enters", () => {
      anchor("section-1");

      renderSpy(router, { selector: "[id]" });

      expect(latestIo().options?.threshold).toBe(0);
    });

    it("observes only the anchors inside the scroll container", () => {
      const container = document.createElement("div");

      document.body.append(container);

      const outside = anchor("outside");
      const inside = anchor("inside", container);

      renderSpy(router, {
        selector: "[id]",
        scrollContainer: () => container,
      });

      expect({
        inside: latestIo().observed.has(inside),
        outside: latestIo().observed.has(outside),
      }).toStrictEqual({ inside: true, outside: false });
    });

    it("schedules nothing for an invalid selector on a page opened at a section", async () => {
      vi.spyOn(console, "warn").mockImplementation(() => undefined);
      await act(async () => {
        await router.navigate("test", {}, undefined, {
          hash: "intro",
          force: true,
          hashChange: true,
        });
      });

      renderSpy(router, { selector: "[" });

      expect(vi.getTimerCount()).toBe(0);
    });

    it("reports a duplicate id once, also across later DOM changes", async () => {
      const warnSpy = vi
        .spyOn(console, "warn")
        .mockImplementation(() => undefined);

      anchor("dup");
      anchor("dup");
      renderSpy(router, { selector: "[id]" });

      const afterMount = warnSpy.mock.calls.length;

      await domChange(() => {
        anchor("section-1");
      });
      await advance(RECONCILE_MS);

      expect({
        warned: afterMount > 0,
        later: warnSpy.mock.calls.length - afterMount,
      }).toStrictEqual({ warned: true, later: 0 });
    });

    it("observes an anchor added deep inside the page", async () => {
      const wrapper = document.createElement("article");
      const late = section("late");

      document.body.append(wrapper);
      renderSpy(router, { selector: "[id]" });

      await domChange(() => {
        wrapper.append(late);
      });
      await advance(RECONCILE_MS);

      expect(latestIo().observed.has(late)).toBe(true);
    });

    it("goes over a page that keeps changing four times a second, and leaves out none of the anchors that come", async () => {
      renderSpy(router, { selector: "[id]" });
      await advance(RECONCILE_MS);

      const find = vi.spyOn(document, "querySelectorAll");
      const come = Array.from({ length: 10 }, (_, n) => section(`come-${n}`));

      for (const element of come) {
        await domChange(() => {
          document.body.append(element);
        });
        await advance(100);
      }

      const during = find.mock.calls.length;

      await advance(RECONCILE_MS);

      const missing = come.filter(
        (element) => !latestIo().observed.has(element),
      );

      // A look at the page, which has not changed since.
      find.mockClear();
      intersect(come.map((element) => entry(element, 50)));
      await advance(EMIT_MS);

      expect({
        during,
        missing,
        atRest: find.mock.calls.length,
        hash: currentHash(),
      }).toStrictEqual({ during: 3, missing: [], atRest: 0, hash: "#come-0" });
    });

    it("observes in the next frame what the page has become, when it is drawn anew while a look waits", async () => {
      const first = section("first");
      const second = section("second");
      const third = section("third");

      document.body.append(first);
      renderSpy(router, { selector: "[id]" });
      await advance(RECONCILE_MS);
      intersect([entry(first, 50)]);
      await domChange(() => {
        first.replaceWith(second);
      });
      // The look, which finds an anchor that the browser has not reported yet.
      await advance(FRAME_MS + 150);
      await domChange(() => {
        second.replaceWith(third);
      });
      await advance(FRAME_MS);

      expect([...latestIo().observed]).toStrictEqual([third]);
    });

    it("waits two frames, and no longer, for the report of an anchor that has come", async () => {
      renderSpy(router, { selector: "[id]" }, <h2 id="first" />);
      intersect([entry(screen.getByRole("heading"), 50)]);
      await domChange(() => {
        anchor("late");
      });
      await advance(2 * FRAME_MS + 150);

      const waiting = currentHash();

      await advance(FRAME_MS);

      expect([waiting, currentHash()]).toStrictEqual(["", "#first"]);
    });

    it("looks a while after a report again once a wait is over", async () => {
      const first = anchor("first");
      const late = section("late");

      renderSpy(router, { selector: "[id]" });
      intersect([entry(first, 50)]);
      await domChange(() => {
        document.body.append(late);
      });
      await advance(EMIT_MS);
      intersect([entry(late, 20)]);

      const atOnce = currentHash();

      await advance(EMIT_MS);

      expect([atOnce, currentHash()]).toStrictEqual(["#first", "#late"]);
    });

    it("waits once, and not for each report of a page that is drawn anew faster than the browser reports it", async () => {
      const first = anchor("first");
      const second = section("second");
      const third = section("third");
      const fourth = section("fourth");

      renderSpy(router, { selector: "[id]" });
      intersect([entry(first, 50)]);
      await domChange(() => {
        first.replaceWith(second);
      });
      await advance(FRAME_MS + 150);
      // One goes into the zone from above it, and the other is below it.
      entry(third, -50);
      entry(fourth, 250);
      await domChange(() => {
        second.replaceWith(third, fourth);
      });
      intersect([
        Object.assign(entry(second, 50), {
          rootBounds: { top: 0, bottom: 200, left: 0, right: 800 },
        }),
      ]);

      expect(currentHash()).toBe("#third");
      // The report calls for a look of its own, and the wait is over.
      expect(vi.getTimerCount()).toBe(1);
    });

    it("observes anchors added to a scroll container that mounted later", async () => {
      let container: HTMLElement | null = null;
      const mounted = document.createElement("div");
      const late = section("late");

      renderSpy(router, {
        selector: "[id]",
        scrollContainer: () => container,
      });

      await domChange(() => {
        document.body.append(mounted);
      });
      container = mounted;
      await advance(RECONCILE_MS);

      await domChange(() => {
        mounted.append(late);
      });
      await advance(RECONCILE_MS);

      expect({
        root: latestIo().options?.root,
        observesLate: latestIo().observed.has(late),
      }).toStrictEqual({ root: mounted, observesLate: true });
    });

    it("drops what the old root reported once the scroll container changes", async () => {
      let container: HTMLElement | null = null;
      const outside = anchor("outside");

      renderSpy(router, {
        selector: "[id]",
        scrollContainer: () => container,
      });

      const windowIo = latestIo();
      const mounted = document.createElement("div");
      const inside = anchor("inside", mounted);

      await domChange(() => {
        document.body.append(mounted);
      });
      container = mounted;

      // The window-rooted observer reports before the rebuild; its debounce
      // ends after the rebuild.
      await advance(100);
      intersect([entry(outside, 10)], windowIo);
      await advance(EMIT_MS);

      const afterRebuild = currentHash();

      intersect([entry(inside, 50)]);
      await advance(EMIT_MS);

      expect({ afterRebuild, after: currentHash() }).toStrictEqual({
        afterRebuild: "",
        after: "#inside",
      });
    });

    it("takes no report of an anchor that has gone before it comes", async () => {
      const gone = anchor("gone");
      const next = anchor("next");

      renderSpy(router, { selector: "[id]" });
      await domChange(() => {
        gone.remove();
      });
      await advance(RECONCILE_MS);
      intersect([entry(gone, 50), entry(next, 100)]);
      await advance(EMIT_MS);

      expect(currentHash()).toBe("#next");
    });

    it("forgets an anchor removed while a transition held the emit", async () => {
      const removed = anchor("section-1");
      const kept = anchor("section-2");

      renderSpy(router, { selector: "[id]" });

      const refuse = startHeldNavigation(router);

      intersect([entry(removed, 10), entry(kept, 100)]);
      await advance(EMIT_MS);

      await domChange(() => {
        removed.remove();
      });
      await advance(RECONCILE_MS);

      refuse();
      await advance(EMIT_MS);

      expect(currentHash()).toBe("#section-2");
    });
  });

  describe("teardown", () => {
    it("unmount cancels a pending animation frame", () => {
      const target = anchor("section-1");
      const view = renderSpy(router, { selector: "[id]" });

      intersect([entry(target, 50)]);
      view.unmount();

      expect(vi.getTimerCount()).toBe(0);
    });

    it("unmount clears a pending trailing debounce", async () => {
      const target = anchor("section-1");
      const view = renderSpy(router, { selector: "[id]" });

      intersect([entry(target, 50)]);
      await advance(FRAME_MS + 1);
      view.unmount();

      expect(vi.getTimerCount()).toBe(0);
    });

    it("unmount clears a pending reconcile of DOM changes", async () => {
      const view = renderSpy(router, { selector: "[id]" });

      await domChange(() => {
        anchor("late");
      });
      view.unmount();

      expect(vi.getTimerCount()).toBe(0);
    });

    it("unmount takes every listener off the window", async () => {
      const add = vi.spyOn(globalThis, "addEventListener");
      const remove = vi.spyOn(globalThis, "removeEventListener");
      const added = () =>
        add.mock.calls.filter(([type]) =>
          ["click", "scroll", "scrollend"].includes(type),
        );

      anchor("section-1");

      const view = renderSpy(
        router,
        { selector: "[id]" },
        hashLinks("section-1"),
      );

      clickLink("section-1");
      await advance(0);

      expect(new Set(added().map(([type]) => type)).size).toBe(3);

      view.unmount();

      expect(remove.mock.calls).toStrictEqual(expect.arrayContaining(added()));
    });

    it("after unmount, DOM changes schedule nothing", async () => {
      const view = renderSpy(router, { selector: "[id]" });

      view.unmount();
      await domChange(() => {
        anchor("late");
      });

      expect(vi.getTimerCount()).toBe(0);
    });

    it("unmount ends an active cooldown", async () => {
      anchor("section-1");

      const view = renderSpy(
        router,
        { selector: "[id]" },
        hashLinks("section-1"),
      );

      clickLink("section-1");
      await advance(0);
      view.unmount();

      expect(vi.getTimerCount()).toBe(0);
    });

    it("unmount forgets an emit that a transition has held back", async () => {
      const target = anchor("section-1");
      const view = renderSpy(router, { selector: "[id]" });
      const refuse = startHeldNavigation(router);

      intersect([entry(target, 50)]);
      await advance(EMIT_MS);
      view.unmount();
      refuse();
      await advance(0);

      expect(vi.getTimerCount()).toBe(0);
    });

    it("unmount ends a look that waits for the report of an anchor", async () => {
      const first = anchor("first");
      const view = renderSpy(router, { selector: "[id]" });

      intersect([entry(first, 50)]);
      await domChange(() => {
        anchor("second");
      });
      await advance(FRAME_MS + 150);

      // The frame that it waits for, and nothing of what the look has done.
      expect(vi.getTimerCount()).toBe(1);

      view.unmount();

      expect(vi.getTimerCount()).toBe(0);
    });

    it("an intersection delivered after unmount neither emits nor schedules", async () => {
      const target = anchor("section-1");
      const navigateSpy = vi.spyOn(router, "navigate");
      const view = renderSpy(router, { selector: "[id]" });
      const io = latestIo();

      view.unmount();

      const before = frameLog.requests;

      intersect([entry(target, 50)], io);
      await advance(EMIT_MS);

      expect({
        frames: frameLog.requests - before,
        emits: navigateSpy.mock.calls.length,
      }).toStrictEqual({ frames: 0, emits: 0 });
    });
  });
});

describe("RouterProvider — scrollSpy without a URL plugin", () => {
  let router: Router;

  beforeEach(() => {
    document.body.innerHTML = "";
    installFakeIntersectionObserver();
    router = createRouter([
      { name: "home", path: "/" },
      { name: "docs", path: "/docs" },
    ]);
    router.usePlugin(memoryPluginFactory());
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.useFakeTimers();
    installFrames();
  });

  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
    router.stop();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    document.body.innerHTML = "";
    document.documentElement.scrollTop = 0;
  });

  it("stays silent for a provider unmounted before the router starts", async () => {
    const view = renderSpy(router, { selector: "[id]" });

    view.unmount();

    await act(async () => {
      await router.start("/docs");
    });

    expect(console.warn).not.toHaveBeenCalled();
  });

  it("does not warn of an invalid selector once it has disabled itself", async () => {
    await act(async () => {
      await router.start("/docs");
    });
    renderSpy(router, { selector: "[" });

    expect(console.warn).toHaveBeenCalledWith(
      expect.stringContaining("state.context.url is not claimed"),
    );
    expect(console.warn).not.toHaveBeenCalledWith(
      expect.stringContaining("invalid selector"),
    );
  });

  it("does not emit when the router starts inside the debounce window", async () => {
    const navigateSpy = vi.spyOn(router, "navigate");
    const target = anchor("section-1");

    renderSpy(router, { selector: "[id]" });

    intersect([entry(target, 50)]);

    await act(async () => {
      await router.start("/docs");
    });
    await advance(EMIT_MS);

    expect(navigateSpy).not.toHaveBeenCalled();
  });

  it("schedules nothing for intersections once it has disabled itself", async () => {
    await act(async () => {
      await router.start("/docs");
    });

    const target = anchor("section-1");

    renderSpy(router, { selector: "[id]" });

    const before = frameLog.requests;

    intersect([entry(target, 50)]);

    expect(frameLog.requests - before).toBe(0);
  });

  it("schedules nothing for a change of the page once it has disabled itself", async () => {
    await act(async () => {
      await router.start("/docs");
    });
    renderSpy(router, { selector: "[id]" });
    await domChange(() => {
      anchor("late");
    });

    expect(vi.getTimerCount()).toBe(0);
  });

  it("schedules nothing for navigations and scrolls once it has disabled itself", async () => {
    await act(async () => {
      await router.start("/docs");
    });
    anchor("section-1");
    renderSpy(router, { selector: "[id]" });

    await act(async () => {
      await router.navigate("home");
    });
    readerScrolls();
    clickNativeLink(globalThis.location.href);

    expect(vi.getTimerCount()).toBe(0);
  });
});
