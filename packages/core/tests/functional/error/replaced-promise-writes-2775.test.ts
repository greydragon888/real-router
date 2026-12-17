import { describe, expect, it, vi } from "vitest";

import { createRouter } from "@real-router/core";

import { writeLikeTools } from "../../helpers/toolWrites";

/**
 * A global `Promise` that writes into what it handles still gets core's
 * rejections with their code (#2775). Bluebird is the measured case, and it
 * writes into two things:
 *
 * - its own instances, whose state lives in their fields — so a promise core
 *   shares and freezes cannot be handled by it once core built that promise
 *   with it;
 * - a rejection value, under long stack traces — so an error core closed
 *   throws in its hands.
 *
 * A cell that evaluates core again installs the replacement first, undoes it,
 * and only then creates the router: what is under test is what core captures
 * while its modules are evaluated.
 */

type Core = typeof import("@real-router/core");

type Api = typeof import("@real-router/core/api");

const NativePromise = Promise;

type Reaction = ((value: unknown) => unknown) | null | undefined;

/** Keeps its state in a field of the instance: every handler writes it. */
class KeepsStateInFields<T> extends NativePromise<T> {
  handlers = 0;

  // eslint-disable-next-line unicorn/no-thenable -- a promise class's own `then`
  override then<R1 = T, R2 = never>(
    onFulfilled?: ((value: T) => R1 | PromiseLike<R1>) | null,
    onRejected?: ((reason: unknown) => R2 | PromiseLike<R2>) | null,
  ): Promise<R1 | R2> {
    this.handlers += 1;

    return super.then(onFulfilled, onRejected);
  }
}

/** Writes into a rejection value that is an object, as long stack traces do. */
function tag(reason: unknown): void {
  if (typeof reason === "object" && reason !== null) {
    writeLikeTools(reason);
  }
}

/** Writes into every rejection value it creates or hands to a handler. */
class WritesIntoRejections<T> extends NativePromise<T> {
  static override reject<R = never>(reason?: unknown): Promise<R> {
    tag(reason);

    return super.reject<R>(reason);
  }

  // eslint-disable-next-line unicorn/no-thenable -- a promise class's own `then`
  override then<R1 = T, R2 = never>(
    onFulfilled?: ((value: T) => R1 | PromiseLike<R1>) | null,
    onRejected?: ((reason: unknown) => R2 | PromiseLike<R2>) | null,
  ): Promise<R1 | R2> {
    const handle: Reaction =
      onRejected &&
      ((reason: unknown) => {
        tag(reason);

        return onRejected(reason);
      });

    return super.then(onFulfilled, handle as typeof onRejected);
  }
}

const ROUTES = [
  { name: "home", path: "/" },
  { name: "other", path: "/other" },
  { name: "denied", path: "/denied", canActivate: () => () => false },
];

/** Runs `run` with `replacement` as the global `Promise`, and puts it back. */
function underGlobal<T>(replacement: PromiseConstructor, run: () => T): T {
  const Platform = Promise;

  globalThis.Promise = replacement;

  try {
    return run();
  } finally {
    globalThis.Promise = Platform;
  }
}

/** Evaluates core again under `replacement` as the global `Promise`. */
async function loadCoreUnder(
  replacement: PromiseConstructor,
): Promise<[Core, Api]> {
  const Platform = Promise;
  let loaded: [Core, Api, typeof import("../../helpers/promiseAtLoad.js")];

  vi.resetModules();
  globalThis.Promise = replacement;

  try {
    loaded = [
      await import("@real-router/core"),
      await import("@real-router/core/api"),
      await import("../../helpers/promiseAtLoad.js"),
    ];
  } finally {
    globalThis.Promise = Platform;
  }

  // CONTROL: core was evaluated again rather than handed back from the cache,
  // and the replacement was the global name while modules were evaluated.
  expect(loaded[0].createRouter).not.toBe(createRouter);
  expect(loaded[2].promiseAtLoad).toBe(replacement);

  return [loaded[0], loaded[1]];
}

/** What a navigation's promise settles with: a code, or the error's text. */
async function outcomeOf(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;

    return "resolved";
  } catch (error) {
    const { code, name, message } = error as {
      code?: unknown;
      name?: unknown;
      message?: unknown;
    };

    return typeof code === "string"
      ? code
      : `${String(name)}: ${String(message)}`;
  }
}

/** The three cached refusals, `start()`'s shared one and two built per call. */
async function refusals(
  [core, api]: [Core, Api],
  replacement: PromiseConstructor,
): Promise<string[]> {
  const router = core.createRouter(ROUTES);
  const beforeStart = underGlobal(replacement, () => router.navigate("home"));
  let beforeCommit: Promise<unknown> | undefined;
  const removeInterceptor = api
    .getPluginApi(router)
    .addInterceptor("start", (next, path) => {
      // The boot window: the start navigation has not committed yet.
      beforeCommit = underGlobal(replacement, () => router.navigate("home"));

      return next(path);
    });

  await underGlobal(replacement, () => router.start("/"));
  removeInterceptor();

  const after = underGlobal(replacement, () => [
    router.navigate("home"),
    router.navigate("denied"),
    router.navigate("nope"),
    router.start("/"),
  ]);
  const outcomes = [
    await outcomeOf(beforeStart),
    await outcomeOf(beforeCommit ?? Promise.resolve("no boot window")),
    ...(await Promise.all(after.map((promise) => outcomeOf(promise)))),
  ];

  router.dispose();

  return outcomes;
}

describe("a global Promise that writes into what it handles (#2775)", () => {
  it("one keeping its state in its instances, installed before core loads", async () => {
    const loaded = await loadCoreUnder(KeepsStateInFields);
    const { errorCodes } = loaded[0];

    await expect(
      refusals(loaded, KeepsStateInFields as unknown as PromiseConstructor),
    ).resolves.toStrictEqual([
      errorCodes.ROUTER_NOT_STARTED,
      errorCodes.ROUTER_NOT_STARTED,
      errorCodes.SAME_STATES,
      errorCodes.CANNOT_ACTIVATE,
      errorCodes.ROUTE_NOT_FOUND,
      errorCodes.ROUTER_ALREADY_STARTED,
    ]);
  });

  it("one writing into rejection values, installed before core loads", async () => {
    const loaded = await loadCoreUnder(WritesIntoRejections);
    const { errorCodes } = loaded[0];

    await expect(
      refusals(loaded, WritesIntoRejections as unknown as PromiseConstructor),
    ).resolves.toStrictEqual([
      errorCodes.ROUTER_NOT_STARTED,
      errorCodes.ROUTER_NOT_STARTED,
      errorCodes.SAME_STATES,
      errorCodes.CANNOT_ACTIVATE,
      errorCodes.ROUTE_NOT_FOUND,
      errorCodes.ROUTER_ALREADY_STARTED,
    ]);
  });

  it("one writing into rejection values, installed after core loads", async () => {
    const loaded = await loadCoreUnder(NativePromise);
    const { errorCodes } = loaded[0];

    await expect(
      refusals(loaded, WritesIntoRejections as unknown as PromiseConstructor),
    ).resolves.toStrictEqual([
      errorCodes.ROUTER_NOT_STARTED,
      errorCodes.ROUTER_NOT_STARTED,
      errorCodes.SAME_STATES,
      errorCodes.CANNOT_ACTIVATE,
      errorCodes.ROUTE_NOT_FOUND,
      errorCodes.ROUTER_ALREADY_STARTED,
    ]);
  });

  it("CONTROL: the platform's Promise, the same refusals", async () => {
    const loaded = await loadCoreUnder(NativePromise);
    const { errorCodes } = loaded[0];

    await expect(refusals(loaded, NativePromise)).resolves.toStrictEqual([
      errorCodes.ROUTER_NOT_STARTED,
      errorCodes.ROUTER_NOT_STARTED,
      errorCodes.SAME_STATES,
      errorCodes.CANNOT_ACTIVATE,
      errorCodes.ROUTE_NOT_FOUND,
      errorCodes.ROUTER_ALREADY_STARTED,
    ]);
  });
});
