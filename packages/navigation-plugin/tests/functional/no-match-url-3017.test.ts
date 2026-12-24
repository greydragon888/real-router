import {
  createRouter,
  errorCodes,
  noMatch,
  UNKNOWN_ROUTE,
} from "@real-router/core";
import { afterEach, describe, expect, it } from "vitest";

import { navigationPluginFactory } from "@real-router/navigation-plugin";

import { MockNavigation } from "../helpers/mockNavigation";
import { createMockNavigationBrowser } from "../helpers/testUtils";

import type { Route, Router, RouterError } from "@real-router/core";

/**
 * A URL whose route answers `noMatch()` from its `decodeParams` ends at this
 * plugin's doors as a URL no route matches (#3017): in a catch-all when the
 * table has one, in the not-found state under `allowNotFound`, and in a
 * `ROUTE_NOT_FOUND` otherwise.
 *
 * Each cell takes one URL through one door twice — with the route and without
 * it in the table — and compares what is left.
 */
const DECLINED = "/day/2026-13-45";

const declining: Route = {
  name: "day",
  path: "/day/:day",
  decodeParams: () => {
    throw noMatch();
  },
};

const PAGES: Route[] = [
  { name: "home", path: "/" },
  { name: "other", path: "/other" },
];

const REST: Route = { name: "notFound", path: "/*rest" };

const ORIGIN = "http://localhost";

interface Landing {
  readonly state: unknown;
  readonly address: string;
  /** The URLs the browser loaded as new documents. */
  readonly documents: readonly string[];
  readonly refusals: readonly unknown[];
}

/** What starts a navigation to `url` at each of the plugin's doors. */
const DOORS = {
  // The router takes it: the document stays.
  "a history.pushState()": (mock: MockNavigation, url: string) =>
    mock.historyPushState(url),
  // It would load a new document, so without a route it is the browser's.
  "a link": (mock: MockNavigation, url: string) => mock.navigate(url),
};

type Door = keyof typeof DOORS;

let router: Router | undefined;

async function land(
  door: Door,
  table: Route[],
  allowNotFound: boolean,
): Promise<Landing> {
  const mock = new MockNavigation(`${ORIGIN}/other`);
  const refusals: unknown[] = [];

  router = createRouter(table, { allowNotFound });
  router.usePlugin(
    navigationPluginFactory({}, createMockNavigationBrowser(mock)),
  );
  router.usePlugin(() => ({
    onTransitionError: (_toState, _fromState, error) => {
      refusals.push((error as RouterError).code);
    },
  }));
  await router.start();

  DOORS[door](mock, ORIGIN + DECLINED);
  await new Promise((resolve) => setTimeout(resolve, 10));

  const state = router.getState()!;

  router.dispose();

  return {
    state: [state.name, state.params, state.path],
    address: mock.currentUrl,
    documents: mock.crossDocumentNavigations,
    refusals,
  };
}

describe("a URL its route answers noMatch() to (navigation-plugin, #3017)", () => {
  afterEach(() => {
    router?.dispose();
    router = undefined;
  });

  it.each(
    (Object.keys(DOORS) as Door[]).flatMap((door) => [
      [door, true] as const,
      [door, false] as const,
    ]),
  )(
    "%s lands in the catch-all (allowNotFound: %s)",
    async (door, allowNotFound) => {
      const landing = await land(
        door,
        [...PAGES, declining, REST],
        allowNotFound,
      );

      expect(landing).toStrictEqual({
        state: ["notFound", { rest: DECLINED.slice(1) }, DECLINED],
        address: ORIGIN + DECLINED,
        documents: [],
        refusals: [],
      });
      await expect(
        land(door, [...PAGES, REST], allowNotFound),
      ).resolves.toStrictEqual(landing);
    },
  );

  it("a history.pushState() without a catch-all opens the not-found state under allowNotFound", async () => {
    const landing = await land(
      "a history.pushState()",
      [...PAGES, declining],
      true,
    );

    expect(landing).toStrictEqual({
      state: [UNKNOWN_ROUTE, {}, DECLINED],
      address: ORIGIN + DECLINED,
      documents: [],
      refusals: [],
    });
    await expect(
      land("a history.pushState()", PAGES, true),
    ).resolves.toStrictEqual(landing);
  });

  it("a history.pushState() without a catch-all is refused with ROUTE_NOT_FOUND in strict mode", async () => {
    const landing = await land(
      "a history.pushState()",
      [...PAGES, declining],
      false,
    );

    expect(landing).toStrictEqual({
      state: ["other", {}, "/other"],
      address: `${ORIGIN}/other`,
      documents: [],
      refusals: [errorCodes.ROUTE_NOT_FOUND],
    });
    await expect(
      land("a history.pushState()", PAGES, false),
    ).resolves.toStrictEqual(landing);
  });

  it.each([true, false])(
    "a link without a catch-all is the browser's (allowNotFound: %s)",
    async (allowNotFound) => {
      const landing = await land(
        "a link",
        [...PAGES, declining],
        allowNotFound,
      );

      expect(landing).toMatchObject({
        state: ["other", {}, "/other"],
        documents: [ORIGIN + DECLINED],
        refusals: [],
      });
      await expect(land("a link", PAGES, allowNotFound)).resolves.toStrictEqual(
        landing,
      );
    },
  );
});
