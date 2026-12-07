import { globSync, readFileSync } from "node:fs";
import path from "node:path";

import * as ts from "typescript";
import { describe, expect, it } from "vitest";

/**
 * Where the shipped source inspects a promise, and whose value it inspects
 * (#3110, class #3109). `instanceof Promise`, which #2251 classified in core,
 * is one of the forms, and core one of the packages.
 *
 * ⚑ **One function adopts what application code returns:** `adoptThenable` in
 * core's `src/utils/thenable.ts`, published from `@real-router/core/utils`. An
 * inspection anywhere else sits on a value its own package built, and `OWN`
 * says which value. A new inspection is red until it is placed, and a value
 * from application code is placed by calling `adoptThenable`, never by an entry
 * in `OWN`.
 *
 * ⚑ **`BASELINE` holds the copies of the rule outside core**, the first reading
 * of this check (#3109, requirement 8). #3113 routes them through the function,
 * and an entry only leaves the list.
 *
 * What counts as an inspection: `then` read as a value (not called), `then`
 * destructured by a declaration or an assignment under a literal key,
 * `"then" in x`, `instanceof` a promise constructor, and a value handed to a
 * promise constructor's static that adopts it — `resolve` with an argument,
 * `all`, `allSettled`, `race`, `any`, `try`. A promise constructor is a name
 * `Promise` or a capitalised name ending in it (`IntrinsicPromise`), bare or as
 * a property (`globalThis.Promise`).
 *
 * ⚠ **A call of `then` is not an inspection and is not scanned.** Subscribing is
 * what a promise is for. Whether a place calls `then` on an application's value
 * without adopting it is a question about that place's result, which the census
 * of core's calls into application code owns (#2786, #3112).
 *
 * ⚠ **Blind spots, each held by a CONTROL cell below rather than described:** a
 * `then` read through a non-literal computed key or a reflective call
 * (`Reflect.get`, `Object.hasOwn`, `getOwnPropertyDescriptor`), a promise
 * constructor reached through an alias of another name or a computed key, a
 * value resolved through the executor of `new Promise`, and a comparison of a
 * value's `constructor` or prototype. `await` is not scanned: the language adopts the
 * awaited value with at most one read of `then`, which is the rule, not a copy
 * of it.
 *
 * ⚑ **Every file under the scanned roots is read or named.** A file of a type
 * the scan does not parse is red in the census cell until it is.
 */

const REPO_ROOT = path.resolve(__dirname, "../../../..");

/** One adopter: the function `@real-router/core/utils` publishes. */
const ADOPTER = "packages/core/src/utils/thenable.ts › adoptThenable";

/** An inspection of a value the package built, and what makes it its own. */
const OWN: readonly (readonly [site: string, why: string])[] = [
  [
    "packages/core/src/Router.ts › #asPromise › instanceof Promise",
    "the navigation namespace's own `State | Promise<State>`: `navigate` has no interceptor seam",
  ],
  [
    "packages/core/src/Router.ts › #asPromise › Promise.resolve",
    "the same value's `State` arm",
  ],
  [
    "packages/core/src/namespaces/NavigationNamespace/NavigationNamespace.ts › #settle › instanceof Promise",
    "a public navigation method's own result",
  ],
  [
    "packages/core/src/namespaces/EventBusNamespace/EventBusNamespace.ts › settleLeavePromises › Promise.allSettled",
    "the leave listeners' results, already adopted by `awaitLeaveListeners` — the aborted-at-entry arm consumes them",
  ],
  [
    "packages/core/src/namespaces/EventBusNamespace/EventBusNamespace.ts › settleLeavePromises › Promise.allSettled",
    "the same promises — the arm that waits for them",
  ],
  [
    "packages/core/src/namespaces/NavigationNamespace/transition/executeNavigation.ts › finishAsyncNavigation › Promise.race",
    "the guard walk's completion against the navigation's own abort",
  ],
  [
    "packages/ssr-data-plugin/src/server.ts › start › Promise.allSettled",
    "the promises `buildSettlePromises` derived",
  ],
  [
    "packages/ssr-utils/src/errors.ts › withTimeout › Promise.race",
    "an `async` function's result against the timeout's own promise",
  ],
];

/** Copies of the rule outside core, each routed through `adoptThenable` by #3113. */
const BASELINE: readonly string[] = [
  "packages/lifecycle-plugin/src/factory.ts › readReturned › then",
  "packages/preload-plugin/src/plugin.ts › #runPreload › Promise.resolve",
  "packages/rsc-server-plugin/src/actionFactory.ts › classifyRscActionResult › then",
  "packages/search-schema-plugin/src/plugin.ts › #runSchema › instanceof Promise",
  "packages/search-schema-plugin/src/plugin.ts › #validateSingleRouteDefaultSearch › instanceof Promise",
  "packages/ssr-data-plugin/src/server.ts › buildSettlePromises › Promise.resolve",
  "shared/ssr/defer.ts › defer › then",
];

const ADOPTING_STATICS: ReadonlySet<string | undefined> = new Set([
  "all",
  "allSettled",
  "any",
  "race",
  "resolve",
  "try",
]);

/** What parentheses or a cast around an expression leave of it. */
const unwrap = (node: ts.Expression): ts.Expression =>
  ts.isParenthesizedExpression(node) ||
  ts.isAsExpression(node) ||
  ts.isSatisfiesExpression(node) ||
  ts.isNonNullExpression(node) ||
  ts.isTypeAssertionExpression(node)
    ? unwrap(node.expression)
    : node;

/** The text of a string literal. */
function literalText(node: ts.Expression): string | undefined {
  return ts.isStringLiteralLike(node) ? node.text : undefined;
}

/** A property name written as an identifier, a string or a computed string. */
function keyText(key: ts.Node): string | undefined {
  if (ts.isComputedPropertyName(key)) {
    return literalText(key.expression);
  }

  return ts.isIdentifier(key) || ts.isStringLiteralLike(key)
    ? key.text
    : undefined;
}

const isThenKey = (node: ts.Node): boolean =>
  (ts.isPropertyAccessExpression(node) && node.name.text === "then") ||
  (ts.isElementAccessExpression(node) &&
    literalText(node.argumentExpression) === "then");

const PROMISE_NAME = /^(?:[A-Z]\w*)?Promise$/;

/** `Promise` or a capitalised name ending in it, bare or as a property. */
function isPromiseConstructor(node: ts.Expression): boolean {
  const inner = unwrap(node);

  if (ts.isIdentifier(inner)) {
    return PROMISE_NAME.test(inner.text);
  }

  return (
    ts.isPropertyAccessExpression(inner) && PROMISE_NAME.test(inner.name.text)
  );
}

/** An object literal that an assignment or a `for…of` head destructures into. */
function isAssignedPattern(literal: ts.Node): boolean {
  let node = literal;

  for (;;) {
    const { parent } = node;

    if (
      ts.isBinaryExpression(parent) &&
      parent.operatorToken.kind === ts.SyntaxKind.EqualsToken
    ) {
      return parent.left === node;
    }

    if (ts.isForOfStatement(parent)) {
      return parent.initializer === node;
    }

    if (ts.isArrayLiteralExpression(parent)) {
      node = parent;
    } else if (ts.isPropertyAssignment(parent)) {
      node = parent.parent;
    } else {
      return false;
    }
  }
}

/** The name of the static a call reaches on a promise constructor. */
function adoptingStatic(node: ts.CallExpression): string | undefined {
  const callee = node.expression;

  if (
    !ts.isPropertyAccessExpression(callee) &&
    !ts.isElementAccessExpression(callee)
  ) {
    return undefined;
  }

  const method = ts.isPropertyAccessExpression(callee)
    ? callee.name.text
    : literalText(callee.argumentExpression);

  return ADOPTING_STATICS.has(method) && isPromiseConstructor(callee.expression)
    ? method
    : undefined;
}

/** `then` read as a value, or destructured under a literal key. */
function readsThen(node: ts.Node): boolean {
  if (isThenKey(node)) {
    const { parent } = node;

    return !(ts.isCallExpression(parent) && parent.expression === node);
  }

  if (ts.isBindingElement(node)) {
    return (
      ts.isObjectBindingPattern(node.parent) &&
      keyText(node.propertyName ?? node.name) === "then"
    );
  }

  return (
    (ts.isShorthandPropertyAssignment(node) || ts.isPropertyAssignment(node)) &&
    keyText(node.name) === "then" &&
    isAssignedPattern(node.parent)
  );
}

/** `"then" in x`, or `x instanceof` a promise constructor. */
function binaryForm(node: ts.BinaryExpression): string | undefined {
  if (node.operatorToken.kind === ts.SyntaxKind.InKeyword) {
    return literalText(node.left) === "then" ? "then" : undefined;
  }

  return node.operatorToken.kind === ts.SyntaxKind.InstanceOfKeyword &&
    isPromiseConstructor(node.right)
    ? "instanceof Promise"
    : undefined;
}

/**
 * The form a node inspects a promise by, or `undefined`. One copy: the CONTROL
 * cells probe THIS function, not a restatement of it.
 */
function inspectionForm(node: ts.Node): string | undefined {
  if (readsThen(node)) {
    return "then";
  }

  if (ts.isBinaryExpression(node)) {
    return binaryForm(node);
  }

  if (ts.isCallExpression(node) && node.arguments.length > 0) {
    const method = adoptingStatic(node);

    return method === undefined ? undefined : `Promise.${method}`;
  }

  return undefined;
}

/** The nearest enclosing named function, or the module. */
function enclosingName(node: ts.Node): string {
  for (let n = node.parent; n !== undefined; n = n.parent) {
    if (ts.isConstructorDeclaration(n)) {
      return "constructor";
    }

    if (ts.isFunctionLike(n)) {
      const name =
        (n as ts.FunctionLikeDeclaration).name ??
        (ts.isVariableDeclaration(n.parent) ||
        ts.isPropertyAssignment(n.parent) ||
        ts.isPropertyDeclaration(n.parent)
          ? n.parent.name
          : undefined);

      if (name !== undefined) {
        return name.getText();
      }
    }
  }

  return "<module>";
}

/** The code a file carries: a component's is its `<script>` blocks. */
const scriptOf = (file: string, text: string): string =>
  /\.(?:svelte|vue)$/.test(file)
    ? [...text.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)]
        .map((match) => match[1])
        .join("\n")
    : text;

function sitesIn(file: string, text: string): string[] {
  const source = ts.createSourceFile(
    file,
    scriptOf(file, text),
    ts.ScriptTarget.Latest,
    true,
    /\.[jt]sx$/.test(file) ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const found: string[] = [];
  const visit = (node: ts.Node): void => {
    const form = inspectionForm(node);

    if (form !== undefined) {
      found.push(`${file} › ${enclosingName(node)} › ${form}`);
    }

    ts.forEachChild(node, visit);
  };

  visit(source);

  return found;
}

/** The roots shipped code lives under: a package's `src/`, and `shared/<dir>`. */
const ROOTS = ["packages/*/src/**/*", "shared/*/**/*"];

const CODE = /\.(?:[cm]?[jt]s|[jt]sx|svelte|vue)$/;

/** What else a root holds, and why it is not read. */
const NOT_CODE: Readonly<Record<string, string>> = {
  ".md": "a document",
};

/** The files of `unread` whose type `NOT_CODE` does not name. */
const unnamed = (unread: readonly string[]): string[] =>
  unread.filter((file) => !Object.hasOwn(NOT_CODE, path.extname(file)));

/** Every file under the roots; a symlink is not one — its target is under `shared/`. */
const filesUnderRoots = (): string[] =>
  ROOTS.flatMap((root) =>
    globSync(root, { cwd: REPO_ROOT, withFileTypes: true }),
  )
    .filter((entry) => entry.isFile())
    .map((entry) =>
      path.relative(REPO_ROOT, path.join(entry.parentPath, entry.name)),
    );

/** Each name a barrel publishes from `file`, as `local as public`; `*` for a star. */
function publishedFrom(
  barrelText: string,
  barrelFile: string,
  file: string,
): string[] {
  const barrel = ts.createSourceFile(
    barrelFile,
    barrelText,
    ts.ScriptTarget.Latest,
    true,
  );

  return barrel.statements
    .filter((statement) => ts.isExportDeclaration(statement))
    .filter(
      (statement) =>
        statement.moduleSpecifier !== undefined &&
        path.join(
          path.dirname(barrelFile),
          `${(statement.moduleSpecifier as ts.StringLiteral).text}.ts`,
        ) === file,
    )
    .flatMap((statement) =>
      statement.exportClause !== undefined &&
      ts.isNamedExports(statement.exportClause)
        ? statement.exportClause.elements.map(
            (element) =>
              `${(element.propertyName ?? element.name).text} as ${element.name.text}`,
          )
        : ["*"],
    );
}

describe("where the shipped source inspects a promise (#3110)", () => {
  const underRoots = filesUnderRoots();
  const files = underRoots.filter((file) => CODE.test(file));
  const sites = files
    .flatMap((file) =>
      sitesIn(file, readFileSync(path.join(REPO_ROOT, file), "utf8")),
    )
    .toSorted((left, right) => left.localeCompare(right));

  it("the scan reads the tree it claims — core, a plugin, a TSX and a Svelte component, shared/", () => {
    // POSITIVE control first: an empty list is also what a broken glob returns.
    expect(files).toStrictEqual(
      expect.arrayContaining([
        "packages/core/src/utils/thenable.ts",
        "packages/search-schema-plugin/src/plugin.ts",
        "packages/react/src/components/Await.tsx",
        "packages/svelte/src/components/Lazy.svelte",
        "shared/ssr/defer.ts",
      ]),
    );
  });

  it("every file under the roots it does not read is named in `NOT_CODE`", () => {
    const unread = underRoots.filter((file) => !CODE.test(file));

    // CONTROL: the census sees the files it lets through.
    expect(unread).toStrictEqual(
      expect.arrayContaining([
        "packages/core/src/namespaces/NavigationNamespace/CLAUDE.md",
      ]),
    );
    expect(unnamed(unread)).toStrictEqual([]);
  });

  it("CONTROL — a file of a type the scan neither reads nor names is reported", () => {
    expect(unnamed(["a/b.astro", "a/c.md", "a/d"])).toStrictEqual([
      "a/b.astro",
      "a/d",
    ]);
  });

  it("each inspection is the adopter's, its package's own, or a baselined copy", () => {
    const placed = [
      `${ADOPTER} › then`,
      ...OWN.map(([site]) => site),
      ...BASELINE,
    ].toSorted((left, right) => left.localeCompare(right));

    expect(sites).toStrictEqual(placed);
  });

  it("the adopter is the function `@real-router/core/utils` publishes", () => {
    const [adopterFile, adopterName] = ADOPTER.split(" › ", 2);
    const barrelFile = "packages/core/src/utils.ts";

    expect(
      publishedFrom(
        readFileSync(path.join(REPO_ROOT, barrelFile), "utf8"),
        barrelFile,
        adopterFile,
      ),
    ).toStrictEqual([`${adopterName} as adoptThenable`]);
  });

  it("CONTROL — a barrel is read by specifier, with a renamed or a star export named", () => {
    expect(
      publishedFrom(
        [
          'export { settleThrough as adoptThenable } from "./utils/thenable";',
          'export * from "./utils/thenable";',
          'export * as thenable from "./utils/thenable";',
          'export { other } from "./utils/other";',
          "export { local };",
        ].join("\n"),
        "packages/core/src/utils.ts",
        "packages/core/src/utils/thenable.ts",
      ),
    ).toStrictEqual(["settleThrough as adoptThenable", "*", "*"]);
  });

  it("the baseline holds copies outside core only", () => {
    expect(
      BASELINE.filter((site) => site.startsWith("packages/core/")),
    ).toStrictEqual([]);
  });

  it("CONTROL — the predicate finds each form, and nothing it must not", () => {
    const formsIn = (code: string): string[] =>
      sitesIn("probe.ts", code).map((site) => site.split(" › ", 3)[2]);
    const found: readonly (readonly [code: string, form: string])[] = [
      ["typeof x.then;", "then"],
      ["const t = x?.then;", "then"],
      ["f(x.then);", "then"],
      ['x["then"];', "then"],
      ["const { then } = x;", "then"],
      ["const { then: t2 } = x;", "then"],
      ['const { "then": t3 } = x;', "then"],
      ['const { ["then"]: t4 } = x;', "then"],
      ["({ then } = x);", "then"],
      ["({ then: t5 } = x);", "then"],
      ["[{ then: t6 }] = xs;", "then"],
      ["({ a: { then: t7 } } = x);", "then"],
      ["for ({ then } of xs);", "then"],
      ['"then" in x;', "then"],
      ["x instanceof Promise;", "instanceof Promise"],
      ["x instanceof (Promise);", "instanceof Promise"],
      ["x instanceof globalThis.Promise;", "instanceof Promise"],
      ["x instanceof IntrinsicPromise;", "instanceof Promise"],
      ["Promise.resolve(x);", "Promise.resolve"],
      ["Promise.all(xs);", "Promise.all"],
      ["Promise.allSettled(xs);", "Promise.allSettled"],
      ["Promise.race(xs);", "Promise.race"],
      ["Promise.any(xs);", "Promise.any"],
      ["Promise.try(f);", "Promise.try"],
      ["(Promise).resolve(x);", "Promise.resolve"],
      ["(Promise as PromiseConstructor).resolve(x);", "Promise.resolve"],
      [
        "(IntrinsicPromise satisfies PromiseConstructor).all(xs);",
        "Promise.all",
      ],
      ["Promise!.race(xs);", "Promise.race"],
      ["(<PromiseConstructor>Promise).any(xs);", "Promise.any"],
      ['Promise["resolve"](x);', "Promise.resolve"],
      ["globalThis.Promise.all(xs);", "Promise.all"],
    ];

    expect(formsIn(found.map(([code]) => code).join("\n"))).toStrictEqual(
      found.map(([, form]) => form),
    );

    // ⚠ The boundary, each of which a reader could take for a hole.
    expect(
      formsIn(
        [
          "x.then(onFulfilled, onRejected);",
          "x?.then(onFulfilled);",
          'x["then"](onFulfilled);',
          "Promise.resolve();",
          "Promise.reject(x);",
          "Promise.withResolvers();",
          "pendingPromise.resolve(x);",
          "x instanceof Error;",
          '"other" in x;',
          "const [then] = xs;",
          "const o = { then(resolve) { resolve(1); } };",
          "y = { then: f };",
          "const z = { then: f } ?? y;",
          "for (const v of { then: f });",
          'Object.defineProperty(x, "then", descriptor);',
          "// x.then and x instanceof Promise in a comment",
          'const s = "then";',
          "await x;",
        ].join("\n"),
      ),
    ).toStrictEqual([]);

    // ⚠ The blind spots the header names: a miss, not a boundary.
    expect(
      formsIn(
        [
          "x[key];",
          "x[then];",
          "const { [k]: t8 } = x;",
          'Reflect.get(x, "then");',
          'Object.hasOwn(x, "then");',
          'Object.getOwnPropertyDescriptor(x, "then");',
          "const P = Promise; P.resolve(x);",
          'globalThis["Promise"].resolve(x);',
          "new Promise((resolve) => resolve(x));",
          "x.constructor === Promise;",
          "Object.getPrototypeOf(x) === Promise.prototype;",
        ].join("\n"),
      ),
    ).toStrictEqual([]);
  });

  it("CONTROL — a TSX or JSX file is parsed as JSX, so its expressions are read", () => {
    // An apostrophe in JSX text is text to the JSX parser and opens a string
    // literal to the TS one, which swallows the rest of the line: parsed as
    // TS, this source holds no inspection.
    expect(
      ["probe.tsx", "probe.jsx"].flatMap((file) =>
        sitesIn(file, "const a = <p>Loading, it's {x.then} and {y.then}</p>;"),
      ),
    ).toStrictEqual([
      "probe.tsx › <module> › then",
      "probe.tsx › <module> › then",
      "probe.jsx › <module> › then",
      "probe.jsx › <module> › then",
    ]);
  });

  it("CONTROL — an inspection is keyed by the function that holds it", () => {
    expect(
      sitesIn(
        "probe.ts",
        [
          "class C { #m(x) { return x.then; } }",
          "function f(x) { return x instanceof Promise; }",
          "const g = (x) => typeof x.then;",
          "const o = { h(x) { return Promise.resolve(x); } };",
          "const k = (xs) => xs.map((x) => x.then);",
          "class D { constructor(x) { x.then; } }",
          "const p = { q: (x) => x.then };",
          "class E { r = (x) => x.then; }",
          "x.then;",
        ].join("\n"),
      ),
    ).toStrictEqual([
      "probe.ts › #m › then",
      "probe.ts › f › instanceof Promise",
      "probe.ts › g › then",
      "probe.ts › h › Promise.resolve",
      "probe.ts › k › then",
      "probe.ts › constructor › then",
      "probe.ts › q › then",
      "probe.ts › r › then",
      "probe.ts › <module> › then",
    ]);
  });

  it("CONTROL — a Svelte or Vue component is read by its script blocks", () => {
    expect(
      ["probe.svelte", "probe.vue"].flatMap((file) =>
        sitesIn(
          file,
          '<script lang="ts">\n  typeof x.then;\n</script>\n<p>{x.then}</p>',
        ),
      ),
    ).toStrictEqual([
      "probe.svelte › <module> › then",
      "probe.vue › <module> › then",
    ]);
  });

  it("CONTROL — the code pattern takes every script extension, and nothing else", () => {
    expect(
      [
        "a.ts",
        "a.tsx",
        "a.mts",
        "a.cts",
        "a.js",
        "a.jsx",
        "a.mjs",
        "a.cjs",
        "a.svelte",
        "a.vue",
        "a.md",
        "a.json",
        "a.d.ts",
      ].filter((file) => CODE.test(file)),
    ).toStrictEqual([
      "a.ts",
      "a.tsx",
      "a.mts",
      "a.cts",
      "a.js",
      "a.jsx",
      "a.mjs",
      "a.cjs",
      "a.svelte",
      "a.vue",
      "a.d.ts",
    ]);
  });
});
