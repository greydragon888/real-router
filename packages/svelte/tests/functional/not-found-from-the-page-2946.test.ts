import { createRouter } from "@real-router/core";
import { render } from "@testing-library/svelte";
import { flushSync } from "svelte";
import { afterEach, describe, expect, it, vi } from "vitest";

import LayoutEffectApp from "../helpers/LayoutEffectApp.svelte";
import MissingItemApp from "../helpers/MissingItemApp.svelte";

import type { CheckPlace, ItemHost } from "../helpers";
import type { Router } from "@real-router/core";

// The URL matches a route, and its page finds nothing behind it: the page calls
// `navigateToNotFound()`, which shows the 404 at the same URL (#2946). Svelte
// runs the page's script and its `$effect.pre` while the block that shows the
// page renders.

const CHECKS: CheckPlace[] = ["script", "$effect.pre", "$effect", "onMount"];

// A block of the app's own does not show a change its page makes while it
// renders for the first time, as with any state of Svelte's.
const CHECKS_AFTER_THE_RENDER: CheckPlace[] = ["$effect", "onMount"];

describe("a page that finds its own record missing (#2946)", () => {
  let router: Router;

  afterEach(() => {
    router.stop();
  });

  async function open(
    url: string,
    props: {
      check?: CheckPlace;
      signedIn?: boolean;
      onEnter?: (entry: string) => void;
      onExit?: (to: string) => void;
      onHome?: () => void;
      onNotFound?: () => void;
      host?: ItemHost;
      opensLater?: boolean;
    },
  ) {
    const { opensLater = false, ...appProps } = props;

    router = createRouter(
      [
        { name: "home", path: "/" },
        { name: "about", path: "/about" },
        { name: "login", path: "/login?returnTo" },
        {
          name: "item",
          path: "/items/:id",
          ...(opensLater && {
            canActivate: () => () => Promise.resolve(true),
          }),
        },
      ],
      { allowNotFound: true },
    );

    const started = router.start(url);

    if (!opensLater) {
      await started;
    }

    const showNotFound = vi.spyOn(router, "navigateToNotFound");
    const { container, rerender } = render(MissingItemApp, {
      router,
      ...appProps,
    });

    const settled = async (): Promise<string> => {
      await new Promise((resolve) => setTimeout(resolve));

      return container.textContent.trim();
    };

    const go = async (name: string, id?: string): Promise<string> => {
      await router.navigate(name, id === undefined ? {} : { id });

      return settled();
    };

    return { settled, go, rerender, showNotFound };
  }

  describe.each<{ through: string; host: ItemHost; checks: CheckPlace[] }>([
    { through: "RouteView", host: "view", checks: CHECKS },
    {
      through: "a switch of the app's own",
      host: "own switch",
      checks: CHECKS_AFTER_THE_RENDER,
    },
  ])("through $through", ({ host, checks }) => {
    it.each(checks)(
      "a check in the page's %s shows the 404 at the URL the app opens at",
      async (check) => {
        const { settled, go } = await open("/items/9", { check, host });

        await expect(settled()).resolves.toBe("not found");
        await expect(go("home")).resolves.toBe("home");
        await expect(go("item", "1")).resolves.toBe("item chair");
      },
    );

    it.each(CHECKS)(
      "a check in the page's %s shows the 404 on a navigation",
      async (check) => {
        const { go } = await open("/", { check, host });

        expect([
          await go("item", "1"),
          await go("home"),
          await go("item", "9"),
          await go("home"),
          await go("item", "2"),
        ]).toStrictEqual([
          "item chair",
          "home",
          "not found",
          "home",
          "item table",
        ]);
      },
    );
  });

  // The app renders while the page it opens at waits for its guard.
  it.each(CHECKS)(
    "a check in the page's %s shows the 404 when start() is not awaited",
    async (check) => {
      const { settled, go } = await open("/items/9", {
        check,
        host: "view",
        opensLater: true,
      });

      await expect(settled()).resolves.toBe("not found");
      await expect(go("item", "1")).resolves.toBe("item chair");
    },
  );

  // The page goes once it has mounted, so its `$effect.pre` runs for the 404 as
  // well. Its other effects do not.
  it.each<{ check: CheckPlace; calls: number }>([
    { check: "script", calls: 1 },
    { check: "$effect.pre", calls: 2 },
    { check: "$effect", calls: 1 },
    { check: "onMount", calls: 1 },
  ])(
    "a check in the page's $check runs $calls time(s) as the app opens",
    async ({ check, calls }) => {
      const { settled, showNotFound } = await open("/items/9", { check });

      await settled();

      expect(showNotFound).toHaveBeenCalledTimes(calls);
    },
  );

  // Svelte calls no `onDestroy` of a page that goes before it has mounted, or
  // that an effect above that `onDestroy` takes away.
  it.each(CHECKS)(
    "the page a check in its %s closes as the app opens hears no later navigation",
    async (check) => {
      const heard: string[] = [];
      const { settled, go } = await open("/items/9", {
        check,
        onExit: (to) => {
          heard.push(to);
        },
      });

      await settled();
      await go("home");
      await go("about");

      expect(heard).toStrictEqual([]);
    },
  );

  it.each(CHECKS)(
    "the 404 a check in the page's %s shows as the app opens stays for another address",
    async (check) => {
      const onNotFound = vi.fn();
      const { settled } = await open("/items/9", { check, onNotFound });

      await settled();
      router.navigateToNotFound("/items/10");

      await expect(settled()).resolves.toBe("not found");
      expect(onNotFound).toHaveBeenCalledTimes(1);
    },
  );

  // The node has no route then, and the view nothing to show.
  it.each(CHECKS)(
    "a check in the page's %s empties a view of the page's own node",
    async (check) => {
      const { settled, go } = await open("/items/9", {
        check,
        host: "view of the item's node",
      });

      await expect(settled()).resolves.toBe("");
      await expect(go("item", "1")).resolves.toBe("item chair");
    },
  );

  it("a page that sends its visitor away from an effect does it once", async () => {
    const { settled, go, rerender } = await open("/", {});
    const paths: string[] = [];

    await go("item", "1");

    // A page that navigates again for each route it hears of would hang the
    // cell: on a stopped router its next call is refused.
    router.subscribe(({ route }) => {
      paths.push(route.path);

      if (paths.length === 20) {
        router.stop();
      }
    });
    await rerender({ signedIn: false });

    await expect(settled()).resolves.toBe("login");
    expect(paths).toStrictEqual(["/login?returnTo=%2Fitems%2F1"]);
  });

  // The page calls `useRouteExit` below that effect, where Svelte runs neither
  // an `$effect` nor an `onDestroy` of a page that the effect takes away.
  it.each([
    {
      page: "a page that the effect takes away",
      signedIn: false,
      shows: "login",
      exits: [],
    },
    {
      page: "a page that the visitor leaves",
      signedIn: true,
      shows: "item chair",
      exits: ["/"],
    },
  ])(
    "the handler of useRouteExit goes with $page",
    async ({ signedIn, shows, exits }) => {
      const heard: string[] = [];
      const { go } = await open("/", {
        signedIn,
        onExit: (to) => {
          heard.push(to);
        },
      });

      await expect(go("item", "1")).resolves.toBe(shows);

      await go("home");
      await go("about");

      expect(heard).toStrictEqual(exits);
    },
  );

  it("useRouteEnter fires for each entry of the page when nothing else reads the route", async () => {
    const entered: string[] = [];
    const { go } = await open("/", {
      onEnter: (entry) => {
        entered.push(entry);
      },
    });

    await go("item", "1");
    await go("home");
    await go("item", "2");
    await go("about");
    await go("item", "1");

    expect(entered).toStrictEqual([
      "home -> /items/1",
      "home -> /items/2",
      "about -> /items/1",
    ]);
  });

  it("useRouteEnter fires for the page the visitor is sent to by the page the app opens at", async () => {
    const entered: string[] = [];
    const { settled } = await open("/", {
      onHome: () => {
        void router.navigate("item", { id: "1" });
      },
      onEnter: (entry) => {
        entered.push(entry);
      },
    });

    await expect(settled()).resolves.toBe("item chair");
    expect(entered).toStrictEqual(["home -> /items/1"]);
  });

  // An effect of the layout runs after the render, so the view must not leave
  // its page to a second one.
  describe("the page on the screen when an effect of the layout runs", () => {
    async function mount(onRoute: (name: string) => void) {
      router = createRouter([
        { name: "home", path: "/" },
        { name: "about", path: "/about" },
      ]);
      await router.start("/");

      const { container } = render(LayoutEffectApp, { router, onRoute });

      return () => container.textContent.trim();
    }

    it("is the page of the route the effect reads", async () => {
      const seen: string[] = [];
      let screen = (): string => "";
      const read = await mount((name) => {
        seen.push(`${name}: ${screen()}`);
      });

      screen = read;

      for (const name of ["about", "home"]) {
        await router.navigate(name);
        flushSync();
      }

      expect(seen).toStrictEqual(["home: ", "about: about", "home: home"]);
    });

    it("stays when the effect throws", async () => {
      const screen = await mount((name) => {
        if (name === "about") {
          throw new Error("no title for about");
        }
      });

      void router.navigate("about");

      expect(() => {
        flushSync();
      }).toThrow("no title for about");
      expect(screen()).toBe("about");
    });
  });
});
