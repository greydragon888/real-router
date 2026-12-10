import { globSync, readFileSync } from "node:fs";
import path from "node:path";

import * as ts from "typescript";
import { describe, expect, it } from "vitest";

/**
 * Every table-driven cell set that can silently register ZERO cells.
 *
 * ⚑ `it.each([])` and `describe.each([])` register **no cells, in silence** — the
 * file exits 0 and reads as green. A table that shrinks to nothing therefore
 * looks exactly like a table that passes, and the only thing that discriminates
 * is a COUNT asserted outside the `each`.
 *
 * The convention exists and is written down in several files, and the backlog
 * below is what remembering it leaves behind — which is why it is now mechanical
 * rather than remembered. It bit twice in one afternoon: a list restructured into
 * an `it.each` lost its four standalone cells, and two lists added to a file
 * whose own CONTROL cell exists to prevent exactly that arrived without one.
 *
 * A set is vacuity-capable when its `each` argument is either:
 *
 * - an **inline array literal**, bare or under `as`, `satisfies` or `<T>`, which
 *   nothing outside the call can reference, let alone count; or
 * - a **named identifier with no length assertion in the same file** — countable,
 *   uncounted. The assertion is found by NAME, so two tables sharing one name in
 *   one file share one count.
 *
 * The walk reads the `.ts` files under `tests/`, and in them `it` / `describe` /
 * `test` `.each` called on an array literal or a name. `.for`, a modified chain
 * (`it.concurrent.each`), a tagged template table and a derived argument
 * (`T.filter(…)`) are outside it.
 *
 * ⚑ **This is a RATCHET, and the exact set is what makes it one.** A new
 * vacuity-capable table reds it: the author must either add a count or record
 * the row. An inline table's row names only its file, so an inline table that
 * replaces another in the same file leaves the list as it was. Removing one reds it too, and that
 * is deliberate — a
 * `toBeLessThanOrEqual(N)` would develop slack with the first fix, and slack of
 * exactly one row is the defect that let a relation be deleted in silence from
 * `type-mirror-authority` earlier the same day.
 *
 * ⚠ The list below is a BACKLOG, not an approval. Fixing an entry means hoisting
 * the literal to a named const and asserting its length outside the `each` — then
 * deleting the row here.
 *
 * Sibling authorities: `chain-walk-authority`, `read-count-authority`,
 * `type-mirror-authority`, `tree-mutator-guard-authority-1751`.
 */
/** Byte order — `localeCompare` would reorder the frozen list per locale. */
function byteOrder(left: string, right: string): number {
  if (left === right) {
    return 0;
  }

  return left < right ? -1 : 1;
}

/**
 * `as`, `satisfies` and `<T>` change a table's type, not whether anything
 * outside the call can count it, so the walk reads through each of them.
 */
function unwrapAssertions(node: ts.Expression): ts.Expression {
  let inner = node;

  while (
    ts.isAsExpression(inner) ||
    ts.isSatisfiesExpression(inner) ||
    ts.isTypeAssertionExpression(inner)
  ) {
    inner = inner.expression;
  }

  return inner;
}

/**
 * One file's `each` tables: an inline literal or an uncounted name is `found`,
 * a counted name is `counted`. Each entry names the file and, for a name, the
 * name.
 */
function classify(
  relativePath: string,
  text: string,
): { found: string[]; counted: string[] } {
  const found: string[] = [];
  const counted: string[] = [];
  const source = ts.createSourceFile(
    relativePath,
    text,
    ts.ScriptTarget.Latest,
    /* setParentNodes */ true,
    ts.ScriptKind.TS,
  );

  /**
   * A length assertion on `name`, anywhere in the same file, within one
   * statement: a matcher past the next `;` belongs to another `expect`.
   */
  const isCounted = (name: string): boolean =>
    new RegExp(
      String.raw`expect\(\s*${name}\b[^;]{0,80}?(toHaveLength|\.length)`,
    ).test(text) ||
    new RegExp(
      String.raw`expect\(\s*Object\.(keys|values|entries)\(\s*${name}\b`,
    ).test(text);

  const walk = (node: ts.Node): void => {
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      node.expression.name.text === "each" &&
      ["it", "describe", "test"].includes(
        node.expression.expression.getText(source),
      )
    ) {
      const argument = node.arguments.at(0);
      const table =
        argument === undefined ? undefined : unwrapAssertions(argument);

      if (table && ts.isArrayLiteralExpression(table)) {
        found.push(`${relativePath} · <inline>`);
      } else if (table && ts.isIdentifier(table)) {
        const entry = `${relativePath} · ${table.text}`;

        if (isCounted(table.text)) {
          counted.push(entry);
        } else {
          found.push(entry);
        }
      }
    }

    ts.forEachChild(node, walk);
  };

  walk(source);

  return { found, counted };
}

describe("table-driven cell sets that can register zero cells", () => {
  const TESTS = path.resolve(__dirname, "..");

  /** The named tables a length assertion counts — what `scan` leaves out. */
  const counted: string[] = [];

  function scan(): string[] {
    const found: string[] = [];

    for (const file of globSync(`${TESTS}/**/*.ts`)) {
      const result = classify(
        path.relative(TESTS, file),
        readFileSync(file, "utf8"),
      );

      found.push(...result.found);
      counted.push(...result.counted);
    }

    // Byte order, so the frozen list below reads the same on any locale.
    return found.toSorted(byteOrder);
  }

  // The tree is read and parsed ONCE, here at collection, and both cells
  // below read that one scan. A parse inside a cell runs under
  // `testTimeout`, which a whole-tree parse can miss under coverage on a
  // loaded CI runner (#2335, #2818).
  const backlog = scan();

  it("the backlog is exactly this, and it only shrinks", () => {
    expect(backlog).toStrictEqual([
      "engine/property/gate-backstop-parity.properties.ts · SCANS",
      "engine/unit/path-matcher/SegmentMatcher.test.ts · <inline>",
      "engine/unit/path-matcher/SegmentMatcher.test.ts · <inline>",
      "engine/unit/path-matcher/SegmentMatcher.test.ts · <inline>",
      "engine/unit/path-matcher/buildParamMeta.test.ts · <inline>",
      "engine/unit/path-matcher/buildParamMeta.test.ts · <inline>",
      "functional/api/getRoutesApi/guard-factory-records-1801.test.ts · <inline>",
      "functional/api/getRoutesApi/guard-factory-records-1801.test.ts · <inline>",
      "functional/api/getRoutesApi/guard-factory-records-1801.test.ts · <inline>",
      "functional/api/getRoutesApi/guard-factory-records-1801.test.ts · <inline>",
      "functional/api/getRoutesApi/guard-factory-records-1801.test.ts · <inline>",
      "functional/api/getRoutesApi/guard-factory-records-1801.test.ts · <inline>",
      "functional/api/getRoutesApi/guard-factory-records-1801.test.ts · <inline>",
      "functional/api/getRoutesApi/mutator-diagnostics-1756.test.ts · CELLS",
      "functional/events/reentrant-crud-ban.test.ts · REENTRANT_OPS",
      "functional/fsm-edge-reachability.test.ts · ARCS",
      "functional/navigation/born-dead-navigation-1648.test.ts · SOURCES",
      "functional/navigation/bridge-implies-suspendable-1705.test.ts · CELLS",
      "functional/navigation/cancellability-scope-1716.test.ts · ARCS",
      "functional/navigation/cancellation-stops-the-guard-walk-1687.test.ts · <inline>",
      "functional/navigation/cancellation-stops-the-guard-walk-1687.test.ts · POINTS",
      "functional/navigation/controller-ownership-1684.test.ts · ARCS",
      "functional/navigation/entry-abort-boundary.test.ts · <inline>",
      "functional/navigation/external-signal-bridge-1684.test.ts · CELLS",
      "functional/navigation/external-signal-bridge-1684.test.ts · ENTRY_POINTS",
      "functional/navigation/navigateToNotFound.test.ts · <inline>",
      "functional/navigation/pre-commit-refusal-1644.test.ts · <inline>",
      "functional/navigation/pre-start-window-1610.test.ts · cases",
      "functional/plugin-channels-2388.test.ts · <inline>",
      "functional/plugin-channels-2388.test.ts · <inline>",
      "functional/render-path-channels-2388.test.ts · <inline>",
      "functional/routerLifecycle/start/boot-window-degrades-1750.test.ts · <inline>",
      "functional/routerLifecycle/start/boundary-gaps.test.ts · <inline>",
      "functional/routerLifecycle/start/boundary-gaps.test.ts · <inline>",
      "functional/routes/matchPath.test.ts · <inline>",
      "functional/state/producer-agreement-phase2.test.ts · <inline>",
      "functional/state/root-declared-query-channel.test.ts · <inline>",
      "functional/transitionPath.test.ts · <inline>",
      "functional/utils/fsm/fsm.test.ts · <inline>",
      "functional/utils/fsm/fsm.test.ts · <inline>",
      "property/cancellation.properties.ts · CELLS",
    ]);
  });

  it("CONTROL — the scanner reaches the tree and recognises a counted table", () => {
    // ⚑ The instrument failing open is the one outcome this file cannot afford:
    // a scanner that stopped walking reports an empty list, and an empty list
    // would be indistinguishable from "the backlog is cleared". So the walk must
    // demonstrably reach files, and the `isCounted` half must demonstrably
    // EXCLUDE something — otherwise every named table would be reported and the
    // backlog above would be a different, larger list that nobody notices is
    // wrong.
    const files = globSync(`${TESTS}/**/*.ts`);

    expect(files.length).toBeGreaterThan(200);

    // The tree's counted tables are recognised — proof the exclusion works
    // rather than the regexes never matching. Derived, so no table named here
    // can stop being one.
    expect(counted.length).toBeGreaterThan(100);
  });

  // Each arm of `classify` is held on a source of its own: the tree need not
  // hold an instance of every spelling, and an arm no input reaches holds
  // nothing.
  const INLINE_SPELLINGS = [
    "[1] as const",
    "[1] as const satisfies readonly number[]",
    "<const>[1]",
    "[1] as unknown as number[]",
  ] as const;

  /** Lines that count `T`, one for each arm of the count regex. */
  const COUNTS = [
    "expect(T).toHaveLength(1);",
    "expect(Object.keys(T)).toHaveLength(1);",
  ] as const;

  /** Lines that do not count `T`, each a shape the count regex could take for one. */
  const NOT_A_COUNT = [
    "expect(T).toBeDefined();\nexpect(U).toHaveLength(1);",
    "expect(T_ROWS).toHaveLength(1);",
    "expect(Object.keys(T_ROWS)).toHaveLength(1);",
  ] as const;

  it("the synthetic tables are the size the cells below draw on", () => {
    expect(INLINE_SPELLINGS).toHaveLength(4);
    expect(COUNTS).toHaveLength(2);
    expect(NOT_A_COUNT).toHaveLength(3);
  });

  it.each(INLINE_SPELLINGS)(
    "an inline table spelled `%s` is reported",
    (spelling) => {
      expect(
        classify("x.test.ts", `it.each(${spelling})("cell", () => {});`).found,
      ).toStrictEqual(["x.test.ts · <inline>"]);
    },
  );

  it.each(COUNTS)("a name counted by %j is counted", (line) => {
    expect(
      classify(
        "x.test.ts",
        `const T = [1];\n${line}\nit.each(T)("cell", () => {});`,
      ),
    ).toStrictEqual({ found: [], counted: ["x.test.ts · T"] });
  });

  it("a derived argument is outside the walk", () => {
    expect(
      classify(
        "x.test.ts",
        'const T = [1];\nit.each(T.filter(Boolean))("cell", () => {});',
      ),
    ).toStrictEqual({ found: [], counted: [] });
  });

  it.each(NOT_A_COUNT)(
    "a name whose only nearby count line is %j is reported",
    (line) => {
      expect(
        classify(
          "x.test.ts",
          `const T = [1];\n${line}\nit.each(T)("cell", () => {});`,
        ),
      ).toStrictEqual({ found: ["x.test.ts · T"], counted: [] });
    },
  );
});
