import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";

import * as ts from "typescript";
import { describe, expect, it } from "vitest";

/**
 * Every place outside core that calls a member which runs a callback of a
 * route — its `decodeParams`, `encodeParams` or `forwardTo`, an interceptor, a
 * guard — with what becomes of a throw there (#3017). The members that navigate
 * are left out: their promise rejects with the throw.
 *
 * The set is what git tracks under `packages/*\/src` (core's excluded) and
 * `shared/`, symlinks left out, so a shared file counts once. The walk is
 * syntactic and goes by the member's NAME: a dependency bag or a structural
 * type hands a member on without a type of core's. It credits a call, a member
 * taken as a value — an alias, an argument, a `.bind` — and a member taken off
 * by a binding pattern, to the nearest function that has a name.
 *
 * ⚠ A verdict is read, not derived: nothing here follows a throw to its
 * caller. A new place is a decision, and so is a `catch` around a read of an
 * address: core answers with `readPath()` without a throw, so a reader needs no
 * `catch` of its own.
 */

const ROOT = path.resolve(__dirname, "../../../../..");

const MEMBERS = new Set([
  "matchPath",
  "matchUrl",
  "readPath",
  "buildPath",
  "buildUrl",
  "buildPathResolved",
  "forwardState",
  "buildNavigationState",
  "makeState",
  "replaceHistoryState",
  "isActiveRoute",
  "canNavigateTo",
]);

/** Those of `MEMBERS` that read an address. */
const READS = new Set(["matchPath", "matchUrl", "readPath"]);

interface Source {
  readonly file: string;
  readonly text: string;
}

interface Place {
  readonly site: string;
  /** The members, sorted; one taken as a value carries ` (value)`. */
  readonly members: readonly string[];
}

interface Census {
  readonly places: readonly Place[];
  /** The functions that catch around a read of an address of their own. */
  readonly ownCatch: readonly string[];
  /** Those that catch around a call that ends in a read within their package. */
  readonly catchThrough: readonly string[];
}

/** The package or the directory of `shared/` a file belongs to. */
const unitOf = (file: string): string => file.split("/").slice(0, 2).join("/");

const memberOf = (node: ts.Node): string | undefined => {
  if (ts.isPropertyAccessExpression(node)) {
    return node.name.text;
  }

  return ts.isElementAccessExpression(node) &&
    ts.isStringLiteralLike(node.argumentExpression)
    ? node.argumentExpression.text
    : undefined;
};

/** The name a function is called by, when it has one. */
const nameOf = (node: ts.Node): string | undefined => {
  if (!ts.isFunctionLike(node)) {
    return undefined;
  }

  if (ts.isConstructorDeclaration(node)) {
    return "constructor";
  }

  if (node.name !== undefined) {
    return node.name.getText();
  }

  return ts.isPropertyAssignment(node.parent) ||
    ts.isPropertyDeclaration(node.parent) ||
    ts.isVariableDeclaration(node.parent)
    ? node.parent.name.getText()
    : undefined;
};

/** `node`, off the wrappers that leave its value alone. */
const unwrapped = (node: ts.Node): ts.Node => {
  let at = node;

  while (
    ts.isNonNullExpression(at.parent) ||
    ts.isParenthesizedExpression(at.parent) ||
    ts.isAsExpression(at.parent)
  ) {
    at = at.parent;
  }

  return at;
};

const byText = (a: string, b: string): number => a.localeCompare(b);

/** Where a node sits: its nearest named function, and whether a `catch` holds it. */
interface Scope {
  readonly by: string;
  readonly caught: boolean;
}

interface Call extends Scope {
  readonly unit: string;
  readonly site: string;
  readonly callee: string;
}

class Collector {
  readonly places = new Map<string, Set<string>>();
  readonly ownCatch = new Set<string>();
  /** A unit → the functions of it that read an address. */
  readonly readers = new Map<string, Set<string>>();
  /** Every call that is of no member, by the name it is of. */
  readonly calls: Call[] = [];
  /** The names a file gives to members it took as values. */
  #aliases = new Map<string, string>();
  #file = "";

  read({ file, text }: Source): void {
    this.#file = file;
    this.#aliases = new Map();
    this.#visit(
      ts.createSourceFile(
        file,
        text,
        ts.ScriptTarget.Latest,
        true,
        file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
      ),
      { by: "<module>", caught: false },
    );
  }

  #visit(node: ts.Node, outer: Scope): void {
    const named = nameOf(node);
    // A named function runs where it is called, not in the `try` it is written
    // in.
    const scope = named === undefined ? outer : { by: named, caught: false };

    this.#member(node, scope);
    this.#binding(node, scope);
    this.#call(node, scope);

    ts.forEachChild(node, (child) => {
      // A `try` that only cleans up in `finally` lets the throw through.
      const held =
        ts.isTryStatement(node) &&
        child === node.tryBlock &&
        node.catchClause !== undefined;

      this.#visit(child, held ? { ...scope, caught: true } : scope);
    });
  }

  #member(node: ts.Node, scope: Scope): void {
    const member = memberOf(node);

    if (member === undefined || !MEMBERS.has(member)) {
      return;
    }

    const value = unwrapped(node);
    const { parent } = value;

    if (ts.isCallExpression(parent) && parent.expression === value) {
      this.#record(member, scope);

      return;
    }

    this.#recordValue(member, scope);

    if (ts.isVariableDeclaration(parent) && ts.isIdentifier(parent.name)) {
      this.#aliases.set(parent.name.text, member);
    }
  }

  #binding(node: ts.Node, scope: Scope): void {
    if (!ts.isBindingElement(node) || !ts.isObjectBindingPattern(node.parent)) {
      return;
    }

    const bound = (node.propertyName ?? node.name).getText();

    if (MEMBERS.has(bound)) {
      this.#recordValue(bound, scope);
      this.#aliases.set(node.name.getText(), bound);
    }
  }

  #call(node: ts.Node, scope: Scope): void {
    if (!ts.isCallExpression(node)) {
      return;
    }

    const byName = ts.isIdentifier(node.expression);
    const callee = byName ? node.expression.text : memberOf(node.expression);
    const member =
      byName && callee !== undefined ? this.#aliases.get(callee) : undefined;

    if (member !== undefined) {
      this.#record(member, scope);
    } else if (callee !== undefined) {
      this.#callOf(callee, scope);
    }

    // A function handed on by its name may run within the call.
    for (const argument of node.arguments) {
      if (ts.isIdentifier(argument)) {
        this.#callOf(argument.text, scope);
      }
    }
  }

  #callOf(callee: string, scope: Scope): void {
    this.calls.push({
      ...scope,
      unit: unitOf(this.#file),
      site: this.#siteOf(scope),
      callee,
    });
  }

  #siteOf({ by }: Scope): string {
    return `${this.#file} › ${by}`;
  }

  #recordValue(member: string, scope: Scope): void {
    const site = this.#siteOf(scope);

    this.places.set(
      site,
      (this.places.get(site) ?? new Set()).add(`${member} (value)`),
    );
  }

  #record(member: string, scope: Scope): void {
    const site = this.#siteOf(scope);

    this.places.set(site, (this.places.get(site) ?? new Set()).add(member));

    if (!READS.has(member)) {
      return;
    }

    const unit = unitOf(this.#file);

    this.readers.set(unit, (this.readers.get(unit) ?? new Set()).add(scope.by));

    if (scope.caught) {
      this.ownCatch.add(site);
    }
  }
}

function censusOf(sources: readonly Source[]): Census {
  const found = new Collector();

  for (const source of sources) {
    found.read(source);
  }

  const { places, ownCatch, readers, calls } = found;
  const reads = ({ unit, callee }: Call): boolean =>
    readers.get(unit)?.has(callee) ?? false;

  // A caller of a reader is a reader too, by name and within its unit.
  for (let grown = true; grown;) {
    const next = calls.filter(
      (call) => reads(call) && !readers.get(call.unit)?.has(call.by),
    );

    for (const { unit, by } of next) {
      readers.get(unit)?.add(by);
    }

    grown = next.length > 0;
  }

  return {
    places: [...places]
      .map(([site, members]) => ({
        site,
        members: [...members].toSorted(byText),
      }))
      .toSorted((a, b) => byText(a.site, b.site)),
    ownCatch: [...ownCatch].toSorted(byText),
    catchThrough: [
      ...new Set(
        calls
          .filter((call) => call.caught && reads(call))
          .map(({ site }) => site),
      ),
    ].toSorted(byText),
  };
}

/** What git tracks outside core, symlinks aside. */
function tracked(): readonly Source[] {
  // The set is what is TRACKED, and asking the version control tool through
  // PATH is how the other tracked-file censuses here learn it.
  const lines = execFileSync(
    // eslint-disable-next-line sonarjs/no-os-command-from-path -- see the two lines above
    "git",
    ["ls-files", "-s", "-z", "packages", "shared"],
    { cwd: ROOT, encoding: "utf8" },
  ).split("\0");

  return lines
    .filter((line) => line !== "" && !line.startsWith("120000 "))
    .map((line) => line.slice(line.indexOf("\t") + 1))
    .filter(
      (file) =>
        /^(?:packages\/(?!core\/)[^/]+\/src|shared)\//.test(file) &&
        /\.(?:[cm]?ts|tsx|svelte)$/.test(file),
    )
    .map((file) => ({
      file,
      text: readFileSync(path.join(ROOT, file), "utf8"),
    }));
}

const SOURCES = tracked();
const CODE = SOURCES.filter(({ file }) => !file.endsWith(".svelte"));
const COMPONENTS = SOURCES.filter(({ file }) => file.endsWith(".svelte"));
const CENSUS = censusOf(CODE);

// ---------------------------------------------------------------------------
// The verdicts
// ---------------------------------------------------------------------------

/** What a verdict says of a throw at its place. */
const VERDICTS = {
  door: "navigates to what it read, and the navigation rejects with it",
  operation: "answers its caller without navigating, and throws to it",
  reader:
    "answers without a throw, and a line of its own or of a door names it",
  active: "asks `isActiveRoute()`, which answers `false` and reports",
  silent: "answers without a throw and without a line, for the reason given",
  none: "runs no callback of a route",
} as const;

type Verdict = keyof typeof VERDICTS;

type Row = readonly [members: string, verdict: Verdict, why: string];

const PLACES: Readonly<Record<string, Row>> = {
  "packages/angular/src/ssr/functions/provideClientRouter.ts › startAtAddress":
    ["buildUrl (value)", "none", "asks whether a URL plugin is installed"],
  "packages/browser-plugin/src/factory.ts › matchUrl": [
    "matchPath",
    "operation",
    "`router.matchUrl()`",
  ],
  "packages/hash-plugin/src/plugin.ts › matchUrl": [
    "matchPath",
    "operation",
    "`router.matchUrl()`",
  ],
  "packages/hash-plugin/src/plugin.ts › pluginBuildUrl": [
    "buildPathResolved, forwardState",
    "operation",
    "`router.buildUrl()`",
  ],
  "packages/navigation-plugin/src/history-extensions.ts › printedPagePath": [
    "readPath",
    "silent",
    "the page the router shows already: its own path stands in for the reading",
  ],
  "packages/navigation-plugin/src/history-extensions.ts › printedPath": [
    "buildPathResolved",
    "reader",
    "prints a state a reading printed already",
  ],
  "packages/navigation-plugin/src/history-extensions.ts › readEntryUrl": [
    "readPath",
    "reader",
    "the history helpers and the lookup of `traverseToLast()`: the entry is skipped",
  ],
  "packages/navigation-plugin/src/navigate-handler.ts › handleNavigateEvent": [
    "readPath",
    "door",
    "a navigation the browser starts",
  ],
  "packages/navigation-plugin/src/plugin.ts › #takesActivation": [
    "readPath",
    "reader",
    "whether a page is the one the address shows: the hydration step, or the start that failed, names the refusal",
  ],
  "packages/navigation-plugin/src/plugin.ts › matchUrl": [
    "matchPath",
    "operation",
    "`router.matchUrl()`",
  ],
  "packages/persistent-params-plugin/src/plugin.ts › #forwardStateSearch": [
    "makeState",
    "none",
    "reads the route's default params, under a path given",
  ],
  "packages/preload-plugin/src/plugin.ts › #readLink": [
    "readPath",
    "reader",
    "a link under the pointer: nothing is preloaded",
  ],
  "packages/preload-plugin/src/plugin.ts › #reportMissingUrlToPath": [
    "matchUrl (value)",
    "none",
    "asks whether a URL plugin is installed",
  ],
  "packages/sources/src/createActiveNameSelector.ts › verdict": [
    "isActiveRoute",
    "active",
    "an active link",
  ],
  "packages/sources/src/createActiveRouteSource.ts › computeActive": [
    "isActiveRoute",
    "active",
    "an active link",
  ],
  "packages/ssr-utils/src/adoption.ts › printOf": [
    "buildPathResolved",
    "silent",
    "the start's own answer, printed to compare: the start prints it again and rejects",
  ],
  "packages/ssr-utils/src/adoption.ts › servedPathOf": [
    "buildPathResolved",
    "reader",
    "the server's state: none of it is adopted",
  ],
  "packages/ssr-utils/src/completeHydration.ts › attempt": [
    "readPath",
    "door",
    "the hydration step's move to the address",
  ],
  "packages/ssr-utils/src/completeHydration.ts › refuseUnreadableAddress": [
    "readPath",
    "door",
    "the hydration step, once the application has left the server's page",
  ],
  "packages/ssr-utils/src/completeHydration.ts › takesStart": [
    "readPath",
    "reader",
    "whether the start has a page of its own: the start names the refusal",
  ],
  "packages/ssr-utils/src/getStaticPaths.ts › forwardedHref": [
    "buildPath, forwardState",
    "operation",
    "a build step: the throw fails the build",
  ],
  "packages/ssr-utils/src/getStaticPaths.ts › getStaticPaths": [
    "buildPath",
    "operation",
    "a build step: the throw fails the build",
  ],
  "packages/ssr-utils/src/getStaticPaths.ts › matchPath": [
    "matchPath",
    "operation",
    "a build step: the throw fails the build",
  ],
  "packages/ssr-utils/src/getStaticPaths.ts › pathForEntry": [
    "buildPath",
    "operation",
    "a build step: the throw fails the build",
  ],
  "packages/ssr-utils/src/hydrateRouter.ts › showsServerState": [
    "readPath",
    "reader",
    "whether the address shows the server's state: the start or the step names the refusal",
  ],
  "packages/validation-plugin/src/validationPlugin.ts › reloadPath": [
    "matchPath",
    "operation",
    "the codec round-trip report, which names the first reload's throw and drops a deeper one: it repeats a call the door has made",
  ],
  "packages/validation-plugin/src/validationPlugin.ts › validationPlugin": [
    "forwardState (value)",
    "operation",
    "handed to the same report",
  ],
  "shared/browser-env/plugin-utils.ts › createPluginBuildUrl": [
    "buildPathResolved, forwardState",
    "operation",
    "`router.buildUrl()`",
  ],
  "shared/browser-env/plugin-utils.ts › createReplaceHistoryState": [
    "buildNavigationState",
    "operation",
    "`router.replaceHistoryState()`",
  ],
  "shared/browser-env/popstate-handler.ts › enter": [
    "readPath",
    "door",
    "a traversal of the browser's history",
  ],
  "shared/browser-env/popstate-utils.ts › getRouteFromEvent": [
    "makeState",
    "none",
    "restores the state the entry recorded, under a path given",
  ],
  "shared/dom-utils/direction-tracker.ts › hrefOf": [
    "buildUrl, buildUrl (value)",
    "silent",
    "prints a state a door printed already; its listener sits on the window",
  ],
  "shared/dom-utils/link-utils.ts › buildHref": [
    "buildPath, buildPathResolved, buildUrl, buildUrl (value), forwardState",
    "reader",
    "a link's `href`: the link renders without one",
  ],
  "shared/dom-utils/link-utils.ts › navigateWithHash": [
    "isActiveRoute",
    "active",
    "whether a click changes the fragment alone",
  ],
  "shared/dom-utils/link-utils.ts › printsPath": [
    "buildPathResolved, forwardState",
    "silent",
    "whether a click changes the fragment alone: the click's navigation names it",
  ],
  "shared/dom-utils/scroll-restore.ts › addressKey": [
    "readPath",
    "reader",
    "the key a held address's scroll is kept under: the hydration step names the refusal",
  ],
};

/** A `catch` a read sits under at a distance, and what it does with a throw. */
const CATCHES: Readonly<Record<string, string>> = {
  "packages/navigation-plugin/src/plugin.ts › traverseToLast":
    "turns a synchronous throw into the rejection of its promise",
  "packages/ssr-utils/src/completeHydration.ts › installCompletion":
    "takes back what it registered; the listener that reads runs later, outside it",
  "packages/ssr-utils/src/completeHydration.ts › takeStep":
    "reports what core does not, and rejects with the same object",
  "packages/ssr-utils/src/hydrateRouter.ts › hydrate":
    "ends the step it installed, and rejects with the same object",
  "shared/browser-env/popstate-handler.ts › onPopState":
    "returns the browser to the entry the traversal left",
};

/** The census of one file written here. */
const censusOfText = (text: string): Census =>
  censusOf([{ file: "packages/a/src/a.ts", text }]);

const membersIn = (text: string): string[] =>
  censusOfText(text).places.flatMap(({ members }) => members);

/** A form of a call or of a member taken as a value, and what the walk credits. */
const FORMS: readonly (readonly [
  form: string,
  text: string,
  members: readonly string[],
])[] = [
  ["a call", "function f() { api.matchPath(x); }", ["matchPath"]],
  ["an optional call", "function f() { r.matchUrl?.(x); }", ["matchUrl"]],
  ["a literal name", 'function f() { r["buildPath"](x); }', ["buildPath"]],
  ["a call on a call", "function f() { of(r).readPath(x); }", ["readPath"]],
  [
    "a private field",
    "class A { m() { this.#api.makeState(x); } }",
    ["makeState"],
  ],
  ["a cast", "function f() { (r as R).isActiveRoute(x); }", ["isActiveRoute"]],
  [
    "a non-null member",
    "function f() { api.forwardState!(x); }",
    ["forwardState"],
  ],
  [
    "an alias and its call",
    "function f() { const b = r.buildUrl; b?.(x); }",
    ["buildUrl", "buildUrl (value)"],
  ],
  [
    "a binding pattern and its call",
    "function f() { const { canNavigateTo: can } = r; can(x); }",
    ["canNavigateTo", "canNavigateTo (value)"],
  ],
  [
    "an argument",
    "function f() { g(api.forwardState); }",
    ["forwardState (value)"],
  ],
  [
    "a `.bind`",
    "function f() { g(api.readPath.bind(api)); }",
    ["readPath (value)"],
  ],
  ["another name", "function f() { api.matchPathname(x); }", []],
  ["a string", 'const s = "matchPath buildPath";', []],
  ["a definition", "const o = { matchPath: () => 1, buildUrl() {} };", []],
  ["a function of the same name", "function f() { matchPath(x); }", []],
];

/** A form of a `catch`, and the functions each of its two columns names. */
const CATCH_FORMS: readonly (readonly [
  form: string,
  text: string,
  own: readonly string[],
  through: readonly string[],
])[] = [
  [
    "a read in the block",
    "function f() { try { a.readPath(x); } catch {} }",
    ["f"],
    [],
  ],
  [
    "a read in a callback of the block",
    "function f() { try { l.map(() => a.matchPath(x)); } catch {} }",
    ["f"],
    [],
  ],
  [
    "an alias read in the block",
    "function f() { const m = a.matchUrl; try { m(x); } catch {} }",
    ["f"],
    [],
  ],
  [
    "a read through a function",
    "function g() { a.readPath(x); } function f() { try { g(); } catch {} }",
    [],
    ["f"],
  ],
  [
    "a read through two functions",
    "function h() { a.readPath(x); } function g() { h(); } function f() { try { g(); } catch {} }",
    [],
    ["f"],
  ],
  [
    "a read through a function handed on by name",
    "function g() { a.readPath(x); } function f() { try { l.map(g); } catch {} }",
    [],
    ["f"],
  ],
  [
    "a build in the block",
    "function f() { try { a.buildPath(x); a.forwardState(x); } catch {} }",
    [],
    [],
  ],
  [
    "a read in the `catch`",
    "function f() { try { g(); } catch { a.readPath(x); } }",
    [],
    [],
  ],
  [
    "a `finally` with no `catch`",
    "function f() { try { a.readPath(x); } finally { g(); } }",
    [],
    [],
  ],
  [
    "a named function written in the block and called nowhere in it",
    "function f() { try { const g = () => a.readPath(x); } catch {} }",
    [],
    [],
  ],
];

describe("the callers of a route's callbacks outside core (#3017)", () => {
  it("the walk reaches the tree — anti-vacuum", () => {
    expect(CODE.length).toBeGreaterThan(100);
    expect(COMPONENTS.length).toBeGreaterThan(0);
    expect(FORMS).toHaveLength(15);
    expect(CATCH_FORMS).toHaveLength(10);
  });

  it("every place that calls such a member has a verdict", () => {
    expect(
      Object.fromEntries(
        CENSUS.places.map(({ site, members }) => [site, members.join(", ")]),
      ),
    ).toStrictEqual(
      Object.fromEntries(
        Object.entries(PLACES).map(([site, [members]]) => [site, members]),
      ),
    );
  });

  it("every verdict of the vocabulary is given to a place", () => {
    expect(
      [
        ...new Set(Object.values(PLACES).map(([, verdict]) => verdict)),
      ].toSorted(byText),
    ).toStrictEqual(Object.keys(VERDICTS).toSorted(byText));
  });

  it("no place catches around a read of an address of its own (#2848)", () => {
    expect(CENSUS.ownCatch).toStrictEqual([]);
  });

  it("a catch a read sits under at a distance is one of the named", () => {
    expect(CENSUS.catchThrough).toStrictEqual(
      Object.keys(CATCHES).toSorted(byText),
    );
  });

  it("no component names such a member: the walk reads no `.svelte` script", () => {
    const named = COMPONENTS.filter(({ text }) =>
      [...MEMBERS].some((member) =>
        new RegExp(String.raw`\b${member}\b`).test(text),
      ),
    );

    expect(named.map(({ file }) => file)).toStrictEqual([]);
  });

  it.each(FORMS)("CONTROL — the walk on %s", (_form, text, members) => {
    expect(membersIn(text)).toStrictEqual(members);
  });

  it.each(CATCH_FORMS)(
    "CONTROL — the catch column on %s",
    (_form, text, own, through) => {
      const { ownCatch, catchThrough } = censusOfText(text);
      const named = (sites: readonly string[]): string[] =>
        sites.map((site) => site.slice(site.indexOf(" › ") + 3));

      expect(named(ownCatch)).toStrictEqual(own);
      expect(named(catchThrough)).toStrictEqual(through);
    },
  );
});
