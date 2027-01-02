import { globSync, readFileSync } from "node:fs";
import path from "node:path";

import * as ts from "typescript";
import { describe, expect, it } from "vitest";

/**
 * What core knows by the identity of an object, the copies of one build know
 * together (#3399).
 *
 * `two-copies-3399.test.ts` holds what follows from that for an application;
 * this file holds the rule in the code, so that new code keeps it:
 *
 * - a `WeakMap`, a `WeakSet` and a `Symbol()` of `src` are the second argument
 *   of a `perBuild` call, under a name of their own;
 * - a class of `src` that an entry exports or an `instanceof` asks about
 *   extends a `perBuildBase` of its own;
 * - what a module knows alone all the same — one of those three, a brand
 *   (`#field in value`), an object it makes and later asks for by identity, a
 *   variable, a static field or a collection it writes — is in {@link OWN}, with
 *   the reason a second copy gives the same answer.
 *
 * ⚠ The scan reads NAMES: a value behind an alias, handed to a function that
 * writes it, compared through a property, or kept in the scope of a function is
 * out of its reach.
 */

const SRC = path.resolve(__dirname, "../../src");

/** What a copy keeps for itself. */
const OWN: readonly string[] = [
  // The record the copies share.
  "perBuild.ts › values",
  // In the record too, under the name `perBuildBase` is given.
  "perBuild.ts › prototypes",
  // Memos: every copy computes the same.
  "transitionPath.ts › nameToIDsCache",
  "transitionPath.ts › cached1To",
  "transitionPath.ts › cached1From",
  "transitionPath.ts › cached1Result",
  "transitionPath.ts › cached2To",
  "transitionPath.ts › cached2From",
  "transitionPath.ts › cached2Result",
  // Its keys are transition tables, constants of the copy that reads them.
  "utils/fsm/fsm.ts › NORMALIZED",
  // `rebuildTree` makes a tree and the matcher that reads it in one call.
  "engine/path-matcher/registration/index.ts › EMPTY_PARAM_META",
  "engine/path-matcher/registration/trie.ts › EMPTY_STATIC_CHILDREN",
  // Another copy's object takes the longer way to the same answer.
  "helpers.ts › EMPTY_OPTS",
  "helpers.ts › EMPTY_SEARCH",
  "pipeline/canonicalize.ts › EMPTY_SEARCH",
  "namespaces/NavigationNamespace/constants.ts › CACHED_NOT_STARTED_REJECTION",
  "namespaces/NavigationNamespace/constants.ts › CACHED_PRE_BOOT_COMMIT_REJECTION",
  "namespaces/NavigationNamespace/constants.ts › CACHED_SAME_STATES_REJECTION",
  // `executeNavigation` of the same copy handed it to the code that asks.
  "namespaces/NavigationNamespace/NavigationNamespace.ts › CACHED_SAME_STATES_REJECTION",
];

interface Scan {
  /** The names given to `perBuild`, one per call. */
  readonly shared: readonly string[];
  /** `file › name` of what a copy keeps for itself. */
  readonly own: ReadonlySet<string>;
  /** Every class, and whether its copies answer `instanceof` together. */
  readonly classes: ReadonlyMap<string, boolean>;
  /** The names an `instanceof` asks about. */
  readonly asked: ReadonlySet<string>;
}

const EQUALITY = new Set([
  ts.SyntaxKind.EqualsEqualsEqualsToken,
  ts.SyntaxKind.ExclamationEqualsEqualsToken,
]);

/** Methods that ask for an argument by identity, and those that write. */
const ASKS = /^(?:get|has|includes|indexOf|is)$/u;
const WRITES = /^(?:add|push|set|unshift)$/u;

function bare(node: ts.Node): ts.Node {
  return ts.isAsExpression(node) ||
    ts.isSatisfiesExpression(node) ||
    ts.isParenthesizedExpression(node)
    ? bare(node.expression)
    : node;
}

/** The object at the head of `object.field[key]`. */
function headOf(node: ts.Node): ts.Node {
  const access = bare(node);

  return ts.isPropertyAccessExpression(access) ||
    ts.isElementAccessExpression(access)
    ? headOf(access.expression)
    : access;
}

/** `new WeakMap(…)`, `new WeakSet(…)` or `Symbol(…)`. */
const isIdentity = (node: ts.Node): node is ts.Expression =>
  (ts.isNewExpression(node) &&
    /\bWeak(?:Map|Set)$/u.test(node.expression.getText())) ||
  (ts.isCallExpression(node) && /\bSymbol$/u.test(node.expression.getText()));

/** The name `perBuild("…", own)` or `perBuildBase("…", own)` shares by. */
function sharedName(node: ts.Node): string | undefined {
  if (
    !ts.isCallExpression(node) ||
    !/^perBuild(?:Base)?$/u.test(node.expression.getText())
  ) {
    return undefined;
  }

  const [name] = node.arguments;

  return ts.isStringLiteral(name) ? name.text : undefined;
}

const isBase = (node: ts.Node): boolean =>
  sharedName(node) !== undefined && node.getText().startsWith("perBuildBase");

/** The values `a ?? b` and `flag ? a : b` choose from. */
function choicesOf(node: ts.Node): readonly ts.Node[] {
  if (ts.isBinaryExpression(node)) {
    return [node.left, node.right];
  }

  return ts.isConditionalExpression(node)
    ? [node.whenTrue, node.whenFalse]
    : [];
}

/**
 * Whether evaluating `node` again can give another object: anything but a
 * literal and another name for a value.
 */
function makesObject(node: ts.Node): boolean {
  const choices = choicesOf(node);

  return choices.length > 0
    ? choices.some((choice) => makesObject(bare(choice)))
    : !(
        ts.isLiteralExpression(node) ||
        ts.isPrefixUnaryExpression(node) ||
        ts.isIdentifier(node) ||
        ts.isPropertyAccessExpression(node)
      );
}

/** The declaration `node` is part of the initializer of. */
function holderOf(node: ts.Node): string {
  let up = node;

  while (
    !ts.isVariableDeclaration(up) &&
    !ts.isPropertyDeclaration(up) &&
    !ts.isSourceFile(up)
  ) {
    up = up.parent;
  }

  return ts.isSourceFile(up) ? "an expression" : up.name.getText();
}

interface ModuleNames {
  /** Objects the module makes. */
  readonly made: ReadonlySet<string>;
  /** What {@link isBase} is true of. */
  readonly bases: ReadonlySet<string>;
  readonly variables: readonly string[];
  /** Local name → the name its module exports it under. */
  readonly imported: ReadonlyMap<string, string>;
}

const importsOf = (
  statement: ts.Statement,
): readonly (readonly [string, string])[] => {
  const bindings =
    ts.isImportDeclaration(statement) && statement.importClause?.namedBindings;

  return bindings && ts.isNamedImports(bindings)
    ? bindings.elements.map(({ name, propertyName }) => [
        name.text,
        (propertyName ?? name).text,
      ])
    : [];
};

/** The names a file's module scope declares, by what they hold. */
function moduleNames({ statements }: ts.SourceFile): ModuleNames {
  const made = new Set<string>();
  const bases = new Set<string>();
  const variables: string[] = [];

  const readConstant = (name: string, held: ts.Node): void => {
    if (isBase(held)) {
      bases.add(name);
    } else if (makesObject(held) && sharedName(held) === undefined) {
      made.add(name);
    }
  };

  for (const statement of statements) {
    if (
      (ts.isFunctionDeclaration(statement) ||
        ts.isClassDeclaration(statement)) &&
      statement.name
    ) {
      made.add(statement.name.text);
    }

    if (!ts.isVariableStatement(statement)) {
      continue;
    }

    const { declarations, flags } = statement.declarationList;

    for (const { name, initializer } of declarations) {
      if (!(flags & ts.NodeFlags.Const)) {
        variables.push(name.getText());
      } else if (initializer) {
        readConstant(name.getText(), bare(initializer));
      }
    }
  }

  return {
    made,
    bases,
    variables,
    imported: new Map(statements.flatMap((statement) => importsOf(statement))),
  };
}

const isStatic = (member: ts.ClassElement): boolean =>
  (ts.getCombinedModifierFlags(member) & ts.ModifierFlags.Static) !== 0;

/** A static field, which a copy has one of, as it has of a variable. */
const isStaticObject = (node: ts.Node): node is ts.PropertyDeclaration =>
  ts.isPropertyDeclaration(node) &&
  isStatic(node) &&
  node.initializer !== undefined &&
  makesObject(bare(node.initializer));

/** What a class extends, as it is written. */
const parentOf = (node: ts.ClassLikeDeclaration): string | undefined =>
  node.heritageClauses
    ?.find(({ token }) => token === ts.SyntaxKind.ExtendsKeyword)
    ?.types[0].expression.getText();

const elementsOf = (node: ts.Node | undefined): readonly ts.Node[] =>
  node && ts.isArrayLiteralExpression(node) ? node.elements : [];

/** What `node` compares, looks up or lists by identity. */
function askedFor(node: ts.Node): readonly ts.Node[] {
  if (ts.isBinaryExpression(node) && EQUALITY.has(node.operatorToken.kind)) {
    return [node.left, node.right];
  }

  if (ts.isCaseClause(node)) {
    return [node.expression];
  }

  if (ts.isNewExpression(node)) {
    // The members of a `Set`, or the keys of a `Map`.
    return elementsOf(node.arguments?.[0]).flatMap((member) => [
      member,
      ...elementsOf(member),
    ]);
  }

  return ts.isCallExpression(node) &&
    ts.isPropertyAccessExpression(node.expression) &&
    ASKS.test(node.expression.name.text)
    ? [...node.arguments, ...elementsOf(node.expression.expression)]
    : [];
}

const isAssignment = (kind: ts.SyntaxKind): boolean =>
  kind >= ts.SyntaxKind.FirstAssignment && kind <= ts.SyntaxKind.LastAssignment;

/** What `node` writes into: `kept.add(…)`, `kept.field = …`, `kept[key] = …`. */
function writtenBy(node: ts.Node): string | undefined {
  if (ts.isBinaryExpression(node) && isAssignment(node.operatorToken.kind)) {
    return headOf(node.left).getText();
  }

  return ts.isCallExpression(node) &&
    ts.isPropertyAccessExpression(node.expression) &&
    WRITES.test(node.expression.name.text)
    ? headOf(node.expression.expression).getText()
    : undefined;
}

function scan(files: ReadonlyMap<string, string>): Scan {
  const shared: string[] = [];
  const own = new Set<string>();
  /** Class → the base it extends. */
  const parents = new Map<string, string | undefined>();
  const asked = new Set<string>();
  const sources = [...files].map(([file, text]) =>
    ts.createSourceFile(
      file,
      text,
      ts.ScriptTarget.Latest,
      /* setParentNodes */ true,
      ts.ScriptKind.TS,
    ),
  );
  const names = new Map(
    sources.map((source) => [source, moduleNames(source)] as const),
  );
  const madeSomewhere = new Set(
    [...names.values()].flatMap(({ made }) => [...made]),
  );

  for (const [source, { made, bases, variables, imported }] of names) {
    const keep = (name: string): void => {
      own.add(`${source.fileName} › ${name}`);
    };
    const isMade = (node: ts.Node): node is ts.Identifier =>
      ts.isIdentifier(node) &&
      (made.has(node.text) || madeSomewhere.has(imported.get(node.text) ?? ""));

    for (const name of variables) {
      keep(name);
    }

    const readUse = (node: ts.Node): void => {
      const written = writtenBy(node);

      if (written !== undefined && made.has(written)) {
        keep(written);
      }

      for (const operand of askedFor(node)) {
        const named = bare(operand);

        if (isMade(named)) {
          keep(named.text);
        }
      }
    };
    const readIdentity = (node: ts.Expression): void => {
      const name = sharedName(node.parent);

      if (name === undefined) {
        keep(holderOf(node));
      } else {
        shared.push(name);
      }
    };
    const readClass = (node: ts.ClassLikeDeclaration): void => {
      const name = sharedName(node.parent);

      if (name !== undefined) {
        shared.push(name);

        return;
      }

      const parent = parentOf(node) ?? "";

      parents.set(
        node.name?.text ?? holderOf(node),
        bases.has(parent) ? `${source.fileName} › ${parent}` : undefined,
      );
    };
    const readBinary = ({
      left,
      operatorToken,
      right,
    }: ts.BinaryExpression): void => {
      if (operatorToken.kind === ts.SyntaxKind.InstanceOfKeyword) {
        asked.add(right.getText());
      } else if (ts.isPrivateIdentifier(left)) {
        keep(left.text);
      }
    };
    const visit = (node: ts.Node): void => {
      readUse(node);

      if (isIdentity(node)) {
        readIdentity(node);
      } else if (ts.isBinaryExpression(node)) {
        readBinary(node);
      } else if (ts.isClassLike(node)) {
        readClass(node);
      } else if (isStaticObject(node)) {
        keep(node.name.getText());
      }

      ts.forEachChild(node, visit);
    };

    visit(source);
  }

  // Of two classes on one base, each would answer for the other's instances.
  const taken = [...parents.values()];
  const classes = new Map(
    [...parents].map(([name, base]) => [
      name,
      base !== undefined && taken.indexOf(base) === taken.lastIndexOf(base),
    ]),
  );

  return { shared, own, classes, asked };
}

/** The classes of `scan` that copies would disagree about. */
const divided = (
  { classes, asked }: Scan,
  exported: Iterable<string>,
): string[] =>
  [...new Set([...asked, ...exported])].filter(
    (name) => classes.get(name) === false,
  );

const isClass = (value: unknown): value is { name: string } =>
  typeof value === "function" && /^class\b/u.test(String(value));

describe("core's identities are one per build (#3399)", async () => {
  const source = scan(
    new Map(
      globSync("**/*.ts", { cwd: SRC }).map((file) => [
        file,
        readFileSync(path.join(SRC, file), "utf8"),
      ]),
    ),
  );
  const { exports } = JSON.parse(
    readFileSync(path.join(SRC, "../package.json"), "utf8"),
  ) as { exports: Record<string, unknown> };
  const entries: Record<string, object> = {
    ".": await import("@real-router/core"),
    "./types": await import("@real-router/core/types"),
    "./api": await import("@real-router/core/api"),
    "./utils": await import("@real-router/core/utils"),
    "./validation": await import("@real-router/core/validation"),
  };
  const exported = new Set(
    Object.values(entries).flatMap((entry) =>
      Object.values(entry)
        .filter(isClass)
        .map(({ name }) => name),
    ),
  );

  it("a copy keeps for itself what is named here, and nothing else", () => {
    expect(source.own).toStrictEqual(new Set(OWN));
  });

  it("no two values the copies share have one name", () => {
    expect(source.shared).toContain("routers");
    expect(source.shared).toStrictEqual([...new Set(source.shared)]);
  });

  it("every class a caller or core asks about answers for all copies", () => {
    expect(Object.keys(entries)).toStrictEqual(Object.keys(exports));
    expect(exported).toStrictEqual(new Set(["Router", "RouterError"]));
    expect(source.asked).toContain("RouterError");
    expect(divided(source, exported)).toStrictEqual([]);
  });

  it("CONTROL — the scan reads each form", () => {
    const control = scan(
      new Map([
        [
          "kept.ts",
          `const shared = perBuild("shared", new WeakMap<object, string>());
           const together = perBuild("together", Symbol("together"));
           const alone = new WeakSet();
           const frozen = Object.freeze(new WeakMap());
           const unnamed = perBuild(NAME, new WeakSet());
           const key = Symbol("key");
           const global = Symbol.for("key");
           const reached = new globalThis.WeakMap();
           class Holder {
             static marks = new WeakSet(); static seen = new Set();
             static LIMIT = 5; #state = {}; perRouter = new Set();
             static isHolder(value) { return #state in value; }
           }
           (() => new WeakMap())();
           let turn = 0;`,
        ],
        [
          "asked.ts",
          `const right = {}, left = {}, cased = {}, listed = {};
           const cast = {}, satisfying = {}, parenthesized = {};
           const asserted = {} as object;
           const array = [], made = new Set(), called = Object.freeze({});
           const tagged = raise\`text\`, chosen = flag ? NONE : {}, fallback = given ?? {};
           const keyed = {}, inline = {};
           const arrow = () => {};
           function declared() {}
           class Built {}
           const is = {}, has = {}, get = {}, includes = {}, indexOf = {};
           const LISTED = new Set([listed]), KEYED = new Map([[keyed, 1]]);
           export const ask = (bag, seen) => {
             if (bag === right || left !== bag) return;
             switch (bag) { case cased: return; }
             if (bag === (cast as object)) return;
             if (bag === (satisfying satisfies object)) return;
             if (bag === (parenthesized)) return;
             if (bag === array || bag === made || bag === called) return;
             if (bag === arrow || bag === declared || bag.constructor === Built) return;
             if (bag === asserted || bag === tagged) return;
             if (bag === chosen || bag === fallback || [inline].includes(bag)) return;
             Object.is(bag, is); seen.has(has); seen.get(get);
             seen.includes(includes); seen.indexOf(indexOf);
           };`,
        ],
        [
          "written.ts",
          `const added = new Set(), set = new Map(), pushed = [], unshifted = [];
           const keys = {}, fields = {}, nested = { memo: { paths: new Map() } }, counted = { calls: 0 };
           export const write = (key) => {
             added.add(1); set.set(1, 1); pushed.push(1); unshifted.unshift(1);
             keys[key] = 1; fields.last = key; nested.memo.paths.set(key, 1); counted.calls += 1;
           };`,
        ],
        [
          "imported.ts",
          `import { called as NONE, LIMIT } from "./asked";
           export const isNone = (bag) => bag === NONE || bag === LIMIT;`,
        ],
        [
          "not-kept.ts",
          `export const LIMIT = 5;
           const freeze = Object.freeze, sum = LIMIT + 1, below = -1, text = "a";
           const words = new Set(["a"]);
           const known = perBuild("known", Symbol("known")) as symbol;
           const passed = {};
           export const read = (bag) => {
             if (words.has("a") || bag === LIMIT || bag === freeze) return;
             if (bag === sum || bag === below || bag === text) return;
             const local = new Set(), slot = {};
             local.add(1); slot[bag] = 1; bag.field = 1;
             if (bag === known) return passed;
           };`,
        ],
        [
          "classes.ts",
          `const AnswersBase = perBuildBase("Answers", class {});
           class Answers extends AnswersBase {}
           const CastBase = perBuildBase("Cast", class extends Error {}) as ErrorConstructor;
           class Cast extends CastBase {}
           const UnnamedBase = perBuildBase(NAME, class {});
           class Unnamed extends UnnamedBase {}
           const TwinBase = perBuildBase("Twin", class {});
           class Twin extends TwinBase {}
           class Other extends TwinBase {}
           const RecordBase = perBuild("Record", class {});
           class Recorded extends RecordBase {}
           class Asked { value = 1; }
           class Failure extends Error {}
           class Below extends Answers {}
           class Inline extends perBuildBase("Inline", class {}) {}
           class Implements implements AnswersBase {}
           class Quiet {}
           const Expression = class { value = 1; };
           export const ask = (value) =>
             value instanceof Answers || value instanceof Cast || value instanceof Date ||
             value instanceof Unnamed || value instanceof Twin || value instanceof Other ||
             value instanceof Recorded || value instanceof Asked || value instanceof Failure ||
             value instanceof Below ||
             value instanceof Inline || value instanceof Implements || value instanceof Expression;`,
        ],
      ]),
    );

    expect(control.shared).toStrictEqual([
      "shared",
      "together",
      "known",
      "Answers",
      "Cast",
      "Twin",
      "Record",
      "Inline",
    ]);
    expect(control.own).toStrictEqual(
      new Set([
        "kept.ts › turn",
        "kept.ts › alone",
        "kept.ts › frozen",
        "kept.ts › unnamed",
        "kept.ts › key",
        "kept.ts › reached",
        "kept.ts › marks",
        "kept.ts › seen",
        "kept.ts › #state",
        "kept.ts › an expression",
        "asked.ts › right",
        "asked.ts › left",
        "asked.ts › cased",
        "asked.ts › listed",
        "asked.ts › cast",
        "asked.ts › satisfying",
        "asked.ts › parenthesized",
        "asked.ts › array",
        "asked.ts › made",
        "asked.ts › called",
        "asked.ts › arrow",
        "asked.ts › declared",
        "asked.ts › Built",
        "asked.ts › asserted",
        "asked.ts › tagged",
        "asked.ts › chosen",
        "asked.ts › fallback",
        "asked.ts › inline",
        "asked.ts › keyed",
        "asked.ts › is",
        "asked.ts › has",
        "asked.ts › get",
        "asked.ts › includes",
        "asked.ts › indexOf",
        "written.ts › added",
        "written.ts › set",
        "written.ts › pushed",
        "written.ts › unshifted",
        "written.ts › keys",
        "written.ts › fields",
        "written.ts › nested",
        "written.ts › counted",
        "imported.ts › NONE",
      ]),
    );

    const alone = [
      "Unnamed",
      "Twin",
      "Other",
      "Recorded",
      "Asked",
      "Failure",
      "Below",
      "Inline",
      "Implements",
      "Expression",
    ];

    expect(divided(control, [])).toStrictEqual(alone);
    expect(divided(control, ["Quiet"])).toStrictEqual([...alone, "Quiet"]);
  });
});
