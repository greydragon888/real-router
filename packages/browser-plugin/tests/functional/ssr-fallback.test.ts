import { createRouter } from "@real-router/core";
import { afterEach, describe, expect, it, vi } from "vitest";

import { browserPluginFactory } from "@real-router/browser-plugin";

import { routerConfig } from "../helpers/testUtils";

/**
 * Outside a browser — no `window`, or no `history` — the plugin's default
 * browser writes nothing, reads an empty address, and warns once per kind of
 * call: once for the address it reads, once for the history it would write.
 */

const nonBrowserWarnings = (spy: {
  mock: { calls: readonly (readonly unknown[])[] };
}): string[] =>
  spy.mock.calls
    .map(([message]) => message)
    .filter(
      (message): message is string =>
        typeof message === "string" &&
        message.includes("non-browser environment"),
    );

describe("browser-plugin outside a browser", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it.each(["window", "history"] as const)(
    "without %s, starts, navigates and warns twice",
    async (global) => {
      const warn = vi
        .spyOn(console, "warn")
        .mockImplementation(() => undefined);
      const location = globalThis.location.pathname;

      vi.stubGlobal(global, undefined);

      const router = createRouter(routerConfig, { defaultRoute: "home" });

      router.usePlugin(browserPluginFactory());

      await router.start();
      await router.navigate("users.list");
      await router.navigate("home");

      const route = router.getState()?.name;

      router.stop();

      const warnings = nonBrowserWarnings(warn);

      expect({
        route,
        warnings: warnings.length,
        getLocation: warnings.filter((w) => w.includes('Method "getLocation"'))
          .length,
        context: warnings.every((w) =>
          w.includes('(context: "browser-plugin")'),
        ),
      }).toStrictEqual({
        route: "home",
        warnings: 2,
        getLocation: 1,
        context: true,
      });

      vi.unstubAllGlobals();

      expect(globalThis.location.pathname).toBe(location);
    },
  );

  it("reads an empty address, and starts from the default route", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.stubGlobal("window", undefined);

    const router = createRouter(routerConfig, { defaultRoute: "home" });

    router.usePlugin(browserPluginFactory());

    expect(router.getLocation()).toBe("");

    await router.start();

    expect(router.getState()?.name).toBe("index");

    router.stop();
  });

  it("each plugin instance warns on its own", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);

    vi.stubGlobal("window", undefined);

    for (let i = 0; i < 2; i++) {
      const router = createRouter(routerConfig, { defaultRoute: "home" });

      router.usePlugin(browserPluginFactory());
      await router.start();
      router.stop();
    }

    expect(nonBrowserWarnings(warn)).toHaveLength(4);
  });

  it("a fragment set outside a browser is not read: no hash reaches the state", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.stubGlobal("window", undefined);

    const router = createRouter(routerConfig, { defaultRoute: "home" });

    router.usePlugin(browserPluginFactory());
    await router.start("/home");

    expect(router.getState()?.context.url).toStrictEqual({
      hash: "",
      hashChanged: false,
    });

    router.stop();
  });
});
