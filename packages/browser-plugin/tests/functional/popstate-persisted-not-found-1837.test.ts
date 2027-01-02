// #1837 — a not-found page the plugin RECORDED answers to `allowNotFound`.
//
// The plugin records the page like any state: with `allowNotFound: true` every
// unmatched URL leaves an entry whose `history.state` says
// `@@router/UNKNOWN_ROUTE`, and so does `router.navigateToNotFound()` at the
// address of a route, for a record the application's API does not have.
//
// - `allowNotFound: true`: the page is restored as recorded. Its address is not
//   read: it can be a route's, and the page is not that route.
// - `allowNotFound: false`: the page is not restored — turn the option off in
//   the next deploy, and it is the page the option forbids. The address is read
//   as a live one's: an unmatched one is `ROUTE_NOT_FOUND` and a return.
import { createRouter } from "@real-router/core";
import { getLifecycleApi } from "@real-router/core/api";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import { browserPluginFactory } from "@real-router/browser-plugin";

import {
  createJsdomBrowser,
  createMockedBrowser,
  routerConfig,
  noop,
} from "../helpers/testUtils";

import type { Browser } from "@real-router/browser-plugin";
import type { Router } from "@real-router/core";

const PERSISTED_NOT_FOUND = {
  name: "@@router/UNKNOWN_ROUTE",
  params: {},
  path: "/nope",
};

/**
 * Lets a traversal land, and the return of a refused one. jsdom makes each in
 * two `setImmediate` tasks, and a timer of some milliseconds can fire between
 * them on a busy machine.
 */
const settle = async (): Promise<void> => {
  for (let i = 0; i < 8; i++) {
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
  }
};

let mockedBrowser: Browser;
let router: Router | undefined;

async function startWith(allowNotFound: boolean): Promise<Router> {
  const created = createRouter(routerConfig, {
    defaultRoute: "home",
    allowNotFound,
  });

  created.usePlugin(browserPluginFactory({}, mockedBrowser));
  await created.start("/users/list");

  return created;
}

async function popstateTo(state: unknown, url: string): Promise<void> {
  globalThis.history.replaceState({}, "", url);
  globalThis.dispatchEvent(new PopStateEvent("popstate", { state }));
  await settle();
}

describe("#1837 — a persisted UNKNOWN_ROUTE answers to allowNotFound", () => {
  beforeAll(() => {
    vi.spyOn(console, "error").mockImplementation(noop);
    vi.spyOn(console, "warn").mockImplementation(noop);
  });

  beforeEach(() => {
    mockedBrowser = createMockedBrowser(noop);
    globalThis.history.replaceState({}, "", "/");
  });

  afterEach(() => {
    router?.stop();
    router = undefined;
    vi.clearAllMocks();
  });

  it("is REFUSED under allowNotFound:false, like a live unmatched URL", async () => {
    router = await startWith(false);

    const before = router.getState()?.name;

    await popstateTo(PERSISTED_NOT_FOUND, "/nope");

    // The committed state must not have moved to the persisted 404.
    expect(router.getState()?.name).toBe(before);
    expect(router.getState()?.name).not.toBe("@@router/UNKNOWN_ROUTE");
  });

  it("reports it through the SAME channel a live unmatched URL uses", async () => {
    // Not just "does not commit": the strict-mode branch emits
    // `ROUTE_NOT_FOUND` and re-syncs the URL. A refusal that went silent would
    // pass the cell above and still be a different behaviour from the live one.
    router = await startWith(false);

    const errors: unknown[] = [];

    router.usePlugin(() => ({
      onTransitionError: (_t, _f, error) => errors.push(error),
    }));

    await popstateTo(PERSISTED_NOT_FOUND, "/nope");

    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({ code: "ROUTE_NOT_FOUND" });
  });

  it("POSITIVE CONTROL — under allowNotFound:true it still restores", async () => {
    // The cell that stops the fix from being "refuse it everywhere". This is
    // the working scenario the plugin itself creates, and it must survive.
    router = await startWith(true);

    await popstateTo(PERSISTED_NOT_FOUND, "/nope");

    expect(router.getState()?.name).toBe("@@router/UNKNOWN_ROUTE");
    expect(router.getState()?.path).toBe("/nope");
  });

  describe("a page the application shows at a route's address", () => {
    /**
     * `/users/view/1`, the application's 404 there, then Back: the entry ahead
     * records the page. `ran` counts the callbacks of the route from then on.
     */
    async function behindIt(
      allowNotFound: boolean,
    ): Promise<{ live: Router; ran: string[] }> {
      const ran: string[] = [];
      const live = createRouter(
        [
          { name: "home", path: "/" },
          {
            name: "view",
            path: "/users/view/:id",
            decodeParams: (channels) => {
              ran.push("decodeParams");

              return channels;
            },
            canActivate: () => () => {
              ran.push("canActivate");

              return true;
            },
          },
        ],
        { allowNotFound },
      );

      router = live;
      live.usePlugin(browserPluginFactory({}, createJsdomBrowser()));
      await live.start("/");
      await live.navigate("view", { id: "1" });
      live.navigateToNotFound();
      await travel(-1);

      expect(live.getState()?.name).toBe("home");

      ran.length = 0;

      return { live, ran };
    }

    async function travel(distance: number): Promise<void> {
      globalThis.history.go(distance);
      await settle();
    }

    it.each([true, false])(
      "allowNotFound:%s — the route's own entry comes back without a look at its address",
      async (allowNotFound) => {
        const { live, ran } = await behindIt(allowNotFound);

        await live.navigate("view", { id: "2" });
        await live.navigate("home");

        ran.length = 0;
        await travel(-1);

        expect(live.getState()).toMatchObject({
          name: "view",
          path: "/users/view/2",
        });
        expect(ran).toStrictEqual(["canActivate"]);
      },
    );

    it("allowNotFound:true — Forward restores the page, and no callback of the route runs", async () => {
      const { live, ran } = await behindIt(true);

      await travel(1);

      expect(live.getState()).toMatchObject({
        name: "@@router/UNKNOWN_ROUTE",
        path: "/users/view/1",
      });
      expect(ran).toStrictEqual([]);
    });

    it("allowNotFound:true — a traversal onto the page the router shows commits nothing (#1448)", async () => {
      const { live } = await behindIt(true);

      await travel(1);

      const shown = live.getState();
      const commits: string[] = [];

      live.subscribe(({ route }) => {
        commits.push(route.path);
      });
      globalThis.dispatchEvent(
        new PopStateEvent("popstate", { state: globalThis.history.state }),
      );
      await settle();

      expect(live.getState()).toBe(shown);
      expect(commits).toStrictEqual([]);
    });

    it("allowNotFound:true — the page's own link to its fragment, then Back: the page again, not the route", async () => {
      const { live } = await behindIt(true);

      await travel(1);
      // What the browser does for `<a href="#main">`. The address is a route's,
      // and the entry records nothing yet, so the route opens.
      globalThis.history.pushState(null, "", "/users/view/1#main");
      globalThis.dispatchEvent(new PopStateEvent("popstate", { state: null }));
      await settle();

      expect(live.getState()?.name).toBe("view");

      await travel(-1);

      expect(live.getState()).toMatchObject({
        name: "@@router/UNKNOWN_ROUTE",
        path: "/users/view/1",
      });
    });

    it("allowNotFound:true — a guard of the page it leaves refuses, and the browser returns", async () => {
      const { live } = await behindIt(true);
      const errors: unknown[] = [];

      getLifecycleApi(live).addDeactivateGuard("home", () => () => false);
      live.usePlugin(() => ({
        onTransitionError: (_t, _f, error) => errors.push(error),
      }));
      await travel(1);

      expect(live.getState()?.name).toBe("home");
      expect(globalThis.location.pathname).toBe("/");
      expect(errors).toStrictEqual([
        expect.objectContaining({ code: "CANNOT_DEACTIVATE" }),
      ]);
    });

    it("allowNotFound:true — a guard of the page it leaves throws: core's line alone, and the browser returns", async () => {
      const crash = new TypeError("guard crashed");
      const { live } = await behindIt(true);
      const lines = vi.spyOn(console, "error").mockImplementation(noop);

      getLifecycleApi(live).addDeactivateGuard("home", () => () => {
        throw crash;
      });
      lines.mockClear();
      await travel(1);

      expect(lines.mock.calls).toStrictEqual([
        ["[router.navigateToNotFound] Unexpected navigation error", crash],
      ]);
      expect(globalThis.location.pathname).toBe("/");
    });

    it("allowNotFound:false — Forward opens the address, as a reload does", async () => {
      const { live, ran } = await behindIt(false);

      await travel(1);

      expect(live.getState()?.name).toBe("view");
      expect(ran).toContain("canActivate");
    });
  });

  it("allowNotFound:true — Back from one recorded page to another shows the one it reached", async () => {
    const live = createRouter(routerConfig, { allowNotFound: true });

    router = live;
    live.usePlugin(browserPluginFactory({}, createJsdomBrowser()));
    await live.start("/");

    for (const url of ["/gone-1", "/gone-2"]) {
      globalThis.history.pushState(null, "", url);
      globalThis.dispatchEvent(new PopStateEvent("popstate", { state: null }));
      await settle();
    }

    expect(live.getState()?.path).toBe("/gone-2");

    globalThis.history.back();
    await settle();

    expect(live.getState()).toMatchObject({
      name: "@@router/UNKNOWN_ROUTE",
      path: "/gone-1",
    });
  });

  it("CONTROL — an ordinary route entry is unaffected by either setting", async () => {
    // The gate must key on the persisted 404, not on "came from history.state".
    for (const allowNotFound of [true, false]) {
      router?.stop();
      router = await startWith(allowNotFound);

      await popstateTo(
        { name: "users.view", params: { id: "1" }, path: "/users/view/1" },
        "/users/view/1",
      );

      expect(router.getState()?.name, `allowNotFound=${allowNotFound}`).toBe(
        "users.view",
      );
    }
  });

  it("CONTROL — an ordinary NONEXISTENT name is still refused, as it was before", async () => {
    // Already refused downstream by `navigateToState` (ROUTE_NOT_FOUND); the
    // fix must not change it, and it is what makes `@@` the odd one out.
    router = await startWith(false);

    const before = router.getState()?.name;

    await popstateTo({ name: "ghost", params: {}, path: "/nope2" }, "/nope2");

    expect(router.getState()?.name).toBe(before);
  });
});
