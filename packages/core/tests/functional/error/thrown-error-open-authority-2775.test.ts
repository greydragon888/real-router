// Every `RouterError` core hands to consumer code stays open to the writes a
// platform tool makes into an error it handles (#2775).
//
// Node's `fetch` captures a stack trace onto the reason of an aborted signal
// before it rejects with it, and Bluebird's long stack traces define `stack` and
// add a flag on a rejection value. Both throw on an object that is not
// extensible — `Object.freeze`, `Object.seal` and `Object.preventExtensions`
// alike — so a closed error turns a cancellation into a `TypeError` at the
// consumer, and a refusal into one at the caller.
//
// ⚠ THE TABLES KEY ON CHANNELS, NOT ON THROW SITES. Their rows are the doors
// consumer code receives an error through: a rejected navigation, a rejected
// `start`, a plugin hook, a signal handed to a guard or a `subscribeLeave`
// listener, a call after `dispose`. Each row drives ONE producer behind its door,
// and a producer no row names is not driven here; the refusals of plugin
// registration are driven in `prefixless-refusal-doors-2459.test.ts`. Two static
// scans judge `src` instead: no call closes a value typed `RouterError`, and
// every error a module holds is locked.
//
// ⚑ The cached errors are SHARED: one instance per copy of core, handed to every
// router it builds. Their own fields refuse a write, so a write to `code` cannot
// travel to every consumer of it (#1606), and they stay extensible for the reason
// above: an addition to one is read by every later consumer of it.

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import * as ts from "typescript";
import { describe, expect, it } from "vitest";

import {
  createRouter,
  errorCodes,
  events,
  RouterError,
} from "@real-router/core";
import {
  getLifecycleApi,
  getPluginApi,
  getRoutesApi,
} from "@real-router/core/api";
import { freezeThrownError } from "@real-router/core/utils";

import { labelOf } from "../../helpers";
import { writeLikeTools } from "../../helpers/toolWrites";
import { locksByName, refusalSites, sourceProgram } from "../helpers";

import type { RefusalSite } from "../helpers";
import type { GuardFn, Router } from "@real-router/core";

const ROUTES = [
  { name: "home", path: "/home" },
  { name: "blocked", path: "/blocked" },
  { name: "other", path: "/other" },
];

/** A port nothing listens on: an aborted `fetch` never gets as far as it. */
const CLOSED_PORT = "http://127.0.0.1:9/";

async function started(): Promise<Router> {
  const router = createRouter(ROUTES);

  getLifecycleApi(router).addActivateGuard("blocked", () => () => false);
  await router.start("/home");

  return router;
}

const catchError = async (run: () => unknown): Promise<unknown> => {
  try {
    await run();
  } catch (error) {
    return error;
  }

  throw new Error("expected a rejection, got none");
};

/** Whether `run` throws a `TypeError`, as a write to a locked field does. */
const throwsTypeError = (run: () => void): boolean => {
  try {
    run();
  } catch (error) {
    return error instanceof TypeError;
  }

  return false;
};

const settle = (): Promise<void> =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, 0);
  });

/** One producer per row, behind a door that hands consumer code a `RouterError`. */
const CHANNELS = [
  {
    name: "navigate refused by a guard",
    shared: false,
    produce: async () => {
      const router = await started();

      return catchError(() => router.navigate("blocked"));
    },
  },
  {
    name: "navigate to the current route",
    shared: true,
    produce: async () => {
      const router = await started();

      return catchError(() => router.navigate("home"));
    },
  },
  {
    name: "navigate to an unknown route",
    shared: false,
    produce: async () => {
      const router = await started();

      return catchError(() => router.navigate("nope"));
    },
  },
  {
    name: "start on an already started router",
    shared: true,
    produce: async () => {
      const router = await started();

      return catchError(() => router.start("/home"));
    },
  },
  {
    name: "navigate before start",
    shared: true,
    produce: async () =>
      catchError(() => createRouter(ROUTES).navigate("home")),
  },
  {
    // From a `start` interceptor, before the start navigation commits.
    name: "navigate before the start navigation commits",
    shared: true,
    produce: async () => {
      const router = createRouter(ROUTES);
      let refused: Promise<unknown> | undefined;

      getPluginApi(router).addInterceptor("start", async (next, path) => {
        refused = catchError(() => router.navigate("other"));

        return next(path);
      });
      await router.start("/home");

      return refused;
    },
  },
  {
    name: "a route door after dispose",
    shared: false,
    produce: async () => {
      const router = await started();

      router.dispose();

      return catchError(async () => {
        getRoutesApi(router).add({ name: "z", path: "/z" });
      });
    },
  },
  {
    // The end of another navigation is the one value a guard throws that core
    // re-codes, and the caller gets the copy.
    name: "a guard that rejects with another navigation's end",
    shared: false,
    produce: async () => {
      const router = createRouter(ROUTES);
      const other = await started();

      getLifecycleApi(router).addActivateGuard("blocked", () => async () => {
        await other.navigate("blocked");

        return true;
      });
      await router.start("/home");

      return catchError(() => router.navigate("blocked"));
    },
  },
  {
    // The guard's own instance: core hands it on, and closes nothing on it.
    name: "a guard that throws a RouterError",
    shared: false,
    produce: async () => {
      const router = createRouter(ROUTES);

      getLifecycleApi(router).addActivateGuard("blocked", () => () => {
        throw new RouterError("CUSTOM", { message: "mine" });
      });
      await router.start("/home");

      return catchError(() => router.navigate("blocked"));
    },
  },
  {
    name: "navigateToNotFound refused by a deactivate guard",
    shared: false,
    produce: async () => {
      const router = createRouter(ROUTES, { allowNotFound: true });

      getLifecycleApi(router).addDeactivateGuard("home", () => () => false);
      await router.start("/home");

      return catchError(() => router.navigateToNotFound("/nope"));
    },
  },
  {
    name: "start on a path that matches nothing",
    shared: false,
    produce: async () =>
      catchError(() =>
        createRouter(ROUTES, { allowNotFound: false }).start("/nope"),
      ),
  },
  {
    // The route disappears BETWEEN the transition starting and its commit, so
    // `completeTransition` refuses a target the table no longer has.
    name: "a route removed mid-transition",
    shared: false,
    produce: async () => {
      const router = createRouter(ROUTES);

      getLifecycleApi(router).addActivateGuard("blocked", () => async () => {
        getRoutesApi(router).remove("blocked");

        return true;
      });
      await router.start("/home");

      return catchError(() => router.navigate("blocked"));
    },
  },
  {
    name: "the error a plugin's onTransitionError receives",
    shared: false,
    produce: async () => {
      const router = await started();
      let seen: unknown;

      router.usePlugin(() => ({
        onTransitionError: (_to, _from, error) => {
          seen = error;
        },
      }));
      await catchError(() => router.navigate("blocked"));

      return seen;
    },
  },
  {
    // The removal of "a route removed mid-transition", from a SYNCHRONOUS
    // guard: the refusal reaches the caller through `handleNavigateError`.
    name: "a route removed by a synchronous guard",
    shared: false,
    produce: async () => {
      const router = createRouter(ROUTES);

      getLifecycleApi(router).addActivateGuard("blocked", () => () => {
        getRoutesApi(router).remove("blocked");

        return true;
      });
      await router.start("/home");

      return catchError(() => router.navigate("blocked"));
    },
  },
  {
    name: "the caller's own signal aborted while a leave listener is pending",
    shared: false,
    produce: async () => {
      const router = createRouter(ROUTES);
      const controller = new AbortController();

      await router.start("/home");
      router.subscribeLeave(() => new Promise<void>(() => {}));

      const pending = catchError(() =>
        router.navigate("other", {}, {}, { signal: controller.signal }),
      );

      controller.abort("the caller changed its mind");

      return pending;
    },
  },
  {
    name: "navigate stopped while a leave listener is pending",
    shared: false,
    produce: async () => {
      const router = createRouter(ROUTES);

      await router.start("/home");
      router.subscribeLeave(() => new Promise<void>(() => {}));

      const pending = catchError(() => router.navigate("other"));

      router.stop();

      return pending;
    },
  },
  {
    name: "a guard's signal.reason once its navigation is stopped",
    shared: false,
    produce: async () => {
      const router = createRouter(ROUTES);
      let signal: AbortSignal | undefined;

      getLifecycleApi(router).addActivateGuard(
        "blocked",
        () => (_to, _from, received) => {
          signal = received;

          return new Promise<boolean>(() => {});
        },
      );
      await router.start("/home");

      const pending = catchError(() => router.navigate("blocked"));

      router.stop();
      await pending;

      return signal?.reason;
    },
  },
] as const;

const SHARED_CHANNELS = CHANNELS.filter(({ shared }) => shared);

const pendingForever = (): Promise<boolean> => new Promise<boolean>(() => {});

type Answer = () => boolean | Promise<boolean>;

interface End {
  readonly name: string;
  /** The code the signal's reason carries — the cell's proof it reached this end. */
  readonly code: string;
  /** Whether the navigation gets as far as its `subscribeLeave` listeners. */
  readonly reachesLeave: boolean;
  readonly activate?: Answer;
  readonly deactivate?: Answer;
  readonly end?: (router: Router) => unknown;
}

/**
 * Sources of the two ends of a navigation that does not commit whose abort
 * reason CORE builds: a cancellation — the machine's `CANCEL` — and a failure,
 * which aborts the signal with what the navigation rejects with.
 */
const ENDS: readonly End[] = [
  {
    name: "stop() while an async guard is pending",
    code: errorCodes.TRANSITION_CANCELLED,
    reachesLeave: true,
    activate: pendingForever,
    end: (router) => {
      router.stop();
    },
  },
  {
    name: "dispose() while an async guard is pending",
    code: errorCodes.TRANSITION_CANCELLED,
    reachesLeave: true,
    activate: pendingForever,
    end: (router) => {
      router.dispose();
    },
  },
  {
    name: "a second navigation while an async guard is pending",
    code: errorCodes.TRANSITION_CANCELLED,
    reachesLeave: true,
    activate: pendingForever,
    end: (router) => router.navigate("other"),
  },
  {
    name: "a synchronous guard refuses",
    code: errorCodes.CANNOT_ACTIVATE,
    reachesLeave: true,
    activate: () => false,
  },
  {
    name: "an async guard refuses",
    code: errorCodes.CANNOT_ACTIVATE,
    reachesLeave: true,
    activate: async () => false,
  },
  {
    name: "a deactivate guard refuses",
    code: errorCodes.CANNOT_DEACTIVATE,
    reachesLeave: false,
    deactivate: () => false,
  },
];

const LEAVE_ENDS = ENDS.filter(({ reachesLeave }) => reachesLeave);

interface Ended {
  /** The signal the row's guard received. */
  readonly guard: AbortSignal | undefined;
  /** The signal the first `subscribeLeave` call received. */
  readonly leave: AbortSignal | undefined;
}

const capturing =
  (answer: Answer, into: { guard?: AbortSignal | undefined }) =>
  (): GuardFn =>
  (_to, _from, signal) => {
    into.guard = signal;

    return answer();
  };

/** Ends a navigation to `blocked` the way `row` says, and hands back its signals. */
async function runEnd(row: End): Promise<Ended> {
  const router = createRouter(ROUTES);
  const seen: { guard?: AbortSignal; leave?: AbortSignal } = {};
  const lifecycle = getLifecycleApi(router);

  if (row.activate) {
    lifecycle.addActivateGuard("blocked", capturing(row.activate, seen));
  }

  if (row.deactivate) {
    lifecycle.addDeactivateGuard("home", capturing(row.deactivate, seen));
  }

  await router.start("/home");
  router.subscribeLeave(({ signal }) => {
    seen.leave ??= signal;
  });

  const pending = catchError(() => router.navigate("blocked"));

  await settle();
  await row.end?.(router);
  await pending;

  return { guard: seen.guard, leave: seen.leave };
}

/**
 * Reasons the APPLICATION hands in reach the signal as they are — the controls
 * for the table above: core neither copies nor closes them.
 */
const HANDED_IN = [
  {
    name: "the caller's opts.signal aborted with its own error",
    run: async () => {
      const router = createRouter(ROUTES);
      const controller = new AbortController();
      const own = new Error("the caller's own");
      let guard: AbortSignal | undefined;

      getLifecycleApi(router).addActivateGuard(
        "blocked",
        () => (_to, _from, signal) => {
          guard = signal;

          return pendingForever();
        },
      );
      await router.start("/home");

      const pending = catchError(() =>
        router.navigate("blocked", {}, {}, { signal: controller.signal }),
      );

      await settle();
      controller.abort(own);
      await pending;

      return { reason: guard?.reason, own };
    },
  },
  ...(
    ["synchronous guard that throws", "guard that rejects with"] as const
  ).map((way) => ({
    name: `a ${way} its own error`,
    run: async () => {
      const router = createRouter(ROUTES);
      const own = new Error("the guard's own");
      let guard: AbortSignal | undefined;

      getLifecycleApi(router).addActivateGuard(
        "blocked",
        () => (_to, _from, signal) => {
          guard = signal;

          if (way === "guard that rejects with") {
            return Promise.reject(own);
          }

          throw own;
        },
      );
      await router.start("/home");
      await catchError(() => router.navigate("blocked"));

      return { reason: guard?.reason as unknown, own: own };
    },
  })),
  {
    name: "a guard cancelling quietly with its own RouterError",
    run: async () => {
      const router = createRouter(ROUTES);
      const own = new RouterError(errorCodes.TRANSITION_CANCELLED);
      let guard: AbortSignal | undefined;

      getLifecycleApi(router).addActivateGuard(
        "blocked",
        () => (_to, _from, signal) => {
          guard = signal;

          throw own;
        },
      );
      await router.start("/home");
      await catchError(() => router.navigate("blocked"));

      return { reason: guard?.reason, own };
    },
  },
  {
    name: "the caller's opts.signal aborted with no reason",
    run: async () => {
      const router = createRouter(ROUTES);
      const controller = new AbortController();
      let guard: AbortSignal | undefined;

      getLifecycleApi(router).addActivateGuard(
        "blocked",
        () => (_to, _from, signal) => {
          guard = signal;

          return pendingForever();
        },
      );
      await router.start("/home");

      const pending = catchError(() =>
        router.navigate("blocked", {}, {}, { signal: controller.signal }),
      );

      await settle();
      controller.abort();
      await pending;

      return { reason: guard?.reason, own: controller.signal.reason };
    },
  },
  {
    name: "a subscribeLeave listener throwing its own error",
    run: async () => {
      const router = createRouter(ROUTES);
      const own = new Error("the listener's own");
      let leave: AbortSignal | undefined;

      await router.start("/home");
      router.subscribeLeave(({ signal }) => {
        leave = signal;

        throw own;
      });
      await catchError(() => router.navigate("other"));

      return { reason: leave?.reason, own };
    },
  },
] as const;

const SRC = path.resolve(__dirname, "../../../src");

/** The members that close an object: `Object.freeze` and its two siblings. */
const CLOSERS = new Set(["freeze", "seal", "preventExtensions"]);

/** The member a `.x` / `["x"]` access names, if it is statically knowable. */
function memberNameOf(node: ts.Expression): string | undefined {
  if (ts.isPropertyAccessExpression(node)) {
    return node.name.text;
  }

  return ts.isElementAccessExpression(node) &&
    ts.isStringLiteralLike(node.argumentExpression)
    ? node.argumentExpression.text
    : undefined;
}

/**
 * What an identifier stands for, through an import: the initializer of the
 * `const` it names, or the verdict on the destructure that binds it.
 */
function aliasOf(
  node: ts.Identifier,
  checker: ts.TypeChecker,
): ts.Expression | boolean {
  const symbol = checker.getSymbolAtLocation(node);
  const resolved =
    symbol !== undefined && symbol.flags & ts.SymbolFlags.Alias
      ? checker.getAliasedSymbol(symbol)
      : symbol;
  const declaration = resolved?.declarations?.[0];

  if (declaration !== undefined && ts.isBindingElement(declaration)) {
    const property = declaration.propertyName ?? declaration.name;

    return ts.isIdentifier(property) && CLOSERS.has(property.text);
  }

  return declaration !== undefined &&
    ts.isVariableDeclaration(declaration) &&
    declaration.initializer !== undefined
    ? declaration.initializer
    : false;
}

/**
 * Whether `callee` names a closer: a member access, or an identifier that
 * stands for one. Parentheses around the callee change nothing, and an alias
 * chain is followed a few links deep, where a cycle ends.
 */
function namesCloser(callee: ts.Expression, checker: ts.TypeChecker): boolean {
  let node = callee;

  for (let link = 0; link <= 5; link++) {
    while (ts.isParenthesizedExpression(node)) {
      node = node.expression;
    }

    const member = memberNameOf(node);

    if (member !== undefined) {
      return CLOSERS.has(member);
    }

    if (!ts.isIdentifier(node)) {
      return false;
    }

    const alias = aliasOf(node, checker);

    if (typeof alias === "boolean") {
      return alias;
    }

    node = alias;
  }

  return false;
}

/** Whether a value of `type` can be a `RouterError`: the class, a union holding it, a parameter it bounds. */
function holdsRouterError(type: ts.Type, checker: ts.TypeChecker): boolean {
  const bound = type.isTypeParameter()
    ? checker.getBaseConstraintOfType(type)
    : type;

  if (bound === undefined) {
    return false;
  }

  return (bound.isUnion() ? bound.types : [bound]).some(
    (member) => member.getSymbol()?.getName() === "RouterError",
  );
}

/**
 * Every call under `root` that closes a value typed `RouterError`, as
 * `file:line · callee`. Asked of the type, not of how the value was built, so
 * a helper's return, a binding and a parameter are judged alike. `closers`
 * counts the closing calls read and `locks` the `lockSharedError` calls on a
 * `RouterError`: the floors that tell an empty answer from a blind scan.
 */
function closedRouterErrors(
  program: ts.Program,
  root: string,
): {
  readonly closers: number;
  readonly locks: number;
  readonly closed: string[];
} {
  const checker = program.getTypeChecker();
  const closed: string[] = [];
  let closers = 0;
  let locks = 0;

  for (const source of program.getSourceFiles()) {
    // The program also holds the lib and what `src` imports: skipping them is
    // a cost, not a verdict, since neither calls a closer on a `RouterError`.
    if (!source.fileName.startsWith(root)) {
      continue;
    }

    const visit = (node: ts.Node): void => {
      if (ts.isCallExpression(node)) {
        const typed = node.arguments.some((argument) =>
          holdsRouterError(checker.getTypeAtLocation(argument), checker),
        );

        if (namesCloser(node.expression, checker)) {
          closers++;

          if (typed) {
            const { line } = source.getLineAndCharacterOfPosition(
              node.getStart(source),
            );

            closed.push(
              `${path.relative(root, source.fileName)} · line ${line + 1} · ${node.expression.getText(source)}`,
            );
          }
        } else if (
          typed &&
          node.expression.getText(source) === "lockSharedError"
        ) {
          locks++;
        }
      }

      ts.forEachChild(node, visit);
    };

    visit(source);
  }

  return { closers, locks, closed };
}

/**
 * The binding a site's error is stored under: through the mark, the tag's
 * template, parentheses and casts — not through any other call, which would
 * name what the call returns.
 */
function bindingOf(site: RefusalSite): ts.VariableDeclaration | undefined {
  let node: ts.Node = site.node;

  while (
    (ts.isCallExpression(node.parent) &&
      node.parent.expression.getText(site.source) === "markThrownError") ||
    ts.isTaggedTemplateExpression(node.parent) ||
    ts.isParenthesizedExpression(node.parent) ||
    ts.isAsExpression(node.parent)
  ) {
    node = node.parent;
  }

  return ts.isVariableDeclaration(node.parent) &&
    ts.isIdentifier(node.parent.name)
    ? node.parent
    : undefined;
}

/**
 * The errors a module holds at its top level — one instance for every router
 * in the process — and whether a top-level statement of the same file locks
 * each. Derived from the constructions, not from a name.
 */
function sharedErrors(
  sites: readonly RefusalSite[],
): { readonly name: string; readonly locked: boolean }[] {
  return sites.flatMap((site) => {
    const binding = bindingOf(site);

    if (binding?.parent.parent.parent !== site.source) {
      return [];
    }

    const name = (binding.name as ts.Identifier).text;

    return [
      {
        name: `${site.file} · ${name}`,
        locked: site.source.statements.some((statement) =>
          locksByName(statement, name, site.source),
        ),
      },
    ];
  });
}

const SITES = refusalSites(SRC);
const SHARED = sharedErrors(SITES);
const CLOSED = closedRouterErrors(sourceProgram(), SRC);

/**
 * The planted twins of both scans, read here rather than in a cell: a cell
 * reads a file or two (`cell-read-budget-authority-2818`).
 */
const PLANTED = ((): {
  readonly shared: ReturnType<typeof sharedErrors>;
  readonly closed: ReturnType<typeof closedRouterErrors>;
} => {
  const directory = mkdtempSync(path.join(tmpdir(), "open-authority-"));

  try {
    writeFileSync(
      path.join(directory, "modules.ts"),
      [
        "export const LOCKED = new RouterError(errorCodes.A);",
        "lockSharedError(LOCKED);",
        "export const UNLOCKED = new RouterError(errorCodes.B);",
        "export const FROZEN_TAG = at.code(errorCodes.C)`c`;",
        "Object.freeze(FROZEN_TAG);",
        "// lockSharedError(UNLOCKED);",
        "export function open() { throw markThrownError(new RouterError(errorCodes.D)); }",
      ].join("\n"),
    );

    const closers = path.join(directory, "closers.ts");

    writeFileSync(
      closers,
      [
        "class RouterError extends Error {}",
        "class Other {}",
        "declare function markThrownError<E extends RouterError>(error: E): E;",
        "declare function helper(): RouterError;",
        "declare function lockSharedError(error: RouterError): void;",
        "const lock = Object.preventExtensions;",
        "const relock = lock;",
        "const { seal } = Object;",
        "const cycleA: any = cycleB;",
        "const cycleB: any = cycleA;",
        'export function wrapped() { throw Object.freeze(markThrownError(new RouterError("A"))); }',
        "export function seam() { throw (Object.freeze)(helper()); }",
        'export function bound() { const err = new RouterError("C"); seal(err); throw err; }',
        "export function aliased() { throw lock(helper()); }",
        "export function realiased() { throw relock(helper()); }",
        "export function generic<E extends RouterError>(error: E): E { return Object.freeze(error); }",
        "export function either(error: RouterError | Other) { return Reflect.preventExtensions(error); }",
        'export function keyed() { throw Object["seal"](helper()); }',
        "export function cyclic() { cycleA(helper()); }",
        'export const container = Object.freeze({ error: new RouterError("G") });',
        'export const list = Object.freeze(["x"]);',
        'export function open() { throw markThrownError(new RouterError("I")); }',
        "lockSharedError(helper());",
        "lockSharedError(new Other() as never);",
      ].join("\n"),
    );

    return {
      shared: sharedErrors(refusalSites(directory)),
      closed: closedRouterErrors(
        ts.createProgram({
          rootNames: [closers],
          options: { noLib: true, noResolve: true, noEmit: true },
        }),
        directory,
      ),
    };
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
})();

describe("thrown-error open authority (#2775)", () => {
  it("counts each table outside its `each`", () => {
    // Counted outside the `each` (`table-vacuity-authority`): an empty table
    // registers no cells and still exits green.
    expect(CHANNELS).toHaveLength(17);
    expect(SHARED_CHANNELS).toHaveLength(4);
    expect(ENDS).toHaveLength(6);
    expect(LEAVE_ENDS).toHaveLength(5);
    expect(HANDED_IN).toHaveLength(6);
  });

  it("the detector tells an open error from a closed one", () => {
    // Without this, "every row is open" could equally mean the detector cannot
    // throw.
    expect(() => {
      writeLikeTools(new RouterError("X"));
    }).not.toThrow();

    for (const close of [
      Object.freeze,
      Object.seal,
      Object.preventExtensions,
      // Extensible, with a `stack` no tool may redefine.
      (error: RouterError) =>
        Object.defineProperty(error, "stack", { configurable: false }),
    ]) {
      expect(() => {
        writeLikeTools(close(new RouterError("X")));
      }).toThrow(TypeError);
    }
  });

  it("no call in src closes a RouterError", () => {
    // Floors rather than a census: a scan that reads no closing call, or one
    // that cannot recognise the class, would read as "none closed". `src` calls
    // many of its closers through a captured alias, so a scan blind to aliases
    // falls under the first floor too.
    expect(CLOSED.closers).toBeGreaterThan(50);
    expect(CLOSED.locks).toBe(SHARED.length);
    expect(CLOSED.closed).toStrictEqual([]);
  });

  it("finds the errors a module holds for every router", () => {
    // A vacuity guard, not a census: an empty list registers no cells.
    expect(SHARED.length).toBeGreaterThanOrEqual(4);
  });

  it.each(SHARED)(
    "$name has its fields locked where it is declared",
    ({ locked }) => {
      expect(locked).toBe(true);
    },
  );

  it("CONTROL — both scans classify planted code in both polarities", () => {
    expect(PLANTED.shared).toStrictEqual([
      { name: "modules.ts · LOCKED", locked: true },
      { name: "modules.ts · UNLOCKED", locked: false },
      { name: "modules.ts · FROZEN_TAG", locked: false },
    ]);
    expect(PLANTED.closed).toStrictEqual({
      closers: 10,
      locks: 1,
      closed: [
        "closers.ts · line 11 · Object.freeze",
        "closers.ts · line 12 · (Object.freeze)",
        "closers.ts · line 13 · seal",
        "closers.ts · line 14 · lock",
        "closers.ts · line 15 · relock",
        "closers.ts · line 16 · Object.freeze",
        "closers.ts · line 17 · Reflect.preventExtensions",
        'closers.ts · line 18 · Object["seal"]',
      ],
    });
  });

  it("freezeThrownError, which URL plugins already published import, hands back the error it is given", () => {
    const error = new RouterError("X");

    // eslint-disable-next-line @typescript-eslint/no-deprecated -- the name published plugins call is the subject
    expect(freezeThrownError(error)).toBe(error);
    expect(() => {
      writeLikeTools(error);
    }).not.toThrow();
  });

  it.each(CHANNELS)(
    "$name: hands back a RouterError a tool can write into",
    async ({ produce }) => {
      const error = await produce();

      expect(error).toBeInstanceOf(Error);
      expect((error as { code?: unknown }).code).toBeTypeOf("string");
      expect(() => {
        writeLikeTools(error);
      }).not.toThrow();
    },
  );

  it.each(SHARED_CHANNELS)(
    "$name: one instance for every router, whose fields refuse a write",
    async ({ produce }) => {
      const first = (await produce()) as Record<PropertyKey, unknown>;
      // The fields a `RouterError` is built with, read off a fresh one: a
      // tool's own additions to the shared instance are not core's.
      const fields = Reflect.ownKeys(new RouterError("X")).filter(
        (key) => key !== "stack",
      );

      await expect(produce()).resolves.toBe(first);
      expect(fields).toStrictEqual(expect.arrayContaining(["code", "message"]));

      const before = fields.map((key) => first[key]);
      const writable = fields.filter(
        (key) =>
          !throwsTypeError(() => {
            first[key] = "REWRITTEN";
          }),
      );
      const deletable = fields.filter(
        (key) =>
          !throwsTypeError(() => {
            delete first[key];
          }),
      );

      expect({ writable, deletable }).toStrictEqual({
        writable: [],
        deletable: [],
      });
      expect(fields.map((key) => first[key])).toStrictEqual(before);
      expect(Object.isExtensible(first)).toBe(true);
    },
  );

  it("the Error built for a thrown value that is not one is open to a tool", async () => {
    const router = createRouter(ROUTES);

    getLifecycleApi(router).addActivateGuard("blocked", () => () => {
      // eslint-disable-next-line @typescript-eslint/only-throw-error -- a thrown non-Error is the subject
      throw "boom";
    });
    await router.start("/home");

    const error = await catchError(() => router.navigate("blocked"));

    expect(error).toMatchObject({ cause: "boom" });
    expect(() => {
      writeLikeTools(error);
    }).not.toThrow();
  });

  it("a $$error listener receives a refusal it can write into", async () => {
    // ⚠ Written INSIDE the listener: the same object reaches the caller
    // afterwards, so a check made once the navigation settles cannot say what
    // the listener could do.
    const router = createRouter(ROUTES);
    let atListener: { open: boolean; code: unknown } | undefined;

    getPluginApi(router).addEventListener(
      events.TRANSITION_ERROR,
      (_to: unknown, _from: unknown, error: RouterError | Error) => {
        let open = true;

        try {
          writeLikeTools(error);
        } catch {
          open = false;
        }

        atListener = { open, code: labelOf(error) };
      },
    );
    getLifecycleApi(router).addActivateGuard("blocked", () => async () => {
      getRoutesApi(router).remove("blocked");

      return true;
    });
    await router.start("/home");
    await catchError(() => router.navigate("blocked"));

    // CONTROL: the listener fired on THIS refusal, or the cell measures nothing.
    expect(atListener?.code).toBe(errorCodes.ROUTE_NOT_FOUND);
    expect(atListener?.open).toBe(true);
  });

  describe.each(ENDS)("$name", (row) => {
    it("aborts the guard's signal with a reason a tool can write into", async () => {
      const { guard } = await runEnd(row);

      expect(guard?.aborted).toBe(true);
      expect((guard?.reason as { code?: unknown }).code).toBe(row.code);
      expect(() => {
        writeLikeTools(guard?.reason);
      }).not.toThrow();
    });
  });

  describe.each(LEAVE_ENDS)("$name", (row) => {
    it("aborts the leave signal with a reason a tool can write into", async () => {
      const { leave } = await runEnd(row);

      expect(leave?.aborted).toBe(true);
      expect((leave?.reason as { code?: unknown }).code).toBe(row.code);
      expect(() => {
        writeLikeTools(leave?.reason);
      }).not.toThrow();
    });
  });

  it.each(HANDED_IN)(
    "$name: reaches the signal as the application handed it",
    async ({ run }) => {
      const { reason, own } = await run();

      expect(reason).toBe(own);
      expect(() => {
        writeLikeTools(reason);
      }).not.toThrow();
    },
  );

  it("Node's fetch rejects with the reason of a cancelled navigation", async () => {
    const { guard } = await runEnd(ENDS[0]);

    expect(guard?.aborted).toBe(true);

    await expect(fetch(CLOSED_PORT, { signal: guard! })).rejects.toBe(
      guard?.reason,
    );
  });

  it("Node's fetch rejects with the reason of a refused navigation", async () => {
    const { leave } = await runEnd(ENDS[3]);

    expect(leave?.aborted).toBe(true);

    await expect(fetch(CLOSED_PORT, { signal: leave! })).rejects.toBe(
      leave?.reason,
    );
  });
});
