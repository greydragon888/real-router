import { createRouter } from "@real-router/core";
import { getPluginApi } from "@real-router/core/api";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

import { createActiveNameSelector } from "../../src";
import { captureAsyncRethrows } from "../helpers";

import type { Router } from "@real-router/core";

describe("createActiveNameSelector", () => {
  let router: Router;

  beforeEach(async () => {
    router = createRouter([
      { name: "home", path: "/" },
      {
        name: "users",
        path: "/users",
        children: [{ name: "list", path: "/list" }],
      },
      { name: "admin", path: "/admin" },
    ]);
    await router.start("/");
  });

  afterEach(() => {
    router.stop();
  });

  it("returns the same selector for the same router", () => {
    const a = createActiveNameSelector(router);
    const b = createActiveNameSelector(router);

    expect(a).toBe(b);
  });

  it("returns different selectors for different routers", async () => {
    const router2 = createRouter([{ name: "home", path: "/" }]);

    await router2.start("/");

    const a = createActiveNameSelector(router);
    const b = createActiveNameSelector(router2);

    expect(a).not.toBe(b);

    router2.stop();
  });

  it("isActive() before subscribe — computes on demand", () => {
    const selector = createActiveNameSelector(router);

    expect(selector.isActive("home")).toBe(true);
    expect(selector.isActive("users")).toBe(false);
  });

  it("isActive() for descendant of current route returns true (non-strict)", async () => {
    await router.navigate("users.list");

    const selector = createActiveNameSelector(router);

    expect(selector.isActive("users")).toBe(true);
    expect(selector.isActive("users.list")).toBe(true);
    expect(selector.isActive("home")).toBe(false);
  });

  it("subscribe() + router.navigate() notifies only relevant listeners", async () => {
    const selector = createActiveNameSelector(router);

    const homeListener = vi.fn();
    const usersListener = vi.fn();
    const adminListener = vi.fn();

    const unsubHome = selector.subscribe("home", homeListener);
    const unsubUsers = selector.subscribe("users", usersListener);
    const unsubAdmin = selector.subscribe("admin", adminListener);

    // Starts at "home" → home=true, users=false, admin=false.
    expect(selector.isActive("home")).toBe(true);
    expect(selector.isActive("users")).toBe(false);

    // Navigate home → users.list:
    //   - home transitions true → false (notify homeListener)
    //   - users transitions false → true (notify usersListener)
    //   - admin unchanged (NOT notified)
    await router.navigate("users.list");

    expect(homeListener).toHaveBeenCalledTimes(1);
    expect(usersListener).toHaveBeenCalledTimes(1);
    expect(adminListener).toHaveBeenCalledTimes(0);

    unsubHome();
    unsubUsers();
    unsubAdmin();
  });

  it("isolates throwing listeners — same-name siblings and later names still notified (#767)", async () => {
    const selector = createActiveNameSelector(router);
    const thrown = new Error("boom");
    const sameNameSurvivor = vi.fn();
    const otherNameSurvivor = vi.fn();

    // Capture the asynchronously re-thrown error before vitest's default
    // uncaughtException handler fails the test (mirrors BaseSource isolation).
    const rethrown = captureAsyncRethrows();

    try {
      // Two "users" listeners (throwing first), then a DIFFERENT name "home"
      // whose active state also flips on the same navigation. Iteration order:
      // "users" (subscribed first) before "home". Without per-listener
      // isolation, the throw unwinds both nested loops → the same-name sibling
      // AND every later name are skipped.
      selector.subscribe("users", () => {
        throw thrown;
      });
      selector.subscribe("users", sameNameSurvivor);
      selector.subscribe("home", otherNameSurvivor);

      // home → users.list: "users" flips false→true, "home" flips true→false.
      await router.navigate("users.list");

      // Same-name sibling notified despite the first listener throwing.
      expect(sameNameSurvivor).toHaveBeenCalledTimes(1);
      // A listener of a later-iterated name is NOT skipped by the throw.
      expect(otherNameSurvivor).toHaveBeenCalledTimes(1);

      // Drain the microtask queue so the queueMicrotask(throw) lands.
      await rethrown.flush();

      expect(rethrown.errors).toStrictEqual([thrown]);
    } finally {
      rethrown.restore();
    }
  });

  it("isolates a throwing per-name recompute — later names still notified (#1478)", async () => {
    const selector = createActiveNameSelector(router);
    const laterNameSurvivor = vi.fn();

    // Capture the asynchronously re-thrown recompute error before vitest's
    // default uncaughtException handler fails the test (mirrors the #767 capture).
    const rethrown = captureAsyncRethrows();

    try {
      // "__throws__" is iterated FIRST; the real name "home" flips on the same
      // navigation and is iterated LATER. The recompute is `router.isActiveRoute`,
      // which runs the checks at `isActiveRoute:entry`: one added after the
      // subscription refuses "__throws__" on the next transition. The recompute
      // runs OUTSIDE the per-listener `try`, so without per-name isolation the
      // throw unwinds the shared subscribe callback and skips "home" —
      // structurally the #767 failure mode one level up (#1478).
      selector.subscribe("__throws__", () => {});
      selector.subscribe("home", laterNameSurvivor);

      getPluginApi(router).addCheck("isActiveRoute:entry", (name) => {
        if (name === "__throws__") {
          throw new Error("recompute boom");
        }
      });

      // home → users.list: "home" flips true → false (would notify the survivor).
      await router.navigate("users.list");

      // A later-iterated name is NOT skipped by the recompute throw.
      expect(laterNameSurvivor).toHaveBeenCalledTimes(1);

      // Drain the microtask queue so the queueMicrotask(throw) lands.
      await rethrown.flush();

      // The genuine recompute error still surfaces asynchronously (not swallowed).
      expect(rethrown.errors).toHaveLength(1);
      expect((rethrown.errors[0] as Error).message).toBe("recompute boom");
    } finally {
      rethrown.restore();
    }
  });

  it("N listeners for the same name share one router subscription", async () => {
    const originalSubscribe = router.subscribe.bind(router);
    const subscribeSpy = vi.spyOn(router, "subscribe");

    subscribeSpy.mockImplementation((listener) => originalSubscribe(listener));

    const selector = createActiveNameSelector(router);

    expect(subscribeSpy).toHaveBeenCalledTimes(0);

    const unsubs = Array.from({ length: 10 }, () =>
      selector.subscribe("users", () => {}),
    );

    // One subscription for all 10 listeners.
    expect(subscribeSpy).toHaveBeenCalledTimes(1);

    for (const u of unsubs) {
      u();
    }

    subscribeSpy.mockRestore();
  });

  it("different names share one router subscription", async () => {
    const originalSubscribe = router.subscribe.bind(router);
    const subscribeSpy = vi.spyOn(router, "subscribe");

    subscribeSpy.mockImplementation((listener) => originalSubscribe(listener));

    const selector = createActiveNameSelector(router);
    const unsubHome = selector.subscribe("home", () => {});
    const unsubUsers = selector.subscribe("users", () => {});
    const unsubAdmin = selector.subscribe("admin", () => {});

    expect(subscribeSpy).toHaveBeenCalledTimes(1);

    unsubHome();
    unsubUsers();
    unsubAdmin();

    subscribeSpy.mockRestore();
  });

  it("a navigation asks core once per subscribed name, not per listener (#2947)", async () => {
    const selector = createActiveNameSelector(router);
    const unsubs = [
      selector.subscribe("users", () => {}),
      selector.subscribe("users", () => {}),
      selector.subscribe("admin", () => {}),
    ];
    const spy = vi.spyOn(router, "isActiveRoute");

    // `admin` is related to neither `home` nor `users.list`, and is asked all
    // the same; `home`, subscribed by nobody, is not asked at all.
    await router.navigate("users.list");

    expect(
      spy.mock.calls
        .map(([name]) => name)
        .toSorted((a, b) => a.localeCompare(b)),
    ).toStrictEqual(["admin", "users"]);

    spy.mockRestore();

    for (const unsub of unsubs) {
      unsub();
    }
  });

  it("isActive() answers a subscribed name from its cache, asking core nothing (#2947)", () => {
    const selector = createActiveNameSelector(router);
    const unsubs = [
      selector.subscribe("home", () => {}),
      selector.subscribe("admin", () => {}),
    ];
    const spy = vi.spyOn(router, "isActiveRoute");
    const answers = [
      selector.isActive("home"),
      selector.isActive("admin"),
      selector.isActive("home"),
    ];
    const askedForSubscribed = spy.mock.calls.length;

    // Control: a name nobody subscribed is asked on every read.
    selector.isActive("users");
    selector.isActive("users");

    expect({
      answers,
      askedForSubscribed,
      askedForUnsubscribed: spy.mock.calls.length - askedForSubscribed,
    }).toStrictEqual({
      answers: [true, false, true],
      askedForSubscribed: 0,
      askedForUnsubscribed: 2,
    });

    spy.mockRestore();

    for (const unsub of unsubs) {
      unsub();
    }
  });

  it("a name core refuses throws at subscribe() and leaves nothing behind (#2947)", async () => {
    const originalSubscribe = router.subscribe.bind(router);
    let connected = 0;
    let disconnected = 0;

    vi.spyOn(router, "subscribe").mockImplementation((listener) => {
      const unsubscribe = originalSubscribe(listener);

      connected++;

      return () => {
        disconnected++;
        unsubscribe();
      };
    });

    const selector = createActiveNameSelector(router);
    const usersListener = vi.fn();
    const rethrown = captureAsyncRethrows();

    try {
      getPluginApi(router).addCheck("isActiveRoute:entry", (name) => {
        if (name === "__refused__") {
          throw new Error("refused");
        }
      });

      expect(() => selector.subscribe("__refused__", () => {})).toThrow(
        "refused",
      );

      // The refused name opens no router subscription either.
      const connectedByRefusal = connected;
      const unsubscribe = selector.subscribe("users", usersListener);

      // home → users.list flips "users"; a leftover "__refused__" entry would
      // be asked again here and re-thrown.
      await router.navigate("users.list");
      await rethrown.flush();
      unsubscribe();

      expect({
        notified: usersListener.mock.calls.length,
        rethrown: rethrown.errors.length,
        connectedByRefusal,
        disconnected,
      }).toStrictEqual({
        notified: 1,
        rethrown: 0,
        connectedByRefusal: 0,
        disconnected: 1,
      });
    } finally {
      rethrown.restore();
    }
  });

  it("a subscription the router refuses at its listener limit throws and leaves nothing behind (#2947)", async () => {
    const limited = createRouter(
      [
        { name: "home", path: "/" },
        { name: "users", path: "/users" },
        { name: "admin", path: "/admin" },
      ],
      { limits: { maxListeners: 1 } },
    );

    await limited.start("/");

    // The filler takes the event's only slot, so the selector's connect is
    // refused. It subscribes before the counter, which sees the selector's
    // subscriptions only.
    const releaseFiller = limited.subscribe(() => {});
    const originalSubscribe = limited.subscribe.bind(limited);
    let live = 0;

    vi.spyOn(limited, "subscribe").mockImplementation((listener) => {
      const unsubscribe = originalSubscribe(listener);
      let open = true;

      live++;

      return () => {
        if (open) {
          open = false;
          live--;
        }

        unsubscribe();
      };
    });

    const selector = createActiveNameSelector(limited);
    const refused = vi.fn();

    expect(() => selector.subscribe("users", refused)).toThrow(
      /Listener limit \(1\) reached/,
    );

    releaseFiller();

    // Another name connects the selector through the freed slot.
    const unsubscribe = selector.subscribe("admin", () => {});

    // home → users flips "users": a leftover "users" entry would be notified
    // here, and would keep the selector connected after "admin" leaves.
    await limited.navigate("users");
    unsubscribe();

    expect({ notified: refused.mock.calls.length, live }).toStrictEqual({
      notified: 0,
      live: 0,
    });

    limited.stop();
  });

  it("asks core nothing while the router has no state, so a dynamic forwardTo does not run there (#2947)", async () => {
    const forwardTo = vi.fn(() => "dashboard");
    const freshRouter = createRouter([
      { name: "landing", path: "/landing", forwardTo },
      { name: "dashboard", path: "/dashboard" },
    ]);
    const selector = createActiveNameSelector(freshRouter);
    const spy = vi.spyOn(freshRouter, "isActiveRoute");
    const unsubscribe = selector.subscribe("landing", () => {});
    const beforeStart = {
      subscribed: selector.isActive("landing"),
      unsubscribed: selector.isActive("dashboard"),
      root: selector.isActive(""),
      asked: spy.mock.calls.length,
      forwarded: forwardTo.mock.calls.length,
    };

    // Control: once started, the same name is asked and the callback runs.
    await freshRouter.start("/dashboard");

    expect({
      beforeStart,
      afterStart: selector.isActive("landing"),
      askedAfterStart: spy.mock.calls.length > 0,
      forwardedAfterStart: forwardTo.mock.calls.length > 0,
    }).toStrictEqual({
      beforeStart: {
        subscribed: false,
        unsubscribed: false,
        root: false,
        asked: 0,
        forwarded: 0,
      },
      afterStart: true,
      askedAfterStart: true,
      forwardedAfterStart: true,
    });

    unsubscribe();
    freshRouter.stop();
  });

  it("unsubscribe last listener disconnects from router", () => {
    const originalSubscribe = router.subscribe.bind(router);
    let unsubCalls = 0;

    vi.spyOn(router, "subscribe").mockImplementation((listener) => {
      const unsub = originalSubscribe(listener);

      return () => {
        unsubCalls++;
        unsub();
      };
    });

    const selector = createActiveNameSelector(router);
    const unsub1 = selector.subscribe("users", () => {});
    const unsub2 = selector.subscribe("home", () => {});

    expect(unsubCalls).toBe(0);

    unsub1();

    expect(unsubCalls).toBe(0); // one listener still subscribed to home

    unsub2();

    expect(unsubCalls).toBe(1); // last listener → router disconnect
  });

  it("unsubscribe is idempotent", () => {
    const selector = createActiveNameSelector(router);
    const unsub = selector.subscribe("users", () => {});

    unsub();

    expect(() => {
      unsub();
    }).not.toThrow();
  });

  it("listener NOT called when active state unchanged across unrelated navigation", async () => {
    const selector = createActiveNameSelector(router);
    const listener = vi.fn();

    const unsub = selector.subscribe("users", listener);

    // home → admin: users was inactive, still inactive.
    await router.navigate("admin");

    expect(listener).not.toHaveBeenCalled();

    unsub();
  });

  it("listener NOT called when active state unchanged across related navigation within subtree", async () => {
    await router.navigate("users.list");

    const selector = createActiveNameSelector(router);
    const listener = vi.fn();

    const unsub = selector.subscribe("users", listener);

    // users.list → users (parent): "users" active in both (non-strict), so
    // prevActive === nextActive → no notification.
    await router.navigate("users");

    expect(listener).not.toHaveBeenCalled();

    unsub();
  });

  it("destroy() is a no-op", () => {
    const selector = createActiveNameSelector(router);

    selector.destroy();
    selector.destroy();

    expect(selector.isActive("home")).toBe(true);
    expect(typeof selector.subscribe).toBe("function");
  });

  it("router with undefined state — isActive returns false", () => {
    const freshRouter = createRouter([{ name: "home", path: "/" }]);
    // Не вызываем start() — state остаётся undefined.
    const selector = createActiveNameSelector(freshRouter);

    expect(selector.isActive("home")).toBe(false);
  });

  it("stale-generation unsubscribe does not delete the live listener set of a re-created name (#1206)", async () => {
    const selector = createActiveNameSelector(router);

    // Duplicate (name, callback): the SAME callback subscribed twice to "users"
    // produces ONE Set entry (Set-dedup) but TWO unsubscribe closures, both
    // capturing the same generation-1 Set by reference.
    const dup = vi.fn();
    const unsub1 = selector.subscribe("users", dup);
    const unsub2 = selector.subscribe("users", dup);

    // unsub1 tears down "users" entirely: deleting `dup` empties the deduped Set,
    // so the name is removed from the map and the router subscription is dropped.
    // unsub2 is now a STALE closure over the orphaned generation-1 Set.
    unsub1();

    // A fresh subscriber re-creates "users" — a NEW generation-2 Set.
    const live = vi.fn();

    selector.subscribe("users", live);

    // The stale unsub2 runs. Without the generation guard it sees its captured
    // (now-empty) Set, hits `listeners.size === 0`, and deletes the CURRENT
    // "users" entry (generation-2) from the map + disconnects — orphaning `live`.
    unsub2();

    // Flip "users" active (home → users.list). `live` MUST still be notified.
    await router.navigate("users.list");

    expect(live).toHaveBeenCalled();
  });

  describe("root semantics (audit §5.F — symmetry with createRouteNodeSource(''))", () => {
    it("isActive('') returns true when a route is current (root is always-active)", () => {
      const selector = createActiveNameSelector(router);

      // Router started at "/" → "home" is current.
      expect(selector.isActive("")).toBe(true);
    });

    it("isActive('') tracks router state — true after navigation, true after another", async () => {
      const selector = createActiveNameSelector(router);

      expect(selector.isActive("")).toBe(true);

      await router.navigate("users.list");

      expect(selector.isActive("")).toBe(true);

      await router.navigate("admin");

      expect(selector.isActive("")).toBe(true);
    });

    it("isActive('') is false only when router has no state", () => {
      const freshRouter = createRouter([{ name: "home", path: "/" }]);
      const selector = createActiveNameSelector(freshRouter);

      expect(selector.isActive("")).toBe(false);
    });

    it("subscribe('') listener fires on first nav (false → true flip), never again", async () => {
      const freshRouter = createRouter([
        { name: "home", path: "/" },
        { name: "users", path: "/users" },
      ]);
      const selector = createActiveNameSelector(freshRouter);
      const listener = vi.fn();

      // subscribe() records the name's answer at registration.
      // Before start: isActive('') = false.
      const unsub = selector.subscribe("", listener);

      expect(selector.isActive("")).toBe(false);

      await freshRouter.start("/");

      // After start, isActive('') flips true → listener fires once.
      expect(listener).toHaveBeenCalledTimes(1);
      expect(selector.isActive("")).toBe(true);

      // Subsequent in-tree navigation doesn't flip root active — no further fires.
      await freshRouter.navigate("users");

      expect(listener).toHaveBeenCalledTimes(1);

      unsub();
      freshRouter.stop();
    });
  });
});
