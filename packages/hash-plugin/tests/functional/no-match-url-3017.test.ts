import {
  createRouter,
  errorCodes,
  noMatch,
  UNKNOWN_ROUTE,
} from "@real-router/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { hashPluginFactory } from "@real-router/hash-plugin";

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

/** The address this plugin shows for a router path. */
const addressOf = (path: string): string => `/#${path}`;

const address = (): string => location.pathname + location.hash;

interface Landing {
  readonly state: unknown;
  readonly address: string;
  readonly refusals: readonly unknown[];
}

let router: Router | undefined;

/** The table's router, on the plugin, with what observers are told. */
function mount(
  table: Route[],
  allowNotFound: boolean,
): { router: Router; read: () => Landing } {
  const refusals: unknown[] = [];

  router = createRouter(table, { allowNotFound });
  router.usePlugin(hashPluginFactory());
  router.usePlugin(() => ({
    onTransitionError: (_toState, _fromState, error) => {
      refusals.push((error as RouterError).code);
    },
  }));

  const mounted = router;

  return {
    router: mounted,
    read: () => {
      const state = mounted.getState();

      return {
        state: state && [state.name, state.params, state.path],
        address: address(),
        refusals,
      };
    },
  };
}

/** A page load at the declined URL. */
async function load(table: Route[], allowNotFound: boolean): Promise<Landing> {
  history.replaceState(null, "", addressOf(DECLINED));

  const { router: loaded, read } = mount(table, allowNotFound);

  await loaded.start().catch(() => undefined);

  return read();
}

/** A Back onto an entry another script wrote at the declined URL. */
async function back(table: Route[], allowNotFound: boolean): Promise<Landing> {
  history.replaceState(null, "", addressOf("/other"));

  const { router: started, read } = mount(table, allowNotFound);

  await started.start();
  history.replaceState(null, "", addressOf(DECLINED));
  globalThis.dispatchEvent(new PopStateEvent("popstate", { state: null }));
  await new Promise((resolve) => setTimeout(resolve, 10));

  return read();
}

const DOORS = { "a page load": load, "a Back": back };

describe("a URL its route answers noMatch() to (hash-plugin, #3017)", () => {
  let logged: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
  });

  afterEach(() => {
    router?.dispose();
    router = undefined;
    vi.restoreAllMocks();
    history.replaceState(null, "", "/");
  });

  describe.each(Object.entries(DOORS))("%s", (door, open) => {
    it.each([true, false])(
      "lands in the catch-all (allowNotFound: %s)",
      async (allowNotFound) => {
        const landing = await open([...PAGES, declining, REST], allowNotFound);

        expect(landing).toStrictEqual({
          state: ["notFound", { rest: DECLINED.slice(1) }, DECLINED],
          address: addressOf(DECLINED),
          refusals: [],
        });
        expect(logged).not.toHaveBeenCalled();

        router?.dispose();

        await expect(
          open([...PAGES, REST], allowNotFound),
        ).resolves.toStrictEqual(landing);
      },
    );

    it("without a catch-all, opens the not-found state under allowNotFound", async () => {
      const landing = await open([...PAGES, declining], true);

      expect(landing).toStrictEqual({
        state: [UNKNOWN_ROUTE, {}, DECLINED],
        address: addressOf(DECLINED),
        refusals: [],
      });
      expect(logged).not.toHaveBeenCalled();

      router?.dispose();

      await expect(open(PAGES, true)).resolves.toStrictEqual(landing);
    });

    it("without a catch-all, is refused with ROUTE_NOT_FOUND in strict mode", async () => {
      const landing = await open([...PAGES, declining], false);

      expect(landing).toStrictEqual({
        // A refused page load opens no page; a refused Back stays on it.
        state: door === "a Back" ? ["other", {}, "/other"] : undefined,
        address: addressOf(door === "a Back" ? "/other" : DECLINED),
        refusals: [errorCodes.ROUTE_NOT_FOUND],
      });
      expect(logged).not.toHaveBeenCalled();

      router?.dispose();

      await expect(open(PAGES, false)).resolves.toStrictEqual(landing);
    });
  });
});
