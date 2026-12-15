/**
 * Every `RouterError` core builds is marked as one core built (#2796), or locked
 * when every router shares it (#2775), and keeps the fields it was built with
 * (#2538); this file makes each construction site say HOW. `navigationEnds.ts`
 * keeps a navigation's end only when core built it, so an unmarked construction
 * is an end no guard can tell from a value the application handed in.
 *
 * ⚑ The obligation is site-level here, which is the gap #2528 measured:
 * `thrown-error-open-authority-2775` is organised by consumer-facing CHANNEL, so
 * a construction no listed channel reaches goes unwatched there. #2528 owns the
 * measurement of how many sites that leaves unwatched; this file owns the
 * inventory.
 *
 * A site is settled AT CONSTRUCTION when the construction is the argument of
 * `markThrownError`, a raiser tag (`code()` marks what it builds), or a module
 * const that a top-level statement of the same file locks with
 * `lockSharedError` — the one instance every router shares (#2775). Every other
 * site is listed below with what it does instead — `toStrictEqual`, so one
 * cannot appear or disappear unnoticed — and the mark it defers to is checked
 * where it is: a reference to its binding passed to `markThrownError` in the
 * same function, or every call of the helper that returns it.
 *
 * ⚑ The bag fields are held the same way, one axis over (#2538). The behavioural
 * cells read what a consumer RECEIVES, code by code; the field list below is what
 * reds when a field leaves a site no cell reaches.
 */
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import * as ts from "typescript";
import { describe, expect, it } from "vitest";

import { locksByName, refusalSites } from "../helpers";

import type { RefusalSite } from "../helpers";

const SRC = path.resolve(__dirname, "../../../src");

interface Site {
  /** `file · code · form` — what the settled list keys on. */
  readonly key: string;
  readonly built: RefusalSite["form"];
  readonly settled: boolean;
  /** For an unsettled site: whether the mark its DEFERRED reason names is there. */
  readonly markedLater: boolean;
  /** `file · where · code · fields`, for a site whose bag carries any. */
  readonly fields: string | undefined;
}

const byText = (left: string, right: string): number =>
  left.localeCompare(right);

/**
 * A module const that a TOP-LEVEL statement of the same file locks. Both
 * halves at the top level is what makes the name one binding: a function-local
 * `const err` is never settled by a lock written elsewhere in its file.
 */
const isLockedModuleConst = (
  declaration: ts.VariableDeclaration,
  source: ts.SourceFile,
): boolean => {
  const statement = declaration.parent.parent;

  return (
    ts.isIdentifier(declaration.name) &&
    ts.isVariableStatement(statement) &&
    statement.parent === source &&
    source.statements.some((candidate) =>
      locksByName(candidate, (declaration.name as ts.Identifier).text, source),
    )
  );
};

/** What holds the construction, and whether that settles it on the spot. */
function settleForm(site: RefusalSite): { form: string; settled: boolean } {
  if (site.form === "tag") {
    return { form: "raiser", settled: true };
  }

  const parent = site.node.parent;

  if (
    ts.isCallExpression(parent) &&
    parent.expression.getText(site.source) === "markThrownError"
  ) {
    return { form: "wrapped", settled: true };
  }

  if (ts.isVariableDeclaration(parent) && ts.isIdentifier(parent.name)) {
    return isLockedModuleConst(parent, site.source)
      ? { form: "locked-const", settled: true }
      : { form: `const ${parent.name.text}`, settled: false };
  }

  if (ts.isReturnStatement(parent)) {
    return { form: "return", settled: false };
  }

  if (ts.isConditionalExpression(parent)) {
    return { form: "ternary", settled: false };
  }

  if (ts.isBinaryExpression(parent)) {
    return { form: "?? fallback", settled: false };
  }

  return { form: "other", settled: false };
}

/** Whether `node` is an argument of a `markThrownError(...)` call. */
const isMarkedArgument = (node: ts.Node, source: ts.SourceFile): boolean =>
  ts.isCallExpression(node.parent) &&
  node.parent.expression.getText(source) === "markThrownError" &&
  node.parent.arguments.some((argument) => argument === node);

/** Every node under `root` that `matches`, in source order. */
function nodesUnder(root: ts.Node, matches: (node: ts.Node) => boolean) {
  const found: ts.Node[] = [];
  const visit = (node: ts.Node): void => {
    if (matches(node)) {
      found.push(node);
    }

    ts.forEachChild(node, visit);
  };

  visit(root);

  return found;
}

/** The function a node sits in, or its file. */
function scopeOf(node: ts.Node): ts.Node {
  let scope = node;

  while (!ts.isSourceFile(scope) && !ts.isFunctionLike(scope)) {
    scope = scope.parent;
  }

  return scope;
}

/**
 * Whether an unsettled site's error reaches `markThrownError` where a DEFERRED
 * reason can say it does: a reference to its binding in the same function, or
 * every call of the helper it is returned from, in the same file.
 */
function markedLater(site: RefusalSite): boolean {
  const holder = site.node.parent;
  const scope = scopeOf(holder);

  if (ts.isVariableDeclaration(holder) && ts.isIdentifier(holder.name)) {
    const binding = holder.name;

    return nodesUnder(
      scope,
      (node) => ts.isIdentifier(node) && node.text === binding.text,
    ).some((reference) => isMarkedArgument(reference, site.source));
  }

  if (
    !ts.isReturnStatement(holder) ||
    !(ts.isMethodDeclaration(scope) || ts.isFunctionDeclaration(scope)) ||
    scope.name === undefined
  ) {
    return false;
  }

  const helper = scope.name.getText(site.source);
  const calls = nodesUnder(
    site.source,
    (node) =>
      ts.isCallExpression(node) &&
      (ts.isPropertyAccessExpression(node.expression)
        ? node.expression.name
        : node.expression
      ).getText(site.source) === helper,
  );

  return (
    calls.length > 0 &&
    calls.every((call) => isMarkedArgument(call, site.source))
  );
}

/** The bag's entries other than `message`, as written. */
function fieldsOf(bag: ts.Expression | undefined, source: ts.SourceFile) {
  if (bag === undefined) {
    return [];
  }

  if (!ts.isObjectLiteralExpression(bag)) {
    return [`<${bag.getText(source)}>`];
  }

  return bag.properties.flatMap((property) => {
    if (ts.isSpreadAssignment(property)) {
      return [`...${property.expression.getText(source)}`];
    }

    const name = property.name.getText(source);

    return name === "message" ? [] : [name];
  });
}

/** The nearest name around a site: its function, method, or binding. */
function whereOf(node: ts.Node, source: ts.SourceFile): string {
  for (
    let current = node.parent;
    current !== source;
    current = current.parent
  ) {
    if (
      (ts.isFunctionDeclaration(current) || ts.isMethodDeclaration(current)) &&
      current.name !== undefined
    ) {
      return current.name.getText(source);
    }

    if (
      (ts.isArrowFunction(current) || ts.isFunctionExpression(current)) &&
      (ts.isVariableDeclaration(current.parent) ||
        ts.isPropertyAssignment(current.parent))
    ) {
      return current.parent.name.getText(source);
    }
  }

  return "(module)";
}

function sites(root: string): Site[] {
  return refusalSites(root).map((site) => {
    const code = (site.code?.getText(site.source) ?? "?").replace(
      "errorCodes.",
      "",
    );
    const { form, settled } = settleForm(site);
    const fields = fieldsOf(site.bag, site.source);

    return {
      key: `${site.file} · ${code} · ${form}`,
      built: site.form,
      settled,
      markedLater: !settled && markedLater(site),
      fields:
        fields.length === 0
          ? undefined
          : `${site.file} · ${whereOf(site.node, site.source)} · ${code} · ${fields.join(", ")}`,
    };
  });
}

/**
 * What each unsettled site does instead of being marked at construction, and
 * where the mark happens.
 */
const DEFERRED: ReadonlyMap<string, string> = new Map([
  [
    "namespaces/RouterLifecycleNamespace/RouterLifecycleNamespace.ts · ROUTE_NOT_FOUND · const err",
    "thrown through `markThrownError` below, with no report in between — the comment above the site says why none is emitted",
  ],
  [
    "namespaces/NavigationNamespace/transition/errorHandling.ts · code as string · const copy",
    "a re-coded copy: `setCode` and `stack` are written after construction, and `markThrownError` takes the copy at its return",
  ],
  [
    "namespaces/EventBusNamespace/EventBusNamespace.ts · ROUTER_DISPOSED · return",
    "`#refuseSystemCommit`'s DISPOSED return; its caller wraps the return in `markThrownError`",
  ],
  [
    "namespaces/EventBusNamespace/EventBusNamespace.ts · ROUTER_NOT_STARTED · return",
    "`#refuseSystemCommit`'s phase return, marked by the same caller wrapper",
  ],
]);

/**
 * Every site whose bag carries something beside `message`, and what it carries.
 * A dropped field, a new field-carrying site and a site that stops carrying
 * fields all change this list.
 *
 * ⚠ `RouterError.ts · code` is the raiser forwarding its caller's `fields`: every
 * tag's bag reaches the error through that spread, so it is listed like a site.
 */
const FIELDS: readonly string[] = [
  "namespaces/EventBusNamespace/EventBusNamespace.ts · onAbort · TRANSITION_CANCELLED · reason",
  "namespaces/NavigationNamespace/NavigationNamespace.ts · #navigate · ROUTE_NOT_FOUND · routeName",
  "namespaces/NavigationNamespace/NavigationNamespace.ts · #navigateToState · ROUTE_NOT_FOUND · routeName",
  "namespaces/NavigationNamespace/NavigationNamespace.ts · #navigateToState · WRONG_CHANNEL · routeName",
  "namespaces/NavigationNamespace/transition/completeTransition.ts · completeTransition · ROUTE_NOT_FOUND · routeName",
  "namespaces/NavigationNamespace/transition/errorHandling.ts · asCancellation · TRANSITION_CANCELLED · reason",
  "namespaces/NavigationNamespace/transition/errorHandling.ts · recodedCopy · code as string · ...meta",
  "namespaces/NavigationNamespace/transition/errorHandling.ts · resolveAsyncGuard · errorCode · segment",
  "namespaces/NavigationNamespace/transition/errorHandling.ts · rethrowAsRouterError · errorCode · <wrapSyncError(error, segment)>",
  "namespaces/NavigationNamespace/transition/executeNavigation.ts · abortPreviousNavigation · TRANSITION_CANCELLED · reason",
  "namespaces/NavigationNamespace/transition/executeNavigation.ts · finishAsyncNavigation · TRANSITION_CANCELLED · reason",
  "namespaces/NavigationNamespace/transition/guardPhase.ts · runStep · errorCode · segment",
  "namespaces/NavigationNamespace/transition/navigateToNotFound.ts · commitNotFound · CANNOT_DEACTIVATE · path",
  // Two sites, one per match: before the boot window and after it moved the root.
  "namespaces/RouterLifecycleNamespace/RouterLifecycleNamespace.ts · start · ROUTE_NOT_FOUND · path",
  "namespaces/RouterLifecycleNamespace/RouterLifecycleNamespace.ts · start · ROUTE_NOT_FOUND · path",
  "Router.ts · systemCommit · ROUTE_NOT_FOUND · routeName",
  "RouterError.ts · code · code · ...fields",
];

describe("every RouterError core builds says how it is settled (#2528)", () => {
  const inventory = sites(SRC);

  it("every construction is settled at build time or listed with its reason", () => {
    const unsettled = inventory
      .filter((site) => !site.settled)
      .map((site) => site.key)
      .toSorted(byText);

    expect(unsettled).toStrictEqual([...DEFERRED.keys()].toSorted(byText));
  });

  it("every listed site is marked where its reason says", () => {
    expect(
      inventory
        .filter((site) => !site.settled && !site.markedLater)
        .map((site) => site.key),
    ).toStrictEqual([]);
  });

  it("FLOOR — most constructions are marked at build time", () => {
    // Without this the assertion above passes on a scan that has stopped seeing
    // the settled majority, which is the shape a table-and-equality guard fails
    // in. Counted over `new` alone: the tags are settled by construction and
    // would carry the floor on their own.
    expect(
      inventory.filter((site) => site.built === "new" && site.settled).length,
    ).toBeGreaterThan(18);
  });

  it("every field a refusal carries is listed with its site (#2538)", () => {
    expect(
      inventory.flatMap((site) => site.fields ?? []).toSorted(byText),
    ).toStrictEqual([...FIELDS].toSorted(byText));
  });

  it("CONTROL — the scan classifies planted sites in both polarities", () => {
    const directory = mkdtempSync(path.join(tmpdir(), "mark-authority-"));

    try {
      writeFileSync(
        path.join(directory, "planted.ts"),
        [
          "const wrapped = markThrownError(new RouterError(errorCodes.A));",
          "const bare = new RouterError(errorCodes.B);",
          "const tagged = at.code(errorCodes.C, { routeName })`c`;",
          "const copied = markThrownError(new RouterError(errorCodes.D, { ...meta, message }));",
          // The same NAME twice: locked at the top level, and a function-local
          // binding the top-level lock does not reach.
          "const err = new RouterError(errorCodes.E);",
          "lockSharedError(err);",
          "function local() { const err = new RouterError(errorCodes.F); throw err; }",
          "function late() { const fine = new RouterError(errorCodes.G); throw markThrownError(fine); }",
          "function passed() { const misc = new RouterError(errorCodes.H); report(misc); throw misc; }",
          "class Door { #refuse(): RouterError { return new RouterError(errorCodes.I); } open() { throw markThrownError(this.#refuse()); } }",
          "class Gate { #deny(): RouterError { return new RouterError(errorCodes.J); } a() { throw markThrownError(this.#deny()); } b() { throw this.#deny(); } }",
          "class Idle { #never(): RouterError { return new RouterError(errorCodes.K); } }",
        ].join("\n"),
      );

      const planted = sites(directory);

      expect(
        planted
          .map(({ key, settled, markedLater }) => ({
            key,
            settled,
            markedLater,
          }))
          .toSorted((left, right) => byText(left.key, right.key)),
      ).toStrictEqual([
        { key: "planted.ts · A · wrapped", settled: true, markedLater: false },
        {
          key: "planted.ts · B · const bare",
          settled: false,
          markedLater: false,
        },
        { key: "planted.ts · C · raiser", settled: true, markedLater: false },
        { key: "planted.ts · D · wrapped", settled: true, markedLater: false },
        {
          key: "planted.ts · E · locked-const",
          settled: true,
          markedLater: false,
        },
        {
          key: "planted.ts · F · const err",
          settled: false,
          markedLater: false,
        },
        {
          key: "planted.ts · G · const fine",
          settled: false,
          markedLater: true,
        },
        {
          key: "planted.ts · H · const misc",
          settled: false,
          markedLater: false,
        },
        { key: "planted.ts · I · return", settled: false, markedLater: true },
        { key: "planted.ts · J · return", settled: false, markedLater: false },
        { key: "planted.ts · K · return", settled: false, markedLater: false },
      ]);
      expect(
        planted.flatMap((site) => site.fields ?? []).toSorted(byText),
      ).toStrictEqual([
        "planted.ts · (module) · C · routeName",
        "planted.ts · (module) · D · ...meta",
      ]);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});
