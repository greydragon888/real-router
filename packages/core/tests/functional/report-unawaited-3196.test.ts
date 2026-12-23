import { describe, expect, it, vi } from "vitest";

import { createRouter, errorCodes, RouterError } from "@real-router/core";
import { getPluginApi } from "@real-router/core/api";
import { isExpectedRejection, reportUnawaited } from "@real-router/core/utils";

import { printsAsNode } from "../helpers/nodeConsole";
import { watchProcess } from "../helpers/thenables";

/**
 * `@real-router/core/utils` publishes `start()`'s net and the predicate it
 * classifies by, so a package that hands the application a promise of its own
 * gives it `start()`'s policy without a copy (#3196, class D′ #3195).
 * `start()` takes the same function; `handled-start-rejection-2868.test.ts`
 * holds its behaviour there, and `expected-rejection-layout-authority-3196`
 * holds that the function is the one `start()` calls.
 */

const CONTEXT = "probe.load";
const MESSAGE = "Unexpected load error";

interface Logged {
  /** The package's logger, as `PluginApi` hands it out. */
  logger: ReturnType<typeof getPluginApi>["logger"];
  /** `[context] message` of every entry the router's logger wrote. */
  lines: string[];
  /** The first argument after the message, one per entry. */
  details: unknown[];
}

function pluginLogger(): Logged {
  const lines: string[] = [];
  const details: unknown[] = [];
  const router = createRouter([{ name: "home", path: "/" }], {
    logger: {
      level: "none",
      callbackIgnoresLevel: true,
      callback: (_level, context, message, detail) => {
        lines.push(`[${context}] ${message}`);
        details.push(detail);
      },
    },
  });

  return { logger: getPluginApi(router).logger, lines, details };
}

type Handle = (handed: Promise<unknown>) => Promise<unknown>;

/** The forms the declaration names; each hands back what it got. */
const HANDLES: [string, Handle][] = [
  [
    "await in a try/catch",
    async (handed) => {
      try {
        return await handed;
      } catch (error: unknown) {
        return error;
      }
    },
  ],
  [
    ".then() with a rejection handler",
    (handed) =>
      handed.then(
        (value) => value,
        (error: unknown) => error,
      ),
  ],
  [".catch()", (handed) => handed.catch((error: unknown) => error)],
  [
    ".finally(), and .catch() on what it returns",
    (handed) =>
      handed
        .finally(() => {
          /* subscribes */
        })
        .catch((error: unknown) => error),
  ],
];

describe("reportUnawaited, as `@real-router/core/utils` publishes it (#3196)", () => {
  it("a rejection nothing subscribed to is logged once, under the context and message given, and is not left unhandled", async () => {
    const { logger, lines, details } = pluginLogger();
    const thrown = new Error("loader failed");

    const seen = await watchProcess(async () => {
      void reportUnawaited(Promise.reject(thrown), logger, CONTEXT, MESSAGE);
    });

    expect({ lines, details, seen }).toStrictEqual({
      lines: [`[${CONTEXT}] ${MESSAGE}`],
      details: [thrown],
      seen: { unhandled: [], uncaught: [] },
    });
  });

  it("a rejection core expects is not logged, and is not left unhandled", async () => {
    const { logger, lines } = pluginLogger();
    const cancelled = new RouterError(errorCodes.TRANSITION_CANCELLED);

    const seen = await watchProcess(async () => {
      void reportUnawaited(Promise.reject(cancelled), logger, CONTEXT, MESSAGE);
    });

    expect({ lines, seen }).toStrictEqual({
      lines: [],
      seen: { unhandled: [], uncaught: [] },
    });
  });

  it("CONTROL — the table registers the four forms the declaration names", () => {
    expect(HANDLES).toHaveLength(4);
  });

  it.each(HANDLES)(
    "a caller that subscribes by %s before it yields gets the rejection, and nothing is logged",
    async (_form, handle) => {
      const { logger, lines } = pluginLogger();
      const thrown = new Error("loader failed");
      let got: unknown;

      const seen = await watchProcess(async () => {
        got = await handle(
          reportUnawaited(Promise.reject(thrown), logger, CONTEXT, MESSAGE),
        );
      });

      expect({ got, lines, seen }).toStrictEqual({
        got: thrown,
        lines: [],
        seen: { unhandled: [], uncaught: [] },
      });
    },
  );

  it("a subscription made after the line was written does not take it back", async () => {
    const { logger, lines } = pluginLogger();
    const thrown = new Error("loader failed");
    const handed = reportUnawaited(
      Promise.reject(thrown),
      logger,
      CONTEXT,
      MESSAGE,
    );

    await new Promise((resolve) => setTimeout(resolve, 0));
    const got = await handed.catch((error: unknown) => error);

    expect({ got, lines }).toStrictEqual({
      got: thrown,
      lines: [`[${CONTEXT}] ${MESSAGE}`],
    });
  });

  it("a source that fulfils: the promise returned fulfils with its value", async () => {
    const { logger, lines } = pluginLogger();

    const value = await reportUnawaited(
      Promise.resolve(42),
      logger,
      CONTEXT,
      MESSAGE,
    );

    expect({ value, lines }).toStrictEqual({ value: 42, lines: [] });
  });

  it("a logger whose `error` throws: the rejection goes to `console.error` with that throw, and nothing is left unhandled", async () => {
    const thrown = new Error("loader failed");
    const loggerFault = new Error("logger failed");
    const written: unknown[][] = [];

    vi.spyOn(console, "error").mockImplementation(printsAsNode(written));

    const logger = {
      error: (): void => {
        throw loggerFault;
      },
    };

    const seen = await watchProcess(async () => {
      void reportUnawaited(Promise.reject(thrown), logger, CONTEXT, MESSAGE);
    });

    expect({ written, seen }).toStrictEqual({
      written: [[`[${CONTEXT}] ${MESSAGE}`, thrown, loggerFault]],
      seen: { unhandled: [], uncaught: [] },
    });
  });

  it("a rejection whose prototype cannot be read: it goes to `console.error` with the throw, and nothing is left unhandled", async () => {
    const trapFault = new Error("trap failed");
    const unreadable = new Proxy(
      {},
      {
        getPrototypeOf: () => {
          throw trapFault;
        },
      },
    );
    const { logger, lines } = pluginLogger();
    const written: unknown[][] = [];

    vi.spyOn(console, "error").mockImplementation(printsAsNode(written));

    const seen = await watchProcess(async () => {
      void reportUnawaited(
        Promise.reject(unreadable),
        logger,
        CONTEXT,
        MESSAGE,
      );
    });

    // A deep comparison asks the proxy for its prototype, so it is compared by
    // identity.
    const byIdentity = (values: unknown[]): unknown[] =>
      values.map((value) => (value === unreadable ? "the rejection" : value));

    expect({
      lines,
      written: written.map((call) => byIdentity(call)),
      unhandled: byIdentity(seen.unhandled),
      uncaught: byIdentity(seen.uncaught),
    }).toStrictEqual({
      lines: [],
      written: [[`[${CONTEXT}] ${MESSAGE}`, "the rejection", trapFault]],
      unhandled: [],
      uncaught: [],
    });
  });

  it("no `console` at all: a report that throws is dropped, and nothing is left unhandled", async () => {
    const original = globalThis.console;
    const logger = {
      error: (): void => {
        throw new Error("logger failed");
      },
    };

    // @ts-expect-error - Testing runtime behavior
    delete globalThis.console;

    try {
      const seen = await watchProcess(async () => {
        void reportUnawaited(
          Promise.reject(new Error("loader failed")),
          logger,
          CONTEXT,
          MESSAGE,
        );
      });

      expect(seen).toStrictEqual({ unhandled: [], uncaught: [] });
    } finally {
      globalThis.console = original;
    }
  });

  it("a `console.error` that is not a function: a report that throws is dropped, and nothing is left unhandled", async () => {
    const original = console.error;
    const logger = {
      error: (): void => {
        throw new Error("logger failed");
      },
    };

    // @ts-expect-error - Testing runtime behavior
    console.error = "not a function";

    try {
      const seen = await watchProcess(async () => {
        void reportUnawaited(
          Promise.reject(new Error("loader failed")),
          logger,
          CONTEXT,
          MESSAGE,
        );
      });

      expect(seen).toStrictEqual({ unhandled: [], uncaught: [] });
    } finally {
      console.error = original;
    }
  });
});

describe("isExpectedRejection, as `@real-router/core/utils` publishes it (#3196)", () => {
  it("a RouterError core expects answers true", () => {
    expect(
      isExpectedRejection(new RouterError(errorCodes.TRANSITION_CANCELLED)),
    ).toBe(true);
  });

  it("a RouterError of a code core does not expect answers false", () => {
    expect(
      isExpectedRejection(new RouterError(errorCodes.TRANSITION_ERR)),
    ).toBe(false);
  });

  it("anything but a RouterError answers false, an object that carries an expected code included", () => {
    const answers = [
      new Error(errorCodes.TRANSITION_CANCELLED),
      { code: errorCodes.TRANSITION_CANCELLED },
      Object.assign(new Error("lookalike"), {
        code: errorCodes.TRANSITION_CANCELLED,
      }),
      errorCodes.TRANSITION_CANCELLED,
      undefined,
      null,
    ].map((value) => isExpectedRejection(value));

    expect(answers).toStrictEqual([false, false, false, false, false, false]);
  });
});
