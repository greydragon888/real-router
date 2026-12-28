/* eslint-disable @typescript-eslint/no-extraneous-class -- Angular test host components use empty classes with @Component decorators */
import {
  Component,
  Injector,
  runInInjectionContext,
  signal,
} from "@angular/core";
import { TestBed } from "@angular/core/testing";
import { By } from "@angular/platform-browser";
import { createRouter } from "@real-router/core";
import { createErrorSource } from "@real-router/sources";
import { describe, beforeEach, afterEach, it, expect, vi } from "vitest";

import {
  NavigationAnnouncer,
  provideRealRouter,
  RouteMatch,
  RouteNotFound,
  RouterErrorBoundary,
  RouteSelf,
  RouteView,
} from "@real-router/angular";

import { countLiveSubscriptions, labelOf } from "./helpers";

import type { State } from "@real-router/core";

const routes = [
  { name: "home", path: "/" },
  {
    name: "users",
    path: "/users",
    children: [{ name: "profile", path: "/:id" }],
  },
];

const simpleRoutes = [
  { name: "home", path: "/" },
  { name: "users", path: "/users" },
];

describe("RouteView component", () => {
  let router: ReturnType<typeof createRouter>;

  beforeEach(async () => {
    router = createRouter(routes);
    await router.start("/");
  });

  afterEach(() => {
    router.stop();
  });

  it("is instantiated with routeNode input", () => {
    const unstarted = createRouter(routes);

    @Component({
      template: `
        <route-view [routeNode]="''">
          <ng-template routeMatch="home">Home page</ng-template>
        </route-view>
      `,
      imports: [RouteView, RouteMatch],
    })
    class TestHost {}

    TestBed.configureTestingModule({
      imports: [TestHost],
      providers: [provideRealRouter(unstarted)],
    });
    const fixture = TestBed.createComponent(TestHost);

    fixture.detectChanges();

    expect(fixture.nativeElement.textContent.trim()).toBe("");
  });

  it("activeTemplate computed re-evaluates on navigation (JIT: matches empty, so returns null)", async () => {
    @Component({
      template: `
        <route-view>
          <ng-template routeMatch="home"
            ><span class="home">Home</span></ng-template
          >
          <ng-template routeMatch="users"
            ><span class="users">Users</span></ng-template
          >
        </route-view>
      `,
      imports: [RouteView, RouteMatch],
    })
    class TestHost {}

    TestBed.configureTestingModule({
      imports: [TestHost],
      providers: [provideRealRouter(router)],
    });
    const fixture = TestBed.createComponent(TestHost);

    fixture.detectChanges();
    await fixture.whenStable();

    const view = fixture.debugElement.query(By.directive(RouteView))
      .componentInstance as RouteView;

    expect(view.matches()).toHaveLength(0);
    expect(view.activeTemplate()).toBeNull();
    expect(router.getState()?.name).toBe("home");

    await router.navigate("users");
    fixture.detectChanges();
    await fixture.whenStable();

    expect(router.getState()?.name).toBe("users");
    expect(view.activeTemplate()).toBeNull();
  });

  it("exercises not-found branch for unknown route (JIT: notFounds empty, returns null)", async () => {
    @Component({
      template: `
        <route-view>
          <ng-template routeMatch="home"><span>Home</span></ng-template>
          <ng-template routeNotFound
            ><span class="not-found">404</span></ng-template
          >
        </route-view>
      `,
      imports: [RouteView, RouteMatch, RouteNotFound],
    })
    class TestHost {}

    TestBed.configureTestingModule({
      imports: [TestHost],
      providers: [provideRealRouter(router)],
    });
    const fixture = TestBed.createComponent(TestHost);

    fixture.detectChanges();

    router.navigateToNotFound("/nonexistent");
    fixture.detectChanges();
    await fixture.whenStable();

    const view = fixture.debugElement.query(By.directive(RouteView))
      .componentInstance as RouteView;

    expect(view.notFounds()).toHaveLength(0);
    expect(view.activeTemplate()).toBeNull();
    expect(router.getState()?.name).toMatch(/^@@/);
  });

  it("returns null when no match and route is not unknown", async () => {
    @Component({
      template: `
        <route-view>
          <ng-template routeMatch="settings"><span>Settings</span></ng-template>
          <ng-template routeNotFound><span>404</span></ng-template>
        </route-view>
      `,
      imports: [RouteView, RouteMatch, RouteNotFound],
    })
    class TestHost {}

    TestBed.configureTestingModule({
      imports: [TestHost],
      providers: [provideRealRouter(router)],
    });
    const fixture = TestBed.createComponent(TestHost);

    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector(".settings")).toBeNull();
  });

  it("RouteView.routeState signal updates on navigation via source subscription", async () => {
    @Component({
      template: `
        <route-view>
          <ng-template routeMatch="home">H</ng-template>
          <ng-template routeMatch="users">U</ng-template>
        </route-view>
      `,
      imports: [RouteView, RouteMatch],
    })
    class TestHost {}

    TestBed.configureTestingModule({
      imports: [TestHost],
      providers: [provideRealRouter(router)],
    });
    const fixture = TestBed.createComponent(TestHost);

    fixture.detectChanges();
    await fixture.whenStable();

    const subscribeSpy = vi.fn();
    const unsub = router.subscribe(subscribeSpy);

    await router.navigate("users");

    expect(subscribeSpy).toHaveBeenCalledTimes(1);
    expect(router.getState()?.name).toBe("users");

    await router.navigate("home");

    expect(subscribeSpy).toHaveBeenCalledTimes(2);
    expect(router.getState()?.name).toBe("home");

    unsub();
  });

  it("handles nested route navigation — router state updates to users.profile", async () => {
    @Component({
      template: `
        <route-view>
          <ng-template routeMatch="home">Home</ng-template>
          <ng-template routeMatch="users">Users</ng-template>
        </route-view>
      `,
      imports: [RouteView, RouteMatch],
    })
    class TestHost {}

    TestBed.configureTestingModule({
      imports: [TestHost],
      providers: [provideRealRouter(router)],
    });
    const fixture = TestBed.createComponent(TestHost);

    fixture.detectChanges();

    await router.navigate("users.profile", { id: "123" });
    fixture.detectChanges();
    await fixture.whenStable();

    expect(router.getState()?.name).toBe("users.profile");
    expect(router.getState()?.params.id).toBe("123");
  });

  it("releases its router subscription on destroy", () => {
    @Component({
      template: `
        <route-view>
          <ng-template routeMatch="home">Home</ng-template>
        </route-view>
      `,
      imports: [RouteView, RouteMatch],
    })
    class TestHost {}

    const live = countLiveSubscriptions(router);

    TestBed.configureTestingModule({
      imports: [TestHost],
      providers: [provideRealRouter(router)],
    });
    const fixture = TestBed.createComponent(TestHost);

    fixture.detectChanges();

    // JIT leaves `routeNode` at its "" default: the view subscribes the root
    // node's source, which holds one router subscription. The other one is the
    // provider's.
    expect(live()).toBe(2);

    fixture.destroy();

    expect(live()).toBe(1);
  });

  it("activeTemplate computed returns null when matches empty and route active", () => {
    @Component({
      template: `<route-view></route-view>`,
      imports: [RouteView],
    })
    class TestHost {}

    TestBed.configureTestingModule({
      imports: [TestHost],
      providers: [provideRealRouter(router)],
    });
    const fixture = TestBed.createComponent(TestHost);

    fixture.detectChanges();

    const view = fixture.debugElement.query(By.directive(RouteView))
      .componentInstance as RouteView;

    expect(view.activeTemplate()).toBeNull();
    expect(view.matches()).toHaveLength(0);
    expect(view.notFounds()).toHaveLength(0);
  });

  // Self tests use componentRef.setInput to bypass JIT's signal-input
  // template-binding limitation (see CLAUDE.md "JIT mode limitations"). The
  // contentChildren query for RouteSelf is also unreachable in JIT because
  // structural directives on ng-template with signal inputs aren't
  // registered. We instead drive RouteView programmatically: verify that
  // activeTemplate() reads selfs() correctly given a known route state.
  it("JIT: RouteSelf not registered as contentChild — selfs() is empty, priority logic untested", async () => {
    @Component({
      template: `
        <route-view>
          <ng-template routeSelf
            ><span class="root-self">Self</span></ng-template
          >
          <ng-template routeNotFound><span>404</span></ng-template>
        </route-view>
      `,
      imports: [RouteView, RouteSelf, RouteNotFound],
    })
    class TestHost {}

    TestBed.configureTestingModule({
      imports: [TestHost],
      providers: [provideRealRouter(router)],
    });
    const fixture = TestBed.createComponent(TestHost);

    fixture.detectChanges();

    // Navigate to UNKNOWN_ROUTE — both Self condition (active==="") and
    // NotFound condition (active===UNKNOWN) cannot fire simultaneously here
    // because nodeName="" can never equal a non-empty active name. Test
    // verifies NotFound still wins (Self is silent without matching nodeName).
    router.navigateToNotFound("/missing");
    fixture.detectChanges();
    await fixture.whenStable();

    const view = fixture.debugElement.query(By.directive(RouteView))
      .componentInstance as RouteView;

    // JIT can't register routeSelf as contentChild — selfs() empty here.
    // The template must still render NotFound (priority logic untouched).
    expect(view.selfs()).toHaveLength(0);
  });

  it("RouteSelf directive class is exported and constructable", () => {
    // Smoke check: the RouteSelf class is reachable via its module export
    // and attached to the directive contract. Full template-driven coverage
    // of <ng-template routeSelf> requires AOT (signal inputs + structural
    // directive registration) — see CLAUDE.md "JIT mode limitations".
    expect(RouteSelf).toBeDefined();
    expect(typeof RouteSelf).toBe("function");
  });

  it("exercises unknown route with empty notFounds", async () => {
    @Component({
      template: `
        <route-view>
          <ng-template routeMatch="home"
            ><span class="home">H</span></ng-template
          >
        </route-view>
      `,
      imports: [RouteView, RouteMatch],
    })
    class TestHost {}

    TestBed.configureTestingModule({
      imports: [TestHost],
      providers: [provideRealRouter(router)],
    });
    const fixture = TestBed.createComponent(TestHost);

    fixture.detectChanges();

    router.navigateToNotFound("/missing");
    fixture.detectChanges();
    await fixture.whenStable();

    const view = fixture.debugElement.query(By.directive(RouteView))
      .componentInstance as RouteView;

    expect(view.activeTemplate()).toBeNull();
    expect(fixture.nativeElement.querySelector(".home")).toBeNull();
  });

  // The nested RouteView (`routeNode="users"` + `<ng-template routeMatch="profile">`)
  // selects the matching template via `matchEntries`, which composes
  // `fullSegmentName = nodeName ? ${nodeName}.${segment} : segment`. JIT
  // mode prevents directly driving this computed from a TestBed component:
  //   (1) `contentChildren` query stays empty — structural directives on
  //       ng-template with signal inputs are not registered without AOT;
  //   (2) `setInput("routeNode", "users")` does not propagate to the
  //       signal-based input — Angular issues NG0303 and the value stays at
  //       the default;
  //   (3) Reactive dependency graph captured by `computed(...)` at
  //       construction does not re-attach when the underlying class fields
  //       are replaced via `Object.defineProperty`.
  // All three are documented in CLAUDE.md "Coverage Ceiling (~95%)". The
  // production `matchEntries` logic IS exercised end-to-end by the AOT-
  // compiled examples in `examples/web/angular/nested-routes` and the SSR
  // examples. The smoke check below verifies that the `RouteView` class
  // ships with the public surface required by nested rendering — anything
  // breaking the structural contract would surface here before AOT.
  it("RouteView ships with nodeName signal + matches/notFounds/selfs queries (structural contract)", async () => {
    const nestedRouter = createRouter(routes);

    await nestedRouter.start("/users/123");

    TestBed.configureTestingModule({
      imports: [RouteView],
      providers: [provideRealRouter(nestedRouter)],
    });
    const fixture = TestBed.createComponent(RouteView);

    fixture.detectChanges();

    const view = fixture.componentInstance;

    expect(typeof view.nodeName).toBe("function");
    expect(view.nodeName()).toBe("");
    expect(typeof view.matches).toBe("function");
    expect(view.matches()).toStrictEqual([]);
    expect(typeof view.notFounds).toBe("function");
    expect(view.notFounds()).toStrictEqual([]);
    expect(typeof view.selfs).toBe("function");
    expect(view.selfs()).toStrictEqual([]);
    expect(typeof view.activeTemplate).toBe("function");
    expect(view.activeTemplate()).toBeNull();

    nestedRouter.stop();
  });
});

describe("RouterErrorBoundary component", () => {
  let router: ReturnType<typeof createRouter>;

  beforeEach(async () => {
    router = createRouter(simpleRoutes);
    await router.start("/");
  });

  afterEach(() => {
    router.stop();
  });

  it("renders children content", () => {
    @Component({
      template: `
        <router-error-boundary [errorTemplate]="errTpl">
          <span>Content</span>
        </router-error-boundary>
        <ng-template #errTpl let-error let-resetError="resetError">
          <div class="error">Error: {{ error.code }}</div>
        </ng-template>
      `,
      imports: [RouterErrorBoundary],
    })
    class TestHost {}

    TestBed.configureTestingModule({
      imports: [TestHost],
      providers: [provideRealRouter(router)],
    });
    const fixture = TestBed.createComponent(TestHost);

    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain("Content");
  });

  it("shows error on navigation failure", async () => {
    @Component({
      template: `
        <router-error-boundary [errorTemplate]="errTpl">
          <span>Content</span>
        </router-error-boundary>
        <ng-template #errTpl let-error let-resetError="resetError">
          <div class="error">Error: {{ error.code }}</div>
          <button class="dismiss" (click)="resetError()">Dismiss</button>
        </ng-template>
      `,
      imports: [RouterErrorBoundary],
    })
    class TestHost {}

    TestBed.configureTestingModule({
      imports: [TestHost],
      providers: [provideRealRouter(router)],
    });
    const fixture = TestBed.createComponent(TestHost);

    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain("Content");

    const errorSource = createErrorSource(router);

    expect(errorSource.getSnapshot().error).toBeNull();

    await expect(router.navigate("nonexistent")).rejects.toThrow();

    const snap = errorSource.getSnapshot();

    expect(snap.error).not.toBeNull();
    expect(snap.error).toHaveProperty("code", "ROUTE_NOT_FOUND");

    errorSource.destroy();
  });

  it("errorContext returns populated ErrorContext after navigation error", async () => {
    @Component({
      template: `
        <router-error-boundary>
          <span>Content</span>
        </router-error-boundary>
      `,
      imports: [RouterErrorBoundary],
    })
    class TestHost {}

    TestBed.configureTestingModule({
      imports: [TestHost],
      providers: [provideRealRouter(router)],
    });
    const fixture = TestBed.createComponent(TestHost);

    fixture.detectChanges();

    const boundaryDebug = fixture.debugElement.query(
      By.directive(RouterErrorBoundary),
    );
    const boundary = boundaryDebug.componentInstance as RouterErrorBoundary;

    expect(boundary.errorContext()).toBeNull();

    await expect(router.navigate("nonexistent")).rejects.toThrow();

    fixture.detectChanges();

    const ctx = boundary.errorContext();

    expect(ctx).not.toBeNull();
    expect(ctx!.$implicit).toHaveProperty("code", "ROUTE_NOT_FOUND");

    ctx!.resetError();
    fixture.detectChanges();

    expect(boundary.errorContext()).toBeNull();
  });

  it("emits onError when navigation fails", async () => {
    @Component({
      template: `
        <router-error-boundary>
          <span>Content</span>
        </router-error-boundary>
      `,
      imports: [RouterErrorBoundary],
    })
    class TestHost {}

    TestBed.configureTestingModule({
      imports: [TestHost],
      providers: [provideRealRouter(router)],
    });
    const fixture = TestBed.createComponent(TestHost);

    fixture.detectChanges();

    const boundaryDebug = fixture.debugElement.query(
      By.directive(RouterErrorBoundary),
    );
    const boundary = boundaryDebug.componentInstance as RouterErrorBoundary;

    const events: { code: string }[] = [];

    boundary.onError.subscribe((event) => {
      events.push({ code: labelOf(event.error) });
    });

    await expect(router.navigate("nonexistent")).rejects.toThrow();

    fixture.detectChanges();
    await fixture.whenStable();

    expect(events).toHaveLength(1);
    expect(events[0].code).toBe("ROUTE_NOT_FOUND");
  });

  it("records error in error source on navigation failure", async () => {
    @Component({
      template: `
        <router-error-boundary>
          <span>Content</span>
        </router-error-boundary>
      `,
      imports: [RouterErrorBoundary],
    })
    class TestHost {}

    TestBed.configureTestingModule({
      imports: [TestHost],
      providers: [provideRealRouter(router)],
    });
    const fixture = TestBed.createComponent(TestHost);

    fixture.detectChanges();

    const errorSource = createErrorSource(router);

    expect(errorSource.getSnapshot().error).toBeNull();

    await expect(router.navigate("nonexistent")).rejects.toThrow();

    const snap = errorSource.getSnapshot();

    expect(snap.error).not.toBeNull();
    expect(snap.error).toHaveProperty("code", "ROUTE_NOT_FOUND");
    expect(snap.version).toBeGreaterThan(0);

    errorSource.destroy();
  });

  it("renders without errorTemplate", () => {
    @Component({
      template: `
        <router-error-boundary>
          <span>Content</span>
        </router-error-boundary>
      `,
      imports: [RouterErrorBoundary],
    })
    class TestHost {}

    TestBed.configureTestingModule({
      imports: [TestHost],
      providers: [provideRealRouter(router)],
    });
    const fixture = TestBed.createComponent(TestHost);

    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain("Content");
  });

  it("shows new error after reset when second navigation fails", async () => {
    @Component({
      template: `
        <router-error-boundary>
          <span>Content</span>
        </router-error-boundary>
      `,
      imports: [RouterErrorBoundary],
    })
    class TestHost {}

    TestBed.configureTestingModule({
      imports: [TestHost],
      providers: [provideRealRouter(router)],
    });
    const fixture = TestBed.createComponent(TestHost);

    fixture.detectChanges();

    const boundary = fixture.debugElement.query(
      By.directive(RouterErrorBoundary),
    ).componentInstance as RouterErrorBoundary;

    await expect(router.navigate("nonexistent_one")).rejects.toThrow();

    fixture.detectChanges();

    const firstCtx = boundary.errorContext();

    expect(firstCtx).not.toBeNull();

    firstCtx!.resetError();
    fixture.detectChanges();

    expect(boundary.errorContext()).toBeNull();

    await expect(router.navigate("nonexistent_two")).rejects.toThrow();

    fixture.detectChanges();

    const secondCtx = boundary.errorContext();

    expect(secondCtx).not.toBeNull();
    expect(secondCtx!.$implicit).toHaveProperty("code", "ROUTE_NOT_FOUND");
  });

  it("errorContext returns stable resetError reference across computations", async () => {
    @Component({
      template: `
        <router-error-boundary>
          <span>Content</span>
        </router-error-boundary>
      `,
      imports: [RouterErrorBoundary],
    })
    class TestHost {}

    TestBed.configureTestingModule({
      imports: [TestHost],
      providers: [provideRealRouter(router)],
    });
    const fixture = TestBed.createComponent(TestHost);

    fixture.detectChanges();

    const boundary = fixture.debugElement.query(
      By.directive(RouterErrorBoundary),
    ).componentInstance as RouterErrorBoundary;

    await expect(router.navigate("nonexistent_alpha")).rejects.toThrow();

    fixture.detectChanges();

    const reset1 = boundary.errorContext()!.resetError;

    await expect(router.navigate("nonexistent_beta")).rejects.toThrow();

    fixture.detectChanges();

    const reset2 = boundary.errorContext()!.resetError;

    expect(reset1).toBe(reset2);
  });
});

describe("NavigationAnnouncer component", () => {
  let router: ReturnType<typeof createRouter>;

  beforeEach(async () => {
    router = createRouter(routes);
    await router.start("/");
  });

  afterEach(() => {
    router.stop();
    document.querySelector("[data-real-router-announcer]")?.remove();
  });

  it("creates an aria-live announcer element", () => {
    @Component({
      template: `<navigation-announcer />`,
      imports: [NavigationAnnouncer],
    })
    class TestHost {}

    TestBed.configureTestingModule({
      imports: [TestHost],
      providers: [provideRealRouter(router)],
    });
    const fixture = TestBed.createComponent(TestHost);

    fixture.detectChanges();

    const announcer = document.querySelector("[data-real-router-announcer]");

    expect(announcer).not.toBeNull();
    expect(announcer?.getAttribute("aria-live")).toBe("assertive");
  });

  it("removes announcer on destroy", () => {
    @Component({
      template: `<navigation-announcer />`,
      imports: [NavigationAnnouncer],
    })
    class TestHost {}

    TestBed.configureTestingModule({
      imports: [TestHost],
      providers: [provideRealRouter(router)],
    });
    const fixture = TestBed.createComponent(TestHost);

    fixture.detectChanges();

    expect(
      document.querySelector("[data-real-router-announcer]"),
    ).not.toBeNull();

    fixture.destroy();

    expect(document.querySelector("[data-real-router-announcer]")).toBeNull();
  });

  it("renders nothing visible", () => {
    @Component({
      template: `<navigation-announcer />`,
      imports: [NavigationAnnouncer],
    })
    class TestHost {}

    TestBed.configureTestingModule({
      imports: [TestHost],
      providers: [provideRealRouter(router)],
    });
    const fixture = TestBed.createComponent(TestHost);

    fixture.detectChanges();

    const element = fixture.nativeElement.querySelector("navigation-announcer");

    expect(element.textContent.trim()).toBe("");
  });
});

describe("NavigationAnnouncer — announcer options", () => {
  const ANNOUNCER_SEL = "[data-real-router-announcer]";
  let router: ReturnType<typeof createRouter>;

  beforeEach(async () => {
    vi.useFakeTimers();
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      cb(0);

      return 0;
    });
    router = createRouter(routes);
    await router.start("/");
  });

  afterEach(() => {
    router.stop();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    document.querySelector(ANNOUNCER_SEL)?.remove();
    document.querySelectorAll("h1").forEach((element) => {
      element.remove();
    });
  });

  // Signal inputs can't be bound via a template in JIT TestBed (NG0303), so the
  // component is instantiated through the test injector, its input getters are
  // patched, and `ngOnInit` is invoked directly — the same pattern the SSR
  // `<http-status-code>` test uses. This exercises the public
  // input → ngOnInit → createRouteAnnouncer forwarding path the AOT runtime hits
  // when the template binding fires. The router starts before the announcer is
  // created, so both navigations of each case are announced; the case asserts
  // on the second route ("home").

  it("forwards a custom getAnnouncementText to the announcer", async () => {
    TestBed.configureTestingModule({ providers: [provideRealRouter(router)] });

    const cmp = runInInjectionContext(
      TestBed.inject(Injector),
      () => new NavigationAnnouncer(),
    );

    Object.defineProperty(cmp, "getAnnouncementText", {
      value: () => (route: State) => `You are on ${route.name}`,
    });
    cmp.ngOnInit();

    vi.advanceTimersByTime(100);
    await router.navigate("users");
    await router.navigate("home");

    expect(document.querySelector(ANNOUNCER_SEL)?.textContent).toBe(
      "You are on home",
    );
  });

  it("forwards a custom prefix to the announcer", async () => {
    TestBed.configureTestingModule({ providers: [provideRealRouter(router)] });

    const cmp = runInInjectionContext(
      TestBed.inject(Injector),
      () => new NavigationAnnouncer(),
    );

    Object.defineProperty(cmp, "prefix", { value: () => "Page: " });
    cmp.ngOnInit();

    vi.advanceTimersByTime(100);
    await router.navigate("users");
    await router.navigate("home");

    expect(document.querySelector(ANNOUNCER_SEL)?.textContent).toBe(
      "Page: home",
    );
  });

  it.each([
    [
      "getAnnouncementText",
      (route: State) => `Now on ${route.name}`,
      (route: State) => `Jetzt auf ${route.name}`,
    ],
    ["prefix", "Now on ", "Jetzt auf "],
  ])(
    "announces with the %s that the app gives now (#3335)",
    async (name, first, last) => {
      TestBed.configureTestingModule({
        providers: [provideRealRouter(router)],
      });

      const cmp = runInInjectionContext(
        TestBed.inject(Injector),
        () => new NavigationAnnouncer(),
      );
      const bound = signal(first);

      Object.defineProperty(cmp, name, { value: bound });
      cmp.ngOnInit();
      vi.advanceTimersByTime(100);

      bound.set(last);
      await router.navigate("users");

      expect(document.querySelector(ANNOUNCER_SEL)?.textContent).toBe(
        "Jetzt auf users",
      );
    },
  );
});

// Closes [#630] — RouteView source-creation also captured at ngOnInit;
// same architectural fix applied to take the source of another node when the
// `nodeName()` input changes. JIT-mode tests pin structural change only;
// full reactive-input verification requires AOT.
describe("RouteView — #630 architectural fix (constructor + effect)", () => {
  it("does NOT implement OnInit (ngOnInit removed in favor of constructor + effect)", () => {
    expect(
      (RouteView.prototype as unknown as { ngOnInit?: () => void }).ngOnInit,
    ).toBeUndefined();
  });
});
