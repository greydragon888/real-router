import { createRouter } from "@real-router/core";
import { getPluginApi } from "@real-router/core/api";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { startServerRouter } from "../../src/ssr/functions/startServerRouter";
import { destroyServerPlatforms, serverPlatform } from "../functional/helpers";
import { MB, takeHeapSnapshot } from "./helpers";

import type { PluginFactory, Router } from "@real-router/core";

/**
 * `startServerRouter` disposes each render's router when Angular destroys the
 * render's platform — a disposal, not a `stop()`: it tears down every plugin
 * and releases every namespace claim, so no router outlives its render and
 * `baseRouter` stays as it was.
 */
const routes = [
  { name: "home", path: "/" },
  {
    name: "users",
    path: "/users",
    children: [{ name: "profile", path: "/:id" }],
  },
];

describe("startServerRouter: the platform's destruction disposes the router", () => {
  let baseRouter: Router;

  /** One render of `/users/<i>` with `plugins`, then its platform destroyed. */
  async function renderOnce(
    i: number,
    plugins: readonly PluginFactory[],
  ): Promise<void> {
    const platformRef = serverPlatform(
      new Request(`http://localhost/users/${i}`),
    );

    await startServerRouter({ platformRef }, { baseRouter, plugins });
    platformRef.destroy();
  }

  beforeEach(() => {
    vi.stubGlobal("ngServerMode", true);
    baseRouter = createRouter(routes);
  });

  afterEach(() => {
    destroyServerPlatforms();
    vi.unstubAllGlobals();
    baseRouter.dispose();
  });

  it("(a) 100 renders — every plugin that starts is torn down, in order, and baseRouter is untouched", async () => {
    const starts: number[] = [];
    const teardowns: number[] = [];
    const tracking: PluginFactory = (router) => {
      const id = starts.length;

      starts.push(id);

      const unsubscribe = getPluginApi(router).addInterceptor(
        "start",
        async (next, path) => next(path),
      );

      return {
        teardown: () => {
          teardowns.push(id);
          unsubscribe();
        },
      };
    };

    for (let i = 0; i < 100; i++) {
      await renderOnce(i, [tracking]);
    }

    const ids = Array.from({ length: 100 }, (_, i) => i);

    expect({
      starts,
      teardowns,
      baseActive: baseRouter.isActive(),
    }).toStrictEqual({ starts: ids, teardowns: ids, baseActive: false });

    await baseRouter.start("/");
    await baseRouter.navigate("users.profile", { id: "999" });

    expect(baseRouter.getState()?.params).toStrictEqual({ id: "999" });
  }, 90_000);

  it("(b) 100 renders — no router outlives its platform", async () => {
    const holding: PluginFactory = (router) => {
      const unsubscribe = getPluginApi(router).addInterceptor(
        "start",
        async (next, path) => next(path),
      );

      return {
        teardown: () => {
          unsubscribe();
        },
      };
    };

    // The warm-up pays the one-time costs of the path, so the reading holds
    // when the test runs alone too.
    for (let i = 0; i < 20; i++) {
      await renderOnce(i, [holding]);
    }

    const heapBefore = takeHeapSnapshot();

    for (let i = 0; i < 100; i++) {
      await renderOnce(i, [holding]);
    }

    const heapAfter = takeHeapSnapshot();

    // Catches a router kept after its platform is destroyed, as a registry
    // holding every clone does. The line sits between max(3× the healthy
    // maximum, 256 KB) and a third of the delta with every clone kept, both
    // over the whole stress suite (root CLAUDE.md).
    expect(heapAfter - heapBefore).toBeLessThan(MB / 2);
  }, 90_000);

  it("(c) a plugin's namespace claim is released with its router, render after render", async () => {
    const claims: string[] = [];
    const claiming: PluginFactory = (router) => {
      const claim = getPluginApi(router).claimContextNamespace("test-ns");

      claims.push("claimed");

      return {
        teardown: () => {
          claims.push("released");
          claim.release();
        },
      };
    };

    for (let i = 0; i < 20; i++) {
      await renderOnce(i, [claiming]);
    }

    expect({
      claimed: claims.filter((entry) => entry === "claimed").length,
      released: claims.filter((entry) => entry === "released").length,
    }).toStrictEqual({ claimed: 20, released: 20 });
  }, 60_000);
});
