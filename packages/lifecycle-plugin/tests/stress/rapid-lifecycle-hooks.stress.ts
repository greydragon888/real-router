import { createRouter } from "@real-router/core";
import {
  describe,
  it,
  expect,
  afterEach,
  beforeAll,
  afterAll,
  vi,
} from "vitest";

import { lifecyclePluginFactory } from "../../src";
import { recordingLogger } from "../helpers";

import type { LifecycleHook, LifecycleHookFactory } from "../../src";
import type { Router } from "@real-router/core";

const noop = (): void => undefined;

let router: Router;

describe("Rapid Lifecycle Hook Invocation", () => {
  beforeAll(() => {
    vi.spyOn(console, "warn").mockImplementation(noop);
    vi.spyOn(console, "error").mockImplementation(noop);
  });

  afterEach(() => {
    router.stop();
  });

  afterAll(() => {
    vi.restoreAllMocks();
  });

  it("200 navigations: onEnter fires for each route change", async () => {
    // Each hook records its own route, so a hook run for another route than
    // the one entered changes the sequence, not only its length.
    const enterCalls: string[] = [];
    const onEnterHome: LifecycleHook = () => {
      enterCalls.push("home");
    };
    const onEnterAbout: LifecycleHook = () => {
      enterCalls.push("about");
    };

    router = createRouter(
      [
        { name: "home", path: "/", onEnter: () => onEnterHome },
        { name: "about", path: "/about", onEnter: () => onEnterAbout },
      ],
      { defaultRoute: "home" },
    );
    router.usePlugin(lifecyclePluginFactory());

    await router.start("/");

    for (let i = 0; i < 200; i++) {
      const target = i % 2 === 0 ? "about" : "home";

      await router.navigate(target);
    }

    // The start enters home, then the navigations alternate about and home.
    expect(enterCalls).toStrictEqual([
      "home",
      ...Array.from({ length: 200 }, (_, i) =>
        i % 2 === 0 ? "about" : "home",
      ),
    ]);
    expect(router.getState()?.name).toBe("home");
  });

  it("200 navigations: onLeave fires for each route departure", async () => {
    // Each hook records its own route: the onLeave of the route entered
    // instead of the one left changes the sequence, not its length.
    const leaveCalls: string[] = [];
    const onLeaveHome: LifecycleHook = () => {
      leaveCalls.push("home");
    };
    const onLeaveAbout: LifecycleHook = () => {
      leaveCalls.push("about");
    };

    router = createRouter(
      [
        { name: "home", path: "/", onLeave: () => onLeaveHome },
        { name: "about", path: "/about", onLeave: () => onLeaveAbout },
      ],
      { defaultRoute: "home" },
    );
    router.usePlugin(lifecyclePluginFactory());

    await router.start("/");

    for (let i = 0; i < 200; i++) {
      const target = i % 2 === 0 ? "about" : "home";

      await router.navigate(target);
    }

    // Each navigation leaves the route the one before it entered; the start
    // leaves nothing.
    expect(leaveCalls).toStrictEqual(
      Array.from({ length: 200 }, (_, i) => (i % 2 === 0 ? "home" : "about")),
    );
  });

  it("200 same-route navigations with param changes: onStay fires each time", async () => {
    const stayCalls: string[] = [];
    const onStay: LifecycleHook = (toState) => {
      stayCalls.push(toState.params.id as string);
    };

    router = createRouter(
      [
        { name: "home", path: "/" },
        {
          name: "users",
          path: "/users",
          children: [{ name: "view", path: "/:id", onStay: () => onStay }],
        },
      ],
      { defaultRoute: "home" },
    );
    router.usePlugin(lifecyclePluginFactory());

    await router.start("/");
    await router.navigate("users.view", { id: "0" });

    for (let i = 1; i <= 200; i++) {
      await router.navigate("users.view", { id: String(i) });
    }

    expect(stayCalls).toHaveLength(200);
    expect(stayCalls.at(-1)).toBe("200");
    expect(router.getState()?.params).toStrictEqual({ id: "200" });
  });

  it("100 navigations: onLeave fires before onEnter in every pair", async () => {
    const callOrder: string[] = [];
    const onLeaveHome: LifecycleHook = () => {
      callOrder.push("leave:home");
    };
    const onLeaveAbout: LifecycleHook = () => {
      callOrder.push("leave:about");
    };
    const onEnterHome: LifecycleHook = () => {
      callOrder.push("enter:home");
    };
    const onEnterAbout: LifecycleHook = () => {
      callOrder.push("enter:about");
    };

    router = createRouter(
      [
        {
          name: "home",
          path: "/",
          onLeave: () => onLeaveHome,
          onEnter: () => onEnterHome,
        },
        {
          name: "about",
          path: "/about",
          onLeave: () => onLeaveAbout,
          onEnter: () => onEnterAbout,
        },
      ],
      { defaultRoute: "home" },
    );
    router.usePlugin(lifecyclePluginFactory());

    await router.start("/");
    callOrder.length = 0;

    for (let i = 0; i < 100; i++) {
      const target = i % 2 === 0 ? "about" : "home";

      await router.navigate(target);
    }

    // Each navigation produces exactly 1 leave + 1 enter = 200 calls
    expect(callOrder).toHaveLength(200);

    // Verify ordering: every leave comes before its paired enter
    for (let i = 0; i < callOrder.length; i += 2) {
      expect(callOrder[i]).toMatch(/^leave:/);
      expect(callOrder[i + 1]).toMatch(/^enter:/);
    }
  });

  it("100 navigations with throwing hooks: each error is logged, transitions complete", async () => {
    let enterCount = 0;
    const throwingEnter: LifecycleHook = () => {
      enterCount++;

      throw new Error(`hook error ${enterCount}`);
    };
    const log = recordingLogger();

    router = createRouter(
      [
        { name: "home", path: "/" },
        { name: "about", path: "/about", onEnter: () => throwingEnter },
      ],
      { defaultRoute: "home", logger: log.logger },
    );
    router.usePlugin(lifecyclePluginFactory());

    await router.start("/");

    for (let i = 0; i < 100; i++) {
      await router.navigate("about");
      await router.navigate("home");
    }

    // Every throwing onEnter fired and its error went to the router's logger —
    // isolation neither swallowed the error nor aborted the transition (#798).
    expect(enterCount).toBe(100);
    expect(log.errors()).toHaveLength(100);
    expect(router.getState()?.name).toBe("home");
  });

  it("100 navigations with throwing hook factory: retried each time, sibling onNavigate still fires (#1222)", async () => {
    let factoryCallCount = 0;
    const throwingFactory: LifecycleHookFactory = () => {
      factoryCallCount++;

      throw new Error(`factory error ${factoryCallCount}`);
    };
    let navCount = 0;

    const log = recordingLogger();

    router = createRouter(
      [
        { name: "home", path: "/" },
        {
          name: "about",
          path: "/about",
          onEnter: throwingFactory,
          onNavigate: () => () => {
            navCount++;
          },
        },
      ],
      { defaultRoute: "home", logger: log.logger },
    );
    router.usePlugin(lifecyclePluginFactory());

    await router.start("/");

    for (let i = 0; i < 100; i++) {
      await router.navigate("about");
      await router.navigate("home");
    }

    // Factory throws → hook not cached → factory retried each navigation.
    expect(factoryCallCount).toBe(100);
    // The throwing factory does NOT swallow the sibling onNavigate (#1222).
    expect(navCount).toBe(100);
    // Each compile-throw went to the logger, as a body throw does (#798).
    expect(log.errors()).toHaveLength(100);
    expect(router.getState()?.name).toBe("home");
  });
});
