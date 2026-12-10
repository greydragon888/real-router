/**
 * The plugin's async-label checks read a callback's source through
 * `Function.prototype.toString` captured at module load (#3113, class #3109),
 * as core's `assertForwardToShape` does (#3111). A callback's own `toString`
 * is application code: called, a `toString` answering a promise made the
 * check fail with an incidental `TypeError` and left the promise without a
 * handler, and a `toString` answering any text decided the verdict.
 *
 * Each door reaches the read from a check of its own: `add` and `replace`,
 * through one batch check — `guardNoAsyncCallbacks` in `routes.ts` for every
 * slot, then `validateForwardToProperty` in `forwardTo.ts` for `forwardTo`;
 * `usePlugin` after `createRouter` — the retrospective `assertNotAsync`,
 * reached by both codecs, which `RoutesApi.get` reports as the application
 * registered them (#2348), and by no `forwardTo`, which core refuses at
 * `createRouter` first; `update` — `assertNotAsync` in `routes.ts`. A
 * disguised `forwardTo` the plugin let through meets core's own refusal, so a
 * cell that wants the plugin's text tells the two apart.
 */

import { createRouter } from "@real-router/core";
import { getRoutesApi } from "@real-router/core/api";
import { describe, expect, it } from "vitest";

import { validationPlugin } from "@real-router/validation-plugin";

import type { Route } from "@real-router/core";

const quiet = { logger: { level: "none" as const } };

const wait = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Runs `action` and lets it settle with Node's `unhandledRejection` listeners
 * — vitest's among them — swapped for a recorder.
 */
async function unhandledDuring(action: () => void): Promise<unknown[]> {
  const recorded: unknown[] = [];
  const previous = process.listeners("unhandledRejection");
  const record = (reason: unknown): void => {
    recorded.push(reason);
  };

  process.removeAllListeners("unhandledRejection");
  process.on("unhandledRejection", record);

  try {
    action();
  } finally {
    // Waited for even when `action` throws, so no rejection outlives the cell.
    await wait(20);
    process.off("unhandledRejection", record);

    for (const listener of previous) {
      process.on("unhandledRejection", listener);
    }
  }

  return recorded;
}

/** A synchronous callback, a new one per call, whose source names the transpiled-async helper. */
const transpiledShape = (): (() => string) =>
  function shaped(): string {
    const marker = "__awaiter";

    return marker.length > 0 ? "home" : "r";
  };

interface Door {
  readonly door: string;
  readonly register: (callback: unknown) => void;
  /** What the door says of a source that names `__awaiter`; `undefined` where core refuses first. */
  readonly refusal: string | undefined;
  /** What an accepted callback returns; core calls a guard factory at `update` and takes a function only. */
  readonly answer?: unknown;
}

const withPlugin = (routes: Route[]) => {
  const router = createRouter(routes, quiet);

  router.usePlugin(validationPlugin());

  return getRoutesApi(router);
};

const DOORS: readonly Door[] = [
  {
    door: "add, encodeParams",
    register: (callback) => {
      withPlugin([{ name: "home", path: "/" }]).add([
        { name: "r", path: "/r", encodeParams: callback as never },
      ]);
    },
    refusal: '[router.addRoute] encodeParams cannot be async for route "r"',
  },
  {
    door: "add, forwardTo",
    register: (callback) => {
      withPlugin([{ name: "home", path: "/" }]).add([
        { name: "r", path: "/r", forwardTo: callback as never },
      ]);
    },
    refusal:
      '[router.addRoute] forwardTo callback cannot be async for route "r"',
  },
  {
    door: "replace, encodeParams",
    register: (callback) => {
      withPlugin([{ name: "home", path: "/" }]).replace([
        { name: "home", path: "/" },
        { name: "r", path: "/r", encodeParams: callback as never },
      ]);
    },
    refusal: '[router.addRoute] encodeParams cannot be async for route "r"',
  },
  {
    door: "replace, forwardTo",
    register: (callback) => {
      withPlugin([{ name: "home", path: "/" }]).replace([
        { name: "home", path: "/" },
        { name: "r", path: "/r", forwardTo: callback as never },
      ]);
    },
    refusal:
      '[router.addRoute] forwardTo callback cannot be async for route "r"',
  },
  {
    door: "usePlugin after createRouter, encodeParams",
    register: (callback) => {
      withPlugin([
        { name: "home", path: "/" },
        { name: "r", path: "/r", encodeParams: callback as never },
      ]);
    },
    refusal: '[validation-plugin] Route "r" encoder cannot be async',
  },
  {
    door: "usePlugin after createRouter, forwardTo",
    register: (callback) => {
      withPlugin([
        { name: "home", path: "/" },
        { name: "r", path: "/r", forwardTo: callback as never },
      ]);
    },
    // Core reads the source by its own captured intrinsic and refuses at
    // `createRouter`, before the plugin exists (#3111).
    refusal: undefined,
  },
  {
    door: "update, encodeParams",
    register: (callback) => {
      withPlugin([
        { name: "home", path: "/" },
        { name: "r", path: "/r" },
      ]).update("r", { encodeParams: callback as never });
    },
    refusal: "[router.updateRoute] encodeParams cannot be an async function",
  },
  {
    door: "update, forwardTo",
    register: (callback) => {
      withPlugin([
        { name: "home", path: "/" },
        { name: "r", path: "/r" },
      ]).update("r", { forwardTo: callback as never });
    },
    refusal:
      "[router.updateRoute] forwardTo callback cannot be an async function",
  },
  {
    door: "update, canActivate",
    register: (callback) => {
      withPlugin([
        { name: "home", path: "/" },
        { name: "r", path: "/r" },
      ]).update("r", { canActivate: callback as never });
    },
    refusal: "[router.updateRoute] canActivate cannot be an async function",
    answer: () => true,
  },
  {
    door: "update, canDeactivate",
    register: (callback) => {
      withPlugin([
        { name: "home", path: "/" },
        { name: "r", path: "/r" },
      ]).update("r", { canDeactivate: callback as never });
    },
    refusal: "[router.updateRoute] canDeactivate cannot be an async function",
    answer: () => true,
  },
];

const REFUSING = DOORS.filter(
  (door): door is Door & { refusal: string } => door.refusal !== undefined,
);

describe("a callback's source is read by the intrinsic, not its own toString (#3113)", () => {
  it("CONTROL — nine doors refuse, and one is left to core", () => {
    expect(REFUSING.map(({ door }) => door)).toStrictEqual([
      "add, encodeParams",
      "add, forwardTo",
      "replace, encodeParams",
      "replace, forwardTo",
      "usePlugin after createRouter, encodeParams",
      "update, encodeParams",
      "update, forwardTo",
      "update, canActivate",
      "update, canDeactivate",
    ]);
    expect(
      DOORS.filter(({ refusal }) => refusal === undefined).map(
        ({ door }) => door,
      ),
    ).toStrictEqual(["usePlugin after createRouter, forwardTo"]);
  });

  it.each(DOORS)(
    "$door: an own toString answering a rejected promise is never called, and the callback is accepted",
    async ({ register, answer = "home" }) => {
      let calls = 0;
      const callback = Object.assign(() => answer, {
        toString: (): unknown => {
          calls += 1;

          return Promise.reject(new Error("toString rejected"));
        },
      });

      const unhandled = await unhandledDuring(() => {
        register(callback);
      });

      expect({ calls, unhandled }).toStrictEqual({ calls: 0, unhandled: [] });
    },
  );

  it.each(DOORS)(
    "$door: an own toString naming `__awaiter` does not decide the verdict",
    ({ register, answer = "home" }) => {
      const callback = Object.assign(() => answer, {
        toString: () => "function () { return __awaiter(this) }",
      });

      expect(() => {
        register(callback);
      }).not.toThrow();
    },
  );

  it.each(REFUSING)(
    "CONTROL — $door: a source that names `__awaiter` is refused",
    ({ register, refusal }) => {
      expect(() => {
        register(transpiledShape());
      }).toThrow(new TypeError(refusal));
    },
  );

  it.each(REFUSING)(
    "$door: an own toString cannot hide that source",
    ({ register, refusal }) => {
      const disguised = Object.assign(transpiledShape(), {
        toString: () => "function plain() {}",
      });

      expect(() => {
        register(disguised);
      }).toThrow(new TypeError(refusal));
    },
  );

  it.each(REFUSING)(
    "$door: a Function.prototype.toString replaced after the plugin loaded cannot hide that source",
    ({ register, refusal }) => {
      const intrinsic = Function.prototype.toString;
      let outcome: unknown = "accepted";

      Function.prototype.toString = function replaced(): string {
        return "function plain() {}";
      };

      try {
        register(transpiledShape());
      } catch (error: unknown) {
        outcome = error;
      } finally {
        Function.prototype.toString = intrinsic;
      }

      expect(outcome).toStrictEqual(new TypeError(refusal));
    },
  );
});
