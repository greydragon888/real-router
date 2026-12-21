// @vitest-environment node

import { createRouter, UNKNOWN_ROUTE } from "@real-router/core";
import { afterEach, describe, expect, it, vi } from "vitest";

import { navigationPluginFactory } from "@real-router/navigation-plugin";

import { routerConfig } from "../helpers/testUtils";

import type { Router } from "@real-router/core";

/**
 * On a server — no `window`, no `navigation` — the factory builds a browser
 * that writes nothing and answers an empty history: the router runs, and the
 * plugin warns once that it is not in a browser.
 */

let router: Router | undefined;

function serverRouter(allowNotFound = false): Router {
  router = createRouter(routerConfig, { defaultRoute: "home", allowNotFound });
  router.usePlugin(navigationPluginFactory());

  return router;
}

describe("navigationPluginFactory() on a server", () => {
  afterEach(() => {
    router?.stop();
    router = undefined;
    vi.restoreAllMocks();
  });

  it("CONTROL — the environment has neither a window nor a navigation", () => {
    expect("window" in globalThis).toBe(false);
    expect("navigation" in globalThis).toBe(false);
  });

  it("start() without a path starts from the root, with no fragment", async () => {
    const r = serverRouter();

    expect(r.getLocation()).toBe("/");

    const state = await r.start();

    expect(state.name).toBe("index");
    expect(state.context.url?.hash).toBe("");
    // The browser reports no activation: the start derives its type.
    expect(state.context.navigation?.navigationType).toBe("replace");
  });

  it("the router navigates, and the history stays empty", async () => {
    const r = serverRouter();

    await r.start("/home");
    await r.navigate("users.list");
    r.replaceHistoryState("home");

    expect(r.getState()?.name).toBe("users.list");
    expect(r.getLocation()).toBe("/");
    expect(r.buildUrl("home")).toBe("/home");
    expect(r.matchUrl("/home")?.name).toBe("home");
    expect(r.peekBack()).toBeUndefined();
    expect(r.peekForward()).toBeUndefined();
    expect(r.hasVisited("home")).toBe(false);
    expect(r.canGoBack()).toBe(false);
    expect(r.canGoForward()).toBe(false);
    expect(r.canGoBackTo("home")).toBe(false);
    expect(r.getRouteVisitCount("home")).toBe(0);
    expect(r.getVisitedRoutes()).toStrictEqual([]);
  });

  it("a path no route matches commits the not-found state (a 404 page), with no error", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const state = await serverRouter(true).start("/nowhere");

    expect(state.name).toBe(UNKNOWN_ROUTE);
    expect(state.path).toBe("/nowhere");
    expect(error).not.toHaveBeenCalled();
  });

  it("traverseToLast() rejects: there is no entry to go to", async () => {
    const r = serverRouter();

    await r.start("/home");

    await expect(r.traverseToLast("home")).rejects.toThrow(
      'No history entry for route "home"',
    );
  });

  it("warns once, naming the plugin", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const r = serverRouter();

    await r.start();
    await r.navigate("users.list");
    r.replaceHistoryState("home");
    r.stop();

    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toContain('(context: "navigation-plugin")');
  });
});
