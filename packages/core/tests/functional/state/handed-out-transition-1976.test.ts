import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import * as ts from "typescript";
import { describe, expect, it } from "vitest";

import { createRouter } from "@real-router/core";
import { getPluginApi, getRoutesApi } from "@real-router/core/api";

import type { State } from "@real-router/core/types";

const SRC_DIR = path.resolve(__dirname, "../../../src");

/**
 * The doors this file exercises, by the member name the scan below reports.
 *
 * ⚠ Hand-enumerated ONCE, and then checked against the compiler — because the
 * hand list was wrong. The first version of this file called itself "every door"
 * and had never heard of THREE: `navigateToDefault`, `revalidateToNotFound`,
 * and `navigateToState` — the last of them the door whose producer this very fix
 * changed. The cell below is what found them, and it is what keeps this list
 * honest; no total is written down, because the list IS the total.
 *
 * `state` is `PathReading.state`: what `readPath` hands back holds the state
 * rather than being it.
 */
const DOORS = [
  "buildNavigationState",
  "getPreviousState",
  "getState",
  "makeState",
  "matchPath",
  "navigate",
  "navigateToDefault",
  "navigateToNotFound",
  "navigateToState",
  "start",
  "state",
] as const;

/**
 * Members of the public surface whose return type mentions `State` but which
 * hand nothing BACK — each named, with why, so the set below stays a closed
 * claim rather than a filter that quietly grows.
 *
 * `route`, `previousRoute` and `nextRoute` are payload FIELDS of `subscribe` /
 * `subscribeLeave`, i.e. states the router passes IN. They are
 * `pending-target-authority`'s subject, and covering them here would duplicate
 * that matrix rather than extend this one.
 *
 * `"navigateToState:entry"` and `"areStatesEqual:entry"` are check positions:
 * an entry is the argument list core passes IN to a check, and a check hands
 * nothing back. They keep their quotes because both scans read a key as it is
 * written.
 *
 * `CODEC_ROUND_TRIP` is a diagnostic kind: its `state` is the one `navigate`,
 * `navigateToDefault` or `buildNavigationState` is building, passed IN to a
 * listener, which hands nothing back. All three doors are rows of the table
 * below.
 */
const NOT_DOORS = new Set([
  "route",
  "previousRoute",
  "nextRoute",
  '"navigateToState:entry"',
  '"areStatesEqual:entry"',
  "CODEC_ROUND_TRIP",
]);

/**
 * The declarations a public door has to be added to. A member that appears on
 * none of them is not reachable from outside the package, whatever it returns.
 *
 * ⚠ This is the anchor, and the hand-written FILE list below is CHECKED
 * against it rather than trusted. A path list is where a door hides: a
 * declaration file nobody scanned drops its whole interface from both censuses
 * in silence, and whether that costs a door depends on what the interface
 * happens to return — luck a census must not run on.
 *
 * ⚑ The scan stays scoped to these declarations rather than to all of `src`:
 * every other `State`-returning member there is declared on a type no
 * published entry carries — a namespace, an FSM payload, a DI or other
 * core-internal type, or `RouterInternals` (#2386).
 */
const SURFACE_DECLARATIONS = new Set([
  "Router", // the facade class and its interface
  "Navigator",
  "PluginApi",
  "PathReading",
  "RoutesApi",
  "LifecycleApi",
  "SubscribeState",
  "LeaveState",
]);

/** The declaration files that make up the public surface both scans below read. */
const SURFACE_FILES = [
  "Router.ts",
  "api/types.ts",
  "types/api.ts",
  "types/router.ts",
].map((f) => path.join(SRC_DIR, f));

/**
 * What a member ultimately hands back, past any curried arrows.
 *
 * ⚠ Structural, and NOT a regex over the type's text. `/=>\s*(void|boolean)/`
 * reads as "excludes callbacks", but it is unanchored, so it also excludes a
 * genuine door whose type merely CONTAINS an arrow —
 * `(cb: (s: State) => void) => State` returns a `State` and was swallowed in
 * silence. Measured: planted on `RouterInternals`, every cell of this file
 * stayed green, in the one cell whose promise is that no door can be forgotten.
 */
function finalReturnType(node: ts.TypeNode): ts.TypeNode {
  let current = node;

  while (ts.isFunctionTypeNode(current)) {
    current = current.type;
  }

  return current;
}

/**
 * Which declarations each `NOT_DOORS` name belongs to.
 *
 * ⚠ An exclusion list is the one part of a derived census that can still hide a
 * door, and only by being trusted. This makes it checkable: the cell below
 * asserts each excluded name is declared ONLY on a subscribe-payload type,
 * `CheckPositionMap` or `DiagnosticEventMap`, so a real door added under one of
 * those names cannot slip through the filter that exists to keep the list
 * honest.
 */
function ownersOf(names: ReadonlySet<string>): Record<string, string[]> {
  const owners: Record<string, string[]> = {};

  for (const file of SURFACE_FILES) {
    const source = ts.createSourceFile(
      file,
      readFileSync(file, "utf8"),
      ts.ScriptTarget.Latest,
      /* setParentNodes */ true,
      ts.ScriptKind.TS,
    );

    const visit = (node: ts.Node, owner: string): void => {
      const scope =
        (ts.isInterfaceDeclaration(node) ||
          ts.isTypeAliasDeclaration(node) ||
          ts.isClassDeclaration(node)) &&
        node.name !== undefined
          ? node.name.getText(source)
          : owner;

      if (
        (ts.isPropertySignature(node) ||
          ts.isMethodSignature(node) ||
          ts.isMethodDeclaration(node)) &&
        node.name !== undefined &&
        names.has(node.name.getText(source))
      ) {
        const key = node.name.getText(source);

        owners[key] ??= [];
        owners[key].push(scope);
      }

      ts.forEachChild(node, (child) => {
        visit(child, scope);
      });
    };

    visit(source, "(module)");
  }

  return owners;
}

/**
 * Every file under `src` that declares one of {@link SURFACE_DECLARATIONS}.
 *
 * Walked, not listed, so `SURFACE_FILES` stops being a claim: if a public
 * declaration moves or a new one is added to a file the scan does not read, the
 * cell below reds instead of the census quietly shrinking.
 */
function surfaceDeclarationFiles(): string[] {
  const found = new Set<string>();

  for (const file of tsFilesUnder(SRC_DIR)) {
    const source = ts.createSourceFile(
      file,
      readFileSync(file, "utf8"),
      ts.ScriptTarget.Latest,
      /* setParentNodes */ true,
      ts.ScriptKind.TS,
    );

    const visit = (node: ts.Node): void => {
      const declares =
        (ts.isInterfaceDeclaration(node) || ts.isClassDeclaration(node)) &&
        node.name !== undefined &&
        SURFACE_DECLARATIONS.has(node.name.getText(source));

      if (declares) {
        found.add(file);
      }

      ts.forEachChild(node, visit);
    };

    visit(source);
  }

  return [...found].toSorted((a, b) => a.localeCompare(b));
}

/** Every `.ts` under a directory. */
function tsFilesUnder(directory: string): string[] {
  const out: string[] = [];

  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const full = path.join(directory, entry.name);

    if (entry.isDirectory()) {
      out.push(...tsFilesUnder(full));
    } else if (entry.name.endsWith(".ts")) {
      out.push(full);
    }
  }

  return out;
}

/** Every public member that ultimately hands back a `State`. */
function stateReturningMembers(): string[] {
  const names = new Set<string>();

  for (const file of SURFACE_FILES) {
    const source = ts.createSourceFile(
      file,
      readFileSync(file, "utf8"),
      ts.ScriptTarget.Latest,
      /* setParentNodes */ true,
      ts.ScriptKind.TS,
    );

    const visit = (node: ts.Node): void => {
      const named =
        ts.isMethodDeclaration(node) ||
        ts.isMethodSignature(node) ||
        ts.isPropertySignature(node);

      if (named && node.type !== undefined && node.name !== undefined) {
        const name = node.name.getText(source);

        // A DOOR is a member whose FINAL return type mentions a state. A
        // listener parameter list mentions one too, and so does a callback
        // typed `=> void` / `=> boolean`; neither hands anything back to the
        // caller of the member, and neither survives `finalReturnType`.
        //
        // ⚠ The predicate is a named `const` rather than an inline
        // `/…/.test(…)`: `vitest/no-conditional-tests` reads a `.test(` call
        // inside an `if` as the vitest global `test()` in a conditional.
        const returnsState = /\bState\b/.test(
          finalReturnType(node.type).getText(source),
        );

        if (returnsState && !name.startsWith("#")) {
          names.add(name);
        }
      }

      ts.forEachChild(node, visit);
    };

    visit(source);
  }

  return [...names].toSorted((a, b) => a.localeCompare(b));
}

/**
 * The RETURN side of #1976: every door that hands a `State` back to a caller
 * hands back one that carries `transition`.
 *
 * `pending-target-authority` is the complement — it walks the surfaces a state
 * is passed INTO (guards, plugin hooks, event listeners, `subscribeLeave`).
 * This file closes the other half of the circle, because the entry points that
 * RETURN a state are a different set: `matchPath`, `makeState`,
 * `buildNavigationState` and `navigateToState` reach no listener at all.
 *
 * ⚠ "Every door" is a claim, and the hand-written version of it was FALSE —
 * three doors were missing. The list is checked against the compiler now: see
 * `DOORS` and the cell that derives it.
 *
 * ⚑ Written as one table rather than a cell per door, on purpose. The failure
 * this guards is a producer added or changed WITHOUT its door being thought of,
 * so what has to be cheap is adding the next door to the list — and what has to
 * be impossible is a door drifting out of it unnoticed.
 *
 * ⚠ **This table and the matrix are complementary BY MEASUREMENT.** Deleting
 * the field from each producer in turn:
 *
 * | producer                                  | reds here | reds the matrix |
 * | ----------------------------------------- | --------- | --------------- |
 * | `pipeline/buildState` (both terminals)    | yes       | yes             |
 * | `NavigationNamespace.#copyChannels`       | **no**    | yes             |
 * | `pipeline/materializePending` on its own  | no        | no              |
 *
 * The second row is why both files exist: `completeTransition` commits a
 * second state carrying its own `transition` before any door here returns, so
 * a `start()`-path target built without the field is INVISIBLE from the return
 * side — that gap lives only while the state is pending, which is where the
 * matrix looks. It stays **no** with the direct `navigateToState` call below,
 * `#copyChannels`'s own door. The third row reds nothing because no door hands
 * out what `materializePending` builds: its one caller, the exact-match arm of
 * `isActiveRoute`, reads three fields of it.
 */
describe("every door hands back a State carrying transition (#1976)", () => {
  function mk() {
    return createRouter([
      { name: "home", path: "/home" },
      { name: "next", path: "/next" },
      { name: "q", path: "/q?filter" },
    ]);
  }

  const shape = (state: unknown): string => {
    const value = (state as { transition?: unknown } | null | undefined)
      ?.transition;

    if (value === undefined) {
      return "ABSENT";
    }

    return typeof (value as { reason?: unknown }).reason === "string"
      ? "TransitionMeta"
      : "NOT-A-TRANSITION";
  };

  it("the whole set of doors, in one assertion", async () => {
    const router = mk();
    const table: Record<string, string> = {};

    const started = await router.start("/home");

    table["start() resolves"] = shape(started);
    table["getState() after start"] = shape(router.getState());

    const navigated = await router.navigate("next");

    table["navigate() resolves"] = shape(navigated);
    table["getState() after navigate"] = shape(router.getState());
    table["getPreviousState()"] = shape(router.getPreviousState());

    // ⚠ `matchPath` is on the PLUGIN surface, not the facade.
    table["matchPath()"] = shape(getPluginApi(router).matchPath("/q?filter=a"));
    table["readPath().state"] = shape(
      getPluginApi(router).readPath("/q?filter=a").state,
    );
    table["makeState()"] = shape(
      getPluginApi(router).makeState("next", {}, {}, "/next"),
    );
    table["buildNavigationState()"] = shape(
      getPluginApi(router).buildNavigationState("q", {}, { filter: "a" }),
    );

    // ⚑ `navigateToState` is the door whose producer THIS fix changed, handed a
    // state a caller built by hand with no `transition` at all — the one shape
    // core cannot prevent from ARRIVING.
    table["navigateToState(foreign) resolves"] = shape(
      await getPluginApi(router).navigateToState({
        name: "home",
        params: {},
        search: {},
        path: "/home",
        context: {},
      } as unknown as State),
    );

    expect(table).toStrictEqual({
      "start() resolves": "TransitionMeta",
      "getState() after start": "TransitionMeta",
      "navigate() resolves": "TransitionMeta",
      "getState() after navigate": "TransitionMeta",
      "getPreviousState()": "TransitionMeta",
      "matchPath()": "TransitionMeta",
      "readPath().state": "TransitionMeta",
      "makeState()": "TransitionMeta",
      "buildNavigationState()": "TransitionMeta",
      "navigateToState(foreign) resolves": "TransitionMeta",
    });

    router.dispose();
  });

  it("navigateToNotFound's hand-built state too", async () => {
    // Its own door, and its own producer: it wraps a URL instead of building
    // from an intent, so it never passes through the pipeline. It has always
    // carried `transition` — this is here so that "every door" means every one,
    // not "every one the fix touched".
    const router = createRouter([{ name: "home", path: "/home" }], {
      allowNotFound: true,
    });

    await router.start("/home");

    expect(shape(router.navigateToNotFound("/nope"))).toBe("TransitionMeta");
    // The page a reading answers an address no route matches with is built, and
    // committed by nothing yet.
    expect(shape(getPluginApi(router).readPath("/other").state)).toBe(
      "TransitionMeta",
    );

    router.dispose();
  });

  it("and replace()'s revalidation state, which no listener sees", async () => {
    // The two spread-derived producers in `getRoutesApi`. They inherit the
    // field rather than writing it, so they are the arm of the guarantee that
    // depends on the producers UPSTREAM being right — which is exactly why they
    // belong in a table about doors rather than in one about producers.
    const router = createRouter([
      { name: "home", path: "/home" },
      { name: "x", path: "/a" },
    ]);

    await router.start("/a");

    let seen = "guard never ran";

    getRoutesApi(router).replace([
      { name: "home", path: "/home" },
      {
        name: "y",
        path: "/a",
        canActivate: () => (toState: State) => {
          seen = shape(toState);

          return true;
        },
      },
    ] as never);

    expect(seen).toBe("TransitionMeta");

    router.dispose();
  });

  it("navigateToDefault, which needs a router the table's does not", async () => {
    // The third door the hand-written list missed. It is not in the table above
    // only because it needs `defaultRoute` configured, and giving the shared
    // router one would change what every other row is measuring.
    const router = createRouter(
      [
        { name: "home", path: "/home" },
        { name: "next", path: "/next" },
      ],
      { defaultRoute: "home" },
    );

    await router.start("/next");

    expect(shape(await router.navigateToDefault())).toBe("TransitionMeta");

    router.dispose();
  });

  const members = stateReturningMembers();
  const declarationFiles = surfaceDeclarationFiles();
  const owners = ownersOf(NOT_DOORS);

  it("the door list is DERIVED, not remembered", () => {
    // The closing check this file was missing, and the reason it was missing
    // three doors. `DOORS` is checked against every public member whose declared
    // return type mentions a `State`; anything new has to be added to the table
    // above or named in `NOT_DOORS` with a reason, and nothing can be forgotten
    // in silence.
    //
    // ⚠ This is the same failure the fix itself hit one layer down: the issue
    // named one producer and there were three, found by a matrix rather than by
    // review. A hand-written list of surfaces is exactly what keeps being wrong,
    // so this one is not hand-written any more.
    expect(members.filter((name) => !NOT_DOORS.has(name))).toStrictEqual([
      ...DOORS,
    ]);

    // And the file list is checked, so it stops being the place a door can hide:
    // the scanned files are exactly the ones declaring the public surface.
    expect(
      declarationFiles,
      "the scanned files ARE the public surface",
    ).toStrictEqual(SURFACE_FILES.toSorted((a, b) => a.localeCompare(b)));

    // And the exclusion list, the one hand-written part left: each name it
    // drops must belong ONLY to a subscribe payload, to the check positions or
    // to the diagnostic kinds.
    expect(owners).toStrictEqual({
      route: ["SubscribeState", "LeaveState"],
      previousRoute: ["SubscribeState"],
      nextRoute: ["LeaveState"],
      '"navigateToState:entry"': ["CheckPositionMap"],
      '"areStatesEqual:entry"': ["CheckPositionMap"],
      CODEC_ROUND_TRIP: ["DiagnosticEventMap"],
    });
  });

  it("CONTROL — the probe can tell the three answers apart", () => {
    // Non-vacuity: if `shape` collapsed to "TransitionMeta" the table above
    // would agree for the wrong reason, and the defect it exists for produces
    // exactly the ABSENT answer.
    expect(shape(undefined), "no state at all").toBe("ABSENT");
    expect(shape({ name: "a" }), "a state with no transition").toBe("ABSENT");
    expect(shape({ transition: {} }), "the borrowed empty object").toBe(
      "NOT-A-TRANSITION",
    );
    expect(shape({ transition: { reason: "success" } }), "and a real one").toBe(
      "TransitionMeta",
    );
  });
});
