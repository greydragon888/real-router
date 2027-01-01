import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";

import { createRouter, noMatch } from "@real-router/core";
import { getPluginApi } from "@real-router/core/api";

import { NUM_RUNS } from "./helpers";

import type { Route } from "@real-router/core";

/**
 * `throw noMatch()` against a table that has no such answer (#3017).
 *
 * ⚑ The reference is the matcher's own fallback, run without the codecs: a
 * route that must not take the URL is moved one segment deeper, past an `END` of
 * its own, which no URL here carries. Its nodes stay where they were, so the walk
 * takes the same branches and ends on no route there, as on a URL no route
 * matches.
 */
const END = "end";

interface Shape {
  /** The route's segments: `:p` and `*r` are the markers. */
  readonly segments: readonly string[];
  /** Whether the route's codec answers `noMatch()`. */
  readonly declines: boolean;
  /** The same of its index child (`path: "/"`), or `undefined` for no child. */
  readonly index: boolean | undefined;
}

const pathOf = (segments: readonly string[]): string =>
  `/${segments
    .map((segment, depth) =>
      segment === ":p" || segment === "*r" ? `${segment}${depth}` : segment,
    )
    .join("/")}`;

const isCatchAll = ({ segments }: Shape): boolean => segments.at(-1) === "*r";

const arbShape: fc.Arbitrary<Shape> = fc
  .record({
    head: fc.array(fc.constantFrom("a", "b", ":p"), { maxLength: 2 }),
    tail: fc.constantFrom<readonly string[]>(
      [],
      ["*r"],
      ["*r"],
      ["*r", "a"],
      ["*r", ":p"],
      ["*r", "a", "*r"],
    ),
    declines: fc.boolean(),
    index: fc.constantFrom(undefined, true, false),
  })
  .map(({ head, tail, declines, index }) => ({
    segments: [...head, ...tail],
    declines,
    // An index right under a splat is refused at registration.
    index: tail.at(-1) === "*r" ? undefined : index,
  }));

const REST: Shape = { segments: ["*r"], declines: false, index: undefined };

const arbTable = fc
  .record({
    shapes: fc.uniqueArray(arbShape, {
      minLength: 1,
      maxLength: 8,
      selector: ({ segments }) => segments.join("/"),
    }),
    // Half the tables end with a catch-all at the root: every URL but `/` is its.
    rest: fc.boolean(),
  })
  .map(({ shapes, rest }) =>
    rest
      ? [...shapes.filter(({ segments }) => segments.join("/") !== "*r"), REST]
      : shapes,
  );

/** Whether registration takes the table: two routes at one URL it refuses (#3381). */
function isTaken(routes: Route[]): boolean {
  try {
    createRouter(routes);

    return true;
  } catch (error) {
    if ((error as Error).message.startsWith("[router] Duplicate route path")) {
      return false;
    }

    throw error;
  }
}

/** Whether registration takes the table, and its reference too. */
const isUsable = (table: Table): boolean =>
  isTaken(routesOf(table)) && isTaken(fallbackRoutesOf(table));

const arbUrl = fc
  .array(fc.constantFrom("a", "b", "a", "b", "c"), { maxLength: 3 })
  .map((segments) => `/${segments.join("/")}`);

type Table = readonly Shape[];

/** The names of the routes whose codec answers `noMatch()`. */
const declinersOf = (table: Table): ReadonlySet<string> =>
  new Set(
    table.flatMap(({ declines, index }, position) => [
      ...(declines ? [`r${position}`] : []),
      ...(index ? [`r${position}.index`] : []),
    ]),
  );

const routesOf = (
  table: Table,
  codecOf: (name: string) => Partial<Route> = () => ({}),
): Route[] =>
  table.map(({ segments, index }, position) => ({
    name: `r${position}`,
    path: pathOf(segments),
    ...codecOf(`r${position}`),
    ...(index !== undefined && {
      children: [
        { name: "index", path: "/", ...codecOf(`r${position}.index`) },
      ],
    }),
  }));

type Answer = readonly [name: string, params: unknown] | undefined;

const answerOf = (routes: Route[], url: string): Answer => {
  const state = getPluginApi(createRouter(routes)).matchPath(url);

  return state === undefined ? undefined : [state.name, state.params];
};

/** The table with no route that takes a URL past the matcher's first answer. */
const fallbackRoutesOf = (table: Table): Route[] =>
  table.map((shape, position) => ({
    name: `r${position}`,
    path: pathOf(
      isCatchAll(shape) && !shape.declines
        ? shape.segments
        : [...shape.segments, `${END}${position}`],
    ),
  }));

/** What the matcher's own fallback answers once its first route declined. */
const fallbackOf = (table: Table, url: string): Answer =>
  answerOf(fallbackRoutesOf(table), url);

/** What must answer `url`, and which way it came to. */
const referenceOf = (
  table: Table,
  url: string,
): { answer: Answer; way: string } => {
  const first = answerOf(routesOf(table), url);

  if (first === undefined) {
    return { answer: first, way: "no route" };
  }

  if (!declinersOf(table).has(first[0])) {
    return { answer: first, way: "taken" };
  }

  const answer = fallbackOf(table, url);

  return { answer, way: answer === undefined ? "declined" : "a catch-all" };
};

describe("noMatch() — a declined URL goes to a catch-all or to no route (#3017)", () => {
  test.prop([arbTable, arbUrl], { numRuns: NUM_RUNS.thorough })(
    "a declined URL ends where the matcher's fallback takes it, and no codec is asked twice",
    (table, url) => {
      fc.pre(isUsable(table));

      const decliners = declinersOf(table);
      const asked: string[] = [];
      const routes = routesOf(table, (name) => ({
        decodeParams: (channels) => {
          asked.push(name);

          if (decliners.has(name)) {
            throw noMatch();
          }

          return channels;
        },
      }));

      expect(answerOf(routes, url)).toStrictEqual(
        referenceOf(table, url).answer,
      );
      expect(new Set(asked).size).toBe(asked.length);
    },
  );

  it("CONTROL — most tables are taken, and they come to an answer each way", async () => {
    const drawn = await fc.sample(fc.tuple(arbTable, arbUrl), {
      numRuns: NUM_RUNS.standard,
      seed: 3017,
    });
    const inputs = drawn.filter(([table]) => isUsable(table));
    const ways = inputs.map(([table, url]) => referenceOf(table, url).way);

    expect(inputs.length / drawn.length).toBeGreaterThan(0.75);
    expect(new Set(ways)).toStrictEqual(
      new Set(["no route", "taken", "declined", "a catch-all"]),
    );
  });
});
