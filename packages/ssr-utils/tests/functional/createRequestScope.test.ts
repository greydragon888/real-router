import { RouterError, createRouter, errorCodes } from "@real-router/core";
import {
  cloneRouter,
  getDependenciesApi,
  getPluginApi,
  getRoutesApi,
} from "@real-router/core/api";
import { validationPlugin } from "@real-router/validation-plugin";
import { describe, it, expect, vi } from "vitest";

import { createRequestScope } from "@real-router/ssr-utils";

import { createTestRouter } from "../helpers";

import type { Router, State } from "@real-router/core";
import type { RequestLike, RequestScope } from "@real-router/ssr-utils";

/**
 * Public disposal probe. After `dispose()`, every mutating router method throws
 * `RouterError(ROUTER_DISPOSED)` — so a throwaway `getRoutesApi().add()` reveals
 * disposal without reaching into `getInternals().isDisposed()`.
 *
 * NB: `router.isActive()` cannot be used here — it is ALSO `false` on a
 * never-started clone, so it does not distinguish "disposed" from "idle".
 */
function isRouterDisposed(router: Router): boolean {
  try {
    getRoutesApi(router).add({
      name: "__dispose_probe__",
      path: "/__dispose_probe__",
    });

    return false;
  } catch (error) {
    return (
      error instanceof RouterError && error.code === errorCodes.ROUTER_DISPOSED
    );
  }
}

/**
 * Runs `run` against a host that has no `Symbol.asyncDispose` — Node 22 LTS,
 * where the symbol lands only in Node 24.
 *
 * ⚠ The symbol is non-writable and non-configurable, so it cannot be deleted
 * and a `Proxy` cannot hide it (the invariant check throws). `globalThis.Symbol`
 * IS writable, and `createRequestScope` reads the symbol on every call, so
 * swapping the binding is what reaches the branch.
 */
function withAsyncDisposeValue<T>(value: unknown, run: () => T): T {
  const native = Symbol;
  const standIn = function (description?: string) {
    return native(description);
  } as unknown as SymbolConstructor;

  for (const key of Object.getOwnPropertyNames(native)) {
    if (["asyncDispose", "name", "length", "prototype"].includes(key)) {
      continue;
    }

    (standIn as unknown as Record<string, unknown>)[key] = (
      native as unknown as Record<string, unknown>
    )[key];
  }

  if (value !== undefined) {
    (standIn as unknown as Record<string, unknown>).asyncDispose = value;
  }

  (globalThis as { Symbol: SymbolConstructor }).Symbol = standIn;

  try {
    return run();
  } finally {
    (globalThis as { Symbol: SymbolConstructor }).Symbol = native;
  }
}

function withoutAsyncDispose<T>(run: () => T): T {
  return withAsyncDisposeValue(undefined, run);
}

/**
 * The key `createRequestScope` installs under, resolved here the way both the
 * implementation and a transpiler's `await using` helper resolve it. Naming
 * `Symbol.asyncDispose` directly would make every cell below unrunnable on
 * Node 22 LTS, where the well-known symbol does not exist.
 */
const ASYNC_DISPOSE: typeof Symbol.asyncDispose =
  typeof (Symbol as { asyncDispose?: symbol }).asyncDispose === "symbol"
    ? Symbol.asyncDispose
    : (Symbol.for("Symbol.asyncDispose") as typeof Symbol.asyncDispose);

/** A fresh open request. */
function openRequest(): { controller: AbortController; signal: AbortSignal } {
  const controller = new AbortController();

  return { controller, signal: controller.signal };
}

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

/** A base router whose logger lines — the clone's included — land in `lines`. */
function loggedBase(): { base: Router; lines: string[] } {
  const lines: string[] = [];
  const base = createTestRouter({
    logger: {
      level: "all",
      callback: (_level, context, message) => {
        lines.push(`[${context}] ${message}`);
      },
    },
  });

  return { base, lines };
}

/**
 * What `start()` settled with: the state's name, the code of a `RouterError`,
 * or the name of any other rejection — an `AbortError` among them.
 *
 * ⚠ Read a macrotask late. Core logs a rejection only for a start nobody
 * handles (#2868), and by then it has judged this one unhandled, so a test's
 * `lines` hold what core writes for a start nobody handles. The control cell
 * of the #2976 block fails if the read comes too early.
 */
async function outcomeOf(promise: Promise<State>): Promise<string> {
  await new Promise((resolve) => setTimeout(resolve, 0));

  return promise.then(
    (state) => `resolved ${state.name}`,
    (error: unknown) =>
      `rejected ${error instanceof RouterError ? error.code : (error as Error).name}`,
  );
}

/** The commits the request router announces. */
function commitsOf(scope: RequestScope): string[] {
  const commits: string[] = [];

  scope.router.subscribe(({ route }) => {
    commits.push(route.name);
  });

  return commits;
}

/**
 * A wait that rejects with the signal's reason when it aborts — the shape of
 * `fetch(url, { signal })`.
 */
function waitWith(signal: AbortSignal, gate: Promise<void>): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    signal.addEventListener(
      "abort",
      () => {
        reject(signal.reason as Error);
      },
      { once: true },
    );
    void gate.then(resolve);
  });
}

const CANCELLED = `rejected ${errorCodes.TRANSITION_CANCELLED}`;

const NO_SIGNAL =
  "[createRequestScope] The request's `signal` is not an `AbortSignal`. " +
  "Pass a Web `Request`, a Node request from Node 24.20.0 on the 24 line or " +
  "26.7.0 on the 26 line, or an object whose `signal` aborts when the client " +
  "goes away.";

/** What `run` throws, or `undefined` when it returns. */
function thrownBy(run: () => unknown): unknown {
  try {
    run();
  } catch (error) {
    return error;
  }

  return undefined;
}

/** The `abort` listener the scope added to the request's signal. */
function abortListenerOf(addListener: ReturnType<typeof vi.spyOn>): unknown {
  return (addListener.mock.calls as unknown[][]).find(
    ([type]) => type === "abort",
  )?.[1];
}

describe("createRequestScope", () => {
  describe("the request and its signal", () => {
    it("the clone carries the request's signal as abortSignal, beside the caller's deps", () => {
      interface Deps extends Record<string, unknown> {
        currentUser: string;
        abortSignal?: AbortSignal;
      }

      const base = createTestRouter() as unknown as Parameters<
        typeof createRequestScope<Deps>
      >[1];
      const request = openRequest();
      const scope = createRequestScope<Deps>(request, base, {
        currentUser: "alice",
      });

      const deps = getDependenciesApi(scope.router).getAll() as Deps;

      expect(scope.router).not.toBe(base);
      expect(scope.signal).toBe(request.signal);
      expect(deps.currentUser).toBe("alice");
      expect(deps.abortSignal).toBe(request.signal);

      void scope.dispose();
    });

    it("the request's signal replaces a caller-supplied deps.abortSignal", () => {
      interface Deps extends Record<string, unknown> {
        abortSignal?: AbortSignal;
      }

      const base = createTestRouter() as unknown as Parameters<
        typeof createRequestScope<Deps>
      >[1];
      const request = openRequest();
      const userSignal = new AbortController().signal;

      const scope = createRequestScope<Deps>(request, base, {
        abortSignal: userSignal,
      });

      const deps = getDependenciesApi(scope.router).getAll() as Deps;

      expect(deps.abortSignal).toBe(request.signal);
      expect(deps.abortSignal).not.toBe(userSignal);

      void scope.dispose();
    });

    /** Bags that are not plain objects; the CONTROL below counts the rows. */
    const NOT_PLAIN = [
      ["a Map", (): unknown => new Map([["currentUser", "alice"]])],
      ["an array", (): unknown => ["alice"]],
      [
        "a class instance",
        (): unknown =>
          new (class AppDeps {
            currentUser = "alice";
          })(),
      ],
    ] as const;

    it("CONTROL — the table of bags that are not plain cannot shrink to nothing in silence", () => {
      expect(NOT_PLAIN).toHaveLength(3);
    });

    it.each(NOT_PLAIN)(
      "%s as deps is refused at the router's door, before any clone or listener exists",
      (_, makeDeps) => {
        const base = createTestRouter();
        let factoryRuns = 0;

        base.usePlugin(() => {
          factoryRuns++;

          return {};
        });
        factoryRuns = 0;

        const request = openRequest();
        const addListener = vi.spyOn(request.signal, "addEventListener");
        const thrown = thrownBy(() =>
          createRequestScope(
            request,
            base,
            makeDeps() as Record<string, unknown>,
          ),
        );

        expect(thrown).toBeInstanceOf(TypeError);
        expect((thrown as Error).message).toBe(
          "[router] dependencies must be a plain object",
        );
        expect(factoryRuns).toBe(0);
        expect(abortListenerOf(addListener)).toBeUndefined();
      },
    );

    it("a getter in deps is refused at the router's door without running, before any clone or listener exists", () => {
      const base = createTestRouter();
      let factoryRuns = 0;
      let reads = 0;

      base.usePlugin(() => {
        factoryRuns++;

        return {};
      });
      factoryRuns = 0;

      const deps = {
        get currentUser(): string {
          reads++;

          return "alice";
        },
      };
      const request = openRequest();
      const addListener = vi.spyOn(request.signal, "addEventListener");
      const thrown = thrownBy(() => createRequestScope(request, base, deps));

      expect(thrown).toBeInstanceOf(TypeError);
      expect((thrown as Error).message).toBe(
        '[router] dependencies cannot contain getters: "currentUser"',
      );
      expect(reads).toBe(0);
      expect(factoryRuns).toBe(0);
      expect(abortListenerOf(addListener)).toBeUndefined();
    });

    it("the base's guard and plugin factories, run again for the clone, read the request's signal beside the caller's deps", () => {
      const request = openRequest();
      const seen: [string, boolean, unknown][] = [];
      const read = (
        who: string,
        getDependency: (name: string) => unknown,
      ): void => {
        seen.push([
          who,
          getDependency("abortSignal") === request.signal,
          getDependency("currentUser"),
        ]);
      };
      const base = createRouter<Record<string, unknown>>([
        {
          name: "home",
          path: "/home",
          canActivate: (_router, getDependency) => {
            read("guard", getDependency);

            return () => true;
          },
        },
      ]);

      base.usePlugin((_router, getDependency) => {
        read("plugin", getDependency);

        return {};
      });
      seen.length = 0;

      const scope = createRequestScope(request, base, { currentUser: "alice" });

      expect(seen).toHaveLength(2);
      expect(seen).toContainEqual(["guard", true, "alice"]);
      expect(seen).toContainEqual(["plugin", true, "alice"]);

      void scope.dispose();
    });

    it("a Node request shape without a signal is refused by the types, and throws a TypeError before any clone is built", () => {
      const base = createTestRouter();
      let factoryRuns = 0;

      base.usePlugin(() => {
        factoryRuns += 1;

        return { teardown: () => {} };
      });

      const before = factoryRuns;

      expect(() =>
        // @ts-expect-error — a request is closed when its signal aborts, so a request carries one
        createRequestScope({ on: () => {} }, base),
      ).toThrow(new TypeError(NO_SIGNAL));
      // A clone runs the base's plugin factories once more.
      expect(factoryRuns).toBe(before);
    });

    // A null signal, or one that lacks a single member the scope uses.
    it.each([
      ["a null signal", { signal: null }],
      [
        "a signal without `aborted`",
        {
          signal: { addEventListener: () => {}, removeEventListener: () => {} },
        },
      ],
      [
        "a signal without `addEventListener`",
        { signal: { aborted: false, removeEventListener: () => {} } },
      ],
      [
        "a signal without `removeEventListener`",
        { signal: { aborted: false, addEventListener: () => {} } },
      ],
    ])("a request with %s throws the same TypeError", (_label, request) => {
      expect(() =>
        createRequestScope(
          request as unknown as RequestLike,
          createTestRouter(),
        ),
      ).toThrow(new TypeError(NO_SIGNAL));
    });

    it("the scope takes no plugin slot: a base at its plugin limit still gets a scope", async () => {
      const base = createTestRouter({ limits: { maxPlugins: 2 } });

      // validation-plugin enforces `limits.maxPlugins`, and the clone replays it.
      base.usePlugin(validationPlugin(), () => ({}));

      const scope = createRequestScope(openRequest(), base);

      await expect(scope.router.start("/home")).resolves.toMatchObject({
        name: "home",
      });

      await scope.dispose();
    });
  });

  describe("a closed request stops the request router (#2976)", () => {
    it("control: on an open request, an interceptor's own error is logged as an unexpected start error", async () => {
      const { base, lines } = loggedBase();
      const scope = createRequestScope(openRequest(), base);

      getPluginApi(scope.router).addInterceptor("start", () =>
        Promise.reject(new Error("boom")),
      );

      await expect(outcomeOf(scope.router.start("/home"))).resolves.toBe(
        "rejected Error",
      );
      expect(lines).toStrictEqual(["[router.start] Unexpected start error"]);

      await scope.dispose();
    });

    it("an open request: start() resolves and the router stays started", async () => {
      const { base, lines } = loggedBase();
      const scope = createRequestScope(openRequest(), base);

      await expect(outcomeOf(scope.router.start("/home"))).resolves.toBe(
        "resolved home",
      );
      expect(scope.router.isActive()).toBe(true);
      expect(lines).toStrictEqual([]);

      await scope.dispose();
    });

    it("the signal aborted when the scope is built: start() rejects with CANCELLED, nothing commits, nothing is logged", async () => {
      const { base, lines } = loggedBase();
      const request = openRequest();

      request.controller.abort();

      const scope = createRequestScope(request, base);
      const commits = commitsOf(scope);

      await expect(outcomeOf(scope.router.start("/home"))).resolves.toBe(
        CANCELLED,
      );
      expect(commits).toStrictEqual([]);
      expect(lines).toStrictEqual([]);
      expect(scope.router.isActive()).toBe(false);

      await scope.dispose();
    });

    it("the signal aborted between the scope and start(): CANCELLED, nothing commits", async () => {
      const { base, lines } = loggedBase();
      const request = openRequest();
      const scope = createRequestScope(request, base);
      const commits = commitsOf(scope);

      request.controller.abort();

      await expect(outcomeOf(scope.router.start("/home"))).resolves.toBe(
        CANCELLED,
      );
      expect(commits).toStrictEqual([]);
      expect(lines).toStrictEqual([]);

      await scope.dispose();
    });

    describe("the signal aborted during start(), before the commit, while a start interceptor waits", () => {
      it("an interceptor that ignores the signal: CANCELLED, nothing commits", async () => {
        const { base, lines } = loggedBase();
        const request = openRequest();
        const scope = createRequestScope(request, base);
        const commits = commitsOf(scope);
        const reached = deferred();
        const gate = deferred();

        getPluginApi(scope.router).addInterceptor(
          "start",
          async (next, path) => {
            reached.resolve();
            await gate.promise;

            return next(path);
          },
        );

        const started = outcomeOf(scope.router.start("/home"));

        await reached.promise;
        request.controller.abort();
        gate.resolve();

        await expect(started).resolves.toBe(CANCELLED);
        expect(commits).toStrictEqual([]);
        expect(lines).toStrictEqual([]);

        await scope.dispose();
      });

      it("an interceptor that waits with the request's signal: CANCELLED, not its AbortError, and nothing is logged", async () => {
        const { base, lines } = loggedBase();
        const request = openRequest();
        const scope = createRequestScope(request, base);
        const reached = deferred();
        const never = deferred();

        getPluginApi(scope.router).addInterceptor(
          "start",
          async (next, path) => {
            reached.resolve();
            await waitWith(request.signal, never.promise);

            return next(path);
          },
        );

        const started = outcomeOf(scope.router.start("/home"));

        await reached.promise;
        request.controller.abort();

        await expect(started).resolves.toBe(CANCELLED);
        expect(lines).toStrictEqual([]);

        await scope.dispose();
      });
    });

    describe("the signal aborted during start(), after the commit, while a start interceptor waits", () => {
      it("an interceptor that ignores the signal: CANCELLED, nothing is logged, and the router is stopped", async () => {
        const { base, lines } = loggedBase();
        const request = openRequest();
        const scope = createRequestScope(request, base);
        const commits = commitsOf(scope);
        const reached = deferred();
        const gate = deferred();

        getPluginApi(scope.router).addInterceptor(
          "start",
          async (next, path) => {
            const state = await next(path);

            reached.resolve();
            await gate.promise;

            return state;
          },
        );

        const started = outcomeOf(scope.router.start("/home"));

        await reached.promise;
        request.controller.abort();
        gate.resolve();

        await expect(started).resolves.toBe(CANCELLED);
        expect(commits).toStrictEqual(["home"]);
        expect(lines).toStrictEqual([]);
        expect(scope.router.isActive()).toBe(false);

        await scope.dispose();
      });

      it("a loader that reads the request's signal: CANCELLED, not its AbortError, and nothing is logged", async () => {
        const { base, lines } = loggedBase();
        const request = openRequest();
        const scope = createRequestScope(request, base);
        const reached = deferred();
        const never = deferred();

        getPluginApi(scope.router).addInterceptor(
          "start",
          async (next, path) => {
            const state = await next(path);
            const { abortSignal } = getDependenciesApi(
              scope.router,
            ).getAll() as { abortSignal: AbortSignal };

            reached.resolve();
            await waitWith(abortSignal, never.promise);

            return state;
          },
        );

        const started = outcomeOf(scope.router.start("/home"));

        await reached.promise;
        request.controller.abort();

        await expect(started).resolves.toBe(CANCELLED);
        expect(lines).toStrictEqual([]);

        await scope.dispose();
      });
    });

    it("the signal aborted after the router started: the router stops", async () => {
      const request = openRequest();
      const scope = createRequestScope(request, createTestRouter());

      await scope.router.start("/home");
      request.controller.abort();

      expect(scope.router.isActive()).toBe(false);
      expect(scope.router.getState()).toBeUndefined();

      await scope.dispose();
    });

    it("the signal aborted after dispose(): the listener is gone, and nothing happens", async () => {
      const request = openRequest();
      const addListener = vi.spyOn(request.signal, "addEventListener");
      const removeListener = vi.spyOn(request.signal, "removeEventListener");
      const scope = createRequestScope(request, createTestRouter());

      await scope.router.start("/home");
      await scope.dispose();

      expect(removeListener).toHaveBeenCalledWith(
        "abort",
        abortListenerOf(addListener),
      );

      request.controller.abort();

      expect(isRouterDisposed(scope.router)).toBe(true);
    });

    it("scope.router.dispose() in place of scope.dispose(): the listener throws nothing, and scope.dispose() still removes it", async () => {
      const request = openRequest();
      const addListener = vi.spyOn(request.signal, "addEventListener");
      const removeListener = vi.spyOn(request.signal, "removeEventListener");
      const scope = createRequestScope(request, createTestRouter());
      const listener = abortListenerOf(addListener) as () => void;

      await scope.router.start("/home");
      scope.router.dispose();

      // The abort dispatch runs this listener, and a throw there escapes to the
      // host: stop() on a disposed router throws ROUTER_DISPOSED.
      expect(listener).not.toThrow();
      expect(removeListener).not.toHaveBeenCalled();

      await scope.dispose();

      expect(removeListener).toHaveBeenCalledWith("abort", listener);
    });

    it.each([
      ["an Error", new Error("stop failed")],
      [
        "a RouterError of another code",
        new RouterError(errorCodes.TRANSITION_CANCELLED),
      ],
      [
        "an Error that carries ROUTER_DISPOSED's code and is no RouterError",
        Object.assign(new Error("not a RouterError"), {
          code: errorCodes.ROUTER_DISPOSED,
        }),
      ],
    ])("the listener lets %s from stop() through", async (_label, failure) => {
      const request = openRequest();
      const addListener = vi.spyOn(request.signal, "addEventListener");
      const scope = createRequestScope(request, createTestRouter());
      const listener = abortListenerOf(addListener) as () => void;
      let thrown: unknown;

      vi.spyOn(scope.router, "stop").mockImplementation(() => {
        throw failure;
      });

      try {
        listener();
      } catch (error) {
        thrown = error;
      }

      expect(thrown).toBe(failure);

      await scope.dispose();
    });

    it("a clone of scope.router, disposed, leaves the scope's listener in place", async () => {
      const request = openRequest();
      const scope = createRequestScope(request, createTestRouter());

      cloneRouter(scope.router).dispose();
      await scope.router.start("/home");
      request.controller.abort();

      expect(scope.router.isActive()).toBe(false);

      await scope.dispose();
    });

    it("cloneRouter throws on a disposed base, and the signal is left without a listener", () => {
      const base = createTestRouter();
      const request = openRequest();
      const addListener = vi.spyOn(request.signal, "addEventListener");

      base.dispose();

      let threw: unknown;

      try {
        createRequestScope(request, base);
      } catch (error) {
        threw = error;
      }

      // A listener left behind would run here, on a router that never existed.
      request.controller.abort();

      expect(threw).toBeInstanceOf(RouterError);
      expect((threw as RouterError).code).toBe(errorCodes.ROUTER_DISPOSED);
      expect(addListener).not.toHaveBeenCalled();
    });
  });

  describe("dispose lifecycle", () => {
    it("dispose() disposes the cloned router and leaves the caller's signal open", async () => {
      const request = openRequest();
      const scope = createRequestScope(request, createTestRouter());

      await scope.dispose();

      expect(isRouterDisposed(scope.router)).toBe(true);
      expect(request.signal.aborted).toBe(false);
    });

    it("dispose() after the close stopped the router disposes it", async () => {
      const request = openRequest();
      const scope = createRequestScope(request, createTestRouter());

      await scope.router.start("/home");
      request.controller.abort();

      await expect(scope.dispose()).resolves.toBeUndefined();
      expect(isRouterDisposed(scope.router)).toBe(true);
    });

    it("dispose is idempotent — second call is a no-op", async () => {
      const scope = createRequestScope(openRequest(), createTestRouter());
      const disposeSpy = vi.spyOn(scope.router, "dispose");

      await scope.dispose();
      await scope.dispose();

      // the `disposed` flag must gate the body: router.dispose runs exactly once
      expect(disposeSpy).toHaveBeenCalledTimes(1);
      expect(isRouterDisposed(scope.router)).toBe(true);
    });

    it("a reentrant scope.dispose() from a plugin teardown is a no-op (no infinite loop)", async () => {
      const scope = createRequestScope(openRequest(), createTestRouter());

      let teardownCalls = 0;

      // `disposed` is set BEFORE router.dispose() runs plugin teardown, so the
      // re-entrant dispose() call short-circuits — teardown fires exactly once.
      scope.router.usePlugin(() => ({
        teardown() {
          teardownCalls += 1;
          void scope.dispose();
        },
      }));

      await scope.dispose();

      expect(teardownCalls).toBe(1);
      expect(isRouterDisposed(scope.router)).toBe(true);
    });
  });

  describe("Symbol.asyncDispose / `await using`", () => {
    it("disposes the router when the scope leaves an `await using` block", async () => {
      let scopedRouter: Router | undefined;

      {
        await using scope = createRequestScope(
          openRequest(),
          createTestRouter(),
        );

        scopedRouter = scope.router;

        expect(isRouterDisposed(scope.router)).toBe(false);
      }

      expect(isRouterDisposed(scopedRouter)).toBe(true);
    });

    it("the disposal member is the same function as dispose()", () => {
      const scope = createRequestScope(openRequest(), createTestRouter());

      expect(scope[ASYNC_DISPOSE]).toBe(scope.dispose);

      void scope.dispose();
    });

    it("`await using` disposes the scope on a host without the symbol (#2117)", async () => {
      const base = createTestRouter();

      // The disposal key is resolved synchronously, at the `await using`
      // statement, so the stand-in only has to stand for the async function's
      // synchronous prefix — the disposer itself runs after it is restored.
      const scopedRouter = await withoutAsyncDispose(async () => {
        await using scope = createRequestScope(openRequest(), base);

        return scope.router;
      });

      expect(isRouterDisposed(scopedRouter)).toBe(true);
    });

    it("on such a host the disposal key IS the registry key (#2117)", async () => {
      const calls: string[] = [];
      const keyed = (key: symbol, label: string): AsyncDisposable =>
        ({
          [key]: () => {
            calls.push(label);

            return Promise.resolve();
          },
        }) as unknown as AsyncDisposable;

      const registry = keyed(Symbol.for("Symbol.asyncDispose"), "registry");
      // Same description, different identity — the transpiler matches the
      // registry entry, not the label on it.
      const lookalike = keyed(Symbol("Symbol.asyncDispose"), "lookalike");

      await withoutAsyncDispose(async () => {
        await using held = registry;

        expect(held).toBe(registry);
      });

      await expect(
        withoutAsyncDispose(async () => {
          await using held = lookalike;

          expect(held).toBe(lookalike);
        }),
      ).rejects.toThrow(TypeError);

      expect(calls).toStrictEqual(["registry"]);
    });

    it("falls back to the registry key on a host without the symbol (#2117)", () => {
      const base = createTestRouter();
      const registry = Symbol.for("Symbol.asyncDispose");

      const scope = withoutAsyncDispose(() =>
        createRequestScope(openRequest(), base),
      );
      const names = Object.getOwnPropertyNames(scope);

      // Control: the stand-in reached the branch — a host that still had the
      // symbol would make every assertion below pass for the wrong reason.
      expect(
        withoutAsyncDispose(
          () => (Symbol as { asyncDispose?: symbol }).asyncDispose,
        ),
      ).toBeUndefined();
      expect(names).toContain("dispose");

      expect(names).not.toContain("undefined");
      expect(Object.getOwnPropertySymbols(scope)).toStrictEqual([registry]);
      expect(Object.getOwnPropertyDescriptor(scope, registry)?.value).toBe(
        scope.dispose,
      );

      void scope.dispose();
    });

    it("a non-symbol host value never becomes a property name (#2117)", () => {
      // `undefined` alone does not pin the guard: a nullish check skips it too.
      // A defined non-symbol is what separates `typeof === "symbol"` from the
      // looser spellings, and every one of these coerces into a property name.
      const nonSymbols: [string, unknown][] = [
        ["null", null],
        ["a string", "asyncDispose"],
        ["a number", 42],
        ["an object", {}],
      ];
      const base = createTestRouter();
      const CLEAN = ["dispose", "router", "signal"];

      /**
       * The member names a candidate carries, or `null` when it is clean.
       *
       * Names only: the fallback puts the registry symbol on all four rows
       * alike, so the symbol side cannot tell them apart. A host value that
       * reached the key would show up as a NAME, which is what #2117 was.
       */
      const offendingNames = (candidate: object): string[] | null => {
        const names = Object.getOwnPropertyNames(candidate).toSorted((a, b) =>
          a.localeCompare(b),
        );

        return names.join(",") === CLEAN.join(",") ? null : names;
      };

      const offenders: string[] = [];

      for (const [label, value] of nonSymbols) {
        const scope = withAsyncDisposeValue(value, () =>
          createRequestScope(openRequest(), base),
        );

        if (offendingNames(scope) !== null) {
          offenders.push(label);
        }

        // The value was rejected in favour of the fallback, not silently
        // dropped: the scope is still disposable.
        expect(Object.getOwnPropertySymbols(scope)).toStrictEqual([
          Symbol.for("Symbol.asyncDispose"),
        ]);

        void scope.dispose();
      }

      // Controls. The table is non-empty; the stand-in really carries the
      // value; and — the one that decides — the predicate can actually name an
      // offender, so an empty result is the guard holding rather than a
      // predicate that never fires. Comparing the NAME SET rather than a count
      // also refuses the pair "junk key added, real key lost", which keeps the
      // count at three.
      expect(nonSymbols).toHaveLength(4);
      expect(
        withAsyncDisposeValue(
          null,
          () => (Symbol as { asyncDispose?: symbol }).asyncDispose,
        ),
      ).toBeNull();
      expect(offendingNames({ router: 1, signal: 2, dispose: 3 })).toBeNull();
      expect(
        offendingNames({ router: 1, signal: 2, dispose: 3, undefined: 4 }),
      ).toStrictEqual(["dispose", "router", "signal", "undefined"]);

      expect(offenders).toStrictEqual([]);
    });

    it("gives the symbol member the descriptor the object literal produced", () => {
      const scope = createRequestScope(openRequest(), createTestRouter());

      // Enumerable like its siblings, so a spread of the scope carries the
      // member — which is what an object literal gives it, and what any
      // hand-rolled installation would have to reproduce.
      expect(
        Object.getOwnPropertyDescriptor(scope, ASYNC_DISPOSE),
      ).toStrictEqual({
        value: scope.dispose,
        writable: true,
        enumerable: true,
        configurable: true,
      });

      void scope.dispose();
    });
  });

  describe("router operability", () => {
    it("the cloned router can navigate independently of the base router", async () => {
      const base = createTestRouter();
      const scope = createRequestScope(openRequest(), base);

      const state = await scope.router.start("/home");

      expect(state.name).toBe("home");
      expect(base.isActive()).toBe(false);

      await scope.dispose();
    });
  });
});
