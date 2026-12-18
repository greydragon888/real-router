/* eslint-disable @typescript-eslint/no-extraneous-class -- Angular test host components use empty classes with @Component decorators */
import { Component } from "@angular/core";
import { bootstrapApplication } from "@angular/platform-browser";
import { createRouter } from "@real-router/core";
import { getDependenciesApi } from "@real-router/core/api";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ROUTER } from "../../src/providers";
import { startServerRouter } from "../../src/ssr/functions/startServerRouter";
import { destroyServerPlatforms, serverPlatform } from "../functional/helpers";
import { MB, takeHeapSnapshot } from "./helpers";

import type { PlatformRef } from "@angular/core";
import type { Router } from "@real-router/core";

const routes = [
  { name: "home", path: "/" },
  {
    name: "users",
    path: "/users",
    children: [{ name: "profile", path: "/:id" }],
  },
];

interface AppDeps {
  sessionId: string | null;
}

@Component({ selector: "app-root", template: "" })
class App {}

/**
 * Server renders, each on a platform of its own, as `@angular/ssr` builds one
 * per request: `startServerRouter` gives each its own router, with the
 * render's request and deps, and the platform's destruction disposes it.
 */
describe("startServerRouter across renders", () => {
  let baseRouter: Router<AppDeps>;

  /** One render of `/users/<i>`, its session in a cookie, bootstrapped. */
  async function renderUser(
    i: number,
  ): Promise<{ platformRef: PlatformRef; router: Router<AppDeps> }> {
    const platformRef = serverPlatform(
      new Request(`http://localhost/users/${i}`, {
        headers: { cookie: `session=req-${i}` },
      }),
    );
    const appRef = await bootstrapApplication(
      App,
      await startServerRouter(
        { platformRef },
        {
          baseRouter,
          deps: (request) => ({
            sessionId: request?.headers.get("cookie") ?? null,
          }),
        },
      ),
      { platformRef },
    );

    return {
      platformRef,
      router: appRef.injector.get(ROUTER) as unknown as Router<AppDeps>,
    };
  }

  beforeEach(() => {
    vi.stubGlobal("ngServerMode", true);
    baseRouter = createRouter<AppDeps>(routes);
  });

  afterEach(() => {
    destroyServerPlatforms();
    vi.unstubAllGlobals();
    baseRouter.dispose();
  });

  it("(a) 50 renders at once — the platforms differ pairwise, each render's router is its own, with its request and deps, and each is disposed with its platform", async () => {
    const renders = await Promise.all(
      Array.from({ length: 50 }, (_, i) => renderUser(i)),
    );
    const routers = new Set(renders.map(({ router }) => router));

    expect({
      platforms: new Set(renders.map(({ platformRef }) => platformRef)).size,
      routers: routers.size,
      base: routers.has(baseRouter),
      wrong: renders.flatMap(({ router }, i) => {
        const path = router.getState()?.path;
        const sessionId = getDependenciesApi(router).get("sessionId");

        return path === `/users/${i}` && sessionId === `session=req-${i}`
          ? []
          : [{ i, path, sessionId }];
      }),
    }).toStrictEqual({ platforms: 50, routers: 50, base: false, wrong: [] });

    destroyServerPlatforms();

    for (const { router } of renders) {
      expect(() => router.navigate("home")).toThrow(/disposed/i);
    }
  }, 60_000);

  it("(b) 100 renders in turn — each router is disposed with its platform", async () => {
    const heapBefore = takeHeapSnapshot();
    const seen = new WeakSet<Router<AppDeps>>();

    for (let i = 0; i < 100; i++) {
      const { router } = await renderUser(i);

      destroyServerPlatforms();

      expect(seen.has(router)).toBe(false);
      expect(() => router.navigate("home")).toThrow(/disposed/i);

      seen.add(router);
    }

    const heapAfter = takeHeapSnapshot();

    // A throughput ceiling, max(8–10× the healthy maximum, 256 KB) over the
    // whole stress suite (root CLAUDE.md). A router kept after its render is
    // caught in server-router-dispose-vs-stop (b).
    expect(heapAfter - heapBefore).toBeLessThan(40 * MB);
  }, 90_000);
});
