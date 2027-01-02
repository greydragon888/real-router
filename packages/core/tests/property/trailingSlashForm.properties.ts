import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";

import { createRouter, noMatch } from "@real-router/core";
import { getPluginApi } from "@real-router/core/api";

import { NUM_RUNS } from "./helpers";

import type { Options, Route } from "@real-router/core";

/**
 * `trailingSlash: "strict"` against a router to which the two forms of a path
 * are one URL (#3520).
 *
 * ⚑ The reference is that router over the same table, where a route that must
 * not take the URL is moved one segment deeper, past an `END` of its own, which
 * no URL here carries. Its nodes stay where they were, so the walk takes the same
 * branches and ends on no route there. A route must not take a URL of the other
 * form, and once a codec declined the URL, only a catch-all may take it.
 */
const END = "end";

type Form = "bare" | "slashed";

interface Shape {
  /** The segments of the page: `:p` and `*r` are the markers. */
  readonly segments: readonly string[];
  readonly form: Form;
  /** The paths of its index children, each under the one before. */
  readonly indexes: readonly ("" | "/")[];
  /** Whether the codecs of the page and of each index child answer `noMatch()`. */
  readonly declines: readonly boolean[];
}

type Table = readonly Shape[];

/** A route of the table, at whatever depth, and the URL it stands at. */
interface Place {
  readonly name: string;
  readonly segments: readonly string[];
  readonly form: Form;
  readonly declines: boolean;
  /** Whether its index child stands at the same URL, and takes it. */
  readonly yields: boolean;
}

const pathOf = (segments: readonly string[], form: Form = "bare"): string =>
  `/${segments
    .map((segment, depth) =>
      segment === ":p" || segment === "*r" ? `${segment}${depth}` : segment,
    )
    .join("/")}${form === "slashed" ? "/" : ""}`;

const isCatchAll = ({ segments }: Place): boolean => segments.at(-1) === "*r";

const arbForm = fc.constantFrom<Form>("bare", "slashed");

const arbShape: fc.Arbitrary<Shape> = fc
  .record({
    head: fc.array(fc.constantFrom("a", "b", ":p"), {
      minLength: 1,
      maxLength: 2,
    }),
    tail: fc.constantFrom<readonly string[]>([], [], ["*r"], ["*r", "a"]),
    form: arbForm,
    indexes: fc.array(fc.constantFrom("" as const, "/" as const), {
      maxLength: 3,
    }),
    declines: fc.tuple(fc.boolean(), fc.boolean(), fc.boolean(), fc.boolean()),
  })
  .map(({ head, tail, indexes, ...shape }) => ({
    ...shape,
    segments: [...head, ...tail],
    // An index right under a splat is refused at registration.
    indexes: tail.at(-1) === "*r" ? [] : indexes,
  }));

/** Up to four pages, and a catch-all at the root, in either form, or none. */
const arbTable: fc.Arbitrary<Table> = fc
  .tuple(
    fc.uniqueArray(arbShape, {
      minLength: 1,
      maxLength: 4,
      selector: ({ segments }) => segments.join("/"),
    }),
    fc.option(arbForm),
  )
  .map(([shapes, rest]) =>
    rest === null
      ? shapes
      : [
          ...shapes,
          { segments: ["*r"], form: rest, indexes: [], declines: [false] },
        ],
  );

const arbValue = fc.constantFrom("a", "b", "c");

interface Input {
  readonly table: Table;
  readonly form: Form;
  readonly url: string;
}

/** A table and the URL of one of its pages, in either form. */
const arbInput: fc.Arbitrary<Input> = fc
  .record({
    table: arbTable,
    form: arbForm,
    target: fc.nat(),
    values: fc.tuple(arbValue, arbValue, arbValue),
    rest: fc.array(arbValue, { minLength: 1, maxLength: 2 }),
  })
  .map(({ table, form, target, values, rest }) => {
    const { segments } = table[target % table.length];
    // A splat is a part of the URL as its last segment alone.
    const spelled = segments.flatMap((segment, depth) => {
      if (segment === "*r") {
        return depth === segments.length - 1 ? rest : [];
      }

      return segment === ":p" ? [values[depth]] : [segment];
    });

    return { table, form, url: pathOf(spelled, form) };
  });

/** The name of a page (`depth` 0) or of its index child at `depth`. */
const nameOf = (position: number, depth: number): string =>
  `r${position}_${depth}`;

const placesOf = (table: Table): Place[] =>
  table.flatMap(({ segments, form, indexes, declines }, position) => {
    const forms = [form];

    for (const path of indexes) {
      forms.push(path === "/" ? "slashed" : forms[forms.length - 1]);
    }

    return forms.map((own, depth) => ({
      name: nameOf(position, depth),
      segments,
      form: own,
      declines: declines[depth],
      yields: forms[depth + 1] === own,
    }));
  });

type CodecOf = (declines: boolean) => Partial<Route>;

const codecOf: CodecOf = (declines) =>
  declines
    ? {
        decodeParams: () => {
          throw noMatch();
        },
      }
    : {};

/** The page that another one stands under: the longest path that its path goes on. */
const parentOf = (table: Table, { segments }: Shape): Shape | undefined =>
  table
    .filter(
      (other) =>
        other.segments.length < segments.length &&
        other.segments.every((segment, depth) => segment === segments[depth]),
    )
    .toSorted((one, other) => other.segments.length - one.segments.length)
    .at(0);

/** The table itself, its pages nested: those under `parent`, with all below them. */
const routesOf = (
  table: Table,
  codec: CodecOf = () => ({}),
  parent?: Shape,
): Route[] =>
  table.flatMap((shape, position) => {
    if (parentOf(table, shape) !== parent) {
      return [];
    }

    const { segments, form, indexes, declines } = shape;
    const above = parent === undefined ? "" : pathOf(parent.segments);

    const routeAt = (path: string, depth: number): Route => ({
      name: nameOf(position, depth),
      path,
      ...codec(declines[depth]),
      children: [
        ...indexes
          .slice(depth, depth + 1)
          .map((index) => routeAt(index, depth + 1)),
        ...(depth === 0 ? routesOf(table, codec, shape) : []),
      ],
    });

    return [routeAt(pathOf(segments, form).slice(above.length), 0)];
  });

/** The same routes in a flat table: each that must not take the URL is deeper. */
const referenceRoutesOf = (
  places: readonly Place[],
  takes: (place: Place) => boolean,
): Route[] =>
  places.map((place, position) => ({
    name: place.name,
    path: pathOf(
      takes(place) ? place.segments : [...place.segments, `${END}${position}`],
    ),
  }));

type Answer = readonly [name: string, params: unknown] | undefined;

const answerOf = (
  routes: Route[],
  url: string,
  trailingSlash: Options["trailingSlash"] = "preserve",
): Answer => {
  const state = getPluginApi(createRouter(routes, { trailingSlash })).matchPath(
    url,
  );

  return state && [state.name.split(".").at(-1) ?? "", state.params];
};

/** The reference tables: for the URL, and for the URL a codec declined. */
const referencesOf = ({
  table,
  form,
}: Input): readonly [asked: Route[], declined: Route[]] => {
  const places = placesOf(table);

  return [
    referenceRoutesOf(places, (place) => place.form === form && !place.yields),
    referenceRoutesOf(
      places,
      (place) => place.form === form && isCatchAll(place) && !place.declines,
    ),
  ];
};

/** What must answer the URL, and which way it came to. */
const referenceOf = (
  input: Input,
): { readonly answer: Answer; readonly way: string } => {
  const [asked, declined] = referencesOf(input);
  const answer = answerOf(asked, input.url);
  const taker = placesOf(input.table).find(({ name }) => name === answer?.[0]);

  if (taker === undefined) {
    return { answer, way: "no route of the form" };
  }

  if (taker.declines) {
    const fallback = answerOf(declined, input.url);

    return {
      answer: fallback,
      way: fallback ? "declined, then a catch-all" : "declined",
    };
  }

  // The route that takes the path where the two forms are one URL.
  if (answerOf(routesOf(input.table), input.url)?.[0] === taker.name) {
    return { answer, way: "the first route" };
  }

  return { answer, way: isCatchAll(taker) ? "a catch-all" : "a page" };
};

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

/** Whether registration takes the table, and its references too. */
const isUsable = (input: Input): boolean =>
  [routesOf(input.table), ...referencesOf(input)].every((routes) =>
    isTaken(routes),
  );

describe('trailingSlash "strict": a URL goes past the routes of the other form (#3520)', () => {
  test.prop([arbInput], { numRuns: NUM_RUNS.thorough })(
    "a URL opens what it opens in a table without the routes of the other form",
    (input) => {
      fc.pre(isUsable(input));

      expect(
        answerOf(routesOf(input.table, codecOf), input.url, "strict"),
      ).toStrictEqual(referenceOf(input).answer);
    },
  );

  it("CONTROL — most tables are taken, and a URL comes to its answer each way", async () => {
    const drawn = await fc.sample(arbInput, {
      numRuns: NUM_RUNS.standard,
      seed: 3520,
    });
    const inputs = drawn.filter((input) => isUsable(input));
    const ways = new Set(inputs.map((input) => referenceOf(input).way));

    expect(inputs.length / drawn.length).toBeGreaterThan(0.85);
    expect(ways).toStrictEqual(
      new Set([
        "no route of the form",
        "the first route",
        "a page",
        "a catch-all",
        "declined",
        "declined, then a catch-all",
      ]),
    );
  });
});
