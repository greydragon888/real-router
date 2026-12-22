/**
 * `shared/ssr` and the server helper adopt what application code returns by
 * core's rule, `adoptThenable` (#3113, class #3109): one read of `then`, and
 * a thenable is consumed on every path.
 *
 * - A loader entry takes a FACTORY, `(router, getDependency) => loader`. An
 *   async function written in its place answers a thenable: `usePlugin`
 *   refuses it at the factory's call with a `TypeError`, and the thenable is
 *   consumed, its rejection's reason dropped. A function answered is the
 *   loader, and is not read.
 * - `defer()` reads a deferred value's `then` once and calls what it read, so
 *   its check and its subscription see one answer.
 * - `injectDeferredScripts` adopts each value through the same function.
 */

import { runInNewContext } from "node:vm";

import { createRouter } from "@real-router/core";
import { afterEach, describe, expect, it, vi } from "vitest";

import { defer, ssrDataPluginFactory } from "@real-router/ssr-data-plugin";
import { injectDeferredScripts } from "@real-router/ssr-data-plugin/server";

import type { Router } from "@real-router/core";
import type { DataLoaderFactoryMap } from "@real-router/ssr-data-plugin";

const boom = new Error("factory body failed");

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

const thenableWith = (
  settle: (
    resolve: (value: unknown) => void,
    reject: (reason: unknown) => void,
  ) => void,
): PromiseLike<never> =>
  // eslint-disable-next-line unicorn/no-thenable -- a thenable that is not a Promise is the value under test
  ({ then: settle }) as unknown as PromiseLike<never>;

/** A native promise whose own `then` answers what `answer` does on read `n`. */
function withThen<T>(
  promise: Promise<T>,
  answer: (read: number) => unknown,
): { promise: Promise<T>; reads: () => number } {
  let reads = 0;

  // eslint-disable-next-line unicorn/no-thenable -- the `then` slot is the subject under test
  void Object.defineProperty(promise, "then", {
    get() {
      reads += 1;

      return answer(reads);
    },
  });

  return { promise, reads: () => reads };
}

describe("an async function written in place of a loader factory (#3113)", () => {
  let router: Router;

  afterEach(() => {
    router.dispose();
  });

  const register = (factory: unknown): void => {
    router = createRouter([
      { name: "home", path: "/" },
      { name: "a", path: "/a" },
    ]);
    router.usePlugin(
      ssrDataPluginFactory({ a: factory as DataLoaderFactoryMap[string] }),
    );
  };

  const REJECTING: { shape: string; factory: () => unknown }[] = [
    {
      shape: "an async function that throws",
      factory: async () => {
        throw boom;
      },
    },
    {
      shape: "a function answering a rejected promise of another realm",
      factory: () => rejectInAnotherRealm(boom),
    },
    {
      shape: "a function answering an object whose `then` rejects",
      factory: () =>
        thenableWith((_resolve, reject) => {
          reject(boom);
        }),
    },
  ];

  it.each(REJECTING)(
    "$shape leaves no rejection unhandled",
    async ({ factory }) => {
      const seen = await watchProcess(() => {
        expect(() => {
          register(factory);
        }).toThrow(TypeError);
      });

      expect(seen).toStrictEqual({ unhandled: [], uncaught: [] });
    },
  );

  it.each([
    ...REJECTING,
    {
      shape: "an async function that resolves a loader",
      factory: async () => async () => "data",
    },
  ])(
    "$shape is refused at the factory's call, as an async factory",
    async ({ factory }) => {
      const seen = await watchProcess(() => {
        expect(() => {
          register(factory);
        }).toThrow(
          new TypeError(
            `[@real-router/ssr-data-plugin] Async loader factories are not supported: the factory for route "a" returned a thenable. A loader factory returns its loader synchronously; an async loader is the function it returns.`,
          ),
        );
      });

      expect(seen).toStrictEqual({ unhandled: [], uncaught: [] });
    },
  );

  it("CONTROL — a factory that answers a non-function, non-thenable value keeps its refusal", () => {
    expect(() => {
      register(() => 42);
    }).toThrow(
      new TypeError(
        `[@real-router/ssr-data-plugin] factory for route "a" must return a function`,
      ),
    );
  });

  it("a factory's answer whose `then` throws on its read is refused with that error", () => {
    expect(() => {
      register(() => ({
        // eslint-disable-next-line unicorn/no-thenable -- a `then` that throws on its read is the answer under test
        get then(): never {
          throw boom;
        },
      }));
    }).toThrow(boom);
  });

  it("a loader the factory answers is not read: a function with a callable `then` of its own registers, and loads", async () => {
    let reads = 0;
    const loader = (): string => "data";

    // eslint-disable-next-line unicorn/no-thenable -- a function's own `then` is the slot under test
    Object.defineProperty(loader, "then", {
      get() {
        reads += 1;

        return () => {};
      },
    });

    register(() => loader);
    const state = await router.start("/a");

    expect({ data: state.context.data, reads }).toStrictEqual({
      data: "data",
      reads: 0,
    });
  });
});

describe("defer() reads a deferred value's `then` once (#3113)", () => {
  it("reads `then` exactly once", () => {
    const { promise, reads } = withThen(
      Promise.resolve("v"),
      () => Promise.prototype.then,
    );

    defer({ critical: 0, deferred: { k: promise } });

    expect(reads()).toBe(1);
  });

  it("a `then` that answers no function on its second read is still adopted, and its rejection handled", async () => {
    const { promise } = withThen(Promise.reject(boom), (read) =>
      read === 1 ? Promise.prototype.then : undefined,
    );
    let shipped: unknown;

    const seen = await watchProcess(() => {
      shipped = defer({ critical: 0, deferred: { k: promise } }).deferred.k;
    });

    expect(shipped).toBe(promise);
    expect(seen).toStrictEqual({ unhandled: [], uncaught: [] });
  });

  it("CONTROL — a function with a callable `then` is refused unread", () => {
    let reads = 0;
    const callable = (): void => {};

    // eslint-disable-next-line unicorn/no-thenable -- a callable thenable is the value under test
    Object.defineProperty(callable, "then", {
      get() {
        reads += 1;

        return (resolve: (value: unknown) => void) => {
          resolve("fn");
        };
      },
    });

    expect(() =>
      defer({
        critical: 0,
        deferred: { k: callable as unknown as Promise<unknown> },
      }),
    ).toThrow("[defer] `deferred.k` must be a Promise (got function)");
    expect(reads).toBe(0);
  });
});

describe("injectDeferredScripts adopts each deferred value by core's rule (#3113)", () => {
  const html = (): ReadableStream<Uint8Array> =>
    new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode("<p>"));
        controller.close();
      },
    });

  const streamWith = (value: unknown): Promise<string> =>
    readAll(
      injectDeferredScripts(
        html(),
        { k: value as Promise<unknown> },
        { bootstrap: false },
      ),
    );

  async function readAll(stream: ReadableStream<Uint8Array>): Promise<string> {
    const reader = stream.getReader();
    const decoder = new TextDecoder();
    let out = "";

    for (;;) {
      const { done, value: chunk } = await reader.read();

      if (done) {
        return out;
      }

      out += decoder.decode(chunk);
    }
  }

  // `Promise.prototype.then` reads the promise's `constructor`, so its throw is
  // a throw of `then`: the value settles as that error.
  it("a promise whose `constructor` throws on its read settles as an error, and the stream completes", async () => {
    const promise = Promise.resolve("c");

    void Object.defineProperty(promise, "constructor", {
      get() {
        throw boom;
      },
    });

    await expect(streamWith(promise)).resolves.toContain(
      String.raw`__rrDeferError__("k","{\"name\":\"Error\",\"message\":\"factory body failed\"}")`,
    );
  });

  it("a value whose `then` throws on its read settles as an error, once", async () => {
    // eslint-disable-next-line unicorn/no-thenable -- a `then` that throws on its read is the value under test
    const unreadable = Object.defineProperty({}, "then", {
      get() {
        throw boom;
      },
    });

    const out = await streamWith(unreadable);

    expect(out.match(/__rrDefer(?:Error)?__\("k"/g)).toStrictEqual([
      '__rrDeferError__("k"',
    ]);
    expect(out).toContain(
      String.raw`__rrDeferError__("k","{\"name\":\"Error\",\"message\":\"factory body failed\"}")`,
    );
  });

  it("CONTROL — a value that is not a thenable settles as itself, inside the call", async () => {
    const serialize = vi.fn((value: unknown) => JSON.stringify(value));
    const stream = injectDeferredScripts(
      html(),
      { k: 42 as unknown as Promise<unknown> },
      { bootstrap: false, serialize },
    );

    // A thenable settles on a later job, so the serializer has not seen it yet.
    expect(serialize.mock.calls).toStrictEqual([[42]]);
    await expect(readAll(stream)).resolves.toContain('__rrDefer__("k","42")');
  });
});
