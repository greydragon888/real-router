import { describe, it, expect } from "vitest";

import { createRouter, errorCodes } from "@real-router/core";
import { getPluginApi } from "@real-router/core/api";

import type { Router, State } from "@real-router/core";

/**
 * A `start()` whose router is stopped during it rejects with `CANCELLED`, and
 * the router's logger writes nothing for it (#2976). Core asks at the exit of
 * the `start` interceptor chain, on both of its outcomes, whether a `stop()` ran
 * during this start.
 *
 * ⚠ `dispose()` is not a stop. Its outcome is decided by the phase: before
 * the start transition `ROUTER_DISPOSED` (#1186), after the commit the outcome
 * of the chain — the state the router committed while alive.
 *
 * ⚠ Core logs a rejection only for a start nobody handles (#2868), so
 * `outcomeOf` reads the promise a macrotask late, after core has judged it
 * unhandled: `lines` holds what core writes for a start nobody handles. The
 * two cells that expect `UNEXPECTED_START` fail if that read comes too early.
 */

interface Deferred {
  promise: Promise<void>;
  resolve: () => void;
}

function deferred(): Deferred {
  let resolve!: () => void;
  const promise = new Promise<void>((settle) => {
    resolve = settle;
  });

  return { promise, resolve };
}

const UNEXPECTED_START = "[router.start] Unexpected start error";

function makeRouter({ allowNotFound = true } = {}): {
  router: Router;
  lines: string[];
} {
  const lines: string[] = [];
  const router = createRouter(
    [
      { name: "home", path: "/" },
      { name: "closed", path: "/closed", canActivate: () => () => false },
    ],
    {
      allowNotFound,
      logger: {
        level: "all",
        callback: (_level, context, message) => {
          lines.push(`[${context}] ${message}`);
        },
      },
    },
  );

  return { router, lines };
}

/**
 * What `start()` settled with: the state's name or the rejection itself, read
 * a macrotask late (see the header).
 */
async function outcomeOf(
  promise: Promise<State>,
): Promise<{ resolved?: string; rejected?: unknown }> {
  await new Promise((resolve) => setTimeout(resolve, 0));

  try {
    const state = await promise;

    return { resolved: state.name };
  } catch (error: unknown) {
    return { rejected: error };
  }
}

/** An address of a route and one of none: a disposed router matches neither. */
const DISPOSED_AT = ["/", "/none"] as const;

function codeOf(value: unknown): unknown {
  return (value as { code?: unknown } | undefined)?.code;
}

describe("a start() whose router is stopped during it rejects with CANCELLED (#2976)", () => {
  it("the table of disposed starts holds its rows", () => {
    expect(DISPOSED_AT).toHaveLength(2);
  });

  describe("stop() while a start interceptor waits after next()", () => {
    it("the chain then resolves: CANCELLED, no log line, and the router starts again", async () => {
      const { router, lines } = makeRouter();
      const reached = deferred();
      const gate = deferred();

      const remove = getPluginApi(router).addInterceptor(
        "start",
        async (next, path) => {
          const state = await next(path);

          reached.resolve();
          await gate.promise;

          return state;
        },
      );

      const started = outcomeOf(router.start("/"));

      await reached.promise;
      router.stop();
      gate.resolve();

      const outcome = await started;

      expect(codeOf(outcome.rejected)).toBe(errorCodes.TRANSITION_CANCELLED);
      expect(lines).toStrictEqual([]);
      expect(router.isActive()).toBe(false);
      expect(router.getState()).toBeUndefined();

      remove();

      await expect(router.start("/")).resolves.toMatchObject({ name: "home" });

      router.dispose();
    });

    it("the chain then rejects with its own error: CANCELLED, no log line", async () => {
      const { router, lines } = makeRouter();
      const reached = deferred();
      const gate = deferred();

      getPluginApi(router).addInterceptor("start", async (next, path) => {
        await next(path);

        reached.resolve();
        await gate.promise;

        throw new Error("the loader failed after the commit");
      });

      const started = outcomeOf(router.start("/"));

      await reached.promise;
      router.stop();
      gate.resolve();

      const outcome = await started;

      expect(codeOf(outcome.rejected)).toBe(errorCodes.TRANSITION_CANCELLED);
      expect(lines).toStrictEqual([]);
      expect(router.isActive()).toBe(false);

      router.dispose();
    });
  });

  it.each(DISPOSED_AT)(
    "dispose() while a start interceptor waits before next(), at %s: the caller gets ROUTER_DISPOSED, and a handled promise leaves no log line",
    async (path) => {
      const { router, lines } = makeRouter();
      const reached = deferred();
      const gate = deferred();

      getPluginApi(router).addInterceptor("start", async (next, address) => {
        reached.resolve();
        await gate.promise;

        return next(address);
      });

      const rejection = router.start(path).then(
        () => undefined,
        (error: unknown) => error,
      );

      await reached.promise;
      router.dispose();
      gate.resolve();

      expect(codeOf(await rejection)).toBe(errorCodes.ROUTER_DISPOSED);
      expect(lines).toStrictEqual([]);
    },
  );

  it("stop() while a start interceptor waits before next(), which then rejects without calling next(): CANCELLED, no log line", async () => {
    const { router, lines } = makeRouter();
    const reached = deferred();
    const gate = deferred();

    getPluginApi(router).addInterceptor("start", async () => {
      reached.resolve();
      await gate.promise;

      throw new Error("the session load failed");
    });

    const started = outcomeOf(router.start("/"));

    await reached.promise;
    router.stop();
    gate.resolve();

    const outcome = await started;

    expect(codeOf(outcome.rejected)).toBe(errorCodes.TRANSITION_CANCELLED);
    expect(lines).toStrictEqual([]);
    expect(router.isActive()).toBe(false);

    router.dispose();
  });

  it("stop() from a subscribe listener of the start's commit, with no interceptor: CANCELLED", async () => {
    const { router, lines } = makeRouter();
    let stopOnce = true;

    router.subscribe(() => {
      if (stopOnce) {
        stopOnce = false;
        router.stop();
      }
    });

    const outcome = await outcomeOf(router.start("/"));

    expect(codeOf(outcome.rejected)).toBe(errorCodes.TRANSITION_CANCELLED);
    expect(lines).toStrictEqual([]);
    expect(router.isActive()).toBe(false);
    expect(router.getState()).toBeUndefined();

    router.dispose();
  });

  it("stop() from a plugin's onStart: CANCELLED", async () => {
    const { router, lines } = makeRouter();

    router.usePlugin(() => ({
      onStart: () => {
        router.stop();
      },
    }));

    const outcome = await outcomeOf(router.start("/"));

    expect(codeOf(outcome.rejected)).toBe(errorCodes.TRANSITION_CANCELLED);
    expect(lines).toStrictEqual([]);
    expect(router.isActive()).toBe(false);

    router.dispose();
  });

  it("stop() right after a start() whose chain committed synchronously, before its promise settles: CANCELLED", async () => {
    const { router, lines } = makeRouter();
    const started = outcomeOf(router.start("/"));

    // No interceptor waits, so start() committed before it returned.
    expect(router.getState()?.name).toBe("home");

    router.stop();

    const outcome = await started;

    expect(codeOf(outcome.rejected)).toBe(errorCodes.TRANSITION_CANCELLED);
    expect(lines).toStrictEqual([]);
    expect(router.isActive()).toBe(false);

    router.dispose();
  });

  describe("dispose() is not a stop", () => {
    it("dispose() while a start interceptor waits before next(), which then calls next(): ROUTER_DISPOSED (#1186)", async () => {
      const { router } = makeRouter();
      const reached = deferred();
      const gate = deferred();

      getPluginApi(router).addInterceptor("start", async (next, path) => {
        reached.resolve();
        await gate.promise;

        return next(path);
      });

      const started = outcomeOf(router.start("/"));

      await reached.promise;
      router.dispose();
      gate.resolve();

      const outcome = await started;

      expect(codeOf(outcome.rejected)).toBe(errorCodes.ROUTER_DISPOSED);
    });

    it("dispose() while a start interceptor waits after next(): start() resolves with the state committed alive, no log line", async () => {
      const { router, lines } = makeRouter();
      const reached = deferred();
      const gate = deferred();

      getPluginApi(router).addInterceptor("start", async (next, path) => {
        const state = await next(path);

        reached.resolve();
        await gate.promise;

        return state;
      });

      const started = outcomeOf(router.start("/"));

      await reached.promise;
      router.dispose();
      gate.resolve();

      const outcome = await started;

      expect(outcome).toStrictEqual({ resolved: "home" });
      expect(lines).toStrictEqual([]);
      expect(router.getState()).toBeUndefined();
    });
  });

  describe("without stop(), a start keeps its outcome", () => {
    it("the state", async () => {
      const { router, lines } = makeRouter();

      getPluginApi(router).addInterceptor("start", (next, path) => next(path));

      const outcome = await outcomeOf(router.start("/"));

      expect(outcome).toStrictEqual({ resolved: "home" });
      expect(lines).toStrictEqual([]);
      expect(router.isActive()).toBe(true);

      router.dispose();
    });

    it("CANNOT_ACTIVATE", async () => {
      const { router } = makeRouter();

      const outcome = await outcomeOf(router.start("/closed"));

      expect(codeOf(outcome.rejected)).toBe(errorCodes.CANNOT_ACTIVATE);
      expect(router.isActive()).toBe(true);
      expect(router.getState()).toBeUndefined();

      router.dispose();
    });

    it("ROUTE_NOT_FOUND", async () => {
      const { router } = makeRouter({ allowNotFound: false });

      const outcome = await outcomeOf(router.start("/nowhere"));

      expect(codeOf(outcome.rejected)).toBe(errorCodes.ROUTE_NOT_FOUND);
      expect(router.isActive()).toBe(true);
      expect(router.getState()).toBeUndefined();

      router.dispose();
    });

    it("an interceptor's error before next()", async () => {
      const { router, lines } = makeRouter();
      const thrown = new Error("before next");

      getPluginApi(router).addInterceptor("start", () =>
        Promise.reject(thrown),
      );

      const outcome = await outcomeOf(router.start("/"));

      expect(outcome.rejected).toBe(thrown);
      expect(lines).toStrictEqual([UNEXPECTED_START]);
      expect(router.isActive()).toBe(true);
      expect(router.getState()).toBeUndefined();

      router.dispose();
    });

    it("an interceptor's error after next(), with the commit kept", async () => {
      const { router, lines } = makeRouter();
      const thrown = new Error("after next");

      getPluginApi(router).addInterceptor("start", async (next, path) => {
        await next(path);

        throw thrown;
      });

      const outcome = await outcomeOf(router.start("/"));

      expect(outcome.rejected).toBe(thrown);
      expect(lines).toStrictEqual([UNEXPECTED_START]);
      expect(router.getState()?.name).toBe("home");

      router.dispose();
    });
  });
});
