import { Component, signal } from "@angular/core";
import { TestBed } from "@angular/core/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { injectRouteEnter } from "../../src/functions/injectRouteEnter";
import { injectRouteExit } from "../../src/functions/injectRouteExit";
import { provideRealRouter } from "../../src/providers";
import {
  MB,
  countLiveSubscriptions,
  createStressRouter,
  mountInEnvironment,
  takeHeapSnapshot,
} from "./helpers";

import type { Router } from "@real-router/core";

/**
 * Closes review §7.1 #16 (HIGH gap) — injectRouteEnter / injectRouteExit
 * under stress. Audit-flagged scenarios:
 *
 *   (a) rapid mount/unmount of injectRouteExit with Promise-returning
 *       handler — guard chain leak (router.subscribeLeave + DestroyRef)
 *   (b) injectRouteEnter with 1000 navigations — `lastHandledRoute` ref
 *       bookkeeping; ensure handler fires exactly once per nav
 *   (c) signal.aborted reentrancy under load
 *   (d) destroy mid-handler-execution
 */
describe("injectRouteEnter / injectRouteExit stress", () => {
  let router: Router;

  beforeEach(async () => {
    router = createStressRouter(30);
    await router.start("/route0");
  });

  afterEach(() => {
    router.stop();
  });

  it("(a) 200 mount/unmount with async injectRouteExit handler — no guard chain leak", async () => {
    @Component({ template: "" })
    class GuardedHost {
      readonly attached = (() => {
        injectRouteExit(async ({ signal }) => {
          await new Promise<void>((resolve, reject) => {
            const t = setTimeout(resolve, 0);

            signal.addEventListener(
              "abort",
              () => {
                clearTimeout(t);
                reject(new DOMException("aborted", "AbortError"));
              },
              { once: true },
            );
          });
        });

        return true;
      })();
    }

    const live = countLiveSubscriptions(router, "subscribeLeave");
    const heapBefore = takeHeapSnapshot();

    for (let i = 0; i < 200; i++) {
      const host = mountInEnvironment(GuardedHost, [provideRealRouter(router)]);

      expect(live()).toBe(1);

      const target = `route${i % 30}`;

      // Each cycle issues a navigation — the leave handler runs, awaits a
      // timer, returns. Then the host is destroyed, and its DestroyRef
      // unsubscribes the handler from subscribeLeave.
      if (router.getState()?.name !== target) {
        await router.navigate(target);
      }

      host.destroy();
    }

    const heapAfter = takeHeapSnapshot();

    // A leave subscription kept after its host unmounts would still resolve
    // its timer on every navigation, so no navigation hangs on it; the count
    // shows it.
    expect(live()).toBe(0);
    // A throughput ceiling, max(8–10× the healthy maximum, 256 KB) over the
    // whole stress suite (root CLAUDE.md); the count above holds the release.
    expect(heapAfter - heapBefore).toBeLessThan(16 * MB);
  }, 60_000);

  it("(b) 1000 navigations with stable injectRouteEnter — fires exactly once per nav", async () => {
    let enterCount = 0;

    @Component({ template: "" })
    class EnterHost {
      readonly attached = (() => {
        injectRouteEnter(() => {
          enterCount += 1;
        });

        return true;
      })();
    }

    TestBed.configureTestingModule({
      imports: [EnterHost],
      providers: [provideRealRouter(router)],
    });
    const fixture = TestBed.createComponent(EnterHost);

    fixture.detectChanges();

    const routeNames = Array.from({ length: 30 }, (_, i) => `route${i}`);
    let realNavCount = 0;

    for (let i = 0; i < 1000; i++) {
      const target = routeNames[i % routeNames.length];

      if (router.getState()?.name !== target) {
        await router.navigate(target);
        // Angular `effect()` only runs during a change detection tick.
        TestBed.tick();
        realNavCount += 1;
      }
    }

    // Drain any trailing effect run.
    TestBed.tick();

    // Handler fires once per cross-route navigation (skipSameRoute=true
    // by default; route names always differ in this loop).
    expect(enterCount).toBe(realNavCount);

    fixture.destroy();
  }, 90_000);

  it("(c) 50 overlapping navigations — each handler runs once, every superseded one sees its signal abort", async () => {
    let handlerCalled = 0;
    let abortObserved = 0;

    @Component({ template: "" })
    class ReentrantHost {
      readonly attached = (() => {
        injectRouteExit(async ({ signal }) => {
          handlerCalled += 1;

          // If the navigation is superseded, the abort signal fires.
          // The handler must observe `signal.aborted` becoming true.
          await new Promise<void>((resolve) => setTimeout(resolve, 5));

          if (signal.aborted) {
            abortObserved += 1;
          }
        });

        return true;
      })();
    }

    TestBed.configureTestingModule({
      imports: [ReentrantHost],
      providers: [provideRealRouter(router)],
    });
    const fixture = TestBed.createComponent(ReentrantHost);

    fixture.detectChanges();

    // Fire 50 navigations back-to-back without awaiting. Each subsequent
    // call supersedes the previous → previous handler's signal aborts.
    const pending: Promise<unknown>[] = [];

    for (let i = 0; i < 50; i++) {
      const target = `route${(i % 29) + 1}`;

      pending.push(router.navigate(target).catch(() => undefined));
    }

    await Promise.allSettled(pending);

    // Every navigation reaches its leave phase before the next one starts,
    // and the next one aborts the signal its handler is still awaiting.
    expect(handlerCalled).toBe(50);
    expect(abortObserved).toBe(49);

    fixture.destroy();
  }, 30_000);

  it("(d) destroy mid-handler-execution — the navigation completes, nothing is logged, and the handler is gone", async () => {
    let handlerStarted = 0;
    let resolveHandler!: () => void;

    @Component({ template: "" })
    class MidExecHost {
      readonly attached = (() => {
        injectRouteExit(async () => {
          handlerStarted += 1;
          await new Promise<void>((resolve) => {
            resolveHandler = resolve;
          });
        });

        return true;
      })();
    }

    const consoleError = vi.spyOn(console, "error");

    TestBed.configureTestingModule({
      imports: [MidExecHost],
      providers: [provideRealRouter(router)],
    });
    const fixture = TestBed.createComponent(MidExecHost);

    fixture.detectChanges();

    // Start a navigation; handler parks on a pending Promise.
    const nav = router.navigate("route5").catch(() => undefined);

    await Promise.resolve();

    expect(handlerStarted).toBe(1);

    // Destroy fixture while handler is parked.
    fixture.destroy();

    // Resolve the parked handler — the unsubscribe already fired in
    // destroy, but the in-flight handler completes naturally. The
    // promise returned to subscribeLeave was already drained by the
    // router-level abort path or completion.
    resolveHandler();

    await nav;

    expect(router.getState()?.name).toBe("route5");

    // The next navigation runs no handler: destroy unsubscribed it.
    const next = router.navigate("route6");

    await Promise.resolve();

    expect(handlerStarted).toBe(1);

    resolveHandler();
    await next;

    expect(router.getState()?.name).toBe("route6");
    expect(consoleError).not.toHaveBeenCalled();
  }, 30_000);

  it("(e) injectRouteEnter with skipSameRoute=false — fires on same-route param-changing navs", async () => {
    let enterCount = 0;

    @Component({ template: "" })
    class SameRouteHost {
      readonly attached = (() => {
        injectRouteEnter(
          () => {
            enterCount += 1;
          },
          { skipSameRoute: false },
        );

        return true;
      })();
    }

    TestBed.configureTestingModule({
      imports: [SameRouteHost],
      providers: [provideRealRouter(router)],
    });
    const fixture = TestBed.createComponent(SameRouteHost);

    fixture.detectChanges();

    // Seed transition.from by entering users.view first; then iterate
    // through 100 same-route nav cycles changing the `id` param. Each
    // produces a fresh state ref → handler fires under skipSameRoute=false.
    await router.navigate("users.view", { id: "0" });
    TestBed.tick();
    enterCount = 0;

    for (let i = 1; i <= 100; i++) {
      await router.navigate("users.view", { id: String(i) });
      TestBed.tick();
    }

    expect(enterCount).toBe(100);

    fixture.destroy();
  }, 30_000);

  it("(f) handler captured at injection time, signal-read inside is reactive (documented Angular pattern)", async () => {
    const draft = signal<string | null>("initial");
    const observed: (string | null)[] = [];

    @Component({ template: "" })
    class CapturedHost {
      readonly attached = (() => {
        // Documented pattern (CLAUDE.md): handler closure captured once,
        // but reading the signal inside makes behavior reactive. Even
        // under stress (many navigations), the latest signal value is
        // observed each time the handler fires.
        injectRouteExit(() => {
          observed.push(draft());
        });

        return true;
      })();
    }

    TestBed.configureTestingModule({
      imports: [CapturedHost],
      providers: [provideRealRouter(router)],
    });
    const fixture = TestBed.createComponent(CapturedHost);

    fixture.detectChanges();

    await router.navigate("route1");
    TestBed.tick();
    draft.set("changed-1");
    await router.navigate("route2");
    TestBed.tick();
    draft.set("changed-2");
    await router.navigate("route3");
    TestBed.tick();

    // Three navigations → three handler invocations → three observed
    // signal values. The latest signal value at each invocation must be
    // the one set most recently.
    expect(observed).toStrictEqual(["initial", "changed-1", "changed-2"]);

    fixture.destroy();
  }, 30_000);
});
