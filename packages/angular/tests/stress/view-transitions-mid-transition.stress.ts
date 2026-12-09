import { Component } from "@angular/core";
import { TestBed } from "@angular/core/testing";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type Mock,
} from "vitest";

import { provideRealRouter } from "../../src/providers";
import {
  MB,
  createStressRouter,
  mountInEnvironment,
  takeHeapSnapshot,
} from "./helpers";

import type { Router } from "@real-router/core";

interface FakeVTInstance {
  skipTransition: Mock;
}

interface VTStub {
  startCount: () => number;
  instances: FakeVTInstance[];
  pendingCallbacks: (() => void | Promise<void>)[];
  flushPendingCallback: () => Promise<void>;
  reset: () => void;
}

/**
 * Async-capturing VT stub: holds the `startViewTransition` callback so the
 * test can dispose the router BEFORE the browser would have invoked the
 * callback. Mirrors `stubStartViewTransitionAsync` in
 * `tests/functional/view-transitions.test.ts` but with a flush helper that
 * yields a microtask afterwards so the router's setTimeout(0) resolver runs.
 */
function stubStartViewTransition(): VTStub {
  const instances: FakeVTInstance[] = [];
  const pendingCallbacks: (() => void | Promise<void>)[] = [];

  let starts = 0;
  // A plain function, not `vi.fn`: a mock records every call, and the update
  // callbacks it would keep carry each cycle's router into a heap reading.
  const start = (cb: () => void | Promise<void>): FakeVTInstance => {
    starts++;
    pendingCallbacks.push(cb);

    const instance: FakeVTInstance = {
      skipTransition: vi.fn(),
    };

    instances.push(instance);

    return instance;
  };

  const original: unknown = (
    document as Document & { startViewTransition?: unknown }
  ).startViewTransition;

  (
    document as Document & { startViewTransition?: unknown }
  ).startViewTransition = start as unknown as Document["startViewTransition"];

  return {
    startCount: () => starts,
    instances,
    pendingCallbacks,
    async flushPendingCallback() {
      const cb = pendingCallbacks.shift();

      if (cb !== undefined) {
        await cb();
      }

      // Let setTimeout(0) inside the VT utility resolve.
      await new Promise((resolve) => setTimeout(resolve, 0));
    },
    reset() {
      if (original === undefined) {
        delete (document as { startViewTransition?: unknown })
          .startViewTransition;
      } else {
        (
          document as Document & { startViewTransition?: unknown }
        ).startViewTransition = original as Document["startViewTransition"];
      }
    },
  };
}

@Component({ template: "" })
class Host {
  readonly mounted = true;
}

describe("viewTransitions stress — mid-transition router.stop() / destroy", () => {
  let router: Router;
  let stub: VTStub;

  beforeEach(async () => {
    router = createStressRouter(10);
    await router.start("/route0");
    stub = stubStartViewTransition();
  });

  afterEach(() => {
    stub.reset();
    try {
      router.stop();
    } catch {
      // already stopped by the test
    }
  });

  it("router.stop() while VT callback is pending — the navigation settles and its VT is skipped", async () => {
    TestBed.configureTestingModule({
      imports: [Host],
      providers: [provideRealRouter(router, { viewTransitions: true })],
    });
    const fixture = TestBed.createComponent(Host);

    fixture.detectChanges();

    // Kick off a navigation. The VT utility opens a transition and parks the
    // `closeVT` resolver until subscribe fires. We then race the resolver
    // against `router.stop()` to verify destroy paths don't leak the open VT.
    const nav = router.navigate("route1");

    // Destroy the fixture and stop the router BEFORE the pending VT callback
    // is invoked. Stopping aborts the navigation, and the utility skips the
    // VT it opened for it and resolves the deferred, so nothing hangs.
    fixture.destroy();
    router.stop();

    // Even after teardown, flushing the captured callback must not throw —
    // it's wired up to a resolver the abort already fired.
    await stub.flushPendingCallback();

    // The original navigate() promise will reject (router stopped). Confirm
    // it settles within the next microtasks rather than hanging the suite.
    await expect(nav).rejects.toBeDefined();

    // One VT was opened, and the abort skipped it.
    expect(stub.startCount()).toBe(1);
    expect(stub.instances[0].skipTransition).toHaveBeenCalledTimes(1);
  }, 30_000);

  it("100 rapid stop/restart cycles around in-flight VT — no destroyed utility opens another VT", async () => {
    const heapBefore = takeHeapSnapshot();

    for (let i = 0; i < 100; i++) {
      const cycleRouter = createStressRouter(10);

      await cycleRouter.start("/route0");

      const host = mountInEnvironment(Host, [
        provideRealRouter(cycleRouter, { viewTransitions: true }),
      ]);

      // Open a VT, then stop the router under it — exactly the "user
      // navigates away from a transitioning page" scenario.
      const nav = cycleRouter.navigate(`route${(i % 9) + 1}`);

      cycleRouter.stop();
      await stub.flushPendingCallback();
      await nav.catch(() => undefined);
      // Destroying the environment runs the utility's DestroyRef teardown.
      host.destroy();

      // A utility still subscribed would open a VT for this navigation, and
      // its leave would wait for the VT's callback: assert before awaiting.
      const opened = stub.startCount();

      await cycleRouter.start("/route0");

      const next = cycleRouter.navigate("route9");

      // Past every microtask, the leave phase has run.
      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(stub.startCount()).toBe(opened);

      await next;
      cycleRouter.stop();
    }

    const heapAfter = takeHeapSnapshot();

    // A throughput ceiling, max(8–10× the healthy maximum, 256 KB) over the
    // whole stress suite (root CLAUDE.md): each cycle drops its router, so
    // what one keeps is collected before the reading.
    expect(heapAfter - heapBefore).toBeLessThan(20 * MB);
    // Every cycle opened one VT, and stopping the router skipped it.
    expect(stub.startCount()).toBe(100);

    for (const instance of stub.instances) {
      expect(instance.skipTransition).toHaveBeenCalled();
    }
  }, 60_000);

  it("destroy after VT callback already fired — no extra skipTransition", async () => {
    // Flushing the pending callback before destroy mimics "transition
    // already completed → consumer navigates away".
    const host = mountInEnvironment(Host, [
      provideRealRouter(router, { viewTransitions: true }),
    ]);
    const nav = router.navigate("route2");

    // Let leave subscriber wire up the VT, then flush it (browser invoked
    // updateCallback) so the navigation completes naturally.
    await stub.flushPendingCallback();
    await nav;

    expect(stub.startCount()).toBe(1);

    // Destroying the environment runs the utility's teardown, which skips
    // only a VT still open.
    host.destroy();

    expect(stub.instances[0].skipTransition).not.toHaveBeenCalled();
  }, 30_000);
});
