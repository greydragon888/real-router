import { globSync, readFileSync } from "node:fs";
import path from "node:path";

import * as ts from "typescript";
import { describe, expect, it } from "vitest";

/**
 * Whether a route callback is async has one home (#2398): `isAsyncFunction` in
 * `engine/validation/route-batch.ts`. Core's `forwardTo` check calls it, and
 * `@real-router/validation-plugin` imports it from `@real-router/core/validation`.
 *
 * A copy of the predicate spells `AsyncFunction` or `__awaiter` in a literal,
 * so the census finds every string, template and regular-expression literal
 * that names either, in every `.ts` and `.tsx` file of every package's `src`
 * and of `shared/`. A comment is no literal in the syntax tree, so a comment
 * naming them does not count.
 *
 * ⚠ A copy that tells an async function by its prototype — compared with
 * `Object.getPrototypeOf(async () => {})` — names neither and is out of reach.
 */

const PACKAGES = path.resolve(__dirname, "../../..");
const REPO = path.resolve(PACKAGES, "..");
const SHARED = path.resolve(REPO, "shared");

const OWNER = "packages/core/src/engine/validation/route-batch.ts";
const TOKENS = ["AsyncFunction", "__awaiter"] as const;

interface Site {
  readonly file: string;
  readonly holder: string;
  readonly token: string;
}

/** The declaration a literal sits in, by name; `<module>` at the top level. */
function holderOf(node: ts.Node): string {
  for (
    let current = node.parent as ts.Node | undefined;
    current !== undefined;
    current = current.parent
  ) {
    if (
      (ts.isFunctionDeclaration(current) ||
        ts.isMethodDeclaration(current) ||
        ts.isVariableDeclaration(current)) &&
      current.name !== undefined
    ) {
      return current.name.getText();
    }
  }

  return "<module>";
}

function literalSites(file: string, text: string): Site[] {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.ESNext, true);
  const sites: Site[] = [];

  const visit = (node: ts.Node): void => {
    if (
      ts.isStringLiteralLike(node) ||
      ts.isTemplateLiteralToken(node) ||
      ts.isRegularExpressionLiteral(node)
    ) {
      for (const token of TOKENS) {
        if (node.text.includes(token)) {
          sites.push({ file, holder: holderOf(node), token });
        }
      }
    }

    ts.forEachChild(node, visit);
  };

  visit(source);

  return sites;
}

describe("the async-callback predicate has one home (#2398)", () => {
  // A shared dir reaches a package's `src` only through a symlink, which
  // `globSync` does not follow.
  const files = [
    ...globSync(`${PACKAGES}/*/src/**/*.{ts,tsx}`),
    ...globSync(`${SHARED}/**/*.{ts,tsx}`),
  ]
    .map((file) => path.relative(REPO, file))
    .toSorted((a, b) => a.localeCompare(b));

  const sites = files.flatMap((file) =>
    literalSites(file, readFileSync(path.join(REPO, file), "utf8")),
  );

  it("reads every package's src and shared/", () => {
    // CONTROL: an empty or narrowed walk finds no copy for the same reason a
    // clean tree does.
    expect(files).toContain(OWNER);
    expect(
      files.some((file) => file.startsWith("packages/validation-plugin/src/")),
    ).toBe(true);
    expect(files.some((file) => file.startsWith("shared/"))).toBe(true);
    expect(files.some((file) => file.endsWith(".tsx"))).toBe(true);
  });

  it("finds a token in each literal form, and none in a comment", () => {
    const control = [
      'const named = "[object AsyncFunction]";',
      "const templated = `x${named}__awaiter`;",
      "const pattern = /__awaiter/u;",
      "// AsyncFunction __awaiter",
      "/** AsyncFunction */",
    ].join("\n");

    expect(literalSites("control.ts", control)).toStrictEqual([
      { file: "control.ts", holder: "named", token: "AsyncFunction" },
      { file: "control.ts", holder: "templated", token: "__awaiter" },
      { file: "control.ts", holder: "pattern", token: "__awaiter" },
    ]);
  });

  it("spells each token once, in isAsyncFunction", () => {
    expect(sites).toStrictEqual([
      { file: OWNER, holder: "isAsyncFunction", token: "AsyncFunction" },
      { file: OWNER, holder: "isAsyncFunction", token: "__awaiter" },
    ]);
  });
});
