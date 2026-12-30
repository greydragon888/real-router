// Angular injectRouteExit tests
//
// Test scope vs React reference (`packages/react/tests/functional/useRouteExit.test.tsx`):
//
//   - **Excluded**: "uses the latest handler reference without resubscribing".
//     Angular `inject*` functions run **once** during component
//     construction; the handler is captured in closure at the call site
//     and there is no re-render-driven swap. The common Angular pattern
//     is to pass a class method whose identity is stable.
//   - StrictMode test is React-only — Angular has no equivalent.
//
// All other tests mirror the React suite 1:1, but driven via TestBed
// `runInInjectionContext` instead of `render(<RouterProvider>...)`.

import {
  ChangeDetectorRef,
  Component,
  Directive,
  effect,
  ElementRef,
  inject,
  Injector,
  NgZone,
  runInInjectionContext,
  signal,
} from "@angular/core";
import { TestBed } from "@angular/core/testing";
import { createRouter } from "@real-router/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  injectRouteExit,
  provideRealRouter,
  ROUTER,
} from "@real-router/angular";

import type {
  RouteExitHandler,
  UseRouteExitOptions,
} from "@real-router/angular";
import type { Router } from "@real-router/core";

const routes = [
  { name: "test", path: "/" },
  { name: "home", path: "/home" },
  { name: "about", path: "/about" },
  {
    name: "users",
    path: "/users",
    children: [
      { name: "list", path: "/list" },
      { name: "view", path: "/:id" },
    ],
  },
];

describe("injectRouteExit", () => {
  let router: Router;

  beforeEach(async () => {
    router = createRouter(routes, {
      defaultRoute: "test",
      trailingSlash: "never",
      queryParamsMode: "loose",
    });
    await router.start("/");

    TestBed.configureTestingModule({
      providers: [provideRealRouter(router)],
    });
  });

  afterEach(() => {
    router.stop();
  });

  function setup(handler: RouteExitHandler, options?: UseRouteExitOptions) {
    const injector = TestBed.inject(Injector);

    runInInjectionContext(injector, () => {
      injectRouteExit(handler, options);
    });
  }

  it("invokes the handler on cross-route navigation", async () => {
    const handler = vi.fn();

    setup(handler);

    await router.navigate("about");

    expect(handler).toHaveBeenCalledTimes(1);

    const ctx = handler.mock.calls[0][0];

    expect(ctx.route.name).toBe("test");
    expect(ctx.nextRoute.name).toBe("about");
    expect(ctx.signal).toBeInstanceOf(AbortSignal);
  });

  it("skips the handler on same-route navigation by default", async () => {
    const handler = vi.fn();

    setup(handler);

    await router.navigate("users.view", { id: "1" });
    handler.mockClear();

    await router.navigate("users.view", { id: "1" }, { q: "x" });

    expect(handler).not.toHaveBeenCalled();
  });

  it("invokes the handler on same-route navigation when skipSameRoute=false", async () => {
    const handler = vi.fn();

    setup(handler, { skipSameRoute: false });

    await router.navigate("users.view", { id: "1" });
    handler.mockClear();

    await router.navigate("users.view", { id: "1" }, { q: "x" });

    expect(handler).toHaveBeenCalledTimes(1);
  });

  it("blocks navigation until the returned Promise resolves", async () => {
    let resolveExit!: () => void;
    const exitPromise = new Promise<void>((resolve) => {
      resolveExit = resolve;
    });
    const handler = vi.fn(() => exitPromise);

    setup(handler);

    let navigated = false;
    const navigation = router.navigate("about").then(() => {
      navigated = true;
    });

    await Promise.resolve();
    await Promise.resolve();

    expect(handler).toHaveBeenCalledTimes(1);
    expect(navigated).toBe(false);

    resolveExit();
    await navigation;

    expect(navigated).toBe(true);
  });

  // Gotcha #1 from CLAUDE.md ("injectRouteExit / injectRouteEnter Handler Is
  // Captured At Injection Time") — pins the documented contract that the
  // handler reference is captured at injection time and NOT swapped between
  // change-detection cycles. Closes review-2026-05-10 §4 #1 ⚠️ Partial gap.
  //
  // The host component holds two distinct handler refs; we navigate after
  // swapping the public ref → only the original (captured) handler fires.
  it("captures handler at injection time — swapping a ref after init has no effect", async () => {
    const originalHandler = vi.fn();
    const swappedHandler = vi.fn();

    @Component({ template: "" })
    class HostComponent {
      handler: () => void = originalHandler;

      readonly attached = (() => {
        // Closure over `this.handler` would still snapshot the property at
        // call-time — but the documented contract is that the function ref
        // passed to `injectRouteExit(...)` is itself captured, NOT a getter
        // that re-reads. The common pattern is to pass a class method (or
        // arrow-property). Passing `this.handler` directly here mirrors that.
        injectRouteExit(this.handler);

        return true;
      })();
    }

    TestBed.configureTestingModule({
      providers: [provideRealRouter(router)],
      imports: [HostComponent],
    });
    const fixture = TestBed.createComponent(HostComponent);

    fixture.detectChanges();

    // Swap the public handler reference AFTER injection.
    fixture.componentInstance.handler = swappedHandler;

    await router.navigate("about");

    expect(originalHandler).toHaveBeenCalledTimes(1);
    expect(swappedHandler).not.toHaveBeenCalled();
  });

  // Sister test for the documented escape hatch: reading signals INSIDE the
  // handler body makes the handler reactive without swapping its identity.
  it("captured handler reads latest signal values inside its body across navigations", async () => {
    const observed: (string | null)[] = [];

    @Component({ template: "" })
    class HostComponent {
      readonly attached = (() => {
        injectRouteExit(() => {
          observed.push(this.state);
        });

        return true;
      })();

      private state: string | null = "initial";

      setState(value: string | null): void {
        this.state = value;
      }
    }

    TestBed.configureTestingModule({
      providers: [provideRealRouter(router)],
      imports: [HostComponent],
    });
    const fixture = TestBed.createComponent(HostComponent);

    fixture.detectChanges();

    await router.navigate("about");
    fixture.componentInstance.setState("changed");
    await router.navigate("home");
    fixture.componentInstance.setState("changed-again");
    await router.navigate("users.list");

    // Three navigations → three observed values, each picking up the latest
    // `this.state` at the moment the handler runs.
    expect(observed).toStrictEqual(["initial", "changed", "changed-again"]);
  });

  it("what the handler reads is no dependency of an effect that navigates", async () => {
    const exits = signal(0);

    setup(async () => {
      // The bound ends the loop of an effect that depends on the signal.
      if (exits() < 5) {
        exits.set(exits() + 1);
      }

      await new Promise((resolve) => setTimeout(resolve));
    });

    @Component({ template: "" })
    class SendsTheVisitorOn {
      readonly attached = effect(() => {
        void router.navigate("about");
      });
    }

    TestBed.createComponent(SendsTheVisitorOn).autoDetectChanges();
    await vi.waitFor(() => {
      expect(router.getState()?.name).toBe("about");
    });

    expect(exits()).toBe(1);
  });

  it("may be called in an effect of the component", async () => {
    const handler = vi.fn();

    @Component({ template: "" })
    class HostComponent {
      readonly injector = inject(Injector);

      readonly attached = effect(() => {
        runInInjectionContext(this.injector, () => {
          injectRouteExit(handler);
        });
      });
    }

    TestBed.configureTestingModule({ imports: [HostComponent] });

    const fixture = TestBed.createComponent(HostComponent);

    await fixture.whenStable();
    await router.navigate("about");

    expect(handler).toHaveBeenCalledTimes(1);
  });

  it("waits for the render in a directive as well", async () => {
    const handler = vi.fn();

    @Directive({ selector: "[fades]" })
    class Fades {
      readonly attached = (() => {
        injectRouteExit(handler);

        return true;
      })();
    }

    @Component({ imports: [Fades], template: "<p fades>{{ name }}</p>" })
    class HostComponent {
      readonly name = "a page";
    }

    const fixture = TestBed.createComponent(HostComponent);

    await router.navigate("about");

    expect(handler).not.toHaveBeenCalled();

    fixture.detectChanges();
    await router.navigate("home");

    expect(handler).toHaveBeenCalledTimes(1);
  });

  // An application may test the class of a component or a directive alone, with
  // a stand-in for what the class asks Angular for. Nothing renders it there.
  const elementRef = { provide: ElementRef, useValue: {} };
  const changeDetectorRef = { provide: ChangeDetectorRef, useValue: {} };

  it.each([
    ["an ElementRef", elementRef],
    ["a ChangeDetectorRef", changeDetectorRef],
  ])(
    "invokes the handler in a class that a test gives %s",
    async (_what, standIn) => {
      const handler = vi.fn();

      TestBed.configureTestingModule({ providers: [standIn] });
      setup(handler);
      await router.navigate("home");

      expect(handler).toHaveBeenCalledTimes(1);
    },
  );

  it("invokes the handler in a class that a test gives both without TestBed", async () => {
    const handler = vi.fn();
    const alone = Injector.create({
      providers: [
        { provide: ROUTER, useValue: router },
        elementRef,
        changeDetectorRef,
      ],
    });

    runInInjectionContext(alone, () => {
      injectRouteExit(handler);
    });
    await router.navigate("home");

    expect(handler).toHaveBeenCalledTimes(1);
  });

  describe("in a class that a test gives both, with no element", () => {
    beforeEach(() => {
      vi.useFakeTimers();
      TestBed.configureTestingModule({
        providers: [elementRef, changeDetectorRef],
      });
    });

    afterEach(() => {
      vi.useRealTimers();
      vi.restoreAllMocks();
    });

    it("leaves no error behind when the test ends at once", () => {
      setup(vi.fn());
      TestBed.resetTestingModule();

      expect(() => {
        vi.runAllTimers();
      }).not.toThrow();
    });

    it("leaves no timer behind once Angular has rendered", () => {
      setup(vi.fn());
      TestBed.tick();

      expect(vi.getTimerCount()).toBe(0);
    });

    // Under ZoneJS a timer of Angular's zone renders the application once more.
    it("starts no timer in Angular's zone", () => {
      const outside = vi
        .spyOn(TestBed.inject(NgZone), "runOutsideAngular")
        .mockReturnValue(undefined);
      const timers = vi.getTimerCount();

      setup(vi.fn());

      expect(outside).toHaveBeenCalled();
      expect(vi.getTimerCount()).toBe(timers);
    });
  });

  it("unsubscribes when the injection context is destroyed", async () => {
    const handler = vi.fn();

    @Component({ template: "" })
    class HostComponent {
      readonly attached = (() => {
        injectRouteExit(handler);

        return true;
      })();
    }

    TestBed.configureTestingModule({
      providers: [provideRealRouter(router)],
      imports: [HostComponent],
    });
    const fixture = TestBed.createComponent(HostComponent);

    fixture.detectChanges();
    fixture.destroy();

    await router.navigate("about");

    expect(handler).not.toHaveBeenCalled();
  });

  it("provides AbortSignal context to the handler", async () => {
    let receivedSignal: AbortSignal | undefined;
    const handler = vi.fn(({ signal }) => {
      receivedSignal = signal;
    });

    setup(handler);

    await router.navigate("about");

    expect(receivedSignal).toBeDefined();
    expect(receivedSignal).toBeInstanceOf(AbortSignal);
    expect(receivedSignal!.aborted).toBe(false);
  });

  it("skips the handler when signal is already aborted (reentrant abort)", () => {
    // Stub the router with a controllable subscribeLeave so we can inject
    // a pre-aborted signal — exercises the early-return branch that's
    // hard to reproduce via real navigation timing.
    const handler = vi.fn();
    const leaveListeners: ((payload: {
      route: { name: string };
      nextRoute: { name: string };
      signal: AbortSignal;
    }) => void)[] = [];

    const fakeRouter = Object.create(router) as Router;

    Object.assign(fakeRouter, {
      subscribeLeave(
        listener: (payload: {
          route: { name: string };
          nextRoute: { name: string };
          signal: AbortSignal;
        }) => void,
      ) {
        leaveListeners.push(listener);

        return () => {
          const index = leaveListeners.indexOf(listener);

          if (index !== -1) {
            leaveListeners.splice(index, 1);
          }
        };
      },
    });

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [provideRealRouter(fakeRouter)],
    });
    const fakeInjector = TestBed.inject(Injector);

    runInInjectionContext(fakeInjector, () => {
      injectRouteExit(handler);
    });

    const controller = new AbortController();

    controller.abort();

    for (const listener of leaveListeners) {
      listener({
        route: { name: "test" },
        nextRoute: { name: "about" },
        signal: controller.signal,
      });
    }

    expect(handler).not.toHaveBeenCalled();
  });
});
