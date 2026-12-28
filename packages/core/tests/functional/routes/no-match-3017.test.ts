import { afterEach, describe, expect, it, vi } from "vitest";

import {
  createRouter,
  errorCodes,
  noMatch,
  RouterError,
} from "@real-router/core";
import { getPluginApi, getRoutesApi } from "@real-router/core/api";

import type { Options, Route, Router } from "@real-router/core";
import type { ParamsSearch, UrlChannels } from "@real-router/core/types";

/**
 * `throw noMatch()` from a route's `decodeParams` says that the URL is not the
 * route's (#3017): a catch-all the matcher falls back to takes it, or no route
 * does. Any other throw of the decoder refuses the URL.
 */

type Decoder = NonNullable<Route["decodeParams"]>;

/** The routes whose codec was asked, in order. */
const asked: string[] = [];

/** A route whose codec answers that no URL is its own. */
const declining = (name: string, path: string, children?: Route[]): Route => ({
  name,
  path,
  ...(children && { children }),
  decodeParams: () => {
    asked.push(name);

    throw noMatch();
  },
});

/** A route whose codec takes every URL. */
const taking = (name: string, path: string, children?: Route[]): Route => ({
  name,
  path,
  ...(children && { children }),
  decodeParams: (channels) => {
    asked.push(name);

    return channels;
  },
});

const REST = taking("notFound", "/*rest");

interface Row {
  readonly label: string;
  readonly routes: Route[];
  readonly options?: Partial<Options>;
  readonly url: string;
  /** The route that takes the URL and its params, or `undefined` for none. */
  readonly answer: readonly [string, Record<string, string>] | undefined;
  readonly asked: readonly string[];
}

const ROWS: readonly Row[] = [
  {
    label: "a catch-all beside the route takes the URL",
    routes: [declining("day", "/day/:day"), REST],
    url: "/day/2026-13-45",
    answer: ["notFound", { rest: "day/2026-13-45" }],
    asked: ["day", "notFound"],
  },
  {
    label: "without a catch-all no route does",
    routes: [declining("day", "/day/:day"), taking("home", "/")],
    url: "/day/2026-13-45",
    answer: undefined,
    asked: ["day"],
  },
  {
    label: "a static route, which the matcher answers from its cache",
    routes: [declining("about", "/about"), REST],
    url: "/about",
    answer: ["notFound", { rest: "about" }],
    asked: ["about", "notFound"],
  },
  {
    label: "the query is the codec's to decline too",
    routes: [declining("list", "/list?page"), REST],
    url: "/list?page=abc",
    answer: ["notFound", { rest: "list" }],
    asked: ["list", "notFound"],
  },
  {
    label: "an index child leaves its parent out",
    routes: [taking("users", "/users", [declining("index", "/")]), REST],
    url: "/users",
    answer: ["notFound", { rest: "users" }],
    asked: ["index", "notFound"],
  },
  {
    label: "an index child leaves its parent out, without a catch-all",
    routes: [taking("users", "/users", [declining("index", "/")])],
    url: "/users/",
    answer: undefined,
    asked: ["index"],
  },
  {
    label: "the index of the page at `/`, which no catch-all reaches",
    routes: [taking("app", "/", [declining("index", "/")]), REST],
    url: "/",
    answer: undefined,
    asked: ["index"],
  },
  {
    label: "a page at `/` beside a pathless group",
    routes: [taking("group", "", [taking("x", "/x")]), declining("home", "/")],
    url: "/",
    answer: undefined,
    asked: ["home"],
  },
  {
    label: "the nearest catch-all first",
    routes: [
      declining("file", "/files/:name"),
      taking("files", "/files/*path"),
      REST,
    ],
    url: "/files/x",
    answer: ["files", { path: "x" }],
    asked: ["file", "files"],
  },
  {
    label: "a catch-all that answers so leaves the URL to an outer one",
    routes: [
      declining("file", "/files/:name"),
      declining("files", "/files/*path"),
      REST,
    ],
    url: "/files/x",
    answer: ["notFound", { rest: "files/x" }],
    asked: ["file", "files", "notFound"],
  },
  {
    label: "every catch-all may answer so",
    routes: [
      declining("file", "/files/:name"),
      declining("files", "/files/*path"),
      declining("notFound", "/*rest"),
    ],
    url: "/files/x",
    answer: undefined,
    asked: ["file", "files", "notFound"],
  },
  {
    label: "a route under a catch-all leaves the URL to it",
    routes: [taking("n", "/n/*rest", [declining("edit", "/edit")])],
    url: "/n/edit",
    answer: ["n", { rest: "edit" }],
    asked: ["edit", "n"],
  },
  {
    label: "a catch-all with a child route may answer so too",
    routes: [declining("n", "/n/*rest", [taking("edit", "/edit")]), REST],
    url: "/n/x",
    answer: ["notFound", { rest: "n/x" }],
    asked: ["n", "notFound"],
  },
  {
    label: "a route under a catch-all leaves the URL to a catch-all there",
    routes: [
      taking("docs", "/docs/*page", [
        declining("rev", "/raw/:rev"),
        taking("raw", "/raw/*file"),
      ]),
      REST,
    ],
    url: "/docs/raw/x",
    answer: ["docs.raw", { file: "x" }],
    asked: ["rev", "raw"],
  },
  {
    label: "a static route and the catch-all beside it",
    routes: [
      declining("page", "/files/x"),
      declining("files", "/files/*path"),
      REST,
    ],
    url: "/files/x",
    answer: ["notFound", { rest: "files/x" }],
    asked: ["page", "files", "notFound"],
  },
  {
    label: "a catch-all under a param keeps the param",
    routes: [
      taking("user", "/users/:id", [
        declining("day", "/day/:day"),
        taking("other", "/*rest"),
      ]),
      REST,
    ],
    url: "/users/7/day/x",
    answer: ["user.other", { id: "7", rest: "day/x" }],
    asked: ["day", "other"],
  },
  {
    label: "a forwarding route answers before it forwards",
    routes: [
      { ...declining("old", "/old/:id"), forwardTo: "home" },
      taking("home", "/"),
      REST,
    ],
    url: "/old/7",
    answer: ["notFound", { rest: "old/7" }],
    asked: ["old", "notFound"],
  },
  {
    label: "a catch-all the URL's trailing slash does not fit",
    routes: [declining("day", "/day/:day/"), REST],
    options: { trailingSlash: "strict" },
    url: "/day/x/",
    answer: undefined,
    asked: ["day"],
  },
  {
    label: "a catch-all that does not declare the URL's query",
    routes: [declining("day", "/day/:day?q"), REST],
    options: { queryParamsMode: "strict" },
    url: "/day/x?q=1",
    answer: undefined,
    asked: ["day"],
  },
];

const EITHER = [true, false] as const;

/** The table's rest beside the route that declines. */
const FALLBACKS: readonly (readonly [string, Route[]])[] = [
  ["with a catch-all", [REST]],
  ["without one", []],
];

/** What a decoder throws that is not the answer. */
const REFUSALS: readonly (readonly [string, () => unknown])[] = [
  ["an Error", () => new TypeError("decoder boom")],
  [
    "a ROUTE_NOT_FOUND of the codec's own",
    () => new RouterError(errorCodes.ROUTE_NOT_FOUND),
  ],
  ["a string", () => "not a date"],
  ["undefined", () => undefined],
];

const declineHere = (): never => {
  throw noMatch();
};

/** The callbacks of a route that may not give the answer. */
const MISPLACED: readonly (readonly [string, Partial<Route>])[] = [
  ["encodeParams", { encodeParams: declineHere }],
  ["forwardTo", { forwardTo: declineHere }],
];

/** The `[name, params]` `matchPath` answers. */
function answerOf(router: Router, url: string): unknown {
  const state = getPluginApi(router).matchPath(url);

  return state === undefined ? undefined : [state.name, state.params];
}

const thrownBy = (run: () => unknown): unknown => {
  try {
    return { returned: run() };
  } catch (error) {
    return error;
  }
};

/** What a `start()` leaves: its state or its refusal, and what observers got. */
async function landing(
  routes: Route[],
  url: string,
  allowNotFound: boolean,
): Promise<unknown> {
  const router = createRouter(routes, { allowNotFound });
  const observed: unknown[] = [];

  router.usePlugin(() => ({
    onTransitionError: (_toState, _fromState, error) => {
      observed.push((error as RouterError).code);
    },
  }));

  const outcome = await router.start(url).then(
    ({ name, params, path }) => ({ name, params, path }),
    (error: unknown) => {
      const { code, path } = error as RouterError;

      return { code, path };
    },
  );

  router.dispose();

  return { outcome, observed };
}

describe("noMatch(): the URL is not the codec's route's (#3017)", () => {
  afterEach(() => {
    asked.length = 0;
    vi.resetModules();
  });

  it.each(ROWS)("$label", ({ routes, options, url, ...expected }) => {
    const router = createRouter(routes, options);

    expect(answerOf(router, url)).toStrictEqual(expected.answer);
    expect(asked).toStrictEqual(expected.asked);
  });

  it("CONTROL — the tables register their cells", () => {
    expect(ROWS).toHaveLength(19);
    expect(EITHER).toHaveLength(2);
    expect(FALLBACKS).toHaveLength(2);
    expect(REFUSALS).toHaveLength(4);
    expect(MISPLACED).toHaveLength(2);
  });

  it("CONTROL — a codec that takes the URL keeps it from the catch-all", () => {
    const router = createRouter([taking("day", "/day/:day"), REST]);

    expect(answerOf(router, "/day/x")).toStrictEqual(["day", { day: "x" }]);
    expect(asked).toStrictEqual(["day"]);
  });

  describe.each(EITHER)("allowNotFound: %s", (allowNotFound) => {
    const home = taking("home", "/");

    it.each(FALLBACKS)(
      "start() ends as on a URL no route matches, %s",
      async (_label, rest) => {
        const url = "/day/2026-13-45";
        const declined = await landing(
          [home, declining("day", "/day/:day"), ...rest],
          url,
          allowNotFound,
        );

        expect(declined).toStrictEqual(
          await landing([home, ...rest], url, allowNotFound),
        );
      },
    );

    it.each(FALLBACKS)(
      "replace() ends as with a table that lost the route, %s",
      async (_label, rest) => {
        const after = async (table: Route[]): Promise<unknown> => {
          const router = createRouter([home, taking("day", "/day/:day")], {
            allowNotFound,
          });

          await router.start("/day/x");
          getRoutesApi(router).replace(table);

          const { name, params, path } = router.getState()!;

          router.dispose();

          return { name, params, path };
        };

        await expect(
          after([home, declining("day", "/day/:day"), ...rest]),
        ).resolves.toStrictEqual(await after([home, ...rest]));
      },
    );
  });

  describe("what is not this answer refuses the URL", () => {
    it.each(REFUSALS)("%s", (_label, make) => {
      const thrown = make();
      const router = createRouter([
        {
          name: "day",
          path: "/day/:day",
          decodeParams: () => {
            throw thrown;
          },
        },
        REST,
      ]);

      expect(thrownBy(() => answerOf(router, "/day/x"))).toBe(thrown);
      expect(asked).toStrictEqual([]);
    });

    it("the answer of a copy of core that shares nothing with this one", async () => {
      vi.resetModules();

      const other = await import("@real-router/core");
      const thrown = other.noMatch();
      const router = createRouter([
        {
          name: "day",
          path: "/day/:day",
          decodeParams: () => {
            throw thrown;
          },
        },
        REST,
      ]);

      expect(other.noMatch).not.toBe(noMatch);
      expect(thrownBy(() => answerOf(router, "/day/x"))).toBe(thrown);
      await expect(router.start("/day/x")).rejects.toBe(thrown);
    });

    it.each(MISPLACED)(
      "the answer thrown from %s, which says where it belongs",
      (_label, callback) => {
        const router = createRouter([
          { name: "day", path: "/day/:day", ...callback },
          REST,
        ]);

        expect(() => answerOf(router, "/day/x")).toThrow(
          "[router] noMatch() is an answer for a route's decodeParams to throw: the URL is not the route's.",
        );
        expect(asked).toStrictEqual([]);
      },
    );
  });

  describe("each answer is reported on the diagnostic channel", () => {
    const reportsOf = (router: Router): unknown[][] => {
      const reports: unknown[][] = [];

      getPluginApi(router).subscribeDiagnostic(
        "CODEC_DECLINED",
        (...report) => {
          reports.push(report);
        },
      );

      return reports;
    };

    it("CODEC_DECLINED: the route and the URL it was asked about, in the order asked", () => {
      const router = createRouter([
        declining("file", "/files/:name?v"),
        declining("files", "/files/*path?v"),
        taking("notFound", "/*rest"),
      ]);
      const reports = reportsOf(router);

      expect(answerOf(router, "/files/x?v=1")).toStrictEqual([
        "notFound",
        { rest: "files/x" },
      ]);
      expect(reports).toStrictEqual([
        ["file", "/files/x?v=1"],
        ["files", "/files/x?v=1"],
      ]);
    });

    it("no other throw is, and no URL a codec takes", () => {
      const router = createRouter([
        {
          name: "day",
          path: "/day/:day",
          decodeParams: () => {
            throw new TypeError("decoder boom");
          },
        },
        REST,
      ]);
      const reports = reportsOf(router);

      expect(() => answerOf(router, "/day/x")).toThrow("decoder boom");
      expect(answerOf(router, "/other")).toStrictEqual([
        "notFound",
        { rest: "other" },
      ]);
      expect(reports).toStrictEqual([]);
    });
  });

  describe("the codec contract: a query value the route can do without", () => {
    const PAGE = /^\d+$/;

    const decodeParams: Decoder = ({ params, search }: UrlChannels) => {
      const { page, ...rest } = search;

      return {
        params,
        search: PAGE.test(String(page))
          ? { ...rest, page: Number(page) }
          : rest,
      };
    };

    const started = async (
      encodeParams: (channels: ParamsSearch) => ParamsSearch,
      rewritePathOnMatch: boolean,
    ): Promise<{ router: Router; run: Promise<unknown> }> => {
      const router = createRouter(
        [{ name: "list", path: "/list?page", decodeParams, encodeParams }],
        { rewritePathOnMatch },
      );
      const run = router.start("/list?page=abc");

      await run.catch(() => undefined);

      return { router, run };
    };

    it.each(EITHER)(
      "left out, it opens the URL without the key (rewritePathOnMatch: %s)",
      async (rewritePathOnMatch) => {
        const { router } = await started(({ params, search }) => {
          const { page } = search;

          return {
            params,
            search:
              typeof page === "number"
                ? { ...search, page: page.toFixed(0) }
                : search,
          };
        }, rewritePathOnMatch);
        const { name, params, search } = router.getState()!;

        expect([name, search]).toStrictEqual(["list", {}]);
        expect(router.buildPath(name, params, search)).toBe("/list");
      },
    );

    it.each(EITHER)(
      "an encoder that needs the key refuses the URL (rewritePathOnMatch: %s)",
      async (rewritePathOnMatch) => {
        const { router, run } = await started(
          ({ params, search }) => ({
            params,
            search: { ...search, page: (search.page as number).toFixed(0) },
          }),
          rewritePathOnMatch,
        );

        await expect(run).rejects.toThrow(TypeError);
        expect(router.getState()).toBeUndefined();
      },
    );
  });
});
