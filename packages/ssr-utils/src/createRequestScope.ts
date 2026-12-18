import { RouterError, errorCodes } from "@real-router/core";
import { cloneRouter, getPluginApi } from "@real-router/core/api";

import type { Router as RouterClass } from "@real-router/core";
import type { DefaultDependencies, Router } from "@real-router/core/types";

/**
 * The request a scope serves: anything that carries the `AbortSignal` which
 * aborts when the request closes — a Web `Request`, or a Node
 * `http.IncomingMessage` through its `req.signal`.
 */
export interface RequestLike {
  signal: AbortSignal;
}

export interface RequestScope<
  Dependencies extends DefaultDependencies = DefaultDependencies,
> extends AsyncDisposable {
  /**
   * Per-request router clone. Carries the request's `signal` under
   * `abortSignal` in its dependencies — loaders can `getDep("abortSignal")` and
   * pass it to fetch / `withTimeout` — and stops when the request closes.
   */
  readonly router: RouterClass<Dependencies>;

  /** The request's own `signal`. */
  readonly signal: AbortSignal;

  /**
   * Remove the scope's listener from the request's signal and dispose the
   * cloned router. Idempotent — safe to call multiple times or in combination
   * with `Symbol.asyncDispose`.
   */
  dispose: () => Promise<void>;
}

const NO_SIGNAL =
  "[createRequestScope] The request's `signal` is not an `AbortSignal`. " +
  "Pass a Web `Request`, a Node request from Node 24.20.0 on the 24 line or " +
  "26.7.0 on the 26 line, or an object whose `signal` aborts when the client " +
  "goes away.";

/** Whether `value` has every member of `AbortSignal` the scope uses. */
function isAbortSignal(value: unknown): value is AbortSignal {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as Partial<AbortSignal>).aborted === "boolean" &&
    typeof (value as Partial<AbortSignal>).addEventListener === "function" &&
    typeof (value as Partial<AbortSignal>).removeEventListener === "function"
  );
}

/**
 * Build a per-request router scope: clones `base` with the request's `signal`
 * as its `abortSignal` dependency, stops the clone when the request closes,
 * and exposes `dispose()` plus an async-disposal member for `await using`.
 *
 * `deps` reaches the router's door as it is, so the bags `createRouter`
 * refuses — a `Map`, an array, a class instance, a getter — are refused here
 * too. The request's signal replaces an `abortSignal` the bag carries — the
 * scope owns the request-lifecycle signal — so the bag need not carry one, and
 * the factories the clone runs while it is built read it.
 *
 * ## When the request closes
 *
 * A request is closed when its `signal` aborts, and only then: the scope stops
 * `scope.router`, and a `start()` in progress rejects with `CANCELLED`. The
 * wiki's `ssr-utils` page (`createRequestScope`, "When the request closes")
 * says when a `start()` begun after the close rejects too, and what a server
 * entry does about it.
 *
 * ⚠ A Node request's `req.signal` aborts only when the client goes away from
 * Node 24.20.0 on the 24 line and 26.7.0 on the 26 line.
 *
 * On 24.16–24.19 and 26.1–26.6 it also aborts once the request message
 * completes normally. On 26.0, before 24.16 and on Node 22 a request has no
 * `signal`. The same section of the wiki says what that does to the scope and
 * what to pass there.
 *
 * ## `await using` compatibility
 *
 * The scope always carries an async-disposal member: the well-known
 * `Symbol.asyncDispose` where the host has it, and otherwise the registry
 * symbol of the same name — the key an esbuild-lowered `await using` looks
 * for. So the statement works where the syntax runs natively (Node.js 24+,
 * Bun, Deno; MDN's `javascript.statements.await_using` owns the version table)
 * and, Node.js 22 LTS included, where esbuild lowers it.
 *
 * ⚠ A member on the scope decides nothing under `tsc` at a downlevel target:
 * that helper throws `TypeError: Symbol.asyncDispose is not defined.` before
 * it looks at the object at all. Toolchains other than these two are
 * unmeasured, so where the deployment target is not yours to pick, use the
 * explicit `try/finally` + `await scope.dispose()` form — which is what the
 * bundled SSR examples use throughout.
 *
 * @example
 * ```typescript
 * // Node — `req.signal`; explicit dispose
 * export async function render(url: string, req: IncomingMessage) {
 *   const scope = createRequestScope(req, baseRouter, { currentUser });
 *   try {
 *     scope.router.usePlugin(ssrDataPluginFactory(loaders));
 *     await scope.router.start(url);
 *     return await renderShell(scope.router);
 *   } catch (error) {
 *     if (req.signal.aborted) return undefined; // closed: neither a page nor an error
 *     throw error;
 *   } finally {
 *     await scope.dispose();
 *   }
 * }
 *
 * // Web runtime, `await using` — natively, or lowered by esbuild (not by `tsc`)
 * async function handler(request: Request) {
 *   await using scope = createRequestScope(request, baseRouter, { db });
 *   scope.router.usePlugin(rscServerPluginFactory(loaders));
 *   try {
 *     const { pathname, search } = new URL(request.url);
 *     await scope.router.start(pathname + search);
 *     return await renderShell(scope.router);
 *   } catch (error) {
 *     if (request.signal.aborted) return new Response(null); // closed
 *     throw error;
 *   }
 * }
 * ```
 */
export function createRequestScope<
  Dependencies extends DefaultDependencies = DefaultDependencies,
>(
  request: RequestLike,
  base: Router<Dependencies>,
  deps?: Partial<Dependencies>,
): RequestScope<Dependencies> {
  const { signal } = request as { signal?: unknown };

  // Before `cloneRouter`: a clone built first would run the base's plugin
  // factories and never be disposed.
  if (!isAbortSignal(signal)) {
    throw new TypeError(NO_SIGNAL);
  }

  // `deps` reaches the door as it is — a spread before it would turn a `Map`
  // or a class instance into a plain object and run a getter — and the signal
  // goes in beside it, before the base's plugin and guard factories run again.
  const router = cloneRouter(base, deps as Dependencies | undefined, {
    dependencyOverrides: {
      abortSignal: signal,
    } as unknown as Partial<Dependencies>,
  });

  // The listener runs inside the caller's `abort` dispatch, where a throw
  // escapes to the host. `scope.router.dispose()` in place of `scope.dispose()`
  // leaves the listener on the signal, and `stop()` on that disposed router
  // throws `ROUTER_DISPOSED`: such a router has nothing to stop.
  const stopRouter = (): void => {
    try {
      router.stop();
    } catch (error) {
      if (!(
        error instanceof RouterError &&
        error.code === errorCodes.ROUTER_DISPOSED
      )) {
        throw error;
      }
    }
  };

  // ⚠ After `cloneRouter`, not before: it throws on a disposed base, and a
  // listener added first would stay on the caller's signal with no scope to
  // remove it, and throw on the abort — no router was built for it to stop.
  signal.addEventListener("abort", stopRouter, { once: true });

  // An aborted signal sends no `abort` event, and `stop()` on a router that has
  // not started does nothing, so the `start()` of a request closed before it
  // asks the signal: stopping inside the start interceptor chain rejects that
  // `start()` with `CANCELLED`.
  getPluginApi(router).addInterceptor("start", (next, path) => {
    if (signal.aborted) {
      router.stop();
    }

    return next(path);
  });

  let disposed = false;

  const dispose = (): Promise<void> => {
    if (disposed) {
      return Promise.resolve();
    }

    disposed = true;
    // The signal belongs to the caller and outlives the scope.
    signal.removeEventListener("abort", stopRouter);
    router.dispose();

    return Promise.resolve();
  };

  // ⚠ The key is a symbol on every host — the well-known one, or the
  // registry symbol an esbuild-lowered `await using` falls back to when the
  // host has none. A computed key would instead coerce that host's `undefined`
  // into a string member (#2117). This package's `CLAUDE.md` carries why the
  // registry key is the right stand-in.
  const hostSymbol = (Symbol as { asyncDispose?: symbol }).asyncDispose;
  // ⚠ The annotation is load-bearing: without a DECLARED unique-symbol type
  // the computed key below degrades into an index signature (tsc TS2741).
  const asyncDispose: typeof Symbol.asyncDispose =
    typeof hostSymbol === "symbol"
      ? (hostSymbol as typeof Symbol.asyncDispose)
      : (Symbol.for("Symbol.asyncDispose") as typeof Symbol.asyncDispose);

  return {
    router,
    signal,
    dispose,
    [asyncDispose]: dispose,
  };
}
