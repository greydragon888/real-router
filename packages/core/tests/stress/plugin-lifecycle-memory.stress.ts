import { describe, it, expect } from "vitest";

import { events } from "@real-router/core";
import { getPluginApi } from "@real-router/core/api";

import {
  createStressRouter,
  formatBytes,
  MB,
  takeHeapSnapshot,
} from "./helpers";

import type { PluginFactory } from "@real-router/core";

const emptyPluginFactory: PluginFactory = () => ({});

const extendRouterFactory: PluginFactory = (r) => {
  const api = getPluginApi(r);
  const removeExtension = api.extendRouter({
    stressExt: () => {
      /* noop */
    },
  });

  return { teardown: removeExtension };
};

// How many times an interceptor `addInterceptorFactory` registered has run.
const interceptor = { calls: 0 };

const addInterceptorFactory: PluginFactory = (r) => {
  const api = getPluginApi(r);
  const removeInterceptor = api.addInterceptor(
    "forwardState",
    (next, name, params) => {
      interceptor.calls++;

      return next(name, params);
    },
  );

  return { teardown: removeInterceptor };
};

const eventListenerFactory: PluginFactory = (r) => {
  const api = getPluginApi(r);
  const unsubs = [
    api.addEventListener(events.TRANSITION_START, () => {
      /* noop */
    }),
    api.addEventListener(events.TRANSITION_SUCCESS, () => {
      /* noop */
    }),
    api.addEventListener(events.TRANSITION_ERROR, () => {
      /* noop */
    }),
    api.addEventListener(events.TRANSITION_CANCEL, () => {
      /* noop */
    }),
    api.addEventListener(events.ROUTER_START, () => {
      /* noop */
    }),
    api.addEventListener(events.ROUTER_STOP, () => {
      /* noop */
    }),
  ];

  return {
    teardown() {
      for (const unsub of unsubs) {
        unsub();
      }
    },
  };
};

describe("S3. Plugin lifecycle memory leaks", () => {
  it("should not leak memory during 6000 usePlugin/unsubscribe cycles", async () => {
    const router = createStressRouter(5);

    await router.start("/route0");

    const before = takeHeapSnapshot();

    for (let i = 0; i < 6000; i++) {
      const unsub = router.usePlugin(emptyPluginFactory);

      unsub();
    }

    const after = takeHeapSnapshot();
    const delta = after - before;

    // Genuine leak guard for the plugin's own registration: a skipped
    // unsubscribe keeps the record usePlugin made for it on the persistent
    // router. The threshold sits between max(3× healthy, 256 KB) and a third of
    // the delta with that record kept.
    expect(delta, `Heap grew by ${formatBytes(delta)}`).toBeLessThan(0.8 * MB);

    router.stop();
    router.dispose();
  });

  it("should remove router extensions and not leak memory during 4000 extendRouter cycles", async () => {
    const router = createStressRouter(5);

    await router.start("/route0");

    const before = takeHeapSnapshot();

    for (let i = 0; i < 4000; i++) {
      const unsub = router.usePlugin(extendRouterFactory);

      unsub();
    }

    const after = takeHeapSnapshot();
    const delta = after - before;

    // `"stressExt" in router === false` is the discriminating cleanup invariant
    // (a skipped teardown leaves the extension on the instance; a fully-broken
    // one CRASHES on the 2nd cycle with PLUGIN_CONFLICT on the duplicate key).
    // The heap line holds the plugin's own registration, as the test above
    // does; the extension's tracking record is S26.1's.
    expect("stressExt" in router).toBe(false);
    expect(delta, `Heap grew by ${formatBytes(delta)}`).toBeLessThan(0.75 * MB);

    router.stop();
    router.dispose();
  });

  it("should clean up interceptor chain and not leak memory during 3000 addInterceptor cycles", async () => {
    const router = createStressRouter(5);

    await router.start("/route0");

    const before = takeHeapSnapshot();

    for (let i = 0; i < 3000; i++) {
      const unsub = router.usePlugin(addInterceptorFactory);

      unsub();
    }

    const after = takeHeapSnapshot();
    const delta = after - before;

    // The chain holds no churned interceptor: one forwardState call runs every
    // interceptor in it once, so only the live one counts. The live one is the
    // CONTROL — it proves the count reaches the chain at all. A skipped
    // removeInterceptor alone leaves each closure in the chain, too small for
    // the heap line below to see.
    const live = router.usePlugin(addInterceptorFactory);

    interceptor.calls = 0;
    getPluginApi(router).forwardState("route1", {});
    live();

    expect(interceptor.calls).toBe(1);

    // Genuine leak guard for a skipped plugin unsubscribe, which keeps the
    // plugin's record and its interceptor on the persistent router. The
    // threshold sits between max(3× healthy, 256 KB) and a third of the delta
    // with that unsubscribe skipped.
    expect(delta, `Heap grew by ${formatBytes(delta)}`).toBeLessThan(0.5 * MB);

    router.stop();
    router.dispose();
  });

  it("should remove all event listeners after 2000 plugins × 6 addEventListener cycles", async () => {
    const router = createStressRouter(5);

    await router.start("/route0");

    const before = takeHeapSnapshot();

    for (let i = 0; i < 2000; i++) {
      const unsub = router.usePlugin(eventListenerFactory);

      unsub();
    }

    const after = takeHeapSnapshot();
    const delta = after - before;

    // After 2000×6 add/remove cycles the event system is still intact: a fresh
    // listener fires exactly once on the next navigation (discriminates an
    // emitter corrupted by the churn).
    let fired = 0;
    const api = getPluginApi(router);
    const unsub = api.addEventListener(events.TRANSITION_SUCCESS, () => {
      fired++;
    });

    await router.navigate("route1");
    unsub();

    expect(fired).toBe(1);

    // Genuine leak guard: 2000 cycles stay under the emitter's 10k-per-event
    // cap, so a listener the teardown fails to remove accumulates. The threshold
    // sits between max(3× healthy, 256 KB) and a third of the delta with the
    // removal skipped.
    expect(delta, `Heap grew by ${formatBytes(delta)}`).toBeLessThan(0.75 * MB);

    router.stop();
    router.dispose();
  });
});
