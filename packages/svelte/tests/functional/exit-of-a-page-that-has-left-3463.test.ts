import { createRouter } from "@real-router/core";
import { getRoutesApi } from "@real-router/core/api";
import { render } from "@testing-library/svelte";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  onTestFinished,
  vi,
} from "vitest";

import LeftApp from "../helpers/LeftApp.svelte";
import LeftBesideApp from "../helpers/LeftBesideApp.svelte";
import LeftClosingApp from "../helpers/LeftClosingApp.svelte";
import LeftGuardApp from "../helpers/LeftGuardApp.svelte";
import LeftLateApp from "../helpers/LeftLateApp.svelte";
import LeftMixedApp from "../helpers/LeftMixedApp.svelte";
import LeftOwnApp from "../helpers/LeftOwnApp.svelte";
import LeftRolesApp from "../helpers/LeftRolesApp.svelte";
import LeftSectionsApp from "../helpers/LeftSectionsApp.svelte";
import LeftSessionApp from "../helpers/LeftSessionApp.svelte";
import LeftWidgetApp from "../helpers/LeftWidgetApp.svelte";

import type { Hears, LeftPagesProps } from "../helpers";
import type { Router } from "@real-router/core";

// Svelte creates the next page before it removes the one that the visitor has left,
// and keeps that one for as long as its `out:` plays. Its exit is over by then: it
// is asked about no other, for a page that waits for its own animation would never
// answer (#3463).

const createSite = (): Router =>
  createRouter([
    {
      name: "site",
      path: "/",
      children: [
        {
          name: "home",
          path: "/home",
          children: [{ name: "drafts", path: "/drafts" }],
        },
        { name: "account", path: "/account" },
        { name: "login", path: "/login" },
        { name: "terms", path: "/terms" },
        {
          name: "order",
          path: "/order/:id",
          children: [{ name: "lines", path: "/lines" }],
        },
        {
          name: "session",
          path: "/session",
          children: [{ name: "end", path: "/end" }],
        },
      ],
    },
  ]);

const SIGNED_OUT = [
  { name: "site", path: "/", children: [{ name: "login", path: "/login" }] },
];

/** What of a page Svelte runs before it removes the page before it. */
const AS_IT_IS_CREATED = [
  "script",
  "$effect.pre",
  "script of a component in it",
  "$effect.pre of a component in it",
];

const settled = () => new Promise((resolve) => setTimeout(resolve));

/** jsdom has no animations. These do not end. */
const playAnimations = (): void => {
  Element.prototype.animate = () =>
    ({ cancel: () => {} }) as unknown as Animation;

  onTestFinished(() => {
    delete (Element.prototype as Partial<Element>).animate;
  });
};

describe("the exit of a page that has left (#3463)", () => {
  let router: Router;
  let heard: Record<string, string[]>;
  let hears: Hears;

  beforeEach(async () => {
    heard = {};
    hears = (whose, route, nextRoute) => {
      const [from, to] = [route, nextRoute].map(({ name }) =>
        name.replace("site.", ""),
      );

      heard[whose] = [...(heard[whose] ?? []), `${from} to ${to}`];
    };
    router = createSite();
    await router.start("/home");
  });

  afterEach(() => {
    router.stop();
  });

  const on = () => router.getState()?.name;

  /** What is thrown in a microtask, for the host to hear. The runner would take it for a failure. */
  const catchThrown = (): string[] => {
    const thrown: string[] = [];

    vi.spyOn(globalThis, "queueMicrotask").mockImplementation((callback) => {
      Promise.resolve()
        .then(callback)
        .catch((error: unknown) => {
          thrown.push((error as Error).message);
        });
    });

    return thrown;
  };

  describe.each<{ view: LeftPagesProps["view"]; around: string[] }>([
    { view: "a <RouteView>", around: ["footer", "header"] },
    {
      view: "a <RouteView> in a page of a <RouteView>",
      around: ["footer", "header", "site"],
    },
    {
      view: "a <RouteView> in a provider of its own",
      around: ["footer", "header"],
    },
    { view: "an {#if} of the app", around: ["footer", "header"] },
    {
      view: "an {#if} of the app in a page of a <RouteView>",
      around: ["footer", "header", "site"],
    },
    { view: "an {#if} of the app for each page", around: ["footer", "header"] },
  ])("$view", ({ view, around }) => {
    const open = (
      at: (moment: string) => void = () => {},
      { duration = 0, hearsAll = hears } = {},
    ): HTMLElement =>
      render(LeftApp, { router, view, duration, at, hears: hearsAll })
        .container;

    /** The components that stay hear each navigation once. */
    const heardAround = (...navigations: string[]) =>
      Object.fromEntries(around.map((name) => [name, navigations]));

    it.each(AS_IT_IS_CREATED)(
      "the next page sends the visitor on from its %s",
      async (moment) => {
        const container = open((now) => {
          if (now === moment) {
            void router.navigate("site.login");
          }
        });

        await router.navigate("site.account");
        await settled();

        expect(on()).toBe("site.login");
        expect(container.textContent.trim()).toBe("login");
        expect(heard).toStrictEqual({
          home: ["home to account"],
          ...heardAround("home to account", "account to login"),
        });
      },
    );

    // Svelte runs the blocks that a write of an effect has marked right after that effect.
    it("the next page, opened by an $effect of the app, sends the visitor on from its script", async () => {
      await router.navigate("site.terms");

      const { rerender } = render(LeftApp, {
        router,
        view,
        duration: 0,
        at: (now: string) => {
          if (now === "script") {
            void router.navigate("site.login");
          }
        },
        hears,
      });

      await rerender({ opens: "site.account" });
      await settled();

      expect(on()).toBe("site.login");
      expect(heard).toStrictEqual({
        terms: ["terms to account"],
        ...heardAround("terms to account", "account to login"),
      });
    });

    describe("while the page plays its out:", () => {
      it("the visitor follows a link of the next one", async () => {
        playAnimations();

        const container = open(undefined, { duration: 1 });

        await router.navigate("site.account");
        await settled();

        expect(container.textContent).toContain("home");

        void router.navigate("site.login");
        await settled();

        expect(on()).toBe("site.login");
        expect(heard).toStrictEqual({
          home: ["home to account"],
          account: ["account to login"],
          ...heardAround("home to account", "account to login"),
        });
      });

      it("the next one sends the visitor on from an $effect, and breaks in it", async () => {
        playAnimations();

        const thrown = catchThrown();

        open(
          (now) => {
            if (now === "$effect") {
              void router.navigate("site.login");

              throw new Error("no such account");
            }
          },
          { duration: 1 },
        );
        await router.navigate("site.account");
        await settled();

        expect(thrown).toStrictEqual([
          expect.stringMatching(/^no such account/),
        ]);
        expect(on()).toBe("site.login");
        expect(heard).toStrictEqual({
          home: ["home to account"],
          account: ["account to login"],
          ...heardAround("home to account", "account to login"),
        });
      });
    });

    it.each([
      { whose: "home", from: "site.home", to: "site.account" },
      { whose: "footer", from: "site.account", to: "site.login" },
    ])(
      "$whose holds the visitor for as long as it asks to",
      async ({ whose, from, to }) => {
        let letGo = (): void => {};

        open(
          (now) => {
            if (now === "script") {
              void router.navigate("site.login");
            }
          },
          {
            hearsAll: (name, _route, nextRoute) =>
              name === whose && nextRoute.name === to
                ? new Promise<void>((resolve) => {
                    letGo = resolve;
                  })
                : undefined,
          },
        );
        void router.navigate("site.account");
        await settled();

        expect(on()).toBe(from);

        letGo();
        await settled();

        expect(on()).toBe("site.login");
      },
    );

    it("two navigations in one task are over at once, as no handler asks to wait", async () => {
      await router.navigate("site.terms");
      open();
      void router.navigate("site.login");
      void router.navigate("site.home");

      expect(on()).toBe("site.home");
      expect(heard).toMatchObject(
        heardAround("terms to login", "login to home"),
      );
    });

    it("a component that stays hears the exit from a 404 shown twice", async () => {
      open();
      router.navigateToNotFound("/nowhere");
      router.navigateToNotFound("/nowhere");
      await settled();
      heard = {};
      await router.navigate("site.login");

      expect(heard.footer).toStrictEqual(["@@router/UNKNOWN_ROUTE to login"]);
    });

    it("a page hears its exit as a log-out takes its route away", async () => {
      await router.navigate("site.terms");
      open();
      // The router puts a 404 in the place of the route, and asks no handler.
      getRoutesApi(router).replace(SIGNED_OUT);
      await router.navigate("site.login");

      expect(on()).toBe("site.login");
      expect(heard.terms).toStrictEqual(["@@router/UNKNOWN_ROUTE to login"]);
    });
  });

  it("a component that Svelte has yet to come to hears no navigation that another has replaced", async () => {
    render(LeftApp, {
      router,
      view: "an {#if} of the app",
      duration: 0,
      at: (now) => {
        if (now === "script") {
          router.navigate("site.login").catch(() => {});
          void router.navigate("site.terms");
        }
      },
      hears,
    });
    await router.navigate("site.account");
    await settled();

    expect(on()).toBe("site.terms");
    expect(heard.footer).toStrictEqual(["home to account", "account to terms"]);
  });

  // The block of the 404 comes behind that of the page, and draws it in the same round.
  it("a page that has shown the 404 from its script hears no exit from the 404", async () => {
    render(LeftApp, {
      router,
      view: "an {#if} of the app for each page",
      duration: 0,
      at: (now) => {
        if (now === "script") {
          router.navigateToNotFound("/account");
        } else if (now === "onMount of the 404") {
          void router.navigate("site.login");
        }
      },
      hears,
    });
    await router.navigate("site.account");
    await settled();

    // The router asks no handler as the 404 takes the place of a page.
    const around = ["home to account", "@@router/UNKNOWN_ROUTE to login"];

    expect(on()).toBe("site.login");
    expect(heard).toStrictEqual({
      home: ["home to account"],
      header: around,
      footer: around,
    });
  });

  it("a component that stays may change its own state, though an $effect of the next page sends the visitor on", async () => {
    const { container } = render(LeftApp, {
      router,
      view: "a <RouteView>",
      duration: 0,
      at: (now) => {
        if (now === "$effect") {
          void router.navigate("site.login");
        }
      },
      // It plays an animation of its own, so the page and its effect are there yet.
      hears: async (whose, route, nextRoute) => {
        void hears(whose, route, nextRoute);
        await settled();
      },
    });

    await router.navigate("site.account");
    await vi.waitFor(() => {
      expect(on()).toBe("site.login");
    });

    expect(heard.header).toStrictEqual(["home to account", "account to login"]);
    expect(
      container.querySelector<HTMLElement>("[data-exits]")?.dataset.exits,
    ).toBe("2");
  });

  describe("a page that the session chooses, though the session ends in the same task", () => {
    const signOut = async (
      at: (moment: string) => void = () => {},
    ): Promise<HTMLElement> => {
      const { container } = render(LeftSessionApp, { router, at, hears });

      container.querySelector("button")?.click();
      await settled();

      return container;
    };

    it("hears its exit", async () => {
      const container = await signOut();

      expect(container.textContent.trim()).toBe("account");
      expect(heard).toStrictEqual({ dashboard: ["home to account"] });

      await router.navigate("site.home");
      await settled();

      // The session has ended.
      expect(container.textContent.trim()).toBe("landing");
    });

    // The view is not told of it: a tab of the page is of a view in the page.
    it("hears its exit from a tab in it", async () => {
      await router.navigate("site.home.drafts");
      await signOut();

      expect(on()).toBe("site.account");
      expect(heard).toStrictEqual({
        dashboard: ["home.drafts to account"],
        drafts: ["home.drafts to account"],
      });
    });

    it("hears its exit after a change of its tab", async () => {
      const { container } = render(LeftSessionApp, {
        router,
        at: () => {},
        hears,
      });

      await router.navigate("site.home.drafts");
      await settled();
      container.querySelector("button")?.click();
      await settled();

      expect(on()).toBe("site.account");
      expect(heard).toStrictEqual({
        dashboard: ["home to home.drafts", "home.drafts to account"],
        drafts: ["home.drafts to account"],
      });
    });

    // The app gives the page no more by the time that the visitor leaves it.
    it("hears its exit right after a change of its params", async () => {
      await router.navigate("site.order", { id: "1" });

      const { container } = render(LeftSessionApp, {
        router,
        at: () => {},
        hears,
      });

      void router.navigate("site.order", { id: "2" });
      container.querySelector("button")?.click();
      await settled();

      expect(on()).toBe("site.account");
      expect(heard).toStrictEqual({ order: ["order to account"] });
    });

    it("hears its exit right after a reload, on the route of the view itself", async () => {
      await router.navigate("site");

      const { container } = render(LeftSessionApp, {
        router,
        at: () => {},
        hears,
      });

      void router.navigate("site", {}, {}, { reload: true });
      container.querySelector("button")?.click();
      await settled();

      expect(on()).toBe("site.account");
      expect(heard).toStrictEqual({ dashboard: ["site to account"] });
    });

    it("hears its exit from a route under its own", async () => {
      await router.navigate("site.order", { id: "1" });

      const { container } = render(LeftSessionApp, {
        router,
        at: () => {},
        hears,
      });

      await router.navigate("site.order.lines", { id: "1" });
      await settled();
      container.querySelector("button")?.click();
      await settled();

      expect(on()).toBe("site.account");
      expect(heard).toStrictEqual({
        order: ["order to order.lines", "order.lines to account"],
      });
    });

    it("hears its exit, though the role gave the pages to the view", async () => {
      const { container } = render(LeftRolesApp, { router, hears });

      container.querySelector("button")?.click();
      await router.navigate("site.terms");
      await settled();
      void router.navigate("site.account");
      container.querySelector("button")?.click();
      await settled();

      expect(on()).toBe("site.login");
      expect(container.textContent.trim()).toBe("signed out");
      expect(heard).toStrictEqual({
        form: ["terms to account", "account to login"],
      });
    });

    // The application opens at its URL.
    it("may end the session itself as it opens", async () => {
      await router.navigate("site.session.end");

      const { container } = render(LeftSessionApp, {
        router,
        at: () => {},
        hears,
      });

      await settled();

      expect(on()).toBe("site.account");
      expect(container.textContent.trim()).toBe("account");
    });

    // What the app gives to a view may not stand it.
    it("holds no visitor by what its own views are given", async () => {
      await router.navigate("site.home.drafts");

      const container = await signOut((now) => {
        if (now === "script") {
          void router.navigate("site.login");
        }
      });

      expect(on()).toBe("site.login");
      expect(container.textContent.trim()).toBe("login");
      expect(heard).toStrictEqual({
        dashboard: ["home.drafts to account"],
        drafts: ["home.drafts to account"],
      });
    });
  });

  it("a page of two routes hears the exit from either in one task", async () => {
    const { container } = render(LeftRolesApp, { router, hears });

    container.querySelector("button")?.click();
    await router.navigate("site.terms");
    await settled();
    void router.navigate("site.account");
    void router.navigate("site.login");
    await settled();

    expect(container.textContent.trim()).toBe("login");
    expect(heard).toStrictEqual({
      form: ["terms to account", "account to login"],
    });
  });

  it.each([
    "a <RouteView>",
    "a <RouteView> in a page of a <RouteView>",
    "a <RouteView> in a provider of its own",
  ] as const)(
    "%s: a page that sends the visitor on from an effect ahead of its mount, as it reads the route, never mounts",
    async (view) => {
      const at = vi.fn();

      // What an arrow function around a `push()` gives: the router does not wait for it.
      render(LeftGuardApp, {
        router,
        view,
        at,
        hears: (...exit) => {
          void hears(...exit);

          return 1 as never;
        },
      });
      await router.navigate("site.account");
      await settled();

      const around = ["home to account", "account to login"];

      expect(on()).toBe("site.login");
      expect(at).not.toHaveBeenCalled();
      expect(heard).toStrictEqual({ header: around, footer: around });
    },
  );

  it("a page of the app's own {#if} hears its exit alone, though one <RouteView> closes and another opens", async () => {
    render(LeftMixedApp, {
      router,
      at: (now) => {
        if (now === "script") {
          void router.navigate("site.login");
        }
      },
      hears,
    });
    await router.navigate("site.account");
    await settled();

    expect(on()).toBe("site.login");
    expect(heard).toStrictEqual({ home: ["home to account"] });
  });

  it("a page of a <RouteView> that closes hears its exit alone, though another one opens the next page", async () => {
    // The page is there for as long as its `out:` plays.
    playAnimations();
    render(LeftClosingApp, {
      router,
      at: (now) => {
        if (now === "script") {
          void router.navigate("site.login");
        }
      },
      hears,
    });
    await router.navigate("site.account");
    await settled();

    expect(on()).toBe("site.login");
    expect(heard).toStrictEqual({ home: ["home to account"] });
  });

  describe("a component that the app shows for the route, beside a <RouteView>", () => {
    it.each([
      ["", 0],
      [", though it plays its out:", 1],
    ])("does not hold the visitor once it has left%s", async (_, duration) => {
      playAnimations();
      render(LeftBesideApp, {
        router,
        duration,
        at: (now) => {
          if (now === "script") {
            void router.navigate("site.login");
          }
        },
        hears,
      });
      await router.navigate("site.account");
      await settled();

      expect(on()).toBe("site.login");
      // The view has its next page at once, and nothing tells yet that this one goes.
      expect(heard).toStrictEqual({
        home: ["home to account", "account to login"],
      });
    });

    it("hears no other exit while it plays its out:", async () => {
      playAnimations();

      const { container } = render(LeftBesideApp, {
        router,
        duration: 1,
        at: () => {},
        hears,
      });

      await router.navigate("site.account");
      await settled();

      expect(container.textContent).toContain("home");

      await router.navigate("site.login");

      expect(heard).toStrictEqual({
        home: ["home to account"],
        account: ["account to login"],
      });
    });
  });

  describe("a component that Svelte creates while its page plays the out:", () => {
    // For a chunk or data that has come late.
    it("hears the exit once the visitor is back", async () => {
      let arrive = (): void => {};

      playAnimations();
      render(LeftLateApp, {
        router,
        chunk: new Promise<void>((resolve) => {
          arrive = resolve;
        }),
        hears,
      });
      await router.navigate("site.login");
      await settled();
      arrive();
      await settled();
      await router.navigate("site.home");
      await settled();
      await router.navigate("site.login");
      await settled();

      expect(heard).toStrictEqual({ home: ["home to login"] });
    });
  });

  const toLogin = (): void => {
    void router.navigate("site.login");
  };

  it.each([
    {
      view: "a <RouteView>" as const,
      whose: "the visitor",
      inScript: () => {},
      after: toLogin,
    },
    {
      view: "a <RouteView>" as const,
      whose: "the page itself, from its script",
      inScript: toLogin,
      after: () => {},
    },
    {
      view: "an {#if} of the app" as const,
      whose: "the visitor",
      inScript: () => {},
      after: toLogin,
    },
  ])(
    "$view: a component that stays hears the exit from a page that has broken as it opened, made by $whose",
    async ({ view, inScript, after }) => {
      const thrown = catchThrown();

      await router.navigate("site.terms");
      render(LeftApp, {
        router,
        view,
        duration: 0,
        at: (now) => {
          if (now === "script") {
            inScript();

            throw new Error("no such account");
          }
        },
        hears,
      });
      await router.navigate("site.account");
      await settled();

      expect(thrown).toStrictEqual([expect.stringMatching(/^no such account/)]);

      after();
      await settled();

      expect(on()).toBe("site.login");
      expect(heard.footer).toStrictEqual([
        "terms to account",
        "account to login",
      ]);
    },
  );

  it("the section of a 404 is asked about the exit from its own page alone", async () => {
    router.navigateToNotFound("/nowhere");
    render(LeftSectionsApp, {
      router,
      at: (now) => {
        if (now === "script") {
          void router.navigate("site.login");
        }
      },
      hears,
    });
    await router.navigate("site.account");
    await settled();

    expect(on()).toBe("site.login");
    expect(heard).toStrictEqual({
      "@@router/UNKNOWN_ROUTE": ["@@router/UNKNOWN_ROUTE to account"],
    });
  });

  it.each(["the adapter", "the app"] as const)(
    "a widget on a page hears the navigations of a router of its own, in a provider of %s",
    async (providerOf) => {
      const widgetRouter = createSite();

      playAnimations();
      await widgetRouter.start("/account");
      render(LeftWidgetApp, {
        router,
        widgetRouter,
        providerOf,
        duration: 1,
        at: () => {},
        hears,
      });
      await widgetRouter.navigate("site.login");

      // The page plays its `out:` with the widget on it.
      await router.navigate("site.account");
      await settled();
      await widgetRouter.navigate("site.home");
      widgetRouter.stop();

      expect(heard).toStrictEqual({
        widget: ["account to login", "login to home"],
      });
    },
  );

  it("a widget on a page, in a provider of its own for the same router, hears the exit from the page alone", async () => {
    render(LeftWidgetApp, {
      router,
      widgetRouter: router,
      providerOf: "the adapter",
      at: (now) => {
        if (now === "script") {
          void router.navigate("site.login");
        }
      },
      hears,
    });
    await router.navigate("site.account");
    await settled();

    expect(on()).toBe("site.login");
    expect(heard).toStrictEqual({ widget: ["home to account"] });
  });

  it("in a provider of the app's own a page hears its exit alone, and what is around it each one", async () => {
    render(LeftOwnApp, {
      router,
      at: (now) => {
        if (now === "script") {
          void router.navigate("site.login");
        }
      },
      hears,
    });
    await router.navigate("site.account");
    await settled();

    expect(on()).toBe("site.login");
    expect(heard).toStrictEqual({
      home: ["home to account"],
      header: ["home to account", "account to login"],
    });
  });
});
