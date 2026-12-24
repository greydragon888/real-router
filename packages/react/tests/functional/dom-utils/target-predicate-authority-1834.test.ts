import { globSync, readFileSync } from "node:fs";
import path from "node:path";

import * as ts from "typescript";
import { describe, expect, it } from "vitest";

/**
 * Which call site asks the target question in which form, derived rather than
 * written down (#1834).
 *
 * The two forms are not interchangeable: the VALUE form is for sites where the
 * element is guaranteed to be an anchor — the five `<Link>` components render
 * one, Angular's directive selects `a[realLink]` — and the ELEMENT form is for
 * the three that attach to whatever the consumer wrote. They ask it through
 * `isLinkActivation`, about each element that the event passes; Svelte's action
 * asks it of the link once more, after the handlers of the page. The element form
 * itself asks the value form, once it has narrowed the element to an `<a>`. A site
 * that swaps forms either asks about an element it cannot assume is an anchor, or
 * narrows one it already knows is.
 *
 * ⚠ The counts this replaces went stale inside a single branch: a round moved
 * the directives onto the element form and left three prose sentences naming
 * the old arrangement. Prose has no oracle; this does.
 */

const REPO_ROOT = path.resolve(__dirname, "../../../../..");

/** The code of a file, without the lines that are comments. */
const codeOf = (file: string): string =>
  readFileSync(path.join(REPO_ROOT, file), "utf8")
    .split("\n")
    .filter((line) => !/^\s*(?:\*|\/\/)/.test(line))
    .join("\n");

/**
 * Call sites, by form. `shared/` is globbed on its own: it reaches a package's
 * `src/` only through a symlink, which globSync does not follow.
 */
const callSites = (callee: string): string[] =>
  [
    ...globSync("packages/*/src/**/*.{ts,tsx,svelte}", { cwd: REPO_ROOT }),
    ...globSync("shared/*/**/*.ts", { cwd: REPO_ROOT }),
  ]
    .map((file) => file.split(path.sep).join("/"))
    .filter((file) =>
      codeOf(file)
        .split("\n")
        .some(
          (line) =>
            line.includes(`${callee}(`) && !line.includes("export function"),
        ),
    )
    .toSorted((left, right) => left.localeCompare(right));

describe("the target predicate's two forms have disjoint homes (#1834)", () => {
  const byValue = callSites("targetsAnotherContext");
  const byElement = callSites("isLinkActivation");
  const ofOneElement = callSites("anchorTargetsAnotherContext");

  it("the VALUE form is asked only where the element is guaranteed to be an anchor", () => {
    // `<Link>` renders the anchor; Angular's selector is `a[realLink]`; the
    // element form checks `tagName === "A"` before it asks.
    expect(byValue).toStrictEqual([
      "packages/angular/src/directives/RealLink.ts",
      "packages/preact/src/components/Link.tsx",
      "packages/react/src/components/Link.tsx",
      "packages/solid/src/components/Link.tsx",
      "packages/svelte/src/components/Link.svelte",
      "packages/vue/src/components/Link.ts",
      "shared/dom-utils/link-utils.ts",
    ]);
  });

  it("the ELEMENT form is asked only where the element is whatever the consumer wrote", () => {
    expect(byElement).toStrictEqual([
      "packages/solid/src/directives/link.tsx",
      "packages/svelte/src/actions/link.svelte.ts",
      "packages/vue/src/directives/vLink.ts",
    ]);
    expect(ofOneElement).toStrictEqual([
      "packages/svelte/src/actions/link.svelte.ts",
      "shared/dom-utils/link-utils.ts",
    ]);
  });

  it("CONTROL — the scan finds sites at all, and no file asks both ways", () => {
    // A scan that matched nothing would satisfy both cells above only if their
    // literals were emptied too, but it would satisfy a THRESHOLD silently —
    // which is why the cells are exact lists and this cell is here.
    expect(byValue.length).toBeGreaterThan(0);
    expect(byElement.length).toBeGreaterThan(0);
    expect(byValue.filter((file) => byElement.includes(file))).toStrictEqual(
      [],
    );
  });

  it("CONTROL — no element-form home narrows an anchor by instanceof, anywhere", () => {
    // `instanceof HTMLAnchorElement` resolves the constructor in the realm this
    // module loaded in, so a real anchor from an iframe `contentDocument` fails
    // it. The narrowing belongs to `anchorTargetsAnotherContext` and to
    // `applyLinkA11y`, both of which compare `tagName`.
    //
    // ⚠ The whole FILE, not the predicate's own line. A first pass scoped this
    // cell to sites re-adding an `instanceof` gate in front of the helper and
    // stayed green while solid's directive gated its `href` write on one
    // fifty lines above — a foreign-realm anchor rendered with no href at all.
    // ⚠ CODE lines only. A whole-file `includes` also matches the docblock that
    // states the rule, so the cell reds on the comment explaining why it exists
    // — a scan counting a MENTION is the vacuity mode this guard should avoid,
    // not demonstrate. Measured: it did, on the first pass.
    const offenders = byElement.filter((file) =>
      readFileSync(path.join(REPO_ROOT, file), "utf8")
        .split("\n")
        .some(
          (line) =>
            line.includes("instanceof HTMLAnchorElement") &&
            !line.trimStart().startsWith("*") &&
            !line.trimStart().startsWith("//"),
        ),
    );

    expect(offenders).toStrictEqual([]);
  });
});

describe("a link leaves alone an event that a handler called off (#3328)", () => {
  /** Every node under this one, but for those of the functions in it. */
  const within = (node: ts.Node): ts.Node[] => {
    const nodes: ts.Node[] = [];

    ts.forEachChild(node, (child) => {
      nodes.push(child);

      if (!ts.isFunctionLike(child)) {
        nodes.push(...within(child));
      }
    });

    return nodes;
  };

  /** `a`, `b && c` and `d` of the condition `a || (b && c) || d`. */
  const alternatives = (condition: ts.Expression): ts.Expression[] => {
    if (ts.isParenthesizedExpression(condition)) {
      return alternatives(condition.expression);
    }

    return ts.isBinaryExpression(condition) &&
      condition.operatorToken.kind === ts.SyntaxKind.BarBarToken
      ? [...alternatives(condition.left), ...alternatives(condition.right)]
      : [condition];
  };

  /** The statements of a function, without those that another statement holds. */
  const statementsOf = (node: ts.Node): readonly ts.Statement[] => {
    const { body } = node as ts.FunctionLikeDeclaration;

    return body && ts.isBlock(body) ? body.statements : [];
  };

  /**
   * For each function that calls `shouldNavigate`: does it ask that too, whatever
   * else holds? A `<Link>` that asks after an `onClick` of its own alone does not
   * hear of a handler inside it.
   */
  const answersIn = (code: string): boolean[] => {
    const answers: boolean[] = [];
    const visit = (node: ts.Node): void => {
      const nodes = ts.isFunctionLike(node) ? within(node) : [];

      if (
        nodes.some(
          (inner) =>
            ts.isCallExpression(inner) &&
            ts.isIdentifier(inner.expression) &&
            inner.expression.text === "shouldNavigate",
        )
      ) {
        answers.push(
          statementsOf(node).some(
            (statement) =>
              ts.isIfStatement(statement) &&
              alternatives(statement.expression).some(
                (alternative) =>
                  ts.isPropertyAccessExpression(alternative) &&
                  alternative.name.text === "defaultPrevented",
              ),
          ),
        );
      }

      ts.forEachChild(node, visit);
    };

    visit(ts.createSourceFile("link.tsx", code, ts.ScriptTarget.Latest));

    return answers;
  };

  /** The code of a file: of a Svelte component, its script. */
  const scriptOf = (file: string): string => {
    const text = readFileSync(path.join(REPO_ROOT, file), "utf8");

    return file.endsWith(".svelte")
      ? text.slice(text.indexOf(">") + 1, text.indexOf("</script>"))
      : text;
  };
  const answers = callSites("shouldNavigate").map((file) => ({
    file,
    asks: answersIn(scriptOf(file)),
  }));

  // Angular calls off an event itself: when a `(click)` in the template returns
  // `false`, as `(click)="open = false"` inside a link does, and when it replays a
  // click on a block that it has hydrated. Neither is a refusal.
  it("a link that asks whose click it is asks that too, but for Angular's", () => {
    expect(answers).toStrictEqual([
      { file: "packages/angular/src/directives/RealLink.ts", asks: [false] },
      { file: "packages/preact/src/components/Link.tsx", asks: [true] },
      { file: "packages/react/src/components/Link.tsx", asks: [true] },
      { file: "packages/solid/src/components/Link.tsx", asks: [true] },
      { file: "packages/svelte/src/components/Link.svelte", asks: [true] },
      { file: "packages/vue/src/components/Link.ts", asks: [true] },
      { file: "shared/dom-utils/link-utils.ts", asks: [true] },
    ]);
  });

  it.each([
    [
      "in its condition",
      "if (evt.defaultPrevented || !shouldNavigate(evt)) {}",
    ],
    [
      "in a group of it",
      "if ((evt.defaultPrevented || !shouldNavigate(evt)) || blank) {}",
    ],
    [
      "in a condition of its own",
      "if (evt.defaultPrevented) { return false; } return shouldNavigate(evt);",
    ],
  ])("CONTROL — a function that asks that %s does", (_where, body) => {
    expect(answersIn(`const click = (evt) => { ${body} };`)).toStrictEqual([
      true,
    ]);
  });

  it.each([
    ["another flag", "if (evt.metaKey || !shouldNavigate(evt)) {}"],
    [
      "one that a term ties",
      "if ((onClick && evt.defaultPrevented) || !shouldNavigate(evt)) {}",
    ],
    [
      "one that a condition around it ties",
      "if (onClick) { if (evt.defaultPrevented) { return; } } if (!shouldNavigate(evt)) {}",
    ],
    [
      "one that a comment names",
      "if (/* evt.defaultPrevented || */ !shouldNavigate(evt)) {}",
    ],
    [
      "one that another function reads",
      "if (items.some((item) => { if (item.defaultPrevented) {} }) || !shouldNavigate(evt)) {}",
    ],
  ])("CONTROL — %s is not it", (_what, body) => {
    expect(answersIn(`const click = (evt) => { ${body} };`)).toStrictEqual([
      false,
    ]);
  });
});
