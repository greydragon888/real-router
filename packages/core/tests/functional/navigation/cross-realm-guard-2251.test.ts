import vm from "node:vm";

import { describe, expect, it } from "vitest";

import { createRouter, errorCodes } from "@real-router/core";

import type { Route, Router, RouterError } from "@real-router/core";

/**
 * A guard's answer counts whatever realm its promise came from (#2251).
 *
 * ⚑ **The seam recognises a THENABLE, not `Promise.prototype`.** `instanceof`
 * compares against the CURRENT realm's prototype, so a promise minted in a `vm`
 * context, an iframe, a worker bridge or a federated module is a genuine
 * thenable and not an `instanceof` match — and the guard walk then takes its
 * SYNCHRONOUS branch, where a pending object is truthy.
 *
 * ⚠ **The failure is not "the `false` is discarded", it is "the guard is never
 * awaited".** Measured: `navigate` resolves BEFORE the guard settles, so the
 * navigation races its own authorisation and wins. Whatever the guard eventually
 * answers arrives after the commit.
 *
 * ⚠ **`subscribeLeave` is NOT part of this.** Its listeners go through
 * `Promise.allSettled`, which duck-types by specification, and its contract
 * consumes settle/reject rather than the resolved value — measured, a `LeaveFn`
 * resolving `false` navigates from EITHER realm, so there is no divergence to
 * fix there. The same holds for the `start` interceptor seam, which already
 * tests `typeof result.then === "function"`.
 */
const context = vm.createContext({ setTimeout });

/** A promise from another realm: a real thenable, not `instanceof Promise`. */
// eslint-disable-next-line sonarjs/code-eval -- a foreign realm is the SUBJECT: the only way to mint a thenable whose prototype is not this realm's
const foreign = vm.runInContext(
  "(value, ms) => new Promise((resolve) => setTimeout(() => resolve(value), ms ?? 0))",
  context,
) as (value: unknown, ms?: number) => Promise<boolean>;

const native = (value: unknown, ms = 0): Promise<boolean> =>
  new Promise((resolve) => {
    setTimeout(() => {
      resolve(value as boolean);
    }, ms);
  });

type Mint = (value: unknown, ms?: number) => Promise<boolean>;

const ROUTES: readonly Route[] = [
  { name: "home", path: "/home" },
  { name: "gated", path: "/gated" },
];

async function started(extra: Partial<Route>, at = "/home"): Promise<Router> {
  const router = createRouter(
    ROUTES.map((r) => (r.name === "gated" ? { ...r, ...extra } : r)),
  );

  await router.start(at);

  return router;
}

/** The navigation's outcome, reduced to what the guard was asked to decide. */
async function outcome(router: Router, to: string): Promise<string> {
  try {
    await router.navigate(to);

    return "NAVIGATED";
  } catch (error) {
    return `BLOCKED ${(error as { code?: string }).code ?? "?"}`;
  }
}

describe("a guard's promise is honoured from any realm (#2251)", () => {
  it("canActivate — a FOREIGN promise resolving false blocks, exactly as a native one does", async () => {
    const foreignRouter = await started({
      canActivate: () => () => foreign(false),
    });
    const nativeRouter = await started({
      canActivate: () => () => native(false),
    });

    const fromForeign = await outcome(foreignRouter, "gated");
    const fromNative = await outcome(nativeRouter, "gated");

    // Stated as a COMPARISON: the realm of the promise must not decide.
    expect(fromForeign).toBe(fromNative);
    expect(fromForeign).toBe(`BLOCKED ${errorCodes.CANNOT_ACTIVATE}`);

    foreignRouter.stop();
    nativeRouter.stop();
  });

  it("canDeactivate — the same, on the other guard (#2251)", async () => {
    // The issue measured only `canActivate`; both doors share one walk, so the
    // divergence is the same one and this cell is what says so.
    const build = async (mint: Mint): Promise<string> => {
      const router = createRouter([
        { name: "home", path: "/home" },
        {
          name: "leaver",
          path: "/leaver",
          canDeactivate: () => () => mint(false),
        },
      ]);

      await router.start("/leaver");

      const result = await outcome(router, "home");

      router.stop();

      return result;
    };

    const fromForeign = await build(foreign);
    const fromNative = await build(native);

    expect(fromForeign).toBe(fromNative);
    expect(fromForeign).toBe(`BLOCKED ${errorCodes.CANNOT_DEACTIVATE}`);
  });

  it("the guard is AWAITED — navigate does not resolve before the answer arrives", async () => {
    // The sharper half: a foreign guard that ALLOWS still reveals the defect,
    // because the sync branch commits without waiting. Order, not value.
    const order: string[] = [];
    const router = await started({
      canActivate: () => () => {
        const pending = foreign(true, 30);

        void pending.then(() => {
          order.push("guard");
        });

        return pending;
      },
    });

    await router.navigate("gated");
    order.push("navigate");

    expect(order).toStrictEqual(["guard", "navigate"]);

    router.stop();
  });

  it("CONTROL — a plain synchronous answer is untouched, both polarities", async () => {
    const blocking = await started({ canActivate: () => () => false });
    const allowing = await started({ canActivate: () => () => true });

    await expect(outcome(blocking, "gated")).resolves.toBe(
      `BLOCKED ${errorCodes.CANNOT_ACTIVATE}`,
    );
    await expect(outcome(allowing, "gated")).resolves.toBe("NAVIGATED");

    blocking.stop();
    allowing.stop();
  });

  it("reads `then` ONCE — a slot that stops answering a function is still awaited (#2136)", async () => {
    // The mechanism this fix INTRODUCED, pinned on its own. Deciding on read #1
    // and letting `await` take read #2 is the defect #2136 measured on the
    // emitter; capturing the function is what makes the second read impossible.
    let reads = 0;
    const drifting = {
      // eslint-disable-next-line unicorn/no-thenable -- the drifting `then` slot IS the subject under test
      get then(): unknown {
        reads += 1;

        return reads === 1
          ? (onFulfilled: (value: boolean) => void): void => {
              onFulfilled(false);
            }
          : undefined;
      },
    };

    const router = await started({
      canActivate: () => () => drifting as never,
    });

    await expect(outcome(router, "gated")).resolves.toBe(
      `BLOCKED ${errorCodes.CANNOT_ACTIVATE}`,
    );

    expect(reads).toBe(1);

    router.stop();
  });

  it("a hostile `then` fails the navigation through the guard's own channel", async () => {
    // Reading `then` runs application code — an accessor or a `Proxy` trap — and
    // this is the FIRST read, so a throw originates here. It leaves by the
    // channel a throwing guard's error leaves by: the caller and
    // `onTransitionError` get the thrown object, where a refusal of the answer
    // as a non-boolean would be a `CANNOT_ACTIVATE`.
    for (const hostile of [
      (failure: TypeError): unknown => ({
        // eslint-disable-next-line unicorn/no-thenable -- a hostile `then` accessor IS the subject
        get then(): never {
          throw failure;
        },
      }),
      (failure: TypeError): unknown =>
        new Proxy(
          {},
          {
            get(): never {
              throw failure;
            },
          },
        ),
    ]) {
      const failure = new TypeError("hostile `then`");
      const observed: unknown[] = [];
      const router = await started({
        canActivate: () => (() => hostile(failure)) as never,
      });

      router.usePlugin(() => ({
        onTransitionError: (_toState, _fromState, error) => {
          observed.push(error);
        },
      }));

      await expect(router.navigate("gated")).rejects.toBe(failure);

      expect(observed).toStrictEqual([failure]);

      router.stop();
    }
  });

  it("CONTROL — null and undefined are refused, not awaited", async () => {
    // `GuardFn` declares `boolean | Promise<boolean>`, but a JS caller is not
    // bound by that. Neither can carry a `then`, so the walk neither reads nor
    // awaits one: the refusal carries the code as its message, where a read or
    // an await would carry a `TypeError`'s.
    for (const value of [null, undefined]) {
      const router = await started({
        canActivate: () => (): never => value as never,
      });

      await expect(router.navigate("gated")).rejects.toSatisfy(
        (error: RouterError) =>
          error.code === errorCodes.CANNOT_ACTIVATE &&
          error.message === errorCodes.CANNOT_ACTIVATE,
      );

      router.stop();
    }
  });

  it("CONTROL — an object whose `then` is NOT callable stays on the synchronous branch", async () => {
    // The boundary of the widening: `{ then: 1 }` is not a thenable, so it is
    // not awaited — it is a non-boolean answer, refused on the spot with the
    // error `false` raises (#2823). Awaited, the call of `then` would throw,
    // and the refusal would carry that `TypeError` instead.
    // eslint-disable-next-line unicorn/no-thenable -- a non-callable `then` IS the boundary under test
    const notThenable = { then: 1 } as unknown as boolean;
    const router = await started({ canActivate: () => () => notThenable });

    await expect(router.navigate("gated")).rejects.toSatisfy(
      (error: RouterError) =>
        error.code === errorCodes.CANNOT_ACTIVATE &&
        error.message === errorCodes.CANNOT_ACTIVATE,
    );

    router.stop();
  });
});

describe("an Error a guard throws arrives as itself from any realm (#3088)", () => {
  it("a FOREIGN Error reaches the caller and the observers as the object it is", async () => {
    // eslint-disable-next-line sonarjs/code-eval -- as above: the only way to mint an Error of another realm
    const failure = vm.runInContext(
      "new TypeError('Failed to fetch')",
      context,
    ) as Error;
    const observed: unknown[] = [];
    const router = await started({
      canActivate: () => () => {
        throw failure;
      },
    });

    router.usePlugin(() => ({
      onTransitionError: (_toState, _fromState, error) => {
        observed.push(error);
      },
    }));

    // What makes it foreign: a carrier would arrive if this alone decided.
    expect(failure).not.toBeInstanceOf(Error);
    await expect(router.navigate("gated")).rejects.toBe(failure);
    expect(observed).toHaveLength(1);
    expect(observed[0]).toBe(failure);

    router.stop();
  });
});
