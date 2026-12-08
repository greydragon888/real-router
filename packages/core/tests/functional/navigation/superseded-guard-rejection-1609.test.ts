import { describe, it, expect } from "vitest";

import { createRouter, errorCodes } from "@real-router/core";
import { getLifecycleApi, getPluginApi } from "@real-router/core/api";

import type { Router } from "@real-router/core";

/**
 * #1609 — a superseded navigation's REJECTING async guard must not report into
 * the live FSM.
 *
 * `finishAsyncNavigation` consults liveness only on the arm where the guard race
 * RESOLVES; a rejection throws straight past that check into the `catch`, which
 * used to `sendTransitionFail` for a navigation cancelled several microtasks
 * earlier. Two outcomes, both covered here: a spurious `TRANSITION_ERROR` for a
 * dead navigation (FSM in `READY`), and — because `TRANSITION_STARTED --FAIL-->
 * READY` is a real table edge — a **silent commit** with no `TRANSITION_SUCCESS`
 * and no subscriber notification when the superseding navigation is still in
 * flight.
 *
 * Same symptom as #1197 (two mutually exclusive terminal outcomes for one
 * navigation) on the arm that fix declared clean; it was clean only while the
 * abort won the race.
 */

const codeOf = (error: unknown): string | undefined =>
  (error as { code?: string }).code;

const tick = async (n: number): Promise<void> => {
  for (let i = 0; i < n; i++) {
    await Promise.resolve();
  }
};

/**
 * The microtask delays a sweep below cancels `a` at, after its guard rejected.
 * Across them the cancel lands before the rejection settles the guard race,
 * then after it settled the race and before the `catch` ran — the window #1609
 * is about — and then after `a` already failed. Which delay falls where moves
 * whenever the pipeline gains or loses an `await`, so no cell names one: a sweep
 * that cancels asserts that `a` ended both ways, which keeps the boundary, and
 * the window just before it, inside the sweep.
 */
const DELAYS = Array.from({ length: 13 }, (_, delay) => delay);

interface Fixture {
  router: Router;
  log: string[];
  rejectGuardA: (reason: unknown) => void;
  resolveGuardB: (value: boolean) => void;
}

/**
 * `a` parks on a controllable guard; `b` optionally parks on one too, so the
 * stale FAIL can be aimed at an FSM sitting in either `READY` (outcome 1) or
 * `TRANSITION_STARTED` (outcome 2).
 */
function createFixture(options: { guardOnB: boolean }): Fixture {
  const log: string[] = [];

  const router = createRouter([
    { name: "home", path: "/" },
    { name: "a", path: "/a" },
    { name: "b", path: "/b" },
  ]);

  router.usePlugin(() => ({
    onTransitionStart: (to) => log.push(`START:${to.name}`),
    onTransitionSuccess: (to) => log.push(`SUCCESS:${to.name}`),
    onTransitionCancel: (to) => log.push(`CANCEL:${to?.name}`),
    onTransitionError: (to, _from, error) =>
      log.push(`ERROR:${to?.name}:${codeOf(error)}`),
  }));

  router.subscribe(({ route }) => log.push(`UI-render:${route.name}`));

  let rejectGuardA!: (reason: unknown) => void;
  const guardA = new Promise<boolean>((_resolve, reject) => {
    rejectGuardA = reject;
  });

  let resolveGuardB!: (value: boolean) => void;
  const guardB = new Promise<boolean>((resolve) => {
    resolveGuardB = resolve;
  });

  const lifecycle = getLifecycleApi(router);

  lifecycle.addActivateGuard("a", () => () => guardA);

  if (options.guardOnB) {
    lifecycle.addActivateGuard("b", () => () => guardB);
  }

  return { router, log, rejectGuardA, resolveGuardB };
}

describe("#1609 — a superseded navigation's rejecting async guard", () => {
  // The two ways one row of the sweep below may read: `a` cancelled and
  // reporting nothing, or `a` failed on its own before `b` began.
  const CANCELLED_LOG = [
    "START:home",
    "SUCCESS:home",
    "UI-render:home",
    "START:a",
    "CANCEL:a",
    "START:b",
    "SUCCESS:b",
    "UI-render:b",
  ];
  const REPORTED_LOG = [
    "START:home",
    "SUCCESS:home",
    "UI-render:home",
    "START:a",
    `ERROR:a:${errorCodes.CANNOT_ACTIVATE}`,
    "START:b",
    "SUCCESS:b",
    "UI-render:b",
  ];

  it("outcome 1: a superseded navigation emits no TRANSITION_ERROR, and the report window cannot reopen, at any microtask delay", async () => {
    const seen = new Set<string>();

    for (const delay of DELAYS) {
      const { router, log, rejectGuardA } = createFixture({ guardOnB: false });

      await router.start("/");

      const first = router.navigate("a");

      await tick(8);

      rejectGuardA(new Error("boom"));
      await tick(delay);

      const second = router.navigate("b");

      await expect(first).rejects.toBeDefined();

      await second;
      await tick(30);

      // `a` never reports after `b` took over.
      const cancelled = log.includes("CANCEL:a");

      expect(log, `delay=${delay}`).toStrictEqual(
        cancelled ? CANCELLED_LOG : REPORTED_LOG,
      );

      seen.add(cancelled ? "cancelled" : "reported");
    }

    expect(seen).toStrictEqual(new Set(["cancelled", "reported"]));
  });

  it("outcome 2: the superseding navigation still emits TRANSITION_SUCCESS and notifies subscribers, at any microtask delay", async () => {
    const seen = new Set<string | undefined>();

    for (const delay of DELAYS) {
      const { router, log, rejectGuardA, resolveGuardB } = createFixture({
        guardOnB: true,
      });

      await router.start("/");

      const first = router.navigate("a");

      await tick(8);

      rejectGuardA(new Error("boom"));
      await tick(delay);

      const second = router.navigate("b");

      seen.add(
        await first.then(
          () => undefined,
          (error: unknown) => codeOf(error),
        ),
      );

      await tick(4);

      // `b` is still parked on its own guard — this is where the stale FAIL used
      // to move the FSM `TRANSITION_STARTED --> READY` out from under it, turning
      // `b`'s later `COMPLETE` into a table no-op.
      resolveGuardB(true);

      await second;
      await tick(30);

      expect(router.getState()?.name, `delay=${delay}`).toBe("b");
      expect(log, `delay=${delay}`).toContain("SUCCESS:b");
      expect(log, `delay=${delay}`).toContain("UI-render:b");
    }

    // `a` was superseded at some delays and failed on its own at the others.
    expect(seen).toStrictEqual(
      new Set([errorCodes.TRANSITION_CANCELLED, errorCodes.CANNOT_ACTIVATE]),
    );
  });

  const RAISED = [
    { kind: "an Error", raise: (): unknown => new Error("boom") },
    {
      kind: "an AbortError (#3119)",
      raise: (): unknown => new DOMException("aborted", "AbortError"),
    },
  ];

  it("the sweep below runs for both kinds of rejection", () => {
    expect(RAISED).toHaveLength(2);
  });

  it.each(RAISED)(
    "outcome 1: rejects as the terminal event announced — CANCELLED once superseded, not the stale guard verdict — at any microtask delay — $kind",
    async ({ raise }) => {
      const seen = new Set<string>();

      for (const delay of DELAYS) {
        const { router, log, rejectGuardA } = createFixture({
          guardOnB: false,
        });

        await router.start("/");

        const first = router.navigate("a");

        await tick(8);

        rejectGuardA(raise());
        await tick(delay);

        const second = router.navigate("b");
        const code = await first.then(
          () => undefined,
          (error: unknown) => codeOf(error),
        );

        await second;
        await tick(30);

        const terminal = log.find(
          (entry) => entry === "CANCEL:a" || entry.startsWith("ERROR:a:"),
        );
        const expected =
          terminal === "CANCEL:a"
            ? errorCodes.TRANSITION_CANCELLED
            : errorCodes.CANNOT_ACTIVATE;

        expect(terminal, `delay=${delay}: ${log.join(" ")}`).toBeDefined();
        expect(`${terminal} → ${code}`, `delay=${delay}`).toBe(
          `${terminal} → ${expected}`,
        );

        seen.add(terminal ?? "");
      }

      // Both terminals: the boundary, and the window before it, are inside
      // the sweep.
      expect(seen).toStrictEqual(
        new Set(["CANCEL:a", `ERROR:a:${errorCodes.CANNOT_ACTIVATE}`]),
      );
    },
  );

  it("still reports a genuine guard rejection when the navigation is the one in flight", async () => {
    const { router, log, rejectGuardA } = createFixture({ guardOnB: false });

    await router.start("/");

    const first = router.navigate("a");

    await tick(8);

    rejectGuardA(new Error("boom"));

    const code = await first.then(
      () => undefined,
      (error: unknown) => codeOf(error),
    );

    expect(code).toBe(errorCodes.CANNOT_ACTIVATE);
    expect(log).toContain(`ERROR:a:${errorCodes.CANNOT_ACTIVATE}`);
  });

  it("does not re-wrap an outcome that already is a cancellation (#1197 keeps its reason)", async () => {
    const router = createRouter([
      { name: "home", path: "/" },
      { name: "a", path: "/a" },
    ]);

    router.subscribeLeave(
      () => new Promise<void>((resolve) => setTimeout(resolve, 50)),
    );

    await router.start("/");

    const controller = new AbortController();
    const nav = router.navigate("a", {}, undefined, {
      signal: controller.signal,
    });

    await new Promise((resolve) => setTimeout(resolve, 5));
    controller.abort(new Error("user-cancelled"));

    const error = await nav.then(
      () => undefined,
      (error_: unknown) => error_ as { code?: string; reason?: unknown },
    );

    expect(error?.code).toBe(errorCodes.TRANSITION_CANCELLED);
    // #1197 canonicalizes the leave abort into a `TRANSITION_CANCELLED` that
    // already carries the external reason. Canonicalizing it a SECOND time
    // would bury that reason one level deeper.
    expect((error?.reason as Error | undefined)?.message).toBe(
      "user-cancelled",
    );
  });
});

/**
 * #1609 sibling — the SAME async arc, reached by the two cancellation sources
 * the block above does not use.
 *
 * They need cases of their own because of WHAT stops them. A superseded
 * navigation used to fail two terms at once — identity and the abort — so no
 * supersede case could tell them apart. An external `opts.signal` and a
 * `stop()` fail only the abort: `CANCEL` carries no `update`, so `ctx.inflight`
 * still names the navigation (#1671). That asymmetry is why these arcs earned
 * their own block, and since #1734 the fence keeps the abort term alone.
 *
 * ⚑ **Measured, and the measurement is why this block exists (#1734).** Dropping
 * the abort term from `finishAsyncNavigation`'s fence left the whole 4075-test
 * tier green. Not because the fence did not matter — dropping all of its terms
 * at once reds 3 + 3 — but because every arc the suite exercised was covered
 * twice over. These two were the cell covered once, and only by a term #1734
 * then removed as unreachable (`deps.isActive()`, false here because `stop()`
 * lands the machine in `IDLE`). Without them the removal would have silently
 * left the arc with no pin at all.
 *
 * ⚠ The identity term gets no such case, and that is structural rather than a
 * gap left open: it would need a navigation that is no longer `ctx.inflight`
 * while its controller is NOT aborted, and every source that takes the slot away
 * cancels on the way. Instrumented over the functional and property tiers: 317
 * refusals, the abort term true in all 317.
 */
describe("#1609 — a cancelled navigation's rejecting async guard, by source", () => {
  interface SignalFixture {
    router: Router;
    log: string[];
    rejectGuard: (reason: unknown) => void;
    external: AbortController;
  }

  const setup = (): SignalFixture => {
    const log: string[] = [];

    const router = createRouter([
      { name: "home", path: "/" },
      { name: "a", path: "/a" },
    ]);

    router.usePlugin(() => ({
      onTransitionCancel: (to) => log.push(`CANCEL:${to?.name}`),
      onTransitionError: (to, _from, error) =>
        log.push(`ERROR:${to?.name}:${codeOf(error)}`),
    }));

    let rejectGuard!: (reason: unknown) => void;
    const guard = new Promise<boolean>((_resolve, reject) => {
      rejectGuard = reject;
    });

    getLifecycleApi(router).addActivateGuard("a", () => () => guard);

    return { router, log, rejectGuard, external: new AbortController() };
  };

  interface Row {
    delay: number;
    code: string | undefined;
    log: string[];
  }

  const CANCELLED: Omit<Row, "delay"> = {
    code: errorCodes.TRANSITION_CANCELLED,
    log: ["CANCEL:a"],
  };
  const REPORTED: Omit<Row, "delay"> = {
    code: errorCodes.CANNOT_ACTIVATE,
    log: [`ERROR:a:${errorCodes.CANNOT_ACTIVATE}`],
  };

  /**
   * Runs `cancel` at each of `DELAYS` after the guard rejected, each on a fresh
   * router, and returns how `a` ended at each: what its promise rejected with
   * and what the plugin heard.
   */
  const cancelAtEveryDelay = async (
    cancel: (fixture: SignalFixture) => void,
  ): Promise<Row[]> => {
    const rows: Row[] = [];

    for (const delay of DELAYS) {
      const fixture = setup();
      const { router, rejectGuard, external } = fixture;

      await router.start("/");
      fixture.log.length = 0;

      const nav = router.navigate("a", {}, undefined, {
        signal: external.signal,
      });

      await tick(8);

      rejectGuard(new Error("boom"));
      await tick(delay);

      cancel(fixture);

      const code = await nav.then(
        () => undefined,
        (error: unknown) => codeOf(error),
      );

      await tick(30);

      rows.push({ delay, code, log: fixture.log });
    }

    return rows;
  };

  /**
   * Asserts that every row ends `a` one of two ways, the promise agreeing with
   * the event, and returns the ways the sweep saw.
   */
  const endsOf = (rows: Row[]): Set<string> => {
    const seen = new Set<string>();

    for (const { delay, code, log } of rows) {
      const cancelled = log.includes("CANCEL:a");

      expect({ code, log }, `delay=${delay}`).toStrictEqual(
        cancelled ? CANCELLED : REPORTED,
      );

      seen.add(cancelled ? "cancelled" : "reported");
    }

    return seen;
  };

  // Both ways in one sweep put among its rows the window where liveness alone
  // decides between a report and a cancellation.
  const BOTH = new Set(["cancelled", "reported"]);

  it("an external opts.signal: rejects as CANCELLED, not with the stale guard verdict, at any microtask delay", async () => {
    const rows = await cancelAtEveryDelay((fixture) => {
      fixture.external.abort(new Error("user-cancelled"));
    });

    expect(endsOf(rows)).toStrictEqual(BOTH);
  });

  it("stop(): rejects as CANCELLED, not with the stale guard verdict, at any microtask delay", async () => {
    const rows = await cancelAtEveryDelay((fixture) => {
      fixture.router.stop();
    });

    expect(endsOf(rows)).toStrictEqual(BOTH);
  });

  /**
   * POSITIVE CONTROL — the same sweep with nothing cancelling reports at every
   * delay, so the cancelled rows of the two cells above come from their
   * cancel, not from the delay.
   */
  it("POSITIVE CONTROL — uncancelled, the same rejection IS reported at every delay", async () => {
    for (const { delay, code, log } of await cancelAtEveryDelay(
      () => undefined,
    )) {
      expect({ code, log }, `delay=${delay}`).toStrictEqual(REPORTED);
    }
  });
});

/**
 * #1609 sibling — the SYNCHRONOUS arc (`handleNavigateError`) carries the same
 * defect, reached without any async guard: a `subscribeLeave` listener or a
 * guard that tears the navigation down and then throws. The throw is reported
 * for a navigation the throwing code itself already cancelled. The cells that
 * also restart the router do it from a guard: a restart from a leave listener
 * is refused `REENTRANT_NAVIGATION` (#2778), and a guard's is not.
 *
 * It asks whether the FSM still holds this transition rather than reading
 * `controller.signal.aborted`, and that is a deliberate difference of QUESTION,
 * not of availability: "has the machine left my transition" is the precondition
 * for sending `FAIL`. (It was also once a fact this arc could not read — the
 * guard-free leave arc kept its controller local and released it before the
 * error arrived — but since #1684 the controller is a field of the plan, so the
 * asymmetry now stands on its own merit.)
 */
describe("#1609 — a torn-down navigation's synchronous throw", () => {
  const setup = (): { router: Router; log: string[] } => {
    const log: string[] = [];

    const router = createRouter([
      { name: "home", path: "/" },
      { name: "a", path: "/a" },
      { name: "b", path: "/b" },
    ]);

    router.usePlugin(() => ({
      onTransitionStart: (to) => log.push(`START:${to.name}`),
      onTransitionSuccess: (to) => log.push(`SUCCESS:${to.name}`),
      onTransitionCancel: (to) => log.push(`CANCEL:${to?.name}`),
      onTransitionError: (to, _from, error) =>
        log.push(`ERROR:${to?.name}:${codeOf(error)}`),
    }));

    return { router, log };
  };

  it("emits no TRANSITION_ERROR when a leave listener stopped the router before throwing", async () => {
    const { router, log } = setup();

    await router.start("/");

    router.subscribeLeave(() => {
      router.stop();

      throw new Error("sync-leave-boom");
    });

    const code = await router.navigate("a").then(
      () => undefined,
      (error: unknown) => codeOf(error),
    );

    await tick(30);

    expect(code).toBe(errorCodes.TRANSITION_CANCELLED);
    expect(log.some((entry) => entry.startsWith("ERROR:a"))).toBe(false);
  });

  it("emits no TRANSITION_ERROR when a guard stopped and restarted the router before throwing", async () => {
    const { router, log } = setup();

    await router.start("/");

    getLifecycleApi(router).addActivateGuard("a", () => () => {
      router.stop();
      void router.start("/b").then(
        () => log.push("start-ok"),
        () => log.push("start-rejected"),
      );

      throw new Error("sync-guard-boom");
    });

    const code = await router.navigate("a").then(
      () => undefined,
      (error: unknown) => codeOf(error),
    );

    await tick(30);

    expect(code).toBe(errorCodes.TRANSITION_CANCELLED);
    expect(log).toContain("start-ok");
    expect(log.some((entry) => entry.startsWith("ERROR:a"))).toBe(false);
  });

  it("does not kill a restart still parked in an async start interceptor", async () => {
    const { router, log } = setup();

    let release!: () => void;
    const parked = new Promise<void>((resolve) => {
      release = resolve;
    });
    let park = false;

    getPluginApi(router).addInterceptor("start", async (next, path) => {
      if (park) {
        await parked;
      }

      return next(path);
    });

    await router.start("/");
    park = true;

    getLifecycleApi(router).addActivateGuard("a", () => () => {
      router.stop();
      void router.start("/b").then(
        () => log.push("start-ok"),
        () => log.push("start-rejected"),
      );

      throw new Error("sync-guard-boom");
    });

    await expect(router.navigate("a")).rejects.toBeDefined();

    // The stale FAIL used to land here, while the FSM sat in `STARTING` —
    // `STARTING --FAIL--> IDLE` cancelled the restart before it could commit.
    release();
    await tick(30);

    expect(log).toContain("start-ok");
    expect(router.getState()?.name).toBe("b");
    expect(router.isActive()).toBe(true);
  });

  it("still reports a leave listener's throw when the navigation is the one in flight", async () => {
    const { router, log } = setup();

    await router.start("/");

    router.subscribeLeave(() => {
      throw new Error("sync-leave-boom");
    });

    const outcome = await router.navigate("a").then(
      () => undefined,
      (error: unknown) => (error as Error).message,
    );

    // The documented contract: a sync leave throw rejects with that ORIGINAL
    // error and emits TRANSITION_ERROR. Untouched — only a torn-down
    // navigation is silenced.
    expect(outcome).toBe("sync-leave-boom");
    expect(log).toContain("ERROR:a:undefined");
  });
});
