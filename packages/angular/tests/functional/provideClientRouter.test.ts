/* eslint-disable @typescript-eslint/no-extraneous-class -- Angular test host components use empty classes with @Component decorators */
import {
  ApplicationInitStatus,
  Component,
  EnvironmentInjector,
  Injector,
  REQUEST,
  TransferState,
  inject,
  makeStateKey,
  provideAppInitializer,
  runInInjectionContext,
} from "@angular/core";
import { TestBed } from "@angular/core/testing";
import { By } from "@angular/platform-browser";
import { browserPluginFactory } from "@real-router/browser-plugin";
import { createRouter } from "@real-router/core";
import { getDependenciesApi } from "@real-router/core/api";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { RouterErrorBoundary } from "../../src/components/RouterErrorBoundary";
import { NAVIGATOR, ROUTE, ROUTER } from "../../src/providers";
import { provideClientRouter } from "../../src/ssr/functions/provideClientRouter";

import type { PluginFactory, Router } from "@real-router/core";

const routes = [
  { name: "home", path: "/" },
  {
    name: "users",
    path: "/users",
    children: [{ name: "profile", path: "/:id" }],
  },
];

interface AppDeps {
  currentUser: string | null;
}

const STATE_KEY = makeStateKey<string>("@real-router/angular:ssrState");

/** Bootstraps the testing module's application and hands back its router. */
async function started(): Promise<Router> {
  await TestBed.inject(ApplicationInitStatus).donePromise;

  return TestBed.inject(ROUTER);
}

describe("provideClientRouter", () => {
  let baseRouter: Router<AppDeps>;

  beforeEach(() => {
    baseRouter = createRouter<AppDeps>(routes);
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    baseRouter.dispose();
    history.replaceState(null, "", "/");
  });

  describe("the router it provides", () => {
    it("is a started clone of baseRouter, and ROUTER, NAVIGATOR and ROUTE are bound to it", async () => {
      TestBed.configureTestingModule({
        providers: [provideClientRouter({ baseRouter })],
      });

      const router = await started();
      const navigator = TestBed.inject(NAVIGATOR);

      runInInjectionContext(TestBed.inject(Injector), () => {
        expect(TestBed.inject(ROUTE).routeState().route?.name).toBe("home");
      });

      expect({
        base: router === (baseRouter as unknown as Router),
        active: router.isActive(),
        baseActive: baseRouter.isActive(),
        navigator: navigator.getState()?.name,
      }).toStrictEqual({
        base: false,
        active: true,
        baseActive: false,
        navigator: "home",
      });
    });

    it("takes deps and plugins when it is called", async () => {
      const starts = vi.fn();
      const plugin: PluginFactory<AppDeps> = () => ({ onStart: starts });

      TestBed.configureTestingModule({
        providers: [
          provideClientRouter({
            baseRouter,
            deps: { currentUser: "alice" },
            plugins: [plugin],
          }),
        ],
      });

      const router = (await started()) as unknown as Router<AppDeps>;

      expect({
        currentUser: getDependenciesApi(router).get("currentUser"),
        starts: starts.mock.calls.length,
      }).toStrictEqual({ currentUser: "alice", starts: 1 });
    });

    it("starts at the browser's path and query", async () => {
      history.replaceState(null, "", "/users/42?sort=desc");
      TestBed.configureTestingModule({
        providers: [provideClientRouter({ baseRouter })],
      });

      const router = await started();
      const state = router.getState();

      expect({
        name: state?.name,
        params: state?.params,
        search: state?.search,
      }).toStrictEqual({
        name: "users.profile",
        params: { id: "42" },
        search: { sort: "desc" },
      });
    });

    it("under a URL plugin with a base, starts where the plugin reads the address, and the address stays as it is", async () => {
      history.replaceState(null, "", "/app/users/42?sort=desc#top");
      TestBed.configureTestingModule({
        providers: [
          provideClientRouter({
            baseRouter,
            plugins: [browserPluginFactory({ base: "/app" })],
          }),
        ],
      });

      const router = await started();
      const state = router.getState();

      expect({
        name: state?.name,
        params: state?.params,
        search: state?.search,
        address: location.pathname + location.search + location.hash,
      }).toStrictEqual({
        name: "users.profile",
        params: { id: "42" },
        search: { sort: "desc" },
        address: "/app/users/42?sort=desc#top",
      });
    });

    it("starts at '/' where there is no window", async () => {
      // The address a start from the location would take.
      history.replaceState(null, "", "/users");
      vi.stubGlobal("window", undefined);

      try {
        TestBed.configureTestingModule({
          providers: [provideClientRouter({ baseRouter })],
        });

        const router = await started();

        expect(router.getState()?.name).toBe("home");
      } finally {
        vi.unstubAllGlobals();
      }
    });

    it("is disposed with the application, and a second teardown does not throw", async () => {
      TestBed.configureTestingModule({
        providers: [provideClientRouter({ baseRouter })],
      });

      const router = await started();

      TestBed.resetTestingModule();

      expect(() => router.navigate("users")).toThrow(/disposed/i);
      expect(() => {
        TestBed.resetTestingModule();
      }).not.toThrow();
    });

    it("a disposed baseRouter throws at the call, before Angular runs anything", () => {
      baseRouter.dispose();

      expect(() => provideClientRouter({ baseRouter })).toThrow(/disposed/i);
    });
  });

  describe("hydration from TransferState", () => {
    it("hydrates from the server's state instead of starting at the address, and removes it", async () => {
      history.replaceState(null, "", "/users/1");

      const payload = JSON.stringify({
        name: "users.profile",
        params: { id: "999" },
        path: "/users/999",
        context: {},
      });

      TestBed.configureTestingModule({
        providers: [
          // Runs first: the initializers run in the order they are provided.
          provideAppInitializer(() => {
            inject(TransferState).set(STATE_KEY, payload);
          }),
          provideClientRouter({ baseRouter }),
        ],
      });

      const router = await started();

      expect({
        name: router.getState()?.name,
        params: router.getState()?.params,
        stored: TestBed.inject(TransferState).get(STATE_KEY, null),
      }).toStrictEqual({
        name: "users.profile",
        params: { id: "999" },
        stored: null,
      });
    });
  });

  describe("in a server render", () => {
    it("throws where a REQUEST is provided", () => {
      TestBed.configureTestingModule({
        providers: [
          { provide: REQUEST, useValue: new Request("http://localhost/") },
          provideClientRouter({ baseRouter }),
        ],
      });

      expect(() => TestBed.inject(ApplicationInitStatus)).toThrow(
        /provideClientRouter\(\) runs in the browser only/,
      );
    });
  });

  describe("scrollRestoration", () => {
    beforeEach(() => {
      sessionStorage.clear();
      history.scrollRestoration = "auto";
    });

    afterEach(() => {
      sessionStorage.clear();
      history.scrollRestoration = "auto";
    });

    it("takes over history.scrollRestoration, and gives it back on teardown", async () => {
      TestBed.configureTestingModule({
        providers: [
          provideClientRouter({
            baseRouter,
            scrollRestoration: { mode: "restore" },
          }),
        ],
      });

      await started();
      TestBed.inject(EnvironmentInjector);

      const during = history.scrollRestoration;

      TestBed.resetTestingModule();

      expect({ during, after: history.scrollRestoration }).toStrictEqual({
        during: "manual",
        after: "auto",
      });
    });
  });

  describe("scrollSpy", () => {
    const observed: ReturnType<typeof vi.fn>[] = [];

    beforeEach(() => {
      observed.length = 0;
      document.body.innerHTML = "<section id='spy-a'></section>";
      vi.stubGlobal(
        "IntersectionObserver",
        class {
          public observe = vi.fn();
          public unobserve = vi.fn();
          public disconnect = vi.fn();

          constructor(_callback: IntersectionObserverCallback) {
            observed.push(this.observe);
          }

          public takeRecords(): IntersectionObserverEntry[] {
            return [];
          }
        },
      );
    });

    afterEach(() => {
      document.body.innerHTML = "";
      vi.unstubAllGlobals();
    });

    it.each([
      ["[id]", 1],
      ["", 0],
    ])("selector %j installs %i observer(s)", async (selector, count) => {
      TestBed.configureTestingModule({
        providers: [
          provideClientRouter({ baseRouter, scrollSpy: { selector } }),
        ],
      });

      await started();
      TestBed.inject(EnvironmentInjector);

      expect(observed).toHaveLength(count);
    });
  });

  describe("viewTransitions", () => {
    afterEach(() => {
      delete (document as { startViewTransition?: unknown })
        .startViewTransition;
    });

    it.each([
      [true, 1],
      [false, 0],
    ])(
      "viewTransitions: %s runs %i transition(s) on a navigation",
      async (viewTransitions, runs) => {
        const start = vi.fn((update: () => void | Promise<void>) => {
          void update();

          return { skipTransition: vi.fn() };
        });

        (
          document as Document & { startViewTransition?: unknown }
        ).startViewTransition =
          start as unknown as Document["startViewTransition"];

        TestBed.configureTestingModule({
          providers: [provideClientRouter({ baseRouter, viewTransitions })],
        });

        const router = await started();

        TestBed.inject(EnvironmentInjector);
        await router.navigate("users");

        expect(start).toHaveBeenCalledTimes(runs);
      },
    );

    it("viewTransitions and scrollRestoration install side by side", async () => {
      const start = vi.fn((update: () => void | Promise<void>) => {
        void update();

        return { skipTransition: vi.fn() };
      });

      (
        document as Document & { startViewTransition?: unknown }
      ).startViewTransition =
        start as unknown as Document["startViewTransition"];

      TestBed.configureTestingModule({
        providers: [
          provideClientRouter({
            baseRouter,
            viewTransitions: true,
            scrollRestoration: { mode: "top" },
          }),
        ],
      });

      const router = await started();

      TestBed.inject(EnvironmentInjector);
      await router.navigate("users");

      expect({
        scrollRestoration: history.scrollRestoration,
        runs: start.mock.calls.length,
      }).toStrictEqual({ scrollRestoration: "manual", runs: 1 });
    });
  });

  describe("the error source (#1232)", () => {
    it("a RouterErrorBoundary mounted after a navigation error that followed the start shows it", async () => {
      @Component({
        template: `<router-error-boundary
          ><span>app</span></router-error-boundary
        >`,
        imports: [RouterErrorBoundary],
      })
      class BoundaryHost {}

      TestBed.configureTestingModule({
        providers: [provideClientRouter({ baseRouter })],
      });

      const router = await started();

      await router.navigate("nonexistent").catch(() => {});

      const fixture = TestBed.createComponent(BoundaryHost);

      fixture.detectChanges();

      const boundary = fixture.debugElement.query(
        By.directive(RouterErrorBoundary),
      ).componentInstance as RouterErrorBoundary;

      expect(boundary.errorContext()?.$implicit.code).toBe("ROUTE_NOT_FOUND");
    });
  });
});
