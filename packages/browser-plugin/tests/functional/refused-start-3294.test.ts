import { createRouter, errorCodes } from "@real-router/core";
import { afterEach, describe, expect, it, vi } from "vitest";

import { browserPluginFactory } from "@real-router/browser-plugin";

import type { Router, State } from "@real-router/core";

/**
 * #3294 — a deep link a guard refuses leaves a router that runs and shows no
 * page. The address stays the one the user opened until a navigation commits,
 * and Back and a second `start()` work as on any running router. The handler is
 * `browser-env`'s, which hash-plugin shares.
 */

// The traversal and the transition each take a task.
const settle = async (): Promise<void> => {
  for (let i = 0; i < 8; i++) {
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
  }
};

const codeOf = (error: unknown): unknown => (error as { code?: unknown }).code;

let router: Router | undefined;

/** Entries `/home`, `/closed` and `/admin` of one document, on the last. */
async function refusedDeepLink(): Promise<{
  router: Router;
  heard: string[];
  rejection: unknown;
}> {
  globalThis.history.replaceState(null, "", "/home");
  globalThis.history.pushState(null, "", "/closed");
  globalThis.history.pushState(null, "", "/admin");

  const heard: string[] = [];
  const created = createRouter(
    [
      { name: "home", path: "/home" },
      { name: "login", path: "/login" },
      { name: "closed", path: "/closed", canActivate: () => () => false },
      { name: "admin", path: "/admin", canActivate: () => () => false },
    ],
    { logger: { level: "none" } },
  );

  router = created;
  created.usePlugin(browserPluginFactory(), () => ({
    onTransitionError: (toState) => {
      heard.push(`refused ${toState?.name}`);
    },
    onTransitionSuccess: (toState) => {
      heard.push(toState.name);
    },
  }));

  const rejection: unknown = await created
    .start()
    .catch((error: unknown) => error);

  return { router: created, heard, rejection };
}

const page = (): State | undefined => router?.getState();

describe("#3294 — a deep link a guard refuses", () => {
  afterEach(() => {
    router?.dispose();
    router = undefined;
    vi.restoreAllMocks();
  });

  it("keeps the address, and the redirect that follows replaces the entry", async () => {
    const { router: running, rejection } = await refusedDeepLink();
    const entries = globalThis.history.length;

    expect(codeOf(rejection)).toBe(errorCodes.CANNOT_ACTIVATE);
    expect(globalThis.location.pathname).toBe("/admin");
    expect(page()).toBeUndefined();

    await settle();
    await running.navigate("login");

    expect(globalThis.location.pathname).toBe("/login");
    expect(globalThis.history).toHaveLength(entries);
  });

  it("Back opens the page of the entry it lands on", async () => {
    const { heard } = await refusedDeepLink();

    globalThis.history.go(-2);
    await settle();

    expect(heard).toStrictEqual(["refused admin", "home"]);
    expect(globalThis.location.pathname).toBe("/home");
  });

  it("Back onto an entry refused as well leaves the browser on it: the router has no page to return to", async () => {
    const { heard } = await refusedDeepLink();
    const failures = vi.spyOn(console, "error").mockReturnValue();
    const replaced = vi.spyOn(globalThis.history, "replaceState");

    globalThis.history.back();
    await settle();

    expect(heard).toStrictEqual(["refused admin", "refused closed"]);
    expect(globalThis.location.pathname).toBe("/closed");
    expect(page()).toBeUndefined();
    expect(replaced).not.toHaveBeenCalled();
    expect(failures).not.toHaveBeenCalled();
  });

  it("a second start() reads the address again, and Back then makes one navigation", async () => {
    const { router: running, heard } = await refusedDeepLink();

    await expect(running.start()).rejects.toMatchObject({
      code: errorCodes.CANNOT_ACTIVATE,
    });

    globalThis.history.go(-2);
    await settle();

    expect(heard).toStrictEqual(["refused admin", "refused admin", "home"]);
  });
});
