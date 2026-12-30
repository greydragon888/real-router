/**
 * Lifecycle teardown leak guards for the reactive dom-utils (#809 follow-up).
 *
 * The five reactive utilities (createRouteAnnouncer, createScrollRestoration,
 * createDirectionTracker, createViewTransitions, createScrollSpy) each register
 * resources that OUTLIVE the returned instance unless `destroy()` releases them:
 * `router.subscribe` / `router.subscribeLeave` registrations, listeners of the
 * shared transition source, plugin-API event listeners
 * (`getPluginApi(router).addEventListener`), global listeners
 * (`pagehide`, `popstate`, `click`, `scroll`, `scrollend`), listeners of the
 * document (`input`, `pointerdown`, `mousedown`, `click`, `keydown`), and
 * IntersectionObserver / MutationObserver instances.
 * A create→destroy cycle that forgets one teardown leaks one resource per cycle
 * into a long-lived router / global. Timers, rAF handles and DOM nodes are not
 * counted.
 *
 * Discriminating design (NOT a heap snapshot — instances from a create→destroy
 * loop are unreferenced and GC-reclaimed regardless of whether destroy() ran, so
 * a heap delta is structurally blind to the leak). Instead each guard counts the
 * **live** resource against a long-lived owner across `CYCLES` cycles:
 *
 *   healthy teardown → count returns to its baseline (0)
 *   broken teardown  → count grows to `CYCLES` (≈1000)
 *
 * The ≥1000× gap is the proven discriminating power. To re-validate: delete an
 * `unsubscribe()` / `removeEventListener` / `disconnect()` / `abort()` call from any
 * utility's `destroy()` and the matching assertion fails with the leaked count —
 * except in scroll-spy's debouncer and cooldown, which hold timers alone.
 */
import { createRouter } from "@real-router/core";
import { getPluginApi } from "@real-router/core/api";
import { getTransitionSource } from "@real-router/sources";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  createDirectionTracker,
  createRouteAnnouncer,
  createScrollRestoration,
  createScrollSpy,
  createViewTransitions,
} from "../../../src/dom-utils";

import type { PluginFactory, Router } from "@real-router/core";

// Plugin-API listeners are counted at the module export: the API object is
// frozen and shared per router (#1805), so it cannot be wrapped in place.
const { pluginCounts } = vi.hoisted(() => ({
  pluginCounts: new WeakMap<object, { plugin: number }>(),
}));

vi.mock(import("@real-router/core/api"), async (importOriginal) => {
  const actual = await importOriginal();

  const getPluginApi: typeof actual.getPluginApi = (router) => {
    const api = actual.getPluginApi(router);
    const live = pluginCounts.get(router);

    if (live === undefined) {
      return api;
    }

    const addEventListener: typeof api.addEventListener = (eventName, cb) => {
      live.plugin += 1;
      const off = api.addEventListener(eventName, cb);

      return () => {
        live.plugin -= 1;
        off();
      };
    };

    return { ...api, addEventListener };
  };

  return { ...actual, getPluginApi };
});

const ROUTES = [
  { name: "home", path: "/" },
  { name: "about", path: "/about" },
];

const CYCLES = 1000;

// Minimal URL-context plugin so createScrollSpy sees a `state.context.url` and
// wires up its IntersectionObserver instead of warn-once + NOOP. The hash names
// an element of the page, so the spy listens to the scrolls too.
const urlContextPlugin: PluginFactory = (router) => {
  const claim = getPluginApi(router).claimContextNamespace("url");

  return {
    onTransitionSuccess: (toState) => {
      claim.write(toState, { hash: "anchor", hashChanged: true });
    },
  };
};

/**
 * Track the live (registered-but-not-released) `subscribe` / `subscribeLeave`
 * registrations, plugin-API listeners and transition-source listeners of
 * `router`.
 */
function instrumentRouter(router: Router): {
  sub: number;
  leave: number;
  plugin: number;
  transition: number;
} {
  const live = { sub: 0, leave: 0, plugin: 0, transition: 0 };
  // One for the life of the router, so its own listeners are taken before the count.
  const source = getTransitionSource(router);

  pluginCounts.set(router, live);

  const realSubscribe = router.subscribe.bind(router);

  router.subscribe = (listener: Parameters<Router["subscribe"]>[0]) => {
    live.sub += 1;
    const unsub = realSubscribe(listener);

    return () => {
      live.sub -= 1;
      unsub();
    };
  };

  const realSubscribeLeave = router.subscribeLeave.bind(router);

  router.subscribeLeave = (
    listener: Parameters<Router["subscribeLeave"]>[0],
  ) => {
    live.leave += 1;
    const off = realSubscribeLeave(listener);

    return () => {
      live.leave -= 1;
      off();
    };
  };

  const realTransition = source.subscribe.bind(source);

  source.subscribe = (listener) => {
    live.transition += 1;
    const off = realTransition(listener);

    return () => {
      live.transition -= 1;
      off();
    };
  };

  return live;
}

/** A listener is known by its type and by the phase it hears the event in. */
const keyOf = (type: string, options: unknown): string =>
  `${type} ${(options as AddEventListenerOptions | undefined)?.capture === true}`;

/**
 * How many listeners of the document hear each event of a control that the reader
 * changes. A listener reads where the event comes from, or its key.
 */
function documentListeners(): number[] {
  const field = document.createElement("input");

  document.body.append(field);

  return ["input", "pointerdown", "mousedown", "click", "keydown"].map(
    (type) => {
      const event = new KeyboardEvent(type, { bubbles: true, key: "a" });
      const reads = [
        vi.spyOn(event, "composedPath"),
        vi.spyOn(event, "key", "get"),
      ];

      field.dispatchEvent(event);

      return reads.reduce((sum, { mock }) => sum + mock.calls.length, 0);
    },
  );
}

describe("dom-utils reactive lifecycle — create→destroy leaks no resources", () => {
  let liveListeners: Map<string, Set<unknown>>;

  const countIn = (type: string, capture: boolean): number =>
    liveListeners.get(keyOf(type, { capture }))?.size ?? 0;

  const liveCount = (type: string): number =>
    countIn(type, true) + countIn(type, false);

  const spyListeners = (): number[] =>
    ["click", "scroll", "scrollend"].map((type) => liveCount(type));

  beforeEach(() => {
    // Track the global listeners (pagehide, popstate, …). As in a browser, a
    // listener counts once, and removing an absent one is no change.
    liveListeners = new Map<string, Set<unknown>>();
    const realAdd = globalThis.addEventListener.bind(globalThis);
    const realRemove = globalThis.removeEventListener.bind(globalThis);

    vi.spyOn(globalThis, "addEventListener").mockImplementation(
      (type: string, ...rest: unknown[]) => {
        const key = keyOf(type, rest[1]);

        liveListeners.set(
          key,
          (liveListeners.get(key) ?? new Set()).add(rest[0]),
        );

        (realAdd as (t: string, ...a: unknown[]) => void)(type, ...rest);
      },
    );
    vi.spyOn(globalThis, "removeEventListener").mockImplementation(
      (type: string, ...rest: unknown[]) => {
        liveListeners.get(keyOf(type, rest[1]))?.delete(rest[0]);

        (realRemove as (t: string, ...a: unknown[]) => void)(type, ...rest);
      },
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = "";
  });

  it(`createRouteAnnouncer: ${CYCLES} cycles release every router.subscribe + the listeners of the document`, async () => {
    const router = createRouter(ROUTES);

    await router.start("/");

    const live = instrumentRouter(router);
    const announcer = createRouteAnnouncer(router, () => true);

    // What the cycles below have to release.
    expect(live.sub).toBe(1);
    expect(documentListeners()).toStrictEqual([1, 1, 1, 1, 1]);

    announcer.destroy();

    for (let i = 0; i < CYCLES; i += 1) {
      createRouteAnnouncer(router, () => true).destroy();
    }

    expect(live.sub).toBe(0);
    expect(documentListeners()).toStrictEqual([0, 0, 0, 0, 0]);

    router.stop();
  });

  it(`createScrollRestoration: ${CYCLES} cycles release subscribe + pagehide and popstate listeners`, async () => {
    const router = createRouter(ROUTES);

    await router.start("/");

    const live = instrumentRouter(router);

    for (let i = 0; i < CYCLES; i += 1) {
      createScrollRestoration(router).destroy();
    }

    expect(live.sub).toBe(0);
    expect(liveCount("pagehide")).toBe(0);
    expect(liveCount("popstate")).toBe(0);

    router.stop();
  });

  it(`createDirectionTracker: ${CYCLES} cycles release subscribeLeave, plugin-API listeners + popstate listener`, async () => {
    const router = createRouter(ROUTES);

    await router.start("/");

    const live = instrumentRouter(router);

    for (let i = 0; i < CYCLES; i += 1) {
      createDirectionTracker(router).destroy();
    }

    expect(live.leave).toBe(0);
    expect(live.plugin).toBe(0);
    expect(liveCount("popstate")).toBe(0);

    router.stop();
  });

  it(`createViewTransitions: ${CYCLES} cycles release subscribe + subscribeLeave`, async () => {
    // Enable the View Transitions code path (jsdom lacks startViewTransition).
    vi.stubGlobal(
      "document",
      Object.assign(globalThis.document, {
        startViewTransition: (cb: () => void) => {
          cb();

          return {
            finished: Promise.resolve(),
            ready: Promise.resolve(),
            updateCallbackDone: Promise.resolve(),
            skipTransition: () => {},
          };
        },
      }),
    );

    const router = createRouter(ROUTES);

    await router.start("/");

    const live = instrumentRouter(router);

    for (let i = 0; i < CYCLES; i += 1) {
      createViewTransitions(router).destroy();
    }

    expect(live.sub).toBe(0);
    expect(live.leave).toBe(0);

    router.stop();
    vi.unstubAllGlobals();
  });

  it(`createScrollSpy: ${CYCLES} cycles before and after start release the subscriptions, every Intersection/Mutation observer + the click and scroll listeners`, async () => {
    // Those that observe something.
    const liveObservers = new Set<object>();

    class CountingObserver {
      observe(): void {
        liveObservers.add(this);
      }

      unobserve(): void {
        /* no-op */
      }

      disconnect(): void {
        liveObservers.delete(this);
      }

      takeRecords(): [] {
        return [];
      }
    }

    vi.stubGlobal("IntersectionObserver", CountingObserver);
    vi.stubGlobal("MutationObserver", CountingObserver);

    const router = createRouter(ROUTES);

    router.usePlugin(urlContextPlugin);

    const live = instrumentRouter(router);
    const box = document.createElement("main");
    const options = { selector: "[id]", scrollContainer: () => box };

    document.body.append(box);

    // Before start() the URL-plugin detector waits for the first state on a
    // one-shot router.subscribe, which destroy() releases.
    for (let i = 0; i < CYCLES; i += 1) {
      createScrollSpy(router, options).destroy();
    }

    expect(live.sub).toBe(0);

    await router.start("/");

    const anchor = document.createElement("section");

    anchor.id = "anchor";
    box.append(anchor);

    const spy = createScrollSpy(router, options);

    // What the cycles below have to release. The anchors, the container and the
    // changes of the page have an observer each.
    expect(live).toStrictEqual({ sub: 1, leave: 0, plugin: 0, transition: 1 });
    expect(spyListeners()).toStrictEqual([1, 2, 1]);
    expect(liveObservers.size).toBe(3);

    spy.destroy();

    for (let i = 0; i < CYCLES; i += 1) {
      createScrollSpy(router, options).destroy();
    }

    expect(liveObservers.size).toBe(0);
    expect(live).toStrictEqual({ sub: 0, leave: 0, plugin: 0, transition: 0 });
    expect(spyListeners()).toStrictEqual([0, 0, 0]);

    router.stop();
    vi.unstubAllGlobals();
  });
});
