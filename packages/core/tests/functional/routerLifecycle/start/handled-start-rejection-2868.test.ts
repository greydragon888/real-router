import { describe, expect, it } from "vitest";

import { createRouter, errorCodes } from "@real-router/core";
import { getPluginApi } from "@real-router/core/api";

import type { Router, State } from "@real-router/core";

/**
 * Core writes a rejection of `start()` to the router's logger only when
 * nothing subscribed to the promise `start()` returned before the rejection
 * reached it (#2868). A caller that awaits `start()` and handles the error —
 * a server that maps a loader's signal to a status — gets no `[router.start]`
 * line. A `start()` nothing subscribed to keeps its line and raises no
 * `unhandledRejection` (#211).
 */

const UNEXPECTED_START = "[router.start] Unexpected start error";

const GUARD_FAILURE = new Error("the session could not be read");

interface LoggedRouter {
  router: Router;
  /** `[context] message` of every entry the router's logger wrote. */
  lines: string[];
  /** The first argument after the message, one per entry. */
  details: unknown[];
}

function makeRouter(): LoggedRouter {
  const lines: string[] = [];
  const details: unknown[] = [];
  const router = createRouter(
    [
      { name: "home", path: "/" },
      { name: "closed", path: "/closed", canActivate: () => () => false },
      {
        name: "failing",
        path: "/failing",
        canActivate: () => () => {
          throw GUARD_FAILURE;
        },
      },
    ],
    {
      logger: {
        level: "none",
        callbackIgnoresLevel: true,
        callback: (_level, context, message, detail) => {
          lines.push(`[${context}] ${message}`);
          details.push(detail);
        },
      },
    },
  );

  return { router, lines, details };
}

/**
 * Fails the start the way the SSR loader plugins do: the interceptor commits
 * through `next()`, then its loader throws.
 */
function failAfterCommit(router: Router, error: Error): void {
  getPluginApi(router).addInterceptor("start", async (next, path) => {
    await next(path);

    throw error;
  });
}

/** One macrotask: by then every reaction of a settled start has run. */
async function macrotask(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

type Handle = (started: Promise<State>) => Promise<unknown>;

/** The ways a caller handles a promise; each hands back what it got. */
const HANDLES: [string, Handle][] = [
  [
    "await in a try/catch",
    async (started) => {
      try {
        return await started;
      } catch (error: unknown) {
        return error;
      }
    },
  ],
  [".catch()", (started) => started.catch((error: unknown) => error)],
  [
    ".then() with a rejection handler",
    (started) =>
      started.then(
        (state) => state,
        (error: unknown) => error,
      ),
  ],
  [
    ".finally(), and .catch() on what it returns",
    async (started) => {
      let calls = 0;
      const got = await started
        .finally(() => {
          calls += 1;
        })
        .catch((error: unknown) => error);

      // The error, only when the callback ran once.
      return calls === 1 ? got : `the .finally() callback ran ${calls} times`;
    },
  ],
  [
    "Promise.allSettled()",
    async (started) => {
      const [outcome] = await Promise.allSettled([started]);

      return outcome.status === "rejected" ? outcome.reason : outcome.value;
    },
  ],
];

describe("a start() rejection is logged only when nobody handles the promise (#2868)", () => {
  it("the table of handling forms registers every form", () => {
    expect(HANDLES).toHaveLength(5);
  });

  it.each(HANDLES)(
    "a caller that handles it with %s gets the error, and core logs nothing",
    async (_form, handle) => {
      const { router, lines } = makeRouter();
      const thrown = new Error("the loader failed after the commit");

      failAfterCommit(router, thrown);

      const got = await handle(router.start("/"));

      await macrotask();

      expect(got).toBe(thrown);
      expect(lines).toStrictEqual([]);

      router.dispose();
    },
  );

  it("a start() nobody handles is logged once under router.start, with its error, and raises no unhandledRejection", async () => {
    const { router, lines, details } = makeRouter();
    const thrown = new Error("the loader failed after the commit");
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown): void => {
      unhandled.push(reason);
    };

    failAfterCommit(router, thrown);
    process.on("unhandledRejection", onUnhandled);

    void router.start("/");
    await macrotask();

    process.off("unhandledRejection", onUnhandled);

    expect(lines).toStrictEqual([UNEXPECTED_START]);
    expect(details).toHaveLength(1);
    expect(details[0]).toBe(thrown);
    expect(unhandled).toStrictEqual([]);

    router.dispose();
  });

  // The navigation of a start fails inside the start: one failure, and one net.
  it("a guard of the start route that throws: the caller that awaits gets the error, and core logs nothing", async () => {
    const { router, lines } = makeRouter();

    await expect(router.start("/failing")).rejects.toBe(GUARD_FAILURE);

    await macrotask();

    expect(lines).toStrictEqual([]);

    router.dispose();
  });

  it("a guard of the start route that throws in a start() nobody handles is logged once, under router.start", async () => {
    const { router, lines, details } = makeRouter();

    void router.start("/failing");
    await macrotask();

    expect(lines).toStrictEqual([UNEXPECTED_START]);
    expect(details).toHaveLength(1);
    expect(details[0]).toBe(GUARD_FAILURE);

    router.dispose();
  });

  it("a rejection core expects is not logged when nobody handles it", async () => {
    const { router, lines } = makeRouter();
    const started = router.start("/closed");

    await macrotask();

    await expect(started).rejects.toMatchObject({
      code: errorCodes.CANNOT_ACTIVATE,
    });
    expect(lines).toStrictEqual([]);

    router.dispose();
  });

  it("a handler attached after the line was written does not take it back", async () => {
    const { router, lines } = makeRouter();
    const thrown = new Error("the loader failed after the commit");

    failAfterCommit(router, thrown);

    const started = router.start("/");

    await macrotask();

    await expect(started).rejects.toBe(thrown);
    expect(lines).toStrictEqual([UNEXPECTED_START]);

    router.dispose();
  });
});
