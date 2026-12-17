import { describe, expect, it, vi } from "vitest";

import { createRouter } from "@real-router/core";

import { watchProcess } from "../../../helpers/thenables";

import type { Router } from "@real-router/core";

/**
 * Core takes its own promises for the engine's, not for whatever the global
 * name `Promise` holds (#3106):
 *
 * - a global `Promise` installed before core loads reaches the promise
 *   `start()` returns only where it reaches `IntrinsicPromise`, whose docblock
 *   in `src/utils/thenable.ts` names where that is;
 * - where it does — a polyfill that makes a native promise's `constructor`
 *   resolve to its own class — `start()` still settles and leaves no rejection
 *   unhandled;
 * - a global replaced at the call decides the class of what `navigate()`
 *   returns, and nothing else: a rejection nobody handles is suppressed, and a
 *   `subscribeLeave` rejection still fails the navigation.
 *
 * A cell that evaluates core again installs the replacement first, undoes it,
 * and only then creates the router: what is under test is what core captures
 * while its modules are evaluated.
 */

type Core = typeof import("@real-router/core");
type Api = typeof import("@real-router/core/api");
type Utils = typeof import("@real-router/core/utils");

type Executor<T> = (
  resolve: (value: T | PromiseLike<T>) => void,
  reject: (reason?: unknown) => void,
) => void;

/**
 * Refuses to be subclassed, as Bluebird does: its constructor throws unless it
 * is called as itself, and Bluebird's message is the one it throws.
 */
class RefusesSubclassing<T> extends Promise<T> {
  constructor(executor: Executor<T>) {
    if (new.target !== RefusesSubclassing) {
      throw new TypeError("the promise constructor cannot be invoked directly");
    }

    super(executor);
  }
}

/** A replacement that can be subclassed. */
class Subclassable<T> extends Promise<T> {}

const NativePromise = Promise;

type Reaction = ((value: unknown) => unknown) | null | undefined;

/** The platform's `then`, called on a receiver rather than read off one. */
const nativeThen = Reflect.get(NativePromise.prototype, "then") as (
  this: unknown,
  onFulfilled?: Reaction,
  onRejected?: Reaction,
) => Promise<unknown>;

/** The platform's `finally`, called the same way. */
const nativeFinally = Reflect.get(NativePromise.prototype, "finally") as (
  this: unknown,
  onFinally?: (() => void) | null,
) => Promise<unknown>;

/**
 * A class a polyfill installs that refuses to be subclassed, as Bluebird does.
 * It does not extend the platform's `Promise`, whose prototype the redirect
 * re-parents onto it: its instances are native promises built for it, and its
 * methods are the platform's.
 */
class Refuser {
  constructor(executor: Executor<unknown>) {
    if (new.target !== Refuser) {
      throw new TypeError("the promise constructor cannot be invoked directly");
    }

    // eslint-disable-next-line sonarjs/no-async-constructor -- builds the instance and runs nothing
    return Reflect.construct(NativePromise, [executor], Refuser);
  }

  // eslint-disable-next-line unicorn/no-thenable -- a polyfill's promise class
  then(onFulfilled?: Reaction, onRejected?: Reaction): Promise<unknown> {
    return nativeThen.call(this, onFulfilled, onRejected);
  }

  catch(onRejected?: Reaction): Promise<unknown> {
    return this.then(undefined, onRejected);
  }

  finally(onFinally?: (() => void) | null): Promise<unknown> {
    return nativeFinally.call(this, onFinally);
  }
}

/**
 * A class a polyfill installs that can be subclassed, and whose `finally`
 * settles through the platform's `then` without calling its own, as zone.js's
 * does.
 */
class SkipsThenInFinally {
  constructor(executor: Executor<unknown>) {
    // eslint-disable-next-line sonarjs/no-async-constructor -- builds the instance and runs nothing
    return Reflect.construct(NativePromise, [executor], new.target);
  }

  // eslint-disable-next-line unicorn/no-thenable -- a polyfill's promise class
  then(onFulfilled?: Reaction, onRejected?: Reaction): Promise<unknown> {
    return nativeThen.call(this, onFulfilled, onRejected);
  }

  catch(onRejected?: Reaction): Promise<unknown> {
    return this.then(undefined, onRejected);
  }

  finally(onFinally?: (() => void) | null): Promise<unknown> {
    return nativeThen.call(
      this,
      (value) => {
        onFinally?.();

        return value;
      },
      (reason) => {
        onFinally?.();

        return NativePromise.reject(reason);
      },
    );
  }
}

/**
 * A class a polyfill installs that writes a field of its own when the first
 * handler attaches, as zone.js does: one of its promises can be closed only
 * after that handler.
 */
class WritesOnFirstHandler {
  constructor(executor: Executor<unknown>) {
    // eslint-disable-next-line sonarjs/no-async-constructor -- builds the instance and runs nothing
    return Reflect.construct(NativePromise, [executor], new.target);
  }

  // eslint-disable-next-line unicorn/no-thenable -- a polyfill's promise class
  then(onFulfilled?: Reaction, onRejected?: Reaction): Promise<unknown> {
    if (!Object.hasOwn(this, "handled")) {
      Object.defineProperty(this, "handled", { value: true });
    }

    return nativeThen.call(this, onFulfilled, onRejected);
  }

  catch(onRejected?: Reaction): Promise<unknown> {
    return this.then(undefined, onRejected);
  }

  finally(onFinally?: (() => void) | null): Promise<unknown> {
    return nativeFinally.call(this, onFinally);
  }
}

const UNEXPECTED_START = "[router.start] Unexpected start error";

/**
 * Evaluates core again under `replacement` as the global `Promise`, and puts
 * the platform's back before a router is created.
 */
async function loadCoreUnder(
  replacement: PromiseConstructor,
): Promise<[Core, Api]> {
  const Platform = Promise;

  vi.resetModules();
  globalThis.Promise = replacement;

  let loaded: [Core, Api];
  let atLoad: unknown;

  try {
    loaded = [
      await import("@real-router/core"),
      await import("@real-router/core/api"),
    ];
    ({ promiseAtLoad: atLoad } =
      await import("../../../helpers/promiseAtLoad.js"));
  } finally {
    globalThis.Promise = Platform;
  }

  // CONTROL: the replacement was the global name while modules were evaluated.
  expect(atLoad).toBe(replacement);

  // CONTROL: core was evaluated again. The rejection `navigate()` hands back
  // before `start()` is one core builds while its modules are evaluated, of
  // `IntrinsicPromise` rather than of the global name (#2775): with the
  // platform's class at the call, that one object comes back from every call,
  // and the replacement installed first has not reached it.
  const idle = loaded[0].createRouter([{ name: "home", path: "/" }]);
  const handedBack: unknown[] = [idle.navigate("home"), idle.navigate("home")];

  expect(loaded[0].createRouter).not.toBe(createRouter);
  expect(handedBack[0]).toBe(handedBack[1]);
  expect(handedBack[0]).not.toBeInstanceOf(replacement);

  return loaded;
}

/** Resolves the adopting promise at once. */
function settleNow(resolve: (value: number) => void): void {
  resolve(1);
}

/**
 * Evaluates core again under a polyfill that makes a native promise's
 * `constructor` resolve to `Target`, as core-js does when it replaces
 * `Promise`: the platform prototype's own `constructor` is deleted and the
 * prototype re-parented onto `Target`'s. Undone before a router is created;
 * what core captured while its modules were evaluated stays.
 */
async function loadCoreUnderRedirect(
  Target: abstract new (executor: Executor<unknown>) => object,
): Promise<[Core, Api]> {
  const platform: object = NativePromise.prototype;
  let loaded: [Core, Api, Utils];

  vi.resetModules();
  Reflect.deleteProperty(platform, "constructor");
  Object.setPrototypeOf(platform, Target.prototype);

  try {
    loaded = [
      await import("@real-router/core"),
      await import("@real-router/core/api"),
      await import("@real-router/core/utils"),
    ];
  } finally {
    Object.setPrototypeOf(platform, Object.prototype);
    Object.defineProperty(platform, "constructor", {
      value: NativePromise,
      writable: true,
      configurable: true,
    });
  }

  // CONTROL: core was evaluated again, and under the redirect — a thenable core
  // adopts settles on an instance of `Target`, which `IntrinsicPromise` took.
  expect(loaded[0].createRouter).not.toBe(createRouter);
  // eslint-disable-next-line unicorn/no-thenable -- the thenable core adopts
  expect(loaded[2].adoptThenable({ then: settleNow })).toBeInstanceOf(Target);

  return [loaded[0], loaded[1]];
}

interface LoggedRouter {
  router: Router;
  /** `[context] message` of every entry the router's logger wrote. */
  lines: string[];
}

function makeRouter(core: Core): LoggedRouter {
  const lines: string[] = [];
  const router = core.createRouter([{ name: "home", path: "/" }], {
    logger: {
      level: "none",
      callbackIgnoresLevel: true,
      callback: (_level, context, message) => {
        lines.push(`[${context}] ${message}`);
      },
    },
  });

  return { router, lines };
}

/** Fails the start after the commit, the way the SSR loader plugins do. */
function failAfterCommit(api: Api, router: Router, error: Error): void {
  api.getPluginApi(router).addInterceptor("start", async (next, path) => {
    await next(path);

    throw error;
  });
}

/** Runs `body` with `replacement` as the global `Promise`, then puts the platform's back. */
function underGlobal(replacement: PromiseConstructor, body: () => void): void {
  globalThis.Promise = replacement;

  try {
    body();
  } finally {
    globalThis.Promise = NativePromise;
  }
}

/** A router with one route that an async guard refuses, and one with no guard. */
function makeGuardedRouter(): Router {
  return createRouter([
    { name: "home", path: "/" },
    { name: "open", path: "/open" },
    {
      name: "closed",
      path: "/closed",
      canActivate: () => () => NativePromise.resolve(false),
    },
  ]);
}

/**
 * A replacement whose `allSettled` reports each outcome without `status`, as
 * Bluebird's does: an inspection that answers `isRejected()` and `reason()`.
 */
function inspectsSettled(): PromiseConstructor {
  class InspectsSettled<T> extends NativePromise<T> {}

  const statics: object = InspectsSettled;

  Object.defineProperty(statics, "allSettled", {
    value: (values: Iterable<unknown>) =>
      NativePromise.all(
        Array.from(values, (value) =>
          NativePromise.resolve(value).then(
            () => ({ isRejected: () => false }),
            (error: unknown) => ({
              isRejected: () => true,
              reason: () => error,
            }),
          ),
        ),
      ),
  });

  return InspectsSettled;
}

describe("a global Promise name replaced before core loads does not reach start() (#3106)", () => {
  it("a start() under a replacement that refuses to be subclassed resolves with the start state", async () => {
    const [core] = await loadCoreUnder(RefusesSubclassing);
    const { router } = makeRouter(core);

    await expect(router.start("/")).resolves.toMatchObject({ name: "home" });

    router.dispose();
  });

  it("a failing start() under it rejects with its error, logs nothing for the caller that handles it, and raises no unhandledRejection", async () => {
    const [core, api] = await loadCoreUnder(RefusesSubclassing);
    const { router, lines } = makeRouter(core);
    const thrown = new Error("the loader failed after the commit");
    let got: unknown;

    failAfterCommit(api, router, thrown);

    const faults = await watchProcess(async () => {
      got = await router.start("/").catch((error: unknown) => error);
    });

    expect(got).toBe(thrown);
    expect(lines).toStrictEqual([]);
    expect(faults).toStrictEqual({ unhandled: [], uncaught: [] });

    router.dispose();
  });

  it("a failing start() under it that nobody handles is logged once and raises no unhandledRejection", async () => {
    const [core, api] = await loadCoreUnder(RefusesSubclassing);
    const { router, lines } = makeRouter(core);

    failAfterCommit(
      api,
      router,
      new Error("the loader failed after the commit"),
    );

    const faults = await watchProcess(async () => {
      void router.start("/");
    });

    expect(lines).toStrictEqual([UNEXPECTED_START]);
    expect(faults).toStrictEqual({ unhandled: [], uncaught: [] });

    router.dispose();
  });

  it("a replacement that can be subclassed does not construct the promise start() returns", async () => {
    const [core] = await loadCoreUnder(Subclassable);
    const { router } = makeRouter(core);
    const started = router.start("/");

    expect(started).not.toBeInstanceOf(Subclassable);

    await started;
    router.dispose();
  });
});

describe("a polyfill that makes a native promise's constructor resolve to its own class (#3106)", () => {
  it("under a class that writes a field of its own on the first handler, core loads and its cached refusals reject with their codes (#2775)", async () => {
    // The cached rejections are `IntrinsicPromise`'s, closed after core's own
    // handler attaches: closed first, this class could not attach it.
    const [core, api] = await loadCoreUnderRedirect(WritesOnFirstHandler);
    const router = core.createRouter([{ name: "home", path: "/" }]);
    const beforeStart = router.navigate("home");
    let beforeCommit: Promise<unknown> | undefined;
    const removeInterceptor = api
      .getPluginApi(router)
      .addInterceptor("start", (next, path) => {
        beforeCommit = router.navigate("home");

        return next(path);
      });

    await router.start("/");
    removeInterceptor();

    await expect(beforeStart).rejects.toMatchObject({
      code: core.errorCodes.ROUTER_NOT_STARTED,
    });
    await expect(beforeCommit).rejects.toMatchObject({
      code: core.errorCodes.ROUTER_NOT_STARTED,
    });
    await expect(router.navigate("home")).rejects.toMatchObject({
      code: core.errorCodes.SAME_STATES,
    });

    router.dispose();
  });

  it("under a class that refuses to be subclassed, a start() resolves with the start state", async () => {
    const [core] = await loadCoreUnderRedirect(Refuser);
    const { router } = makeRouter(core);

    await expect(router.start("/")).resolves.toMatchObject({ name: "home" });

    router.dispose();
  });

  it("a failing start() under it rejects with its error, is logged although its caller handles it, and raises no unhandledRejection", async () => {
    const [core, api] = await loadCoreUnderRedirect(Refuser);
    const { router, lines } = makeRouter(core);
    const thrown = new Error("the loader failed after the commit");
    let got: unknown;

    failAfterCommit(api, router, thrown);

    const faults = await watchProcess(async () => {
      got = await router.start("/").catch((error: unknown) => error);
    });

    expect(got).toBe(thrown);
    expect(lines).toStrictEqual([UNEXPECTED_START]);
    expect(faults).toStrictEqual({ unhandled: [], uncaught: [] });

    router.dispose();
  });

  it("a failing start() under it that nobody handles is logged once and raises no unhandledRejection", async () => {
    const [core, api] = await loadCoreUnderRedirect(Refuser);
    const { router, lines } = makeRouter(core);

    failAfterCommit(
      api,
      router,
      new Error("the loader failed after the commit"),
    );

    const faults = await watchProcess(async () => {
      void router.start("/");
    });

    expect(lines).toStrictEqual([UNEXPECTED_START]);
    expect(faults).toStrictEqual({ unhandled: [], uncaught: [] });

    router.dispose();
  });

  it("under a class whose finally does not call then, a failing start() handled through .finally() runs the callback and is not logged", async () => {
    const [core, api] = await loadCoreUnderRedirect(SkipsThenInFinally);
    const { router, lines } = makeRouter(core);
    const thrown = new Error("the loader failed after the commit");
    const onFinally = vi.fn();
    let got: unknown;

    failAfterCommit(api, router, thrown);

    const faults = await watchProcess(async () => {
      got = await router
        .start("/")
        .finally(onFinally)
        .catch((error: unknown) => error);
    });

    expect(onFinally).toHaveBeenCalledTimes(1);
    expect(got).toBe(thrown);
    expect(lines).toStrictEqual([]);
    expect(faults).toStrictEqual({ unhandled: [], uncaught: [] });

    router.dispose();
  });
});

describe("a global Promise name replaced at the call decides only the class navigate() hands back (#3106)", () => {
  it("a fire-and-forget navigate() that an async guard refuses raises no unhandledRejection", async () => {
    const router = makeGuardedRouter();

    await router.start("/");

    const faults = await watchProcess(async () => {
      underGlobal(RefusesSubclassing, () => {
        void router.navigate("closed");
      });
    });

    expect(faults).toStrictEqual({ unhandled: [], uncaught: [] });

    router.dispose();
  });

  it("a fire-and-forget navigate() before start() raises no unhandledRejection", async () => {
    const router = makeGuardedRouter();

    const faults = await watchProcess(async () => {
      underGlobal(RefusesSubclassing, () => {
        void router.navigate("home");
      });
    });

    expect(faults).toStrictEqual({ unhandled: [], uncaught: [] });

    router.dispose();
  });

  it("CONTROL — the navigate() it refuses still rejects for a caller that awaits it", async () => {
    const router = makeGuardedRouter();
    let pending: ReturnType<Router["navigate"]> | undefined;

    await router.start("/");

    underGlobal(RefusesSubclassing, () => {
      pending = router.navigate("closed");
    });

    await expect(pending).rejects.toMatchObject({ code: "CANNOT_ACTIVATE" });

    router.dispose();
  });

  it("a navigate() hands back a promise of the class installed at the call, an async guard's and a cached rejection's alike", async () => {
    const router = makeGuardedRouter();
    let held: ReturnType<Router["navigate"]> | undefined;
    let cached: ReturnType<Router["navigate"]> | undefined;

    await router.start("/");

    underGlobal(RefusesSubclassing, () => {
      held = router.navigate("closed");
      cached = router.navigate("home");
    });

    expect(held).toBeInstanceOf(RefusesSubclassing);
    expect(cached).toBeInstanceOf(RefusesSubclassing);

    await NativePromise.allSettled([held, cached]);
    router.dispose();
  });

  it("a navigate() that settles synchronously builds one promise of the class installed at the call: the one it hands back", async () => {
    const router = makeGuardedRouter();
    let built = 0;
    let pending: ReturnType<Router["navigate"]> | undefined;

    class Counting<T> extends NativePromise<T> {
      constructor(executor: Executor<T>) {
        super(executor);
        built += 1;
      }
    }

    await router.start("/");

    underGlobal(Counting, () => {
      pending = router.navigate("open");
    });

    expect(built).toBe(1);
    expect(pending).toBeInstanceOf(Counting);
    await expect(pending).resolves.toMatchObject({ name: "open" });

    router.dispose();
  });

  it("a subscribeLeave listener that rejects fails the navigation under a global whose allSettled reports another shape", async () => {
    const router = makeGuardedRouter();
    const thrown = new Error("the leave listener failed");
    const Replacement = inspectsSettled();
    let pending: ReturnType<Router["navigate"]> | undefined;
    let seen: unknown;

    await router.start("/");
    router.subscribeLeave(() => {
      seen = Promise;

      return NativePromise.reject(thrown);
    });

    underGlobal(Replacement, () => {
      pending = router.navigate("open");
    });

    // CONTROL: the listeners, and so the settle of what they return, ran
    // while the replacement was the global.
    expect(seen).toBe(Replacement);
    await expect(pending).rejects.toBe(thrown);

    router.dispose();
  });
});
