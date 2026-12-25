import { createRouter } from "@real-router/core";
import { getPluginApi } from "@real-router/core/api";
import { afterEach, describe, expect, it } from "vitest";

import { navigationPluginFactory } from "@real-router/navigation-plugin";

import { MockNavigation } from "../helpers/mockNavigation";
import { createMockNavigationBrowser } from "../helpers/testUtils";

import type { Route, Router } from "@real-router/core";

/**
 * A history entry whose URL a callback of its route refuses to read — an entry
 * of an earlier release, after the route's codec changed (#3017). The history
 * helpers skip it and answer by the other entries, and `traverseToLast()` takes
 * it for no candidate. Each reading of such an entry is one line with what the
 * callback threw.
 */

const ORIGIN = "http://localhost";
const REFUSED = new Error("the callback refused");

/** A callback refuses `/day/bad` once `armed.on` holds. */
interface Armed {
  on: boolean;
}

interface Callback {
  readonly callback: string;
  readonly route?: (armed: Armed) => Partial<Route>;
  readonly setup?: (router: Router, armed: Armed) => void;
}

const refuseBad = (armed: Armed, day: unknown): void => {
  if (armed.on && day === "bad") {
    throw REFUSED;
  }
};

const CALLBACKS: readonly Callback[] = [
  {
    callback: "decodeParams",
    route: (armed) => ({
      decodeParams: (channels) => {
        refuseBad(armed, channels.params.day);

        return channels;
      },
    }),
  },
  {
    callback: "encodeParams",
    route: (armed) => ({
      encodeParams: (channels) => {
        refuseBad(armed, channels.params.day);

        return channels;
      },
    }),
  },
  {
    callback: "forwardTo",
    route: (armed) => ({
      forwardTo: (_getDependency, params) => {
        refuseBad(armed, params.day);

        return "shown";
      },
    }),
  },
  {
    callback: "a forwardState interceptor",
    setup: (router, armed) => {
      getPluginApi(router).addInterceptor(
        "forwardState",
        (next, name, params, search) => {
          refuseBad(armed, params.day);

          return next(name, params, search);
        },
      );
    },
  },
];

const lineOf = (path: string): unknown[] => [
  "warn",
  "navigation-plugin",
  `The history entry "${ORIGIN}${path}" cannot be read, so it is skipped`,
  REFUSED,
];

let router: Router | undefined;

/**
 * A router over the entries `paths`, on the one at `at`, with the callback
 * armed once the router has started.
 */
async function over(
  paths: readonly string[],
  at: number,
  { route, setup }: Callback,
  allowNotFound = false,
): Promise<{ router: Router; mock: MockNavigation; lines: unknown[][] }> {
  const armed: Armed = { on: false };
  const lines: unknown[][] = [];
  const mock = new MockNavigation(`${ORIGIN}${paths[0]}`);

  // Before the router exists: no listener, so no promise of these settles.
  for (const path of paths.slice(1)) {
    mock.navigate(`${ORIGIN}${path}`);
  }

  for (let steps = paths.length - 1 - at; steps > 0; steps--) {
    mock.back();
  }

  router = createRouter(
    [
      { name: "home", path: "/" },
      { name: "shown", path: "/shown/:day" },
      { name: "day", path: "/day/:day", ...route?.(armed) },
    ],
    {
      allowNotFound,
      logger: {
        level: "none",
        callbackIgnoresLevel: true,
        callback: (...line) => {
          lines.push(line);
        },
      },
    },
  );
  router.usePlugin(
    navigationPluginFactory({}, createMockNavigationBrowser(mock)),
  );
  setup?.(router, armed);
  await router.start();
  armed.on = true;
  lines.length = 0;

  return { router, mock, lines };
}

/** The outcome of `traverseToLast(name)`, and where the browser stands. */
async function traverse(
  env: { router: Router; mock: MockNavigation },
  name: string,
): Promise<{ outcome: string; browser: string }> {
  const outcome = await env.router.traverseToLast(name).then(
    (state) => `resolved ${state.path}`,
    (error: unknown) => `rejected ${(error as Error).message}`,
  );

  return { outcome, browser: new URL(env.mock.currentUrl).pathname };
}

describe("navigation-plugin — a history entry the router cannot read (#3017)", () => {
  afterEach(() => {
    router?.dispose();
    router = undefined;
  });

  describe.each(CALLBACKS)("$callback refuses it", (callback) => {
    it("the helpers answer by the entries that can be read, a line for each reading", async () => {
      const { router: client, lines } = await over(
        ["/", "/day/bad", "/", "/day/bad"],
        2,
        callback,
      );
      const answers: Record<string, unknown> = {};

      for (const [name, ask] of [
        ["peekBack()", () => client.peekBack()],
        ["peekForward()", () => client.peekForward()],
        ["getVisitedRoutes()", () => client.getVisitedRoutes()],
        ["getRouteVisitCount(home)", () => client.getRouteVisitCount("home")],
        ["canGoBackTo(home)", () => client.canGoBackTo("home")],
        ["hasVisited(shown)", () => client.hasVisited("shown")],
      ] as const) {
        lines.length = 0;
        answers[name] = [ask(), lines.length];

        for (const line of lines) {
          expect(line).toStrictEqual(lineOf("/day/bad"));
          expect(line[3]).toBe(REFUSED);
        }
      }

      expect(answers).toStrictEqual({
        "peekBack()": [undefined, 1],
        "peekForward()": [undefined, 1],
        "getVisitedRoutes()": [["home"], 2],
        "getRouteVisitCount(home)": [2, 2],
        "canGoBackTo(home)": [true, 1],
        "hasVisited(shown)": [false, 2],
      });
    });

    const target = callback.callback === "forwardTo" ? "shown" : "day";

    it("traverseToLast goes to the last entry that can be read, past a newer one", async () => {
      const env = await over(["/", "/day/good", "/day/bad", "/"], 3, callback);

      await expect(traverse(env, target)).resolves.toStrictEqual({
        outcome: `resolved /${target}/good`,
        browser: "/day/good",
      });
      expect(env.lines).toStrictEqual([lineOf("/day/bad")]);
    });

    it("traverseToLast refuses when no entry of the route can be read", async () => {
      const env = await over(
        ["/", "/day/bad", "/", "/day/bad", "/"],
        4,
        callback,
      );

      await expect(traverse(env, target)).resolves.toStrictEqual({
        outcome: `rejected No history entry for route "${target}"`,
        browser: "/",
      });
      expect(env.lines).toStrictEqual([lineOf("/day/bad"), lineOf("/day/bad")]);
    });
  });

  it("CONTROL — while no callback refuses, the same helpers read every entry, with no line", async () => {
    const { router: client, lines } = await over(
      ["/", "/day/ok", "/", "/day/ok"],
      2,
      CALLBACKS[0],
    );

    expect({
      back: client.peekBack()?.path,
      forward: client.peekForward()?.path,
      visited: client.getVisitedRoutes(),
      count: client.getRouteVisitCount("day"),
      hasVisited: client.hasVisited("day"),
      lines,
    }).toStrictEqual({
      back: "/day/ok",
      forward: "/day/ok",
      visited: ["home", "day"],
      count: 2,
      hasVisited: true,
      lines: [],
    });
  });

  it.each([true, false])(
    "an entry no route matches is no route's, with no line, under allowNotFound: %s",
    async (allowNotFound) => {
      const { router: client, lines } = await over(
        ["/", "/day/good", "/nowhere", "/"],
        3,
        CALLBACKS[0],
        allowNotFound,
      );

      expect({
        back: client.peekBack(),
        visited: client.getVisitedRoutes(),
        canGoBackTo: client.canGoBackTo("day"),
        lines,
      }).toStrictEqual({
        back: undefined,
        visited: ["home", "day"],
        canGoBackTo: true,
        lines: [],
      });
    },
  );

  it("a page that cannot be read itself keeps its path, with no line for it", async () => {
    const env = await over(["/day/good", "/", "/day/bad"], 2, CALLBACKS[0]);

    await expect(traverse(env, "day")).resolves.toStrictEqual({
      outcome: "resolved /day/good",
      browser: "/day/good",
    });
    expect(env.lines).toStrictEqual([]);
  });

  it("matchUrl still throws what the callback threw to its caller", async () => {
    const { router: client } = await over(["/"], 0, CALLBACKS[0]);

    expect(() => client.matchUrl(`${ORIGIN}/day/bad`)).toThrow(REFUSED);
  });
});
