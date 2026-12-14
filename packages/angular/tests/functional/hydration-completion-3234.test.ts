/* eslint-disable @typescript-eslint/no-extraneous-class -- Angular test host components use empty classes with @Component decorators */
import {
  ApplicationInitStatus,
  ApplicationRef,
  Component,
  REQUEST,
  TransferState,
  inject,
  makeStateKey,
  provideAppInitializer,
} from "@angular/core";
import { TestBed } from "@angular/core/testing";
import { browserPluginFactory } from "@real-router/browser-plugin";
import { createRouter } from "@real-router/core";
import { hydrateRouter, serializeRouterState } from "@real-router/ssr-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { NavigationAnnouncer } from "../../src/components/NavigationAnnouncer";
import { injectRoute } from "../../src/functions/injectRoute";
import { ROUTER, provideRealRouter } from "../../src/providers";
import { provideRealRouterFactory } from "../../src/providersFactory";

import type { Options, Router } from "@real-router/core";

/**
 * #3234 — after the application's first render the router takes the step
 * that ends hydration. The announcer and the view transitions treat the
 * commit it makes on the page the server rendered as the page load, and one
 * that changes the page as a navigation.
 */

const routes = [
  { name: "home", path: "/" },
  { name: "products", path: "/products?page" },
  { name: "product", path: "/products/:id" },
];

/** The payload a server that rendered `path` ships. */
async function payloadFor(path: string): Promise<string> {
  const server = createRouter(routes);
  const state = await server.start(path);

  server.dispose();

  return serializeRouterState(state);
}

/** What the router reports at the error level. */
const errors: string[] = [];

const options: Partial<Options> = {
  logger: {
    level: "none",
    callbackIgnoresLevel: true,
    callback: (level: string, context: string, message: string) => {
      if (level === "error") {
        errors.push(`${context}: ${message}`);
      }
    },
  },
};

let router: Router | undefined;

/** A router opened at `opened`, hydrated from the page `served`. */
async function hydratedAt(opened: string, served: string): Promise<Router> {
  history.replaceState(null, "", opened);
  router = createRouter(routes, options);
  router.usePlugin(browserPluginFactory());
  await hydrateRouter(router, await payloadFor(served));

  return router;
}

const announced = (): string | null | undefined =>
  document.querySelector("[data-real-router-announcer]")?.textContent;

function stubStartViewTransition(): ReturnType<typeof vi.fn> {
  const start = vi.fn((update: () => void | Promise<void>) => {
    void update();

    return { skipTransition: vi.fn() };
  });

  (
    document as Document & { startViewTransition?: unknown }
  ).startViewTransition = start as unknown as Document["startViewTransition"];

  return start;
}

@Component({
  template: `<navigation-announcer />`,
  imports: [NavigationAnnouncer],
})
class AnnouncingHost {}

@Component({ template: `<p>page</p>` })
class Host {}

/** The route names the page rendered, in order. */
const rendered: string[] = [];

@Component({ template: `<p>{{ route.routeState().route.name }}</p>` })
class Page {
  readonly route = injectRoute();

  constructor() {
    rendered.push(this.route.routeState().route.name);
  }
}

/** Renders `host` once, which runs the render callbacks, then settles. */
async function renderOnce(host: new () => unknown): Promise<HTMLElement> {
  const fixture = TestBed.createComponent(host);

  fixture.detectChanges();
  TestBed.inject(ApplicationRef).tick();
  await vi.advanceTimersByTimeAsync(200);

  return fixture.nativeElement as HTMLElement;
}

describe("hydration completes after the first render (#3234)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      setTimeout(() => {
        cb(0);
      }, 0);

      return 0;
    });
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    router?.dispose();
    router = undefined;
    errors.length = 0;
    rendered.length = 0;
    delete (document as unknown as { startViewTransition?: unknown })
      .startViewTransition;
    vi.useRealTimers();
    vi.unstubAllGlobals();
    document.querySelector("[data-real-router-announcer]")?.remove();
    history.replaceState(null, "", "/");
  });

  it("announces no commit that keeps the server's page", async () => {
    const client = await hydratedAt("/products?page=2", "/products");

    TestBed.configureTestingModule({
      imports: [AnnouncingHost],
      providers: [provideRealRouter(client)],
    });
    await renderOnce(AnnouncingHost);

    expect({ path: client.getState()?.path, text: announced() }).toStrictEqual({
      path: "/products?page=2",
      text: "",
    });
  });

  it("announces a commit that changes the page", async () => {
    const client = await hydratedAt("/products/123", "/");

    TestBed.configureTestingModule({
      imports: [AnnouncingHost],
      providers: [provideRealRouter(client)],
    });
    await renderOnce(AnnouncingHost);

    expect(announced()).toBe("Navigated to product");
  });

  // The tick the view transitions force on each commit is refused inside a
  // render pass (NG0101), and the router reports the refusal as an error.
  it("runs no view transition for a commit that keeps the server's page", async () => {
    const start = stubStartViewTransition();
    const client = await hydratedAt("/products?page=2", "/products");

    TestBed.configureTestingModule({
      imports: [Host],
      providers: [provideRealRouter(client, { viewTransitions: true })],
    });
    await renderOnce(Host);

    expect({
      path: client.getState()?.path,
      runs: start.mock.calls.length,
      errors,
    }).toStrictEqual({ path: "/products?page=2", runs: 0, errors: [] });
  });

  it("runs a view transition for a commit that changes the page", async () => {
    const start = stubStartViewTransition();
    const client = await hydratedAt("/products/123", "/");

    TestBed.configureTestingModule({
      imports: [Host],
      providers: [provideRealRouter(client, { viewTransitions: true })],
    });
    await renderOnce(Host);

    expect({ runs: start.mock.calls.length, errors }).toStrictEqual({
      runs: 1,
      errors: [],
    });
  });

  it("the factory's router moves to the address after the first render", async () => {
    const payload = await payloadFor("/products");

    history.replaceState(null, "", "/products?page=2");
    router = createRouter(routes);
    router.usePlugin(browserPluginFactory());

    TestBed.configureTestingModule({
      imports: [Host],
      providers: [
        { provide: REQUEST, useValue: null },
        provideAppInitializer(() => {
          inject(TransferState).set(
            makeStateKey<string>("@real-router/angular:ssrState"),
            payload,
          );
        }),
        provideRealRouterFactory({ baseRouter: router }),
      ],
    });
    await TestBed.inject(ApplicationInitStatus).donePromise;

    const client = TestBed.inject(ROUTER);
    const before = client.getState()?.path;

    await renderOnce(Host);

    expect({ before, after: client.getState()?.path }).toStrictEqual({
      before: "/products",
      after: "/products?page=2",
    });
  });

  // The first render is the one that hydrates the server's markup.
  it("renders the server's page first, then the address's", async () => {
    const client = await hydratedAt("/products/123", "/");

    TestBed.configureTestingModule({
      imports: [Page],
      providers: [provideRealRouter(client)],
    });
    const element = await renderOnce(Page);

    expect({ first: rendered[0], now: element.textContent }).toStrictEqual({
      first: "home",
      now: "product",
    });
  });
});
