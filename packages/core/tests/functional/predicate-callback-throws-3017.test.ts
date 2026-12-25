// packages/core/tests/functional/predicate-callback-throws-3017.test.ts

import { beforeEach, describe, expect, it } from "vitest";

import { createRouter } from "@real-router/core";
import { getPluginApi } from "@real-router/core/api";

import type {
  Params,
  ParamsSearch,
  Route,
  Router,
  SearchParams,
} from "@real-router/core/types";

/**
 * A predicate answers for a route whose callback throws: `false`, and one line
 * that carries the very value thrown (#3017). A refusal of core's own — the
 * route cannot be printed with this input — is an answer, and says nothing
 * (#725).
 */

type Line = readonly [level: string, context: string, thrown: unknown];

/** What each callback below throws; `throwing` sets it per cell. */
let thrown: unknown;
let lines: Line[];
let router: Router;

const boom = (): never => {
  throw thrown;
};

const isoDay = ({ params, search }: ParamsSearch): ParamsSearch => ({
  params: { day: (params.day as unknown as Date).toISOString() },
  search,
});

const ROUTES: Route[] = [
  { name: "home", path: "/" },
  { name: "item", path: "/item/:id" },
  { name: "list", path: "/list?ids&tab" },
  { name: "open", path: "/open" },
  { name: "forward", path: "/forward", forwardTo: boom },
  { name: "encoder", path: "/encoder/:id", encodeParams: boom },
  { name: "guarded", path: "/guarded", canActivate: () => boom },
  { name: "day", path: "/day/:day", encodeParams: isoDay },
  { name: "toDay", path: "/to-day/:day", forwardTo: "day" },
  {
    name: "contract",
    path: "/contract/:day",
    encodeParams: ({ search }) => ({ params: {}, search }),
  },
  {
    name: "nested",
    path: "/nested/:id",
    encodeParams: ({ search }) => ({
      params: { id: router.buildPath("item", {}) },
      search,
    }),
  },
];

async function start(): Promise<void> {
  thrown = new Error("a callback's own");
  lines = [];
  router = createRouter(ROUTES, {
    logger: {
      level: "none",
      callbackIgnoresLevel: true,
      callback: (level, context, _message, ...args) => {
        lines.push([level, context, args[0]]);
      },
    },
  });
  getPluginApi(router).addInterceptor(
    "forwardState",
    (next, name, params, search) => {
      if (name === "open" && params.via === "throws") {
        return boom();
      }

      return name === "list" && params.via === "answers"
        ? { name, params: { tab: "a" }, search: {} }
        : next(name, params, search);
    },
  );
  await router.start("/");
}

const WARNS = (door: string): Line[] => [["warn", `router.${door}`, thrown]];

/** Every callback of a route a predicate can meet, and how to meet it. */
const CALLBACKS: readonly (readonly [
  callback: string,
  route: string,
  params: Params,
])[] = [
  ["a dynamic forwardTo", "forward", {}],
  ["a forwardState interceptor", "open", { via: "throws" }],
  ["encodeParams", "encoder", { id: "1" }],
  ["a guard", "guarded", {}],
];

/** An input core refuses to print, and says nothing about. */
const REFUSALS: readonly (readonly [
  refusal: string,
  route: string,
  params: Params,
  search: SearchParams,
])[] = [
  ["a path param nobody gave", "item", {}, {}],
  ["a path param given empty", "item", { id: "" }, {}],
  ["a path param the encoder left out", "contract", { day: "x" }, {}],
  ["a query value no URL holds", "list", {}, { ids: [{ a: 1 }] }],
];

describe("canNavigateTo() over a callback that throws (#3017)", () => {
  beforeEach(start);

  it("CONTROL — the tables have not shrunk", () => {
    expect(CALLBACKS).toHaveLength(4);
    expect(REFUSALS).toHaveLength(4);
  });

  it.each(CALLBACKS)(
    "%s: false, and one line with what it threw",
    (_callback, route, params) => {
      expect(router.canNavigateTo(route, params)).toBe(false);
      expect(lines).toStrictEqual(WARNS("canNavigateTo"));
      expect(lines[0][2]).toBe(thrown);
    },
  );

  it("encodeParams that throws a primitive: false, and one line with it", () => {
    thrown = "not an error";

    expect(router.canNavigateTo("encoder", { id: "1" })).toBe(false);
    expect(lines).toStrictEqual(WARNS("canNavigateTo"));
  });

  // The error of a callback that prints another route is core's own, and the
  // throw is the callback's.
  it("encodeParams that throws a refusal of core's: false, and one line", () => {
    expect(router.canNavigateTo("nested", { id: "1" })).toBe(false);
    expect(lines).toStrictEqual([
      [
        "warn",
        "router.canNavigateTo",
        new Error("[router.buildPath] Missing required param 'id'"),
      ],
    ]);
  });

  it("the encoder of an alias's target: false, and one line", () => {
    const day = new Date(Number.NaN) as unknown as string;

    expect(router.canNavigateTo("toDay", { day })).toBe(false);
    expect(lines).toStrictEqual([
      ["warn", "router.canNavigateTo", new RangeError("Invalid time value")],
    ]);
  });

  // The guard of the channels is core's, and the bag it refuses here is an
  // interceptor's answer.
  it("an interceptor that answers a query key in the path bag: false, and one line", () => {
    expect(router.canNavigateTo("list", { via: "answers" })).toBe(false);
    expect(lines).toStrictEqual([
      ["warn", "router.canNavigateTo", expect.any(TypeError)],
    ]);
    expect(String(lines[0][2])).toContain("[router.forwardState]");
  });

  it.each(REFUSALS)(
    "%s: false, and no line (#725)",
    (_refusal, route, params, search) => {
      expect(router.canNavigateTo(route, params, search)).toBe(false);
      expect(lines).toStrictEqual([]);
    },
  );

  it("CONTROL — a route whose encoder prints is reachable", () => {
    const day = new Date(0) as unknown as string;

    expect(router.canNavigateTo("day", { day })).toBe(true);
    expect(lines).toStrictEqual([]);
  });
});

describe("isActiveRoute() over a callback that throws (#3017)", () => {
  beforeEach(start);

  // It asks a dynamic `forwardTo` and none of the other three.
  it.each(CALLBACKS)("%s: false", (callback, route, params) => {
    expect(router.isActiveRoute(route, params)).toBe(false);
    expect(lines).toStrictEqual(
      callback === "a dynamic forwardTo" ? WARNS("isActiveRoute") : [],
    );
  });
});
