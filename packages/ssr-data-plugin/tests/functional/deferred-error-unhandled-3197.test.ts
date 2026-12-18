/**
 * A deferred value that fails reaches the page as the `__rrDeferError__(key,
 * json)` script `injectDeferredScripts` streams, and it rejects the registry
 * entry's promise — the promise `useDeferred(key)` hands to a component
 * (#3197, class D′ #3195). That promise has a handler from the moment it is
 * created: in the bootstrap's `E(k)` when the error script runs first, in
 * `ensureRegistryPromise` when hydration does.
 *
 * - No rejection is left unhandled and nothing is logged, whether a component
 *   reads the key later or never.
 * - A reader that subscribes later still gets the `Error`.
 * - Each cell checks which side created the entry: the registry holds the key
 *   before the streamed scripts run only when hydration came first.
 * - Two CONTROLs run the same steps over an entry the page holds before the
 *   scripts run, which `E(k)` takes over: its promise has no handler in one
 *   and a handler that logs in the other. Each sees what the cells assert is
 *   absent, whatever the bootstrap's own handler is.
 */

import { runInThisContext } from "node:vm";

import { createRouter } from "@real-router/core";
import { hydrateRouter } from "@real-router/ssr-utils";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ssrDataPluginFactory } from "../../src";
import { injectDeferredScripts } from "../../src/server";
import {
  __resetRegistryForTests,
  ensureRegistryPromise,
  REGISTRY_GLOBAL_KEY,
} from "../../src/shared-ssr/deferRegistryClient";

import type { Router } from "@real-router/core";

const wait = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

const describeReason = (reason: unknown): string =>
  reason instanceof Error
    ? `${reason.name}: ${reason.message}`
    : String(reason);

/**
 * Runs `action` with Node's `unhandledRejection` listeners — vitest's among
 * them — swapped for a recorder, and returns what it recorded 20 ms after
 * `action` settles.
 */
async function unhandledDuring(
  action: () => Promise<void> | void,
): Promise<string[]> {
  const unhandled: string[] = [];
  const previous = process.listeners("unhandledRejection");
  const onUnhandled = (reason: unknown): void => {
    unhandled.push(describeReason(reason));
  };

  process.removeAllListeners("unhandledRejection");
  process.on("unhandledRejection", onUnhandled);

  try {
    await action();
  } finally {
    await wait(20);
    process.off("unhandledRejection", onUnhandled);

    for (const listener of previous) {
      process.on("unhandledRejection", listener);
    }
  }

  return unhandled;
}

/** The script bodies `injectDeferredScripts` streams for one deferred value. */
async function streamedScripts(
  key: string,
  value: Promise<unknown>,
): Promise<string[]> {
  const html = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new TextEncoder().encode("<div id=root></div>"));
      controller.close();
    },
  });
  const text = await new Response(
    injectDeferredScripts(html, { [key]: value }),
  ).text();

  return [...text.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(
    ([, code]) => code,
  );
}

/** A client router hydrated from the state a server serialised for `key`. */
async function hydratedClient(key: string): Promise<Router> {
  const router = createRouter([{ name: "product", path: "/product/:id" }]);

  router.usePlugin(ssrDataPluginFactory({ product: () => () => ({}) }));
  await hydrateRouter(
    router,
    JSON.stringify({
      name: "product",
      params: { id: "1" },
      search: {},
      path: "/product/1",
      context: { data: {}, ssrDataDeferredKeys: [key] },
    }),
  );

  return router;
}

type Creator =
  | "the bootstrap"
  | "the client registry"
  | "an entry without a handler"
  | "an entry whose handler logs";

type Seeded = Extract<
  Creator,
  "an entry without a handler" | "an entry whose handler logs"
>;

type Reader = "subscribes later" | "never subscribes";

interface Outcome {
  readonly createdBy: string;
  readonly unhandled: readonly string[];
  readonly logged: readonly string[];
  readonly read: string;
  readonly settled: string;
}

/** What `promise` settles with, as a cell prints it. */
const settlementOf = (promise: Promise<unknown>): Promise<string> =>
  promise.then(() => "a value", describeReason);

/** The page's registry, as the bootstrap and the client registry share it. */
const pageRegistry = (): Map<string, object> | undefined =>
  (globalThis as { [REGISTRY_GLOBAL_KEY]?: Map<string, object> })[
    REGISTRY_GLOBAL_KEY
  ];

/** The entries a CONTROL put in the page's registry, by what it put. */
const SEEDED = new WeakMap<object, Seeded>();

/**
 * Puts an entry for `key` in the page's registry, shaped as `E(k)` builds
 * one, so the error script settles the entry's promise rather than one of its
 * own.
 */
function seed(key: string, creator: Seeded): void {
  let reject!: (error: unknown) => void;
  const promise = new Promise<unknown>((_resolve, fail) => {
    reject = fail;
  });

  if (creator === "an entry whose handler logs") {
    promise.catch((error: unknown) => {
      console.error(error);
    });
  }

  const entry = { promise, resolve: () => undefined, reject };
  const registry = pageRegistry() ?? new Map<string, object>();

  SEEDED.set(entry, creator);
  registry.set(key, entry);
  (globalThis as { [REGISTRY_GLOBAL_KEY]?: Map<string, object> })[
    REGISTRY_GLOBAL_KEY
  ] = registry;
}

/**
 * The side that creates the entry for `key`, read before the streamed scripts
 * run: the bootstrap's `E(k)` when the page's registry lacks the key, a
 * CONTROL when the entry is one it put there, the client registry otherwise.
 */
function creatorOf(key: string): Creator {
  const entry = pageRegistry()?.get(key);

  if (entry === undefined) {
    return "the bootstrap";
  }

  return SEEDED.get(entry) ?? "the client registry";
}

/**
 * One failed deferred value, in the order a browser runs it. The entry is
 * created by the bootstrap when the error script runs before hydration, and by
 * the client registry when hydration runs first. A reader that subscribes does
 * so 20 ms after the error script, past the point where the platform reports a
 * rejection nothing handles. `createdBy` is the side that created the entry.
 * `logged` is what reaches `console.error` and
 * `console.warn` meanwhile. `settled` is what the entry's promise settles
 * with, read once the recorder is detached: the error script ran.
 */
async function failedDeferredValue(
  creator: Creator,
  reader: Reader,
): Promise<Outcome> {
  const key = `${creator} / ${reader}`;
  const scripts = await streamedScripts(
    key,
    Promise.reject(new Error(`${key} failed`)),
  );
  const logged: string[] = [];

  for (const method of ["error", "warn"] as const) {
    vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
      logged.push(
        `${method}: ${args.map((arg) => describeReason(arg)).join(" ")}`,
      );
    });
  }

  let read = "nothing";
  let createdBy = "nobody";

  const unhandled = await unhandledDuring(async () => {
    let router =
      creator === "the client registry" ? await hydratedClient(key) : undefined;

    if (creator !== "the bootstrap" && creator !== "the client registry") {
      seed(key, creator);
    }

    createdBy = creatorOf(key);

    for (const code of scripts) {
      // eslint-disable-next-line sonarjs/code-eval -- the scripts `injectDeferredScripts` streamed, run in this realm as a browser runs them
      runInThisContext(code);
    }

    await wait(20);

    if (reader === "subscribes later") {
      router ??= await hydratedClient(key);
      router.getState()?.context.ssrDataDeferred?.[key]?.then(
        () => {
          read = "a value";
        },
        (error: unknown) => {
          read = describeReason(error);
        },
      );
    }
  });

  return {
    createdBy,
    unhandled,
    logged,
    read,
    settled: await settlementOf(ensureRegistryPromise(key)),
  };
}

describe("a deferred value that fails, on the client (#3197)", () => {
  afterEach(() => {
    __resetRegistryForTests();
  });

  it.each([
    ["the bootstrap", "subscribes later"],
    ["the bootstrap", "never subscribes"],
    ["the client registry", "subscribes later"],
    ["the client registry", "never subscribes"],
  ] as const)(
    "an entry %s creates, a reader that %s: nothing is left unhandled or logged",
    async (creator, reader) => {
      const key = `${creator} / ${reader}`;

      await expect(failedDeferredValue(creator, reader)).resolves.toStrictEqual(
        {
          createdBy: creator,
          unhandled: [],
          logged: [],
          read:
            reader === "subscribes later" ? `Error: ${key} failed` : "nothing",
          settled: `Error: ${key} failed`,
        },
      );
    },
  );

  it("CONTROL: the same steps see an entry whose promise has no handler", async () => {
    const key = "an entry without a handler / never subscribes";

    await expect(
      failedDeferredValue("an entry without a handler", "never subscribes"),
    ).resolves.toStrictEqual({
      createdBy: "an entry without a handler",
      unhandled: [`Error: ${key} failed`],
      logged: [],
      read: "nothing",
      settled: `Error: ${key} failed`,
    });
  });

  it("CONTROL: the same steps see a line an entry's handler logs", async () => {
    const key = "an entry whose handler logs / never subscribes";

    await expect(
      failedDeferredValue("an entry whose handler logs", "never subscribes"),
    ).resolves.toStrictEqual({
      createdBy: "an entry whose handler logs",
      unhandled: [],
      logged: [`error: Error: ${key} failed`],
      read: "nothing",
      settled: `Error: ${key} failed`,
    });
  });
});
