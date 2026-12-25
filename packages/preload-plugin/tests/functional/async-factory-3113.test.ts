/**
 * A route's `preload` takes a FACTORY, `(router, getDependency) => preloadFn`,
 * and an async function written in its place answers a thenable instead of
 * the preload function (#3113, class #3109). The plugin refuses that answer as
 * it refuses a factory that throws — silently, the preload does not run, and
 * the factory is asked again on the next hover — and consumes the thenable,
 * its rejection's reason dropped. What a preload function returns is adopted
 * by the same rule: a thenable is consumed, and a `then` or a `constructor`
 * that throws on its read raises nothing from the hover.
 */

import { describe, afterEach, it, expect } from "vitest";

import { preloadPluginFactory } from "@real-router/preload-plugin";

import {
  createAnchor,
  createTestRouter,
  fireMouseOver,
  rejectInAnotherRealm,
  setupUrlToPath,
  thenableWith,
  wait,
  watchProcess,
} from "../helpers/testUtils";

import type { PreloadFnFactory } from "@real-router/preload-plugin";

const boom = new Error("factory body failed");

describe("an async function written in place of a preload factory (#3113)", () => {
  let cleanup: (() => void) | undefined;

  afterEach(() => {
    cleanup?.();
    cleanup = undefined;
    document.body.innerHTML = "";
  });

  /**
   * Hovers a link to `a`, whose `preload` is `factory`, `hovers` times, and
   * answers how often the factory was called.
   */
  async function hoverWith(
    factory: unknown,
    hovers = 1,
  ): Promise<{
    calls: number;
    seen: { unhandled: unknown[]; uncaught: unknown[] };
  }> {
    let calls = 0;
    const counted = (...args: Parameters<PreloadFnFactory>): unknown => {
      calls += 1;

      return (factory as (...args: Parameters<PreloadFnFactory>) => unknown)(
        ...args,
      );
    };
    const { router } = createTestRouter([
      { name: "home", path: "/" },
      { name: "a", path: "/a", preload: counted as PreloadFnFactory },
    ]);

    setupUrlToPath(router);
    cleanup = router.usePlugin(
      preloadPluginFactory({ delay: 1, networkAware: false }),
    );
    await router.start("/");

    const seen = await watchProcess(async () => {
      for (let hover = 0; hover < hovers; hover++) {
        const anchor = createAnchor("/a");

        fireMouseOver(anchor);
        await wait(5);
        fireMouseOver(document.body);
        anchor.remove();
      }
    });

    router.stop();

    return { calls, seen };
  }

  it.each<{ shape: string; factory: () => unknown }>([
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
  ])("$shape leaves no rejection unhandled", async ({ factory }) => {
    const { seen } = await hoverWith(factory);

    expect(seen).toStrictEqual({ unhandled: [], uncaught: [] });
  });

  it("the refusal is not cached: the next hover calls the factory again", async () => {
    const { calls } = await hoverWith(async () => {
      throw boom;
    }, 2);

    expect(calls).toBe(2);
  });

  it("a factory's answer whose `then` throws on its read is refused as a factory's throw is: not cached, and nothing raised", async () => {
    const reported: unknown[] = [];
    const onError = (event: ErrorEvent): void => {
      reported.push(event.error);
      event.preventDefault();
    };

    globalThis.addEventListener("error", onError);

    try {
      const { calls, seen } = await hoverWith(
        () => ({
          // eslint-disable-next-line unicorn/no-thenable -- a `then` that throws on its read is the answer under test
          get then(): never {
            throw boom;
          },
        }),
        2,
      );

      expect({ calls, reported }).toStrictEqual({ calls: 2, reported: [] });
      expect(seen).toStrictEqual({ unhandled: [], uncaught: [] });
    } finally {
      globalThis.removeEventListener("error", onError);
    }
  });

  it("CONTROL — a factory that answers a function compiles once, and the function runs on each hover", async () => {
    let ran = 0;
    const { calls, seen } = await hoverWith(
      () => () => {
        ran += 1;

        return Promise.resolve();
      },
      2,
    );

    expect({ calls, ran }).toStrictEqual({ calls: 1, ran: 2 });
    expect(seen).toStrictEqual({ unhandled: [], uncaught: [] });
  });

  it("a preload the factory answers is not read: a function with a callable `then` of its own compiles, and runs", async () => {
    let ran = 0;
    let reads = 0;
    const preload = (): Promise<void> => {
      ran += 1;

      return Promise.resolve();
    };

    // eslint-disable-next-line unicorn/no-thenable -- a function's own `then` is the slot under test
    Object.defineProperty(preload, "then", {
      get() {
        reads += 1;

        return () => {};
      },
    });

    const { calls, seen } = await hoverWith(() => preload);

    expect({ calls, ran, reads }).toStrictEqual({
      calls: 1,
      ran: 1,
      reads: 0,
    });
    expect(seen).toStrictEqual({ unhandled: [], uncaught: [] });
  });
});

describe("what a preload function returns is adopted by core's rule (#3113)", () => {
  let cleanup: (() => void) | undefined;

  afterEach(() => {
    cleanup?.();
    cleanup = undefined;
    document.body.innerHTML = "";
  });

  /**
   * Hovers a link to `a` once, whose preload function returns what `answer`
   * returns, and answers how often that function ran.
   */
  async function hoverReturning(answer: () => unknown): Promise<{
    ran: number;
    seen: { unhandled: unknown[]; uncaught: unknown[] };
  }> {
    let ran = 0;
    const { router } = createTestRouter([
      { name: "home", path: "/" },
      {
        name: "a",
        path: "/a",
        preload: () => () => {
          ran += 1;

          return answer() as Promise<unknown>;
        },
      },
    ]);

    setupUrlToPath(router);
    cleanup = router.usePlugin(
      preloadPluginFactory({ delay: 1, networkAware: false }),
    );
    await router.start("/");

    const seen = await watchProcess(async () => {
      fireMouseOver(createAnchor("/a"));
      await wait(5);
    });

    router.stop();

    return { ran, seen };
  }

  it.each([
    { shape: "a rejected promise", answer: () => Promise.reject(boom) },
    {
      shape: "a rejected promise of another realm",
      answer: () => rejectInAnotherRealm(boom),
    },
    {
      shape: "an object whose `then` rejects",
      answer: () =>
        thenableWith((_resolve, reject) => {
          reject(boom);
        }),
    },
  ])("$shape leaves no rejection unhandled", async ({ answer }) => {
    await expect(hoverReturning(answer)).resolves.toStrictEqual({
      ran: 1,
      seen: { unhandled: [], uncaught: [] },
    });
  });

  it("a promise whose `constructor` throws on its read raises nothing from the hover", async () => {
    let reads = 0;
    const answer = Promise.resolve();

    void Object.defineProperty(answer, "constructor", {
      get() {
        reads += 1;

        throw boom;
      },
    });

    const outcome = await hoverReturning(() => answer);

    expect({ ...outcome, reads }).toStrictEqual({
      ran: 1,
      reads: 1,
      seen: { unhandled: [], uncaught: [] },
    });
  });

  it("a return whose `then` throws on its read raises nothing from the hover", async () => {
    let reads = 0;

    const outcome = await hoverReturning(() => ({
      // eslint-disable-next-line unicorn/no-thenable -- a `then` that throws on its read is the return under test
      get then(): never {
        reads += 1;

        throw boom;
      },
    }));

    expect({ ...outcome, reads }).toStrictEqual({
      ran: 1,
      reads: 1,
      seen: { unhandled: [], uncaught: [] },
    });
  });
});
