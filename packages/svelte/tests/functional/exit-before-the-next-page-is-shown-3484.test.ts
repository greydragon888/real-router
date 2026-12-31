import { createRouter, UNKNOWN_ROUTE } from "@real-router/core";
import { getRoutesApi } from "@real-router/core/api";
import { render, screen } from "@testing-library/svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import LeftApp from "../helpers/LeftApp.svelte";
import LeftFormApp from "../helpers/LeftFormApp.svelte";
import LeftRolesApp from "../helpers/LeftRolesApp.svelte";
import LeftSectionsApp from "../helpers/LeftSectionsApp.svelte";
import LeftSidebarApp from "../helpers/LeftSidebarApp.svelte";
import LeftWidgetApp from "../helpers/LeftWidgetApp.svelte";

import type { Hears, LeftPagesProps } from "../helpers";
import type { Router } from "@real-router/core";

// Svelte shows the next page in a microtask of its own, and the router may leave that
// page before it: a listener that has registered ahead of the provider defers its
// redirect by a microtask too, and its own comes first. The page on the screen is the
// one before, which has had its exit (#3484).

const LOGIN = { name: "login", path: "/login" };

describe("the exit of a page before the next one is shown (#3484)", () => {
  let router: Router;
  /** Whose handler has run, and for which navigations. */
  let heard: Record<string, string[]>;
  let hears: Hears;

  beforeEach(async () => {
    heard = {};
    hears = (whose, route, nextRoute) => {
      const [from, to] = [route, nextRoute].map(({ name }) =>
        name.replace("site.", "").replace(UNKNOWN_ROUTE, "404"),
      );

      heard[whose] = [...(heard[whose] ?? []), `${from} to ${to}`];
    };
    router = createRouter([
      {
        name: "site",
        path: "/",
        children: [
          { name: "home", path: "/home" },
          { name: "account", path: "/account" },
          { name: "terms", path: "/terms" },
          LOGIN,
        ],
      },
      { name: "help", path: "/help" },
    ]);
    await router.start("/home");
  });

  afterEach(() => {
    router.dispose();
  });

  const go = (name: string): void => {
    void router.navigate(name).catch(() => {});
  };

  /** What a listener of the app does, one that has registered before it renders. */
  const sendOn = (from: string, to: string): void => {
    router.subscribe(({ route }) => {
      if (route.name === from) {
        queueMicrotask(() => {
          go(to);
        });
      }
    });
  };

  /** Svelte has shown the route by the next task. */
  const shown = () => new Promise((resolve) => setTimeout(resolve));

  /** The page `home` plays its exit in its own markup, and says when it is over. */
  const open = async (view: LeftPagesProps["view"]): Promise<void> => {
    render(LeftApp, { router, view, duration: 0, at: () => {}, hears });
    await shown();
  };

  const on = () => router.getState()?.name;

  const comesTo = (name: string) =>
    vi.waitFor(() => {
      expect(on()).toBe(name);
    });

  /** The components that stay hear each navigation. */
  const around = (...navigations: string[]) => ({
    header: navigations,
    footer: navigations,
  });

  it("a page hears its own alone, and what is around the view hears each one", async () => {
    sendOn("site.account", "site.login");
    await open("a <RouteView>");
    go("site.account");

    await comesTo("site.login");

    expect(heard).toStrictEqual({
      home: ["home to account"],
      ...around("home to account", "account to login"),
    });
  });

  it.each([
    [
      "replace()",
      () => {
        getRoutesApi(router).replace([
          { name: "site", path: "/", children: [LOGIN] },
        ]);
      },
    ],
    [
      "navigateToNotFound()",
      () => {
        router.navigateToNotFound("/nowhere");
      },
    ],
  ])(
    "a page hears its own once %s has taken its route away, and holds the visitor no longer than it is there",
    async (_call, takeAway) => {
      await open("a <RouteView>");
      takeAway();
      go("site.login");

      expect(on()).toBe(UNKNOWN_ROUTE);

      await comesTo("site.login");

      expect(heard).toStrictEqual({
        home: ["404 to login"],
        ...around("404 to login"),
      });
    },
  );

  it.each([
    "an {#if} of the app",
    "an {#if} of the app for each page",
  ] as const)(
    "a page under %s does not hold the visitor once it has gone",
    async (view) => {
      sendOn("site.account", "site.login");
      await open(view);
      go("site.account");

      await comesTo("site.login");

      expect(heard).toStrictEqual({
        home: ["home to account", "account to login"],
        ...around("home to account", "account to login"),
      });
    },
  );

  it("a section hears what happens in it, its own, and that the visitor is sent back", async () => {
    await router.navigate("site.terms");
    await open("a <RouteView> in a page of a <RouteView>");
    go("site.account");
    go("help");
    go("site.login");

    await comesTo("site.login");

    expect(heard).toStrictEqual({
      terms: ["terms to account"],
      site: ["terms to account", "account to help", "help to login"],
      ...around("terms to account", "account to help", "help to login"),
    });
  });

  it("a form that the next page has too hears the exit from its own page alone", async () => {
    render(LeftSidebarApp, { router, hears });
    await shown();
    go("site.account");
    go("site.login");

    await comesTo("site.login");

    expect(heard).toStrictEqual({ form: ["home to account"] });
  });

  it.each([
    ["a section", () => {}, { "site.home": ["home to account"] }],
    [
      "a 404",
      () => {
        router.navigateToNotFound("/nowhere");
      },
      { [UNKNOWN_ROUTE]: ["404 to account"] },
    ],
  ])(
    "a page of %s hears its own alone in a view whose node follows the route",
    async (_name, begin, exits) => {
      begin();
      render(LeftSectionsApp, { router, at: () => {}, hears });
      await shown();
      go("site.account");
      go("site.login");

      await comesTo("site.login");

      expect(heard).toStrictEqual(exits);
    },
  );

  it("a page hears that the visitor is sent back to it, and its next exit", async () => {
    await router.navigate("site.terms");
    await open("a <RouteView>");
    go("site.account");
    go("site.terms");
    await shown();
    go("site.login");

    await comesTo("site.login");

    expect(heard).toStrictEqual({
      terms: ["terms to account", "account to terms", "terms to login"],
      ...around("terms to account", "account to terms", "terms to login"),
    });
  });

  // It has played its exit, and what it waits for once more never comes: the router
  // waits until the page goes, and opens a new one.
  it("a page that the visitor is sent back to opens anew, and lets them go on", async () => {
    sendOn("site.account", "site.home");
    await open("a <RouteView>");
    go("site.account");
    await vi.waitFor(() => {
      expect(heard.header).toStrictEqual([
        "home to account",
        "account to home",
      ]);
    });
    await comesTo("site.home");
    await shown();

    expect(screen.getByText("home").className).toBe("");

    go("site.login");

    await comesTo("site.login");

    expect(heard.home).toStrictEqual([
      "home to account",
      "account to home",
      "home to login",
    ]);
  });

  it.each(["the adapter", "the app"] as const)(
    "the router waits for the handler of a component that the app removes, once its route has been shown, in a provider of %s",
    async (providerOf) => {
      let saved = (): void => {};
      const app = {
        router,
        providerOf,
        isOpen: true,
        hears: (_whose: string, { name }: { name: string }) =>
          name === "site.account"
            ? new Promise<void>((resolve) => {
                saved = resolve;
              })
            : undefined,
      };
      const { rerender } = render(LeftFormApp, app);

      await shown();
      go("site.account");
      await shown();
      go("site.login");
      await rerender({ ...app, isOpen: false });
      await shown();

      expect(on()).toBe("site.account");

      saved();

      await comesTo("site.login");
    },
  );

  // An expression of the app throws then, and the view cannot say what it would show.
  it("a page hears each exit once the session that gives its view has ended", async () => {
    render(LeftRolesApp, { router, hears });
    screen.getByText("Sign in").click();
    await router.navigate("site.terms");
    await shown();
    screen.getByText("Sign out").click();
    go("site.account");

    await comesTo("site.account");

    expect(heard).toStrictEqual({
      form: ["terms to login", "login to account"],
    });
  });

  it("a late error of a component that the app has removed refuses nothing, unless its route had been shown", async () => {
    let failed = (_error: Error): void => {};
    const app = {
      router,
      providerOf: "the adapter" as const,
      isOpen: true,
      hears: (_whose: string, { name }: { name: string }) =>
        name === "site.account"
          ? new Promise<void>((_resolve, reject) => {
              failed = reject;
            })
          : undefined,
    };
    const { rerender } = render(LeftFormApp, app);

    await shown();
    go("site.account");
    const navigation = router.navigate("site.login");

    await rerender({ ...app, isOpen: false });
    await shown();
    failed(new Error("not saved"));

    await expect(navigation).resolves.toHaveProperty("name", "site.login");
  });

  it("a widget on the page, in a provider of its own for the same router, hears the exit from the page alone", async () => {
    render(LeftWidgetApp, {
      router,
      widgetRouter: router,
      providerOf: "the adapter",
      at: () => {},
      hears,
    });
    await shown();
    go("site.account");
    go("site.login");

    await comesTo("site.login");

    expect(heard).toStrictEqual({ widget: ["home to account"] });
  });

  it("a widget on the page, with a router of its own, hears each one of that router", async () => {
    const page = router;

    router = createRouter([
      { name: "one", path: "/one" },
      { name: "two", path: "/two" },
      { name: "three", path: "/three" },
    ]);
    await router.start("/one");
    render(LeftWidgetApp, {
      router: page,
      widgetRouter: router,
      providerOf: "the adapter",
      at: () => {},
      hears,
    });
    await shown();
    go("two");
    go("three");

    await comesTo("three");

    expect(heard).toStrictEqual({ widget: ["one to two", "two to three"] });

    page.dispose();
  });
});
