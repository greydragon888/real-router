// An entry for a narrower platform offers what its full entry offers, except what
// that platform cannot run (#3101). `omits` is the whole exception: a name the full
// entry gains goes into the narrower one, or into its row here. Types count as well
// as values — a hook whose option types stay behind is half of a hook.

import { readFileSync } from "node:fs";
import path from "node:path";

import * as ts from "typescript";
import { describe, expect, it } from "vitest";

const SRC_DIR = path.resolve(__dirname, "../../src");

interface EntryNames {
  values: string[];
  types: string[];
}

/** The names an entry exports. It holds named re-exports alone, and any other form throws. */
function readEntry(file: string): EntryNames {
  const { statements } = ts.createSourceFile(
    file,
    readFileSync(path.join(SRC_DIR, file), "utf8"),
    ts.ScriptTarget.Latest,
  );
  const names: EntryNames = { values: [], types: [] };

  for (const statement of statements) {
    if (
      !ts.isExportDeclaration(statement) ||
      !statement.exportClause ||
      !ts.isNamedExports(statement.exportClause)
    ) {
      throw new Error(`${file}: an entry holds named re-exports alone`);
    }

    for (const element of statement.exportClause.elements) {
      const kind =
        statement.isTypeOnly || element.isTypeOnly ? "types" : "values";

      names[kind].push(element.name.text);
    }
  }

  return names;
}

const main = readEntry("index.ts");
const ssr = readEntry("ssr.ts");

const PAIRS = [
  {
    narrow: "/ink",
    full: main,
    subset: readEntry("ink.ts"),
    lacks: "the DOM",
    omits: [
      "DirectionTracker",
      "Link",
      "LinkProps",
      "RouterProvider",
      "createDirectionTracker",
    ],
  },
  {
    narrow: "/legacy",
    full: main,
    subset: readEntry("legacy.ts"),
    lacks: "<Activity>, React 19.2",
    omits: [
      "RouteView",
      "RouteViewMatchProps",
      "RouteViewNotFoundProps",
      "RouteViewProps",
      "RouteViewSelfProps",
    ],
  },
  {
    narrow: "/legacy/ssr",
    full: ssr,
    subset: readEntry("legacy.ssr.ts"),
    lacks: "use(), React 19",
    omits: ["Await", "AwaitProps"],
  },
  {
    narrow: "the main entry under react-server",
    full: main,
    subset: readEntry("index.react-server.ts"),
    lacks: "a client runtime",
    omits: main.values,
  },
  {
    narrow: "/ssr under react-server",
    full: ssr,
    subset: readEntry("ssr.react-server.ts"),
    lacks: "a client runtime",
    omits: ssr.values,
  },
];

describe("entry parity (#3101)", () => {
  it.each(PAIRS)(
    "$narrow omits only what needs $lacks",
    ({ full, subset, omits }) => {
      const missing = [
        ...full.values.filter((name) => !subset.values.includes(name)),
        ...full.types.filter((name) => !subset.types.includes(name)),
      ];

      expect(new Set(missing)).toStrictEqual(new Set(omits));
    },
  );
});
