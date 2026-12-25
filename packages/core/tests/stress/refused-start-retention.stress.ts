import { describe, expect, it } from "vitest";

import { createRouter } from "@real-router/core";
import { getLifecycleApi, getPluginApi } from "@real-router/core/api";

import { forceGC } from "./helpers";

import type { Router } from "@real-router/core";

// Core lists what the navigations made over `start()`'s own answered (#3294), and
// only until the start has ended. A router runs for hours after that, with a page
// or without one, and an application keeps asking: a screen that tries again
// every minute, a menu whose links a guard refuses.
//
// DISCRIMINATING POWER: with the list of `NavigationNamespace` left open at the
// end of the start's navigation, every rejection below stays reachable from the
// router.
// healthy: 1 alive / leak: 60 alive / threshold: < 20 (≥3x both sides)
//
// `refused` is the CONTROL: each navigation reached the guard and was refused.
async function alive(
  start: (router: Router) => Promise<unknown>,
  page?: string,
): Promise<{ refused: number; alive: number }> {
  const router = createRouter(
    [
      { name: "home", path: "/" },
      { name: "admin", path: "/admin" },
    ],
    { logger: { level: "none" } },
  );
  const refs: WeakRef<object>[] = [];
  let refused = 0;

  getLifecycleApi(router).addActivateGuard("admin", () => () => {
    refused += 1;

    return false;
  });
  await start(router);
  refused = 0;

  for (let i = 0; i < 60; i++) {
    await router.navigate("admin").catch((error: unknown) => {
      refs.push(new WeakRef(error as object));
    });
  }

  forceGC();
  await new Promise((resolve) => setTimeout(resolve, 20));
  forceGC();

  const left = refs.filter((ref) => ref.deref() !== undefined).length;

  // The router outlives the count.
  expect(router.getState()?.name).toBe(page);
  expect(router.isActive()).toBe(true);

  router.dispose();

  return { refused, alive: left };
}

describe("S35: a router whose start() has ended does not retain its refused navigations (#3294)", () => {
  it("S35.1: after a start() that rejected", async () => {
    const run = await alive((router) =>
      router.start("/admin").catch(() => undefined),
    );

    expect(run.refused).toBe(60);
    expect(run.alive).toBeLessThan(20);
  });

  it("S35.2: after a start() whose interceptor took the refusal", async () => {
    const run = await alive((router) => {
      getPluginApi(router).addInterceptor("start", (next, path) =>
        next(path).catch(() => undefined as never),
      );

      return router.start("/admin");
    });

    expect(run.refused).toBe(60);
    expect(run.alive).toBeLessThan(20);
  });

  it("S35.3: after a start() that opened its page at once", async () => {
    const run = await alive((router) => router.start("/"), "home");

    expect(run.refused).toBe(60);
    expect(run.alive).toBeLessThan(20);
  });
});
