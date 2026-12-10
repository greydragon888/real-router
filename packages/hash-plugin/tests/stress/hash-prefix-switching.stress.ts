import { createRouter } from "@real-router/core";
import {
  describe,
  it,
  expect,
  beforeEach,
  beforeAll,
  afterAll,
  vi,
} from "vitest";

import { hashPluginFactory } from "@real-router/hash-plugin";

import { createStressRouter, noop, routeConfig } from "./helpers";

describe("Hash Prefix Switching Under Load", () => {
  beforeAll(() => {
    vi.spyOn(console, "warn").mockImplementation(noop);
    vi.spyOn(console, "error").mockImplementation(noop);
  });

  beforeEach(() => {
    globalThis.history.replaceState({}, "", "/");
  });

  afterAll(() => {
    (console.warn as unknown as { mockRestore?: () => void }).mockRestore?.();
    (console.error as unknown as { mockRestore?: () => void }).mockRestore?.();
  });

  it("50 cycles with hashPrefix '!': each URL is #!/ and the navigation's path", async () => {
    const { router, browser, unsubscribe } = createStressRouter({
      hashPrefix: "!",
    });

    await router.start();

    const pushStateSpy = vi.spyOn(browser, "pushState");

    for (let i = 0; i < 50; i++) {
      const name = i % 2 === 0 ? "home" : "users.list";

      await router.navigate(name);
    }

    expect(pushStateSpy.mock.calls.map(([, url]) => url)).toStrictEqual(
      Array.from({ length: 50 }, (_, i) =>
        i % 2 === 0 ? "#!/home" : "#!/users/list",
      ),
    );

    router.stop();
    unsubscribe();
  });

  it("20 router instances with different prefixes: each produces correct URL format", async () => {
    const prefixes = ["", "!", "~", ".", "@"];

    for (const prefix of prefixes) {
      for (let i = 0; i < 4; i++) {
        const { router, browser, unsubscribe } = createStressRouter({
          hashPrefix: prefix,
        });

        await router.start("/home");

        const state = router.getState();

        expect(state?.name).toBe("home");

        const pushStateSpy = vi.spyOn(browser, "pushState");

        await router.navigate("users.list");

        expect(router.getState()?.name).toBe("users.list");

        // The navigation pushes exactly one URL: this router's prefix and
        // the navigation's path.
        expect(pushStateSpy.mock.calls.map(([, url]) => url)).toStrictEqual([
          `#${prefix}/users/list`,
        ]);

        pushStateSpy.mockRestore();
        router.stop();
        unsubscribe();
      }
    }
  });

  it("100 navigate with base + hashPrefix combo: URLs always formatted correctly", async () => {
    const { router, browser, unsubscribe } = createStressRouter({
      base: "/app",
      hashPrefix: "!",
    });

    await router.start();

    const pushStateSpy = vi.spyOn(browser, "pushState");

    for (let i = 0; i < 100; i++) {
      await router.navigate("users.view", { id: String(i) });
    }

    expect(pushStateSpy.mock.calls.map(([, url]) => url)).toStrictEqual(
      Array.from({ length: 100 }, (_, i) => `/app#!/users/view/${i}`),
    );

    expect(router.getState()?.params).toStrictEqual({ id: "99" });

    router.stop();
    unsubscribe();
  });

  it("rapid factory creation with different prefixes: 50 factories, each writes its own URL, no listener leaks", async () => {
    const addSpy = vi.spyOn(globalThis, "addEventListener");
    const removeSpy = vi.spyOn(globalThis, "removeEventListener");
    const count = (calls: readonly (readonly unknown[])[], type: string) =>
      calls.filter(([event]) => event === type).length;

    for (let i = 0; i < 50; i++) {
      const prefixes = ["!", "", "~"];
      const prefix = prefixes[i % 3];
      const router = createRouter(routeConfig, { defaultRoute: "home" });
      const unsub = router.usePlugin(hashPluginFactory({ hashPrefix: prefix }));

      await router.start("/home");
      await router.navigate("users.list");

      expect(router.getState()?.name).toBe("users.list");
      expect(globalThis.location.hash).toBe(`#${prefix}/users/list`);

      // Each release path alone, in turns: stop() on even cycles, disposing
      // the plugin of a running router on odd ones.
      if (i % 2 === 0) {
        router.stop();
      } else {
        unsub();
      }
    }

    // Listener balance: every listener the 50 factories added is removed.
    expect(count(addSpy.mock.calls, "popstate")).toBe(50);
    expect(count(addSpy.mock.calls, "hashchange")).toBe(50);
    expect(count(removeSpy.mock.calls, "popstate")).toBe(50);
    expect(count(removeSpy.mock.calls, "hashchange")).toBe(50);

    addSpy.mockRestore();
    removeSpy.mockRestore();
  });
});
