import { globSync, readFileSync } from "node:fs";
import path from "node:path";

import * as ts from "typescript";
import { describe, expect, it } from "vitest";

import { errorCodes } from "@real-router/core";

/**
 * Where the shipped source keeps the codes `isExpectedRejection` suppresses,
 * and what builds a net of `start()`'s policy (#3196, requirement 4 of #3195).
 *
 * ⚑ **One collection names those codes: `SUPPRESSED_ERROR_CODES`,** which
 * `isExpectedRejection` alone reads. `errorCodes`, the registry of every code,
 * is the other collection that names them. An array or object literal naming
 * two of them anywhere else is red: a package asks the predicate instead.
 *
 * ⚑ **One function builds a net of that policy: `reportUnawaited`.** It is the
 * one caller of the net it wraps, and `start()` calls it as
 * `@real-router/core/utils` publishes it.
 *
 * A literal names a code by a member access under any receiver
 * (`errorCodes.SAME_STATES`), an element access with a literal key, or a
 * string equal to the code's name or value — as an element, a property value
 * or a property key. The names are read from the declaration of the set and
 * the values from the published `errorCodes`, so the scan follows the set.
 *
 * ⚠ **Blind spots, held by a CONTROL cell below rather than described:** a
 * collection filled at run time, a code reached through a computed key or a
 * variable, and a chain of comparisons or a `switch` over codes — those read
 * `.code`, and the outcome censuses of #2796 hold every such read.
 */

const REPO_ROOT = path.resolve(__dirname, "../../../..");

const SET_FILE =
  "packages/core/src/namespaces/NavigationNamespace/constants.ts";
const NET_FILE = "packages/core/src/utils/reportUnhandled.ts";
const ROUTER_FILE = "packages/core/src/Router.ts";
const BARREL_FILE = "packages/core/src/utils.ts";

/** The collections that may name two of the codes, and why each may. */
const PLACED: readonly (readonly [site: string, why: string])[] = [
  [
    "packages/core/src/constants.ts › errorCodes",
    "the registry of every code, the suppressed ones among them",
  ],
  [`${SET_FILE} › SUPPRESSED_ERROR_CODES`, "the set itself"],
];

/** The codes, by the names `errorCodes` keys them under and by value. */
interface Codes {
  names: ReadonlySet<string>;
  values: ReadonlySet<string>;
}

/** What parentheses or a cast around an expression leave of it. */
const unwrap = (node: ts.Expression): ts.Expression =>
  ts.isParenthesizedExpression(node) ||
  ts.isAsExpression(node) ||
  ts.isSatisfiesExpression(node) ||
  ts.isNonNullExpression(node) ||
  ts.isTypeAssertionExpression(node)
    ? unwrap(node.expression)
    : node;

/** The code a file carries: a component's is its `<script>` blocks. */
const scriptOf = (file: string, text: string): string =>
  /\.(?:svelte|vue)$/.test(file)
    ? [...text.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)]
        .map((match) => match[1])
        .join("\n")
    : text;

const parse = (file: string, text: string): ts.SourceFile =>
  ts.createSourceFile(
    file,
    scriptOf(file, text),
    ts.ScriptTarget.Latest,
    true,
    /\.[jt]sx$/.test(file) ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );

/** Every node under `root`, depth first. */
function nodesOf(root: ts.Node): ts.Node[] {
  const nodes: ts.Node[] = [];
  const visit = (node: ts.Node): void => {
    nodes.push(node);
    ts.forEachChild(node, visit);
  };

  visit(root);

  return nodes;
}

/** The nearest enclosing declaration with a name, or the module. */
function holderOf(node: ts.Node): string {
  for (let n = node.parent; n !== undefined; n = n.parent) {
    if (ts.isConstructorDeclaration(n)) {
      return "constructor";
    }

    if (
      (ts.isVariableDeclaration(n) || ts.isFunctionLike(n)) &&
      n.name !== undefined
    ) {
      return n.name.getText();
    }
  }

  return "<module>";
}

/** The names of the codes the set holds, read from its declaration. */
function namesInSet(source: ts.SourceFile): string[] {
  return nodesOf(source).flatMap((node) => {
    if (
      !ts.isVariableDeclaration(node) ||
      node.name.getText() !== "SUPPRESSED_ERROR_CODES" ||
      node.initializer === undefined
    ) {
      return [];
    }

    const initializer = unwrap(node.initializer);
    const [list] = ts.isNewExpression(initializer)
      ? (initializer.arguments ?? [])
      : [];

    return list !== undefined && ts.isArrayLiteralExpression(list)
      ? list.elements.flatMap((element) =>
          ts.isPropertyAccessExpression(element) ? [element.name.text] : [],
        )
      : [];
  });
}

/** Whether an expression names one of the codes. */
function namesCode(node: ts.Expression, codes: Codes): boolean {
  const expression = unwrap(node);

  if (ts.isPropertyAccessExpression(expression)) {
    return codes.names.has(expression.name.text);
  }

  if (ts.isElementAccessExpression(expression)) {
    const key = unwrap(expression.argumentExpression);

    return ts.isStringLiteralLike(key) && codes.names.has(key.text);
  }

  return (
    ts.isStringLiteralLike(expression) &&
    (codes.values.has(expression.text) || codes.names.has(expression.text))
  );
}

/** Whether a property's key names one of the codes. */
function keyNamesCode(name: ts.PropertyName, codes: Codes): boolean {
  if (ts.isComputedPropertyName(name)) {
    return namesCode(name.expression, codes);
  }

  return (
    (ts.isIdentifier(name) || ts.isStringLiteralLike(name)) &&
    (codes.values.has(name.text) || codes.names.has(name.text))
  );
}

/** How many members of an array or object literal name a code. */
function codesNamed(node: ts.Node, codes: Codes): number {
  if (ts.isArrayLiteralExpression(node)) {
    return node.elements.filter((element) => namesCode(element, codes)).length;
  }

  if (ts.isObjectLiteralExpression(node)) {
    return node.properties.filter(
      (property) =>
        ts.isPropertyAssignment(property) &&
        (keyNamesCode(property.name, codes) ||
          namesCode(property.initializer, codes)),
    ).length;
  }

  return 0;
}

/** Each literal that names two codes or more, keyed by its holder. */
const collectionsIn = (
  file: string,
  source: ts.SourceFile,
  codes: Codes,
): string[] =>
  nodesOf(source)
    .filter((node) => codesNamed(node, codes) >= 2)
    .map((node) => `${file} › ${holderOf(node)}`);

/** Whether an identifier is the name a declaration gives. */
const declares = (node: ts.Identifier): boolean =>
  (ts.isVariableDeclaration(node.parent) ||
    ts.isFunctionDeclaration(node.parent)) &&
  node.parent.name === node;

/** Each use of the identifier `name` that does not declare it, keyed by its holder. */
const usesIn = (file: string, source: ts.SourceFile, name: string): string[] =>
  nodesOf(source)
    .filter(
      (node): node is ts.Identifier =>
        ts.isIdentifier(node) && node.text === name && !declares(node),
    )
    .map((node) => `${file} › ${holderOf(node)}`);

/** The file, once per declaration of a function or a variable named `name`. */
const declarationsIn = (
  file: string,
  source: ts.SourceFile,
  name: string,
): string[] =>
  nodesOf(source)
    .filter(
      (node): node is ts.Identifier =>
        ts.isIdentifier(node) && node.text === name && declares(node),
    )
    .map(() => file);

/** The files a module statement of `file` takes `name` from — an import, or a re-export. */
const sourceOf = (
  file: string,
  source: ts.SourceFile,
  name: string,
): string[] =>
  source.statements.flatMap((statement) => {
    if (!(
      ts.isImportDeclaration(statement) || ts.isExportDeclaration(statement)
    )) {
      return [];
    }

    const bindings = ts.isImportDeclaration(statement)
      ? statement.importClause?.namedBindings
      : statement.exportClause;
    const specifier = statement.moduleSpecifier;

    return bindings !== undefined &&
      (ts.isNamedImports(bindings) || ts.isNamedExports(bindings)) &&
      bindings.elements.some((element) => element.name.text === name) &&
      specifier !== undefined &&
      ts.isStringLiteral(specifier)
      ? [path.join(path.dirname(file), `${specifier.text}.ts`)]
      : [];
  });

/** The functions called by name in a method `method` of a class. */
const calledBy = (source: ts.SourceFile, method: string): string[] =>
  nodesOf(source)
    .filter(
      (node): node is ts.MethodDeclaration =>
        ts.isMethodDeclaration(node) && node.name.getText() === method,
    )
    .flatMap((node) => (node.body === undefined ? [] : nodesOf(node.body)))
    .flatMap((node) =>
      ts.isCallExpression(node) && ts.isIdentifier(node.expression)
        ? [node.expression.text]
        : [],
    );

/** The roots shipped code lives under: a package's `src/`, and `shared/<dir>`. */
const ROOTS = ["packages/*/src/**/*", "shared/*/**/*"];

const CODE = /\.(?:[cm]?[jt]s|[jt]sx|svelte|vue)$/;

/** What else a root holds, and why it is not read. */
const NOT_CODE: Readonly<Record<string, string>> = {
  ".md": "a document",
};

/** An unread file whose extension `NOT_CODE` does not name. */
const unnamed = (file: string): boolean =>
  !Object.hasOwn(NOT_CODE, path.extname(file));

/** Every file under the roots; a symlink is not one — its target is under `shared/`. */
const filesUnderRoots = (): string[] =>
  ROOTS.flatMap((root) =>
    globSync(root, { cwd: REPO_ROOT, withFileTypes: true }),
  )
    .filter((entry) => entry.isFile())
    .map((entry) =>
      path.relative(REPO_ROOT, path.join(entry.parentPath, entry.name)),
    );

const byText = (left: string, right: string): number =>
  left.localeCompare(right);

describe("where the codes core expects are kept, and what builds a net of start()'s policy (#3196)", () => {
  const underRoots = filesUnderRoots();
  const files = underRoots.filter((file) => CODE.test(file));
  const sources = new Map(
    files.map((file) => [
      file,
      parse(file, readFileSync(path.join(REPO_ROOT, file), "utf8")),
    ]),
  );
  const sourceAt = (file: string): ts.SourceFile => {
    const source = sources.get(file);

    if (source === undefined) {
      throw new Error(`${file} is not under the roots`);
    }

    return source;
  };
  const names = namesInSet(sourceAt(SET_FILE));
  const codes: Codes = {
    names: new Set(names),
    values: new Set(
      names.map((name) => errorCodes[name as keyof typeof errorCodes]),
    ),
  };
  const everywhere = (
    find: (file: string, source: ts.SourceFile) => string[],
  ): string[] => [...sources].flatMap(([file, source]) => find(file, source));

  const collections = everywhere((file, source) =>
    collectionsIn(file, source, codes),
  ).toSorted(byText);
  const setUses = everywhere((file, source) =>
    usesIn(file, source, "SUPPRESSED_ERROR_CODES"),
  );
  const netUses = everywhere((file, source) =>
    usesIn(file, source, "reportUnhandled"),
  );
  const predicates = everywhere((file, source) =>
    declarationsIn(file, source, "isExpectedRejection"),
  );

  it("the scan reads the tree it claims — core, a plugin, a TSX and a Svelte component, shared/", () => {
    // POSITIVE control first: an empty list is also what a broken glob returns.
    expect(files).toStrictEqual(
      expect.arrayContaining([
        SET_FILE,
        "packages/search-schema-plugin/src/plugin.ts",
        "packages/react/src/components/Await.tsx",
        "packages/svelte/src/components/Lazy.svelte",
        "shared/browser-env/popstate-handler.ts",
      ]),
    );
  });

  it("every file under the roots it does not read is named in `NOT_CODE`", () => {
    const unread = underRoots.filter((file) => !CODE.test(file));

    // CONTROLS: the census sees the files it lets through, and an extension
    // `NOT_CODE` does not name is one it keeps.
    expect(unread).toStrictEqual(
      expect.arrayContaining([
        "packages/core/src/namespaces/NavigationNamespace/CLAUDE.md",
      ]),
    );
    expect(
      ["probe/page.astro", "probe/README.md"].filter((file) => unnamed(file)),
    ).toStrictEqual(["probe/page.astro"]);
    expect(unread.filter((file) => unnamed(file))).toStrictEqual([]);
  });

  it("CONTROL — the names come from the declaration of the set, each a code `errorCodes` publishes", () => {
    expect(names.length).toBeGreaterThan(1);
    expect(
      names.filter((name) => !Object.hasOwn(errorCodes, name)),
    ).toStrictEqual([]);
    expect(codes.values.size).toBe(names.length);
  });

  it("the collections that name two of the codes are the set and the registry", () => {
    expect(collections).toStrictEqual(
      PLACED.map(([site]) => site).toSorted(byText),
    );
  });

  it("CONTROL — the collection predicate finds each form, and nothing it must not", () => {
    const holders = (code: string): string[] =>
      collectionsIn("probe.ts", parse("probe.ts", code), codes).map(
        (site) => site.split(" › ", 2)[1],
      );

    // Each form it claims, one collection per form.
    expect(
      holders(`
        const member = [errorCodes.SAME_STATES, codes.TRANSITION_CANCELLED];
        const element = new Set([errorCodes["ROUTE_NOT_FOUND"], errorCodes[\`CANNOT_ACTIVATE\`]]);
        const value = ["${errorCodes.TRANSITION_CANCELLED}", "${errorCodes.ROUTER_NOT_STARTED}"];
        const name = ["SAME_STATES", "TRANSITION_CANCELLED"];
        const wrapped = [(errorCodes.SAME_STATES as string), errorCodes.CANNOT_DEACTIVATE!];
        const keys = { [errorCodes.CANNOT_ACTIVATE]: 1, ${errorCodes.TRANSITION_CANCELLED}: 2 };
        const values = { first: errorCodes.SAME_STATES, second: "${errorCodes.ROUTER_NOT_STARTED}" };
        function holder() { return [errorCodes.SAME_STATES, errorCodes.ROUTE_NOT_FOUND]; }
      `),
    ).toStrictEqual([
      "member",
      "element",
      "value",
      "name",
      "wrapped",
      "keys",
      "values",
      "holder",
    ]);

    // The blind spots: a collection filled at run time, a computed key or a
    // variable, a comparison chain, a `switch` — and one code is no collection.
    expect(
      holders(`
        const filled = new Set(); filled.add(errorCodes.SAME_STATES); filled.add(errorCodes.TRANSITION_CANCELLED);
        const computed = [errorCodes[key], errorCodes[other]];
        const same = errorCodes.SAME_STATES;
        const cancelled = errorCodes.TRANSITION_CANCELLED;
        const viaVariable = [same, cancelled];
        const chain = code === errorCodes.SAME_STATES || code === errorCodes.TRANSITION_CANCELLED;
        switch (code) { case errorCodes.SAME_STATES: case errorCodes.TRANSITION_CANCELLED: break; }
        const one = [errorCodes.SAME_STATES, errorCodes.TRANSITION_ERR];
      `),
    ).toStrictEqual([]);
  });

  it("the set has one reader, `isExpectedRejection`", () => {
    expect(setUses).toStrictEqual([`${SET_FILE} › isExpectedRejection`]);
  });

  it("the predicate has one declaration, the one `@real-router/core/utils` publishes", () => {
    expect({
      declared: predicates,
      published: sourceOf(
        BARREL_FILE,
        sourceAt(BARREL_FILE),
        "isExpectedRejection",
      ),
    }).toStrictEqual({ declared: [SET_FILE], published: [SET_FILE] });
  });

  it("the net `reportUnawaited` wraps has no other caller", () => {
    expect(netUses).toStrictEqual([`${NET_FILE} › reportUnawaited`]);
  });

  it("`start()` calls `reportUnawaited` from the module `@real-router/core/utils` publishes it from", () => {
    expect({
      called: calledBy(sourceAt(ROUTER_FILE), "start").includes(
        "reportUnawaited",
      ),
      imported: sourceOf(ROUTER_FILE, sourceAt(ROUTER_FILE), "reportUnawaited"),
      published: sourceOf(
        BARREL_FILE,
        sourceAt(BARREL_FILE),
        "reportUnawaited",
      ),
    }).toStrictEqual({
      called: true,
      imported: [NET_FILE],
      published: [NET_FILE],
    });
  });

  it("CONTROL — a use is found wherever it is, an import and a re-export included, and a declaration is not one", () => {
    const probe = parse(
      "probe.ts",
      `
        import { SUPPRESSED_ERROR_CODES } from "./elsewhere";
        export { SUPPRESSED_ERROR_CODES as copy };
        const SUPPRESSED_ERROR_CODES = new Set();
        function asks(code) { return SUPPRESSED_ERROR_CODES.has(code); }
        class Net { start() { return SUPPRESSED_ERROR_CODES; } }
      `,
    );

    expect({
      uses: usesIn("probe.ts", probe, "SUPPRESSED_ERROR_CODES"),
      declarations: declarationsIn("probe.ts", probe, "SUPPRESSED_ERROR_CODES"),
    }).toStrictEqual({
      uses: [
        "probe.ts › <module>",
        "probe.ts › <module>",
        "probe.ts › asks",
        "probe.ts › start",
      ],
      declarations: ["probe.ts"],
    });
  });
});
