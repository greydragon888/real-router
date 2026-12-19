import { createRouter } from "@real-router/core";
import { getRoutesApi } from "@real-router/core/api";
import * as fc from "fast-check";
import { describe, expect, it, vi } from "vitest";

import { searchSchemaPlugin } from "../../src/index";

import type { StandardSchemaV1 } from "../../src/types";
import type { LogCallback, Route, Router } from "@real-router/core";
import type { Mock } from "vitest";

// =============================================================================
// Tables
// =============================================================================

/** The names of a level: few, so that two tables share most of them. */
const NAMES = ["a", "b", "c"] as const;

/** A route of a generated table, and what the check makes of its default. */
interface Shape {
  readonly name: string;
  /**
   * `"unchecked"`: the route declares no `defaultSearch`; `"unschemed"`: it
   * declares one and no `searchSchema` — either way there is nothing to judge.
   */
  readonly verdict: "accepted" | "rejected" | "unchecked" | "unschemed";
  readonly children: readonly Shape[];
}

/** A table of up to `depth` levels. */
function arbTable(depth: number): fc.Arbitrary<readonly Shape[]> {
  return fc.uniqueArray(
    fc.record({
      name: fc.constantFrom(...NAMES),
      verdict: fc.constantFrom(
        "accepted" as const,
        "rejected" as const,
        "unchecked" as const,
        "unschemed" as const,
      ),
      children: depth > 1 ? arbTable(depth - 1) : fc.constant([]),
    }),
    { selector: ({ name }) => name, maxLength: NAMES.length },
  );
}

/** Accepts `sort` only when it is `"ok"`. */
const SCHEMA: StandardSchemaV1 = {
  "~standard": {
    version: 1,
    vendor: "test",
    validate: (value) =>
      (value as { sort?: unknown }).sort === "ok"
        ? { value }
        : { issues: [{ message: "sort is not ok", path: ["sort"] }] },
  },
};

/** The route definitions of `table`, fresh objects on every call. */
function toRoutes(table: readonly Shape[]): Route[] {
  return table.map(({ name, verdict, children }) => ({
    name,
    path: `/${name}?sort`,
    ...(verdict === "unschemed" ? {} : { searchSchema: SCHEMA }),
    ...(verdict === "unchecked"
      ? {}
      : { defaultSearch: { sort: verdict === "accepted" ? "ok" : "bad" } }),
    children: toRoutes(children),
  }));
}

/** The full names of the routes of `table` that `keep` selects, parent before child. */
function fullNames(
  table: readonly Shape[],
  keep: (shape: Shape) => boolean,
  prefix = "",
): string[] {
  return table.flatMap((shape) => {
    const name = `${prefix}${shape.name}`;

    return [
      ...(keep(shape) ? [name] : []),
      ...fullNames(shape.children, keep, `${name}.`),
    ];
  });
}

// =============================================================================
// The router's logger
// =============================================================================

const CONTEXT = "search-schema-plugin";

/** The head of the check's warning; its group is the route's name. */
const WARNING = /^Route "([^"]+)": defaultSearch does not pass searchSchema /;

/** A router on `routes`, its messages recorded, with the plugin in mode "development" — the default. */
function registered(routes: Route[]): {
  router: Router;
  callback: Mock<LogCallback>;
} {
  const callback = vi.fn<LogCallback>();
  const router = createRouter(routes, {
    logger: { level: "none", callbackIgnoresLevel: true, callback },
  });

  router.usePlugin(searchSchemaPlugin());

  return { router, callback };
}

/**
 * Every message the router logged: the route a warning of the check names, or
 * the message itself — so a listener error core logs fails the comparison too.
 */
function reported(callback: Mock<LogCallback>): string[] {
  return callback.mock.calls.map(([level, context, message]) => {
    const match = WARNING.exec(message);

    return level === "warn" && context === CONTEXT && match
      ? match[1]
      : `${level} [${context}] ${message}`;
  });
}

// =============================================================================
// Dev-time defaultSearch check
// =============================================================================

describe("Dev-time defaultSearch check", () => {
  it("replace() warns as usePlugin() does on the new table (#3126)", async () => {
    // Routes of the new table the old one had by name, their default rejected —
    // the routes a check of `added` alone never reaches — at the top level and
    // below it.
    const reached = { top: 0, nested: 0 };

    await fc.assert(
      fc.property(arbTable(3), arbTable(3), (before, after) => {
        const replaced = registered(toRoutes(before));

        replaced.callback.mockClear();
        getRoutesApi(replaced.router).replace(toRoutes(after));

        const fresh = registered(toRoutes(after));
        const rejected = fullNames(
          after,
          ({ verdict }) => verdict === "rejected",
        );

        try {
          expect(reported(replaced.callback)).toStrictEqual(
            reported(fresh.callback),
          );
          // The control arm: from scratch, the check warns about each rejected
          // default of the new table, parent before child in definition order,
          // and about nothing else.
          expect(reported(fresh.callback)).toStrictEqual(rejected);
        } finally {
          replaced.router.dispose();
          fresh.router.dispose();
        }

        const old = new Set(fullNames(before, () => true));

        for (const name of rejected.filter((each) => old.has(each))) {
          if (name.includes(".")) {
            reached.nested++;
          } else {
            reached.top++;
          }
        }
      }),
      { numRuns: 200 },
    );

    // Neither count was 0 on any of 30 000 random seeds of 200 runs; the
    // floors ask only that each plane is reached.
    expect(reached.top).toBeGreaterThan(0);
    expect(reached.nested).toBeGreaterThan(0);
  });
});
