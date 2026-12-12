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
 * - Two CONTROLs run the same steps with the bootstrap's handler taken out,
 *   then made to log: each sees what the cells assert is absent.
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

type Creator = "the bootstrap" | "the client registry";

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

/** The bootstrap with the rejection handler of `E(k)` taken out. */
const withoutTheHandler = (code: string): string =>
  code.replace("p.catch(function(){});", "");

/**
 * The side that creates the entry for `key`, read before the streamed scripts
 * run: the client registry when the page's registry already holds the key, the
 * bootstrap's `E(k)` otherwise.
 */
const creatorOf = (key: string): Creator =>
  (globalThis as { [REGISTRY_GLOBAL_KEY]?: Map<string, unknown> })[
    REGISTRY_GLOBAL_KEY
  ]?.has(key) === true
    ? "the client registry"
    : "the bootstrap";

/** The bootstrap with the rejection handler of `E(k)` made to log. */
const withALoggingHandler = (code: string): string =>
  code.replace(
    "p.catch(function(){});",
    "p.catch(function(e){console.error(e)});",
  );

/**
 * One failed deferred value, in the order a browser runs it. The entry is
 * created by the bootstrap when the error script runs before hydration, and by
 * the client registry when hydration runs first. A reader that subscribes does
 * so 20 ms after the error script, past the point where the platform reports a
 * rejection nothing handles. `createdBy` is the side that created the entry.
 * `logged` is what reaches `console.error` and
 * `console.warn` meanwhile. `settled` is what the entry's promise settles
 * with, read once the recorder is detached: the error script ran. `edit`
 * rewrites each streamed script before it runs.
 */
async function failedDeferredValue(
  creator: Creator,
  reader: Reader,
  edit: (code: string) => string = (code) => code,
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

    createdBy = creatorOf(key);

    for (const code of scripts) {
      // eslint-disable-next-line sonarjs/code-eval -- the scripts `injectDeferredScripts` streamed, run in this realm as a browser runs them
      runInThisContext(edit(code));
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

  it("CONTROL: the same steps see an entry the bootstrap creates without its handler", async () => {
    const key = "the bootstrap / never subscribes";

    await expect(
      failedDeferredValue(
        "the bootstrap",
        "never subscribes",
        withoutTheHandler,
      ),
    ).resolves.toStrictEqual({
      createdBy: "the bootstrap",
      unhandled: [`Error: ${key} failed`],
      logged: [],
      read: "nothing",
      settled: `Error: ${key} failed`,
    });
  });

  it("CONTROL: the same steps see a line the bootstrap's handler logs", async () => {
    const key = "the bootstrap / never subscribes";

    await expect(
      failedDeferredValue(
        "the bootstrap",
        "never subscribes",
        withALoggingHandler,
      ),
    ).resolves.toStrictEqual({
      createdBy: "the bootstrap",
      unhandled: [],
      logged: [`error: Error: ${key} failed`],
      read: "nothing",
      settled: `Error: ${key} failed`,
    });
  });
});
