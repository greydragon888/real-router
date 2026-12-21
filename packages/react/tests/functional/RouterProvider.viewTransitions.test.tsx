import { UNKNOWN_ROUTE } from "@real-router/core";
import { act, render } from "@testing-library/react";
import { describe, beforeEach, afterEach, it, expect, vi } from "vitest";

import { RouterProvider } from "@real-router/react";

import { createTestRouterWithADefaultRouter } from "../helpers";

import type { Router } from "@real-router/core";

function stubStartViewTransition(): ReturnType<typeof vi.fn> {
  const startSpy = vi.fn((cb: () => void | Promise<void>) => {
    void cb();

    return { skipTransition: vi.fn() };
  });

  (
    document as Document & { startViewTransition?: unknown }
  ).startViewTransition =
    startSpy as unknown as Document["startViewTransition"];

  return startSpy;
}

describe("RouterProvider — viewTransitions", () => {
  let router: Router;

  beforeEach(async () => {
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      cb(0);

      return 0;
    });
    router = createTestRouterWithADefaultRouter();
    await router.start("/");
  });

  afterEach(() => {
    router.stop();

    delete (document as unknown as { startViewTransition?: unknown })
      .startViewTransition;
    vi.unstubAllGlobals();
  });

  it("no viewTransitions prop — utility not wired", async () => {
    const startSpy = stubStartViewTransition();

    render(
      <RouterProvider router={router}>
        <div />
      </RouterProvider>,
    );

    await act(async () => {
      await router.navigate("about");
    });

    expect(startSpy).not.toHaveBeenCalled();
  });

  it("viewTransitions: true — startViewTransition called on navigate", async () => {
    const startSpy = stubStartViewTransition();

    render(
      <RouterProvider router={router} viewTransitions>
        <div />
      </RouterProvider>,
    );

    await act(async () => {
      await router.navigate("about");
    });

    expect(startSpy).toHaveBeenCalledTimes(1);
  });

  it("viewTransitions: false — utility not wired", async () => {
    const startSpy = stubStartViewTransition();

    render(
      <RouterProvider router={router} viewTransitions={false}>
        <div />
      </RouterProvider>,
    );

    await act(async () => {
      await router.navigate("about");
    });

    expect(startSpy).not.toHaveBeenCalled();
  });

  it("unmount tears down the utility", async () => {
    const startSpy = stubStartViewTransition();

    const { unmount } = render(
      <RouterProvider router={router} viewTransitions>
        <div />
      </RouterProvider>,
    );

    await act(async () => {
      await router.navigate("about");
    });

    expect(startSpy).toHaveBeenCalledTimes(1);

    unmount();

    await act(async () => {
      await router.navigate("home");
    });

    // After unmount, utility destroyed — no additional calls.
    expect(startSpy).toHaveBeenCalledTimes(1);
  });

  it("resolves the deferred and clears currentVT after the post-success setTimeout", async () => {
    const startSpy = stubStartViewTransition();

    render(
      <RouterProvider router={router} viewTransitions>
        <div />
      </RouterProvider>,
    );

    vi.useFakeTimers();

    await act(async () => {
      await router.navigate("about");
    });

    // The success handler schedules a setTimeout(0) that resolves the deferred
    // and nulls currentVT via the identity guard.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });

    expect(startSpy).toHaveBeenCalledTimes(1);

    vi.useRealTimers();
  });

  it("skips the transition when a concurrent navigation aborts the leave", async () => {
    const startSpy = stubStartViewTransition();

    render(
      <RouterProvider router={router} viewTransitions>
        <div />
      </RouterProvider>,
    );

    // Two navigations in flight: the second supersedes the first, aborting the
    // first transition's signal → the VT abort handler runs (real cancellation).
    await act(async () => {
      const first = router.navigate("about");
      const second = router.navigate("users");

      await Promise.allSettled([first, second]);
    });

    expect(startSpy).toHaveBeenCalled();
  });
});

describe("RouterProvider — viewTransitions, the transition of each navigation", () => {
  interface Instance {
    readonly skipTransition: ReturnType<typeof vi.fn>;
  }

  let router: Router;
  let instances: Instance[];
  /** Update callbacks the browser has not invoked yet. */
  let pending: (() => void | Promise<void>)[];
  /** What each update callback the stub invoked returned. */
  let updates: unknown[];
  /** How the stub answers the next `startViewTransition`. */
  let mode: "invoke" | "hold" | "throw";

  beforeEach(async () => {
    instances = [];
    pending = [];
    updates = [];
    mode = "invoke";
    (
      document as Document & { startViewTransition?: unknown }
    ).startViewTransition = vi.fn((update: () => void | Promise<void>) => {
      if (mode === "throw") {
        mode = "invoke";

        throw new Error("InvalidStateError");
      }

      if (mode === "invoke") {
        updates.push(update());
      } else {
        pending.push(update);
      }

      const instance = { skipTransition: vi.fn() };

      instances.push(instance);

      return instance;
    }) as unknown as Document["startViewTransition"];
    router = createTestRouterWithADefaultRouter();
    await router.start("/");
  });

  afterEach(() => {
    vi.useRealTimers();
    router.stop();
    delete (document as unknown as { startViewTransition?: unknown })
      .startViewTransition;
  });

  const mount = (): void => {
    render(
      <RouterProvider router={router} viewTransitions>
        <div />
      </RouterProvider>,
    );
  };

  /** The settled outcome of a navigation. */
  const outcome = (navigation: Promise<unknown>): Promise<string> =>
    navigation.then(
      () => "navigated",
      (error: unknown) => (error as { code?: string }).code ?? String(error),
    );

  /** Reads whether what an update callback returned has settled. */
  const watch = (update: unknown): (() => string) => {
    let status = "pending";

    void Promise.resolve(update).then(() => {
      status = "settled";
    });

    return () => status;
  };

  // A leave listener registered before the provider's runs first; one that
  // ends the navigation leaves the transition's listener an aborted signal.
  it("opens no transition for a navigation an earlier leave listener has aborted", async () => {
    const controller = new AbortController();

    router.subscribeLeave(() => {
      controller.abort();
    });
    mount();

    const result = await outcome(
      router.navigate("about", {}, {}, { signal: controller.signal }),
    );

    expect({ result, transitions: instances.length }).toStrictEqual({
      result: "CANCELLED",
      transitions: 0,
    });
  });

  it("CONTROL — the same navigation, not aborted, opens one", async () => {
    mount();

    expect({
      result: await outcome(router.navigate("about")),
      transitions: instances.length,
    }).toStrictEqual({ result: "navigated", transitions: 1 });
  });

  it("skips the transition of a navigation superseded while it waits for its update callback, and the newer one commits", async () => {
    mount();
    mode = "hold";

    const first = outcome(router.navigate("about"));

    await Promise.resolve();
    mode = "invoke";

    const second = outcome(router.navigate("users"));

    expect({
      first: await first,
      second: await second,
      at: router.getState()?.name,
      skipped: instances.map((vt) => vt.skipTransition.mock.calls.length),
    }).toStrictEqual({
      first: "CANCELLED",
      second: "navigated",
      at: "users",
      skipped: [1, 0],
    });
  });

  // The page update a held transition waits for must not outlive the
  // provider: unmounting skips the transition and settles the update.
  it("unmounting while a transition waits for its update skips it and settles the update", async () => {
    const { unmount } = render(
      <RouterProvider router={router} viewTransitions>
        <div />
      </RouterProvider>,
    );

    mode = "hold";

    const navigation = outcome(router.navigate("about"));

    await Promise.resolve();
    unmount();

    const update = Promise.resolve(pending[0]?.()).then(() => "settled");
    const settled = await Promise.race([
      update,
      new Promise((resolve) => setTimeout(resolve, 50, "pending")),
    ]);

    expect({
      settled,
      skipped: instances.map((vt) => vt.skipTransition.mock.calls.length),
      result: await navigation,
    }).toStrictEqual({ settled: "settled", skipped: [1], result: "navigated" });
  });

  it("commits a navigation whose startViewTransition throws, and the next one opens a transition", async () => {
    mount();
    mode = "throw";

    const first = await outcome(router.navigate("about"));
    const second = await outcome(router.navigate("home"));

    expect({
      first,
      second,
      at: router.getState()?.name,
      transitions: instances.length,
    }).toStrictEqual({
      first: "navigated",
      second: "navigated",
      at: "home",
      transitions: 1,
    });
  });

  // #781: the success of a navigation closes its transition a task later. A
  // newer navigation can open its own transition in between, and a cancel of
  // that one must still skip it.
  it.each([
    ["before", () => vi.runAllTimersAsync()],
    ["after", () => Promise.resolve()],
  ] as const)(
    "skips a cancelled transition opened %s the previous success closed its own",
    async (_, afterSuccess) => {
      vi.useFakeTimers();
      mount();
      await outcome(router.navigate("about"));
      await afterSuccess();

      mode = "hold";

      const held = outcome(router.navigate("home"));

      await Promise.resolve();
      await vi.runAllTimersAsync();
      mode = "invoke";

      const newer = outcome(router.navigate("users"));

      expect({
        held: await held,
        newer: await newer,
        skipped: instances[1]?.skipTransition.mock.calls.length,
      }).toStrictEqual({ held: "CANCELLED", newer: "navigated", skipped: 1 });
    },
  );

  // The browser takes the new snapshot once the update settles; the task in
  // between lets the framework render the committed route first.
  it("the update a transition waits on settles in the task after its navigation commits", async () => {
    vi.useFakeTimers();
    mount();
    await router.navigate("about");

    const update = watch(updates[0]);

    await Promise.resolve();

    const atCommit = update();

    await vi.runAllTimersAsync();

    expect({ atCommit, afterTask: update() }).toStrictEqual({
      atCommit: "pending",
      afterTask: "settled",
    });
  });

  it("a navigation that starts before that task leaves the previous update to it", async () => {
    vi.useFakeTimers();
    mount();
    await router.navigate("about");

    const update = watch(updates[0]);

    await router.navigate("users");
    await Promise.resolve();

    const atNext = update();

    await vi.runAllTimersAsync();

    expect({
      atNext,
      afterTask: update(),
      transitions: updates.length,
    }).toStrictEqual({
      atNext: "pending",
      afterTask: "settled",
      transitions: 2,
    });
  });

  // A not-found commit cancels the held navigation and opens no transition of
  // its own, so nothing is left for the provider to skip.
  it("after a not-found commit ends a held transition, unmounting skips it no more", async () => {
    const { unmount } = render(
      <RouterProvider router={router} viewTransitions>
        <div />
      </RouterProvider>,
    );

    mode = "hold";

    const held = outcome(router.navigate("about"));

    await Promise.resolve();

    const committed = router.navigateToNotFound("/nowhere").name;
    const result = await held;
    const skippedByCommit = instances.map(
      (vt) => vt.skipTransition.mock.calls.length,
    );

    unmount();

    expect({
      result,
      committed,
      skippedByCommit,
      skipped: instances.map((vt) => vt.skipTransition.mock.calls.length),
    }).toStrictEqual({
      result: "CANCELLED",
      committed: UNKNOWN_ROUTE,
      skippedByCommit: [1],
      skipped: [1],
    });
  });
});

describe("RouterProvider — viewTransitions without the View Transitions API", () => {
  let router: Router;

  beforeEach(async () => {
    router = createTestRouterWithADefaultRouter();
    await router.start("/");
  });

  afterEach(() => {
    router.stop();
  });

  it.each([
    ["on", true],
    ["off", false],
  ] as const)(
    "with the prop %s, a navigation commits before navigate() returns",
    async (_, viewTransitions) => {
      render(
        <RouterProvider router={router} viewTransitions={viewTransitions}>
          <div />
        </RouterProvider>,
      );

      const navigation = router.navigate("about");
      const committed = router.getState()?.name;

      await navigation;

      expect(committed).toBe("about");
    },
  );
});
