/**
 * The plugin adopts what `~standard.validate()` answers by core's rule,
 * `adoptThenable` (#3113, class #3109): any thenable — a promise of another
 * realm, or an object with a callable `then` — is the answer of an async
 * schema, not a result. `instanceof Promise` saw a native promise only, so
 * such an answer was refused as "not a Standard Schema result" and its
 * rejection reached nobody.
 *
 * - A navigation's run refuses it as an async schema, its rejection handled
 *   and, in mode "development" without `onError`, logged.
 * - The dev `defaultSearch` check reports its rejection with `logger.warn`.
 */

import { runInNewContext } from "node:vm";

import { createRouter } from "@real-router/core";
import { afterEach, describe, expect, it, vi } from "vitest";

import { searchSchemaPlugin } from "../../src";

import type { StandardSchemaV1, StandardSchemaV1Result } from "../../src";
import type { LogCallback, Route, Router } from "@real-router/core";

const boom = new SyntaxError("Unexpected token in JSON");

// Its promise is another realm's, so `instanceof Promise` answers false.
const rejectInAnotherRealm = runInNewContext(
  "(reason) => Promise.reject(reason)",
) as (reason: unknown) => PromiseLike<never>;

const wait = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Runs `action` and lets it settle with Node's process-level fault listeners
 * — vitest's among them — swapped for a recorder.
 */
async function watchProcess(
  action: () => Promise<void> | void,
): Promise<{ unhandled: unknown[]; uncaught: unknown[] }> {
  const seen = { unhandled: [] as unknown[], uncaught: [] as unknown[] };
  const previousUnhandled = process.listeners("unhandledRejection");
  const previousUncaught = process.listeners("uncaughtException");
  const onUnhandled = (reason: unknown): void => {
    seen.unhandled.push(reason);
  };
  const onUncaught = (error: unknown): void => {
    seen.uncaught.push(error);
  };

  process.removeAllListeners("unhandledRejection");
  process.removeAllListeners("uncaughtException");
  process.on("unhandledRejection", onUnhandled);
  process.on("uncaughtException", onUncaught);

  try {
    await action();
  } finally {
    // Waited for even when `action` throws, so no rejection outlives the cell.
    await wait(20);
    process.off("unhandledRejection", onUnhandled);
    process.off("uncaughtException", onUncaught);

    for (const listener of previousUnhandled) {
      process.on("unhandledRejection", listener);
    }

    for (const listener of previousUncaught) {
      process.on("uncaughtException", listener);
    }
  }

  return seen;
}

/** A schema whose every run answers what `answer` returns. */
const answering = (answer: () => unknown): StandardSchemaV1 => ({
  "~standard": {
    version: 1,
    vendor: "probe",
    validate: () => answer() as StandardSchemaV1Result,
  },
});

/** The line the plugin logs with the error a rejected answer carries. */
const threwOn = (subject: string): string =>
  `Route "s": the schema threw on ${subject} — ~standard.validate() answered with a rejected Promise, as zod does when a transform or a refinement throws.`;

const FOREIGN: { shape: string; answer: () => unknown }[] = [
  {
    shape: "a rejected promise of another realm",
    answer: () => rejectInAnotherRealm(boom),
  },
  {
    shape: "an object whose `then` rejects",
    answer: () => ({
      // eslint-disable-next-line unicorn/no-thenable -- a thenable that is not a Promise is the answer under test
      then: (_resolve: unknown, reject: (reason: unknown) => void) => {
        reject(boom);
      },
    }),
  },
];

let router: Router | undefined;

/** What the plugin logged, under its own context. */
const pluginCalls = (callback: ReturnType<typeof vi.fn<LogCallback>>) =>
  callback.mock.calls.filter(
    ([, context]) => context === "search-schema-plugin",
  );

const routerWith = (route: Route, callback: LogCallback): Router =>
  createRouter([{ name: "home", path: "/" }, route], {
    logger: { level: "none", callbackIgnoresLevel: true, callback },
  });

describe("a navigation's run refuses any thenable the schema answers with (#3113)", () => {
  afterEach(() => {
    router?.dispose();
    router = undefined;
  });

  async function navigateWith(answer: () => unknown): Promise<{
    outcome: unknown;
    seen: { unhandled: unknown[]; uncaught: unknown[] };
    callback: ReturnType<typeof vi.fn<LogCallback>>;
  }> {
    const callback = vi.fn<LogCallback>();
    let outcome: unknown;

    router = routerWith(
      { name: "s", path: "/s?q", searchSchema: answering(answer) },
      callback,
    );
    router.usePlugin(searchSchemaPlugin({ mode: "development" }));
    await router.start("/");

    const seen = await watchProcess(async () => {
      outcome = await router!.navigate("s", {}, { q: "x" }).then(
        () => "resolved",
        (error: unknown) => error,
      );
    });

    return { outcome, seen, callback };
  }

  it.each([
    ...FOREIGN,
    {
      shape: "an object whose `then` never settles",
      // eslint-disable-next-line unicorn/no-thenable -- a thenable that is not a Promise is the answer under test
      answer: () => ({ then: () => {} }),
    },
  ])("$shape refuses the navigation as an async schema", async ({ answer }) => {
    const { outcome } = await navigateWith(answer);

    expect(outcome).toStrictEqual(
      new TypeError(
        `[search-schema-plugin] Async schema validation is not supported. Route "s" returned a Promise from ~standard.validate(). zod answers with a rejected Promise when a transform or a refinement throws; in mode "development" without onError, the plugin logs that error.`,
      ),
    );
  });

  it.each(FOREIGN)(
    "$shape leaves no rejection unhandled, and its error is logged",
    async ({ answer }) => {
      const { seen, callback } = await navigateWith(answer);

      expect(seen).toStrictEqual({ unhandled: [], uncaught: [] });
      expect(pluginCalls(callback)).toStrictEqual([
        ["error", "search-schema-plugin", threwOn("the query"), boom],
      ]);
    },
  );

  it("an answer whose `then` throws on its read refuses the navigation with that error, as the schema's own throw does", async () => {
    const { outcome, seen, callback } = await navigateWith(() => ({
      // eslint-disable-next-line unicorn/no-thenable -- a `then` that throws on its read is the answer under test
      get then(): never {
        throw boom;
      },
    }));

    expect(outcome).toBe(boom);
    expect(pluginCalls(callback)).toStrictEqual([]);
    expect(seen).toStrictEqual({ unhandled: [], uncaught: [] });
  });
});

describe("the dev defaultSearch check reports any thenable the schema answers with (#3113)", () => {
  afterEach(() => {
    router?.dispose();
    router = undefined;
  });

  it.each(FOREIGN)(
    "$shape is a warn, and leaves no rejection unhandled",
    async ({ answer }) => {
      const callback = vi.fn<LogCallback>();

      router = routerWith(
        {
          name: "s",
          path: "/s?q",
          defaultSearch: { q: "1" },
          searchSchema: answering(answer),
        },
        callback,
      );

      const seen = await watchProcess(() => {
        router!.usePlugin(searchSchemaPlugin({ mode: "development" }));
      });

      expect(seen).toStrictEqual({ unhandled: [], uncaught: [] });
      expect(pluginCalls(callback)).toStrictEqual([
        ["warn", "search-schema-plugin", threwOn("defaultSearch"), boom],
      ]);
    },
  );

  it("an answer whose `then` throws on its read is a warn with that error, as the schema's own throw is", async () => {
    const callback = vi.fn<LogCallback>();

    router = routerWith(
      {
        name: "s",
        path: "/s?q",
        defaultSearch: { q: "1" },
        searchSchema: answering(() => ({
          // eslint-disable-next-line unicorn/no-thenable -- a `then` that throws on its read is the answer under test
          get then(): never {
            throw boom;
          },
        })),
      },
      callback,
    );

    const seen = await watchProcess(() => {
      router!.usePlugin(searchSchemaPlugin({ mode: "development" }));
    });

    expect(seen).toStrictEqual({ unhandled: [], uncaught: [] });
    expect(pluginCalls(callback)).toStrictEqual([
      [
        "warn",
        "search-schema-plugin",
        'Route "s": the schema threw on defaultSearch.',
        boom,
      ],
    ]);
  });
});
