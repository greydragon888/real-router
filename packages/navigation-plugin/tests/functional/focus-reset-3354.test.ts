import { createRouter } from "@real-router/core";
import { getLifecycleApi } from "@real-router/core/api";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { navigationPluginFactory } from "@real-router/navigation-plugin";

import { MockNavigation } from "../helpers/mockNavigation";
import { createMockNavigationBrowser } from "../helpers/testUtils";

import type { Route, Router } from "@real-router/core";

const ORIGIN = "http://localhost";

const task = (): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, 0);
  });

const settle = async (): Promise<void> => {
  for (let i = 0; i < 8; i++) {
    await task();
  }
};

const ROUTES: Route[] = [
  { name: "home", path: "/home" },
  { name: "about", path: "/about" },
  { name: "list", path: "/list?q" },
  { name: "login", path: "/login?from" },
  { name: "step", path: "/step/:id" },
  { name: "old", path: "/old", forwardTo: "about" },
  // Unsaved changes: the page refuses to be left.
  { name: "form", path: "/form", canDeactivate: () => () => false },
  { name: "closed", path: "/closed", canActivate: () => () => false },
  // A guard still waiting for its answer.
  {
    name: "held",
    path: "/held",
    canActivate: () => () => new Promise<boolean>(() => {}),
  },
  // The guard opens the login page.
  {
    name: "admin",
    path: "/admin",
    canActivate: (router) => () => {
      void router.navigate("login");

      return false;
    },
  },
  {
    name: "gate",
    path: "/gate",
    canActivate: (router) => () => {
      void router.navigate("list");

      return false;
    },
  },
  {
    name: "admin-later",
    path: "/admin-later",
    canActivate: (router) => async () => {
      await task();
      void router.navigate("login");

      return false;
    },
  },
  // It takes longer than the user to press the link again.
  {
    name: "admin-slow",
    path: "/admin-slow",
    canActivate: (router) => async () => {
      await task();
      await task();
      await task();
      void router.navigate("login");

      return false;
    },
  },
];

interface Stand {
  readonly router: Router;
  readonly mock: MockNavigation;
}

interface Arc {
  readonly name: string;
  /** The entries there are when the router starts, on the last one. */
  readonly entries: readonly [string, ...string[]];
  /** What the router does before the navigation. */
  readonly lead?: (stand: Stand) => unknown;
  /** The navigation. */
  readonly make: (stand: Stand) => unknown;
  /** The URL the document ends at. */
  readonly lands: string;
}

const routers: Router[] = [];

function stand([first, ...rest]: Arc["entries"]): Stand {
  const mock = new MockNavigation(`${ORIGIN}${first}`);

  mock.deferTraversals();

  for (const path of rest) {
    mock.historyPushState(`${ORIGIN}${path}`);
  }

  const router = createRouter(ROUTES, {
    defaultRoute: "home",
    allowNotFound: true,
  });

  routers.push(router);
  router.usePlugin(
    navigationPluginFactory({}, createMockNavigationBrowser(mock)),
  );

  return { router, mock };
}

const element = (id: string): HTMLElement => {
  const found = document.querySelector<HTMLElement>(`#${id}`);

  if (!found) {
    throw new Error(`no #${id} in the page`);
  }

  return found;
};

/** The `id` of what has the focus, or `body`. */
const focused = (): string | undefined =>
  document.activeElement === document.body
    ? "body"
    : document.activeElement?.id;

/** Makes `arc` with the focus on the field. */
async function perform(arc: Arc): Promise<Stand> {
  const at = stand(arc.entries);

  await at.router.start();
  arc.lead?.(at);
  await settle();

  element("field").focus();
  await arc.make(at);
  await settle();

  return at;
}

/** The navigations the History API makes without touching the focus. */
const STAYS: readonly Arc[] = [
  {
    name: "router.navigate() to another query, as a search field makes it on every input",
    entries: ["/list"],
    make: ({ router }) =>
      router.navigate("list", {}, { q: "c" }, { replace: true }),
    lands: "/list?q=c",
  },
  {
    name: "router.navigate() that ends the write of the one before",
    entries: ["/list"],
    make: ({ router }) => {
      void router.navigate("list", {}, { q: "c" }, { replace: true });
      void router.navigate("list", {}, { q: "ca" }, { replace: true });
    },
    lands: "/list?q=ca",
  },
  {
    name: "router.navigate() to another page",
    entries: ["/home"],
    make: ({ router }) => router.navigate("about"),
    lands: "/about",
  },
  {
    name: "router.navigate() to a fragment, as the scroll spy makes it",
    entries: ["/home"],
    make: ({ router }) =>
      router.navigate(
        "home",
        {},
        {},
        { hash: "section", replace: true, force: true, hashChange: true },
      ),
    lands: "/home#section",
  },
  {
    name: "router.replaceHistoryState()",
    entries: ["/list"],
    make: ({ router }) => {
      router.replaceHistoryState("list", {}, { q: "c" });
    },
    lands: "/list?q=c",
  },
  {
    name: "router.traverseToLast()",
    entries: ["/list"],
    lead: ({ router }) => router.navigate("about"),
    make: ({ router }) => router.traverseToLast("list"),
    lands: "/list",
  },
  {
    name: "Back",
    entries: ["/list", "/list?q=c"],
    make: ({ mock }) => mock.back(),
    lands: "/list",
  },
  {
    name: "Forward",
    entries: ["/list", "/list?q=c"],
    lead: ({ mock }) => mock.back(),
    make: ({ mock }) => mock.forward(),
    lands: "/list?q=c",
  },
  {
    name: "a Back the page refuses",
    entries: ["/home", "/form"],
    make: ({ mock }) => mock.back(),
    lands: "/form",
  },
  {
    name: "a Back onto an entry no route matches",
    entries: ["/nowhere", "/home"],
    make: ({ mock }) => mock.back(),
    lands: "/nowhere",
  },
  {
    name: "a Back onto an entry the router rewrites",
    entries: ["/old", "/home"],
    make: ({ mock }) => mock.back(),
    lands: "/about",
  },
  {
    name: "history.pushState() to another page",
    entries: ["/home"],
    make: ({ mock }) => mock.historyPushState(`${ORIGIN}/about`),
    lands: "/about",
  },
  {
    name: "history.pushState() of the URL the router shows (a history-backed modal)",
    entries: ["/home"],
    make: ({ mock }) => mock.historyPushState(`${ORIGIN}/home`),
    lands: "/home",
  },
  {
    name: "history.replaceState() of the fragment in view, as another scroll spy writes it",
    entries: ["/home"],
    make: ({ mock }) => mock.historyReplaceState(`${ORIGIN}/home#section`),
    lands: "/home#section",
  },
  {
    name: "a link to a fragment no element has, beside an anchor of another name",
    entries: ["/home"],
    lead: () => {
      element("section").innerHTML = '<a name="other">';
    },
    make: ({ mock }) => mock.clickLink(`${ORIGIN}/home#part`, element("link")),
    lands: "/home#part",
  },
  {
    name: "a link to a fragment that only a field is named after",
    entries: ["/home"],
    lead: () => {
      element("field").setAttribute("name", "part");
    },
    make: ({ mock }) => mock.clickLink(`${ORIGIN}/home#part`, element("link")),
    lands: "/home#part",
  },
  {
    name: 'a link with `href="#"` that is a button, pressed again',
    entries: ["/home#"],
    make: ({ mock }) => mock.clickLink(`${ORIGIN}/home#`, element("link")),
    lands: "/home#",
  },
];

/** The navigations the browser makes by loading a document. */
const LOADS: readonly Arc[] = [
  {
    name: "a link to another page",
    entries: ["/home"],
    make: ({ mock }) => mock.clickLink(`${ORIGIN}/about`, element("link")),
    lands: "/about",
  },
  {
    name: "a link to another query of the page",
    entries: ["/list"],
    make: ({ mock }) => mock.clickLink(`${ORIGIN}/list?q=c`, element("link")),
    lands: "/list?q=c",
  },
  {
    name: "a link to a URL the router rewrites",
    entries: ["/home"],
    make: ({ mock }) => mock.clickLink(`${ORIGIN}/old`, element("link")),
    lands: "/about",
  },
  {
    name: "a link a guard refuses",
    entries: ["/home"],
    make: ({ mock }) => mock.clickLink(`${ORIGIN}/closed`, element("link")),
    lands: "/home",
  },
  {
    name: "navigation.navigate()",
    entries: ["/home"],
    make: ({ mock }) => mock.navigate(`${ORIGIN}/about`),
    lands: "/about",
  },
];

/** What the list does as it lands without a query. */
const listLands =
  (act: (at: Stand) => void) =>
  (at: Stand): unknown =>
    at.router.subscribe(({ route }) => {
      if (route.name === "list" && route.search.q === undefined) {
        act(at);
      }
    });

/** Has the list write its URL as it lands without a query. */
const listWrites = (write: (at: Stand) => void): ((at: Stand) => unknown) =>
  listLands((at) => {
    queueMicrotask(() => {
      write(at);
    });
  });

/** Those another navigation ends before the browser has reset the focus. */
const ENDED: readonly Arc[] = [
  {
    name: "a link whose guard opens another page",
    entries: ["/home"],
    make: ({ mock }) => mock.clickLink(`${ORIGIN}/admin`, element("link")),
    lands: "/login",
  },
  {
    name: "a link whose guard opens another page after a wait",
    entries: ["/home"],
    make: ({ mock }) =>
      mock.clickLink(`${ORIGIN}/admin-later`, element("link")),
    lands: "/login",
  },
  {
    name: "a link the user presses again while its guard waits, which then opens another page",
    entries: ["/home"],
    make: ({ mock }) => {
      const press = (): unknown =>
        mock.clickLink(`${ORIGIN}/admin-slow`, element("link"));

      press();

      return mock.byUser(press);
    },
    lands: "/login",
  },
  {
    name: "a link of a menu that gives the focus back to its button, whose guard opens another page after a wait",
    entries: ["/home"],
    make: ({ mock }) => {
      element("link").focus();
      mock.clickLink(`${ORIGIN}/admin-later`, element("link"));
      element("field").focus();
    },
    lands: "/login",
  },
  {
    name: "a link of a menu that gives the focus back to its button as the page lands and writes its URL",
    entries: ["/home"],
    lead: listLands(({ router }) => {
      element("field").focus();
      router.replaceHistoryState("list", {}, { q: "all" });
    }),
    make: ({ mock }) => {
      element("link").focus();
      mock.clickLink(`${ORIGIN}/list`, element("link"));
    },
    lands: "/list?q=all",
  },
  {
    name: "a link to a page that focuses its heading and opens the next page of its route",
    entries: ["/home"],
    lead: ({ router }) =>
      router.subscribe(({ route }) => {
        if (route.params.id === "1") {
          element("heading").focus();
          queueMicrotask(() => {
            void router.navigate("step", { id: "2" }, {}, { replace: true });
          });
        }
      }),
    make: ({ mock }) => mock.clickLink(`${ORIGIN}/step/1`, element("link")),
    lands: "/step/2",
  },
  {
    name: "a link to a page that calls router.replaceHistoryState() as it lands",
    entries: ["/home"],
    lead: listWrites(({ router }) => {
      router.replaceHistoryState("list", {}, { q: "all" });
    }),
    make: ({ mock }) => mock.clickLink(`${ORIGIN}/list`, element("link")),
    lands: "/list?q=all",
  },
  {
    name: "a link whose guard opens a page that calls router.replaceHistoryState() as it lands",
    entries: ["/home"],
    lead: listWrites(({ router }) => {
      router.replaceHistoryState("list", {}, { q: "all" });
    }),
    make: ({ mock }) => mock.clickLink(`${ORIGIN}/gate`, element("link")),
    lands: "/list?q=all",
  },
  {
    name: "a link to a page that calls history.replaceState() as it lands",
    entries: ["/home"],
    lead: listWrites(({ mock }) => {
      mock.historyReplaceState(`${ORIGIN}/list?q=all`);
    }),
    make: ({ mock }) => mock.clickLink(`${ORIGIN}/list`, element("link")),
    lands: "/list?q=all",
  },
  {
    name: "a link to a page that writes its URL twice as it lands",
    entries: ["/home"],
    lead: listWrites(({ router }) => {
      router.replaceHistoryState("list", {}, { q: "some" });
      router.replaceHistoryState("list", {}, { q: "all" });
    }),
    make: ({ mock }) => mock.clickLink(`${ORIGIN}/list`, element("link")),
    lands: "/list?q=all",
  },
  {
    name: "a link to a URL the router rewrites, in a browser without precommit handlers",
    entries: ["/home"],
    lead: ({ mock }) => {
      mock.disablePrecommit();
    },
    make: ({ mock }) => mock.clickLink(`${ORIGIN}/old`, element("link")),
    lands: "/about",
  },
];

/**
 * browser-plugin moves no focus: the History API does not, and a navigation
 * the router does not make loads a document, which opens with the focus on its
 * first `autofocus` element or on its `<body>`. The Navigation API moves it
 * there after every navigation the plugin intercepts, unless the intercept
 * says `focusReset: "manual"`.
 */
describe("the focus ends where browser-plugin leaves it (#3354)", () => {
  beforeEach(() => {
    document.body.innerHTML =
      '<h1 id="heading" tabindex="-1">list</h1><input id="field"><a id="link" href="/">link</a><section id="section"></section>';
  });

  afterEach(() => {
    for (const router of routers) {
      router.stop();
    }

    routers.length = 0;
    document.body.innerHTML = "";
  });

  describe("a navigation that stays in the document leaves it where it is", () => {
    it.each(STAYS)("$name", async (arc) => {
      const { mock } = await perform(arc);

      expect(focused()).toBe("field");
      expect(mock.currentUrl).toBe(`${ORIGIN}${arc.lands}`);
    });

    it("router.start() on a URL the router rewrites", async () => {
      const { router, mock } = stand(["/old"]);

      element("field").focus();
      await router.start();
      await settle();

      expect(focused()).toBe("field");
      expect(mock.currentUrl).toBe(`${ORIGIN}/about`);
    });
  });

  describe("a navigation that would load a document resets it as the load does", () => {
    it.each(LOADS)("$name: to the <body>", async (arc) => {
      const { mock } = await perform(arc);

      expect(focused()).toBe("body");
      expect(mock.currentUrl).toBe(`${ORIGIN}${arc.lands}`);
    });

    it.each(LOADS)("$name: to the element with autofocus", async (arc) => {
      document.body.insertAdjacentHTML(
        "beforeend",
        '<input id="first" autofocus><input id="second" autofocus>',
      );

      await perform(arc);

      expect(focused()).toBe("first");
    });

    it("unless a listener of the app has asked to leave it before the plugin's", async () => {
      const { router, mock } = stand(["/home"]);

      mock.addEventListener("navigate", (event: NavigateEvent) => {
        event.intercept({ focusReset: "manual" });
      });
      await router.start();

      element("field").focus();
      mock.clickLink(`${ORIGIN}/about`, element("link"));
      await settle();

      expect(focused()).toBe("field");
      expect(mock.currentUrl).toBe(`${ORIGIN}/about`);
    });
  });

  describe("a navigation that ends one of those before its reset makes the reset instead", () => {
    it.each(ENDED)("$name", async (arc) => {
      const { mock } = await perform(arc);

      expect(focused()).toBe("body");
      expect(mock.currentUrl).toBe(`${ORIGIN}${arc.lands}`);
    });

    it("a link to a URL the router rewrites, while the router starts", async () => {
      const { router, mock } = stand(["/held"]);

      router.start().catch(() => undefined);
      await settle();

      element("field").focus();
      mock.clickLink(`${ORIGIN}/old`, element("link"));
      await settle();

      expect(focused()).toBe("body");
      expect(mock.currentUrl).toBe(`${ORIGIN}/about`);
    });
  });

  describe("what ends one of those and starts no page of its own leaves the focus", () => {
    /** Holds a link, ends it, and answers where the focus is then and after the next navigation. */
    async function endedBy(
      by: (at: Stand, home: string) => unknown,
    ): Promise<{ ended: string | undefined; next: string | undefined }> {
      const at = stand(["/home"]);
      const [home] = at.mock.entries();

      await at.router.start();

      element("field").focus();
      at.mock.clickLink(`${ORIGIN}/held`, element("link"));
      await task();
      by(at, home.key);
      await settle();

      expect(at.mock.currentUrl).toBe(`${ORIGIN}/home`);

      const focus = focused();

      element("field").focus();
      await at.router.navigate("list");
      await settle();

      return { ended: focus, next: focused() };
    }

    it("a Back", async () => {
      await expect(
        endedBy(({ mock }, home) => mock.traverseTo(home)),
      ).resolves.toStrictEqual({ ended: "field", next: "field" });
    });

    it("a download", async () => {
      await expect(
        endedBy(({ mock }) => {
          mock.download(`${ORIGIN}/file.pdf`);
        }),
      ).resolves.toStrictEqual({ ended: "field", next: "field" });
    });
  });

  describe("with a second router on the page, a guard's redirect resets it too", () => {
    const bundle = { createRouter, navigationPluginFactory };

    /** The packages evaluated once more, as a second bundle of the page has them. */
    async function loadCopy(): Promise<typeof bundle> {
      vi.resetModules();

      const core = await import("@real-router/core");
      const plugin = await import("@real-router/navigation-plugin");

      expect(plugin.navigationPluginFactory).not.toBe(navigationPluginFactory);

      return { ...core, ...plugin };
    }

    it.each([
      { name: "of the same bundle", load: () => bundle },
      { name: "of a bundle of its own", load: loadCopy },
    ])("$name", async ({ load }) => {
      const copy = await load();
      const { router, mock } = stand(["/home"]);
      const second = copy.createRouter([{ name: "widget", path: "/widget" }], {
        allowNotFound: true,
      });

      routers.push(second);
      second.usePlugin(
        copy.navigationPluginFactory({}, createMockNavigationBrowser(mock)),
      );
      await router.start();
      await second.start();

      element("field").focus();
      mock.clickLink(`${ORIGIN}/admin`, element("link"));
      await settle();

      expect(focused()).toBe("body");
      expect(mock.currentUrl).toBe(`${ORIGIN}/login`);
    });
  });

  describe("the reset comes once", () => {
    it.each([...LOADS, ...ENDED])(
      "$name: the next navigation leaves the focus where it is",
      async (arc) => {
        const { router } = await perform(arc);

        element("field").focus();
        await router.navigate("list", {}, { q: "next" }, { replace: true });
        await settle();

        expect(focused()).toBe("field");
      },
    );

    it("a link refused after a dialog has given the focus back: the return leaves it there", async () => {
      const { router, mock } = stand(["/home"]);
      let answer: (leave: boolean) => void = () => {};

      getLifecycleApi(router).addDeactivateGuard(
        "home",
        () => () =>
          new Promise((resolve) => {
            answer = resolve;
          }),
      );
      await router.start();

      element("link").focus();
      mock.clickLink(`${ORIGIN}/about`, element("link"));
      await settle();
      element("field").focus();
      element("link").focus();
      answer(false);
      await settle();

      expect(focused()).toBe("link");
      expect(mock.currentUrl).toBe(`${ORIGIN}/home`);
    });
  });

  // The browser scrolls to the element and moves the focus there; the mock
  // scrolls without a focus, as Firefox does from the second fragment on in a
  // navigation the plugin intercepts. There the reset takes it off the link.
  it.each([
    { from: "/home", to: "section", target: '<p id="section">' },
    { from: "/home#section", to: "section", target: '<p id="section">' },
    { from: "/home", to: "%D1%82", target: '<p id="т">' },
    { from: "/home", to: "%D1%82", target: '<p id="%D1%82">' },
    { from: "/home", to: "top", target: '<a name="top">' },
  ])(
    "a link from $from to #$to, the fragment of $target, resets it",
    async ({ from, to, target }) => {
      const { router, mock } = stand([from]);

      element("section").innerHTML = target;
      await router.start();

      element("link").focus();
      mock.clickLink(`${ORIGIN}/home#${to}`, element("link"));
      await settle();

      expect(focused()).toBe("body");
      expect(mock.currentUrl).toBe(`${ORIGIN}/home#${to}`);
    },
  );
});

describe("MockNavigation follows the browsers measured for #3354: the focus reset, the abort", () => {
  const listen = (
    mock: MockNavigation,
    options: (event: NavigateEvent) => NavigationInterceptOptions,
  ): void => {
    mock.addEventListener("navigate", (event: NavigateEvent) => {
      event.intercept(options(event));
    });
  };
  const handler = (): Promise<void> => Promise.resolve();

  beforeEach(() => {
    document.body.innerHTML = '<input id="field"><input id="other">';
    element("field").focus();
  });

  afterEach(() => {
    document.body.innerHTML = "";
  });

  it.each([
    { asked: ["manual", "after-transition"], focus: "body" },
    { asked: ["after-transition", "manual"], focus: "field" },
    { asked: ["manual", undefined], focus: "field" },
  ] as const)(
    "the last `intercept()` that names `focusReset` decides: $asked",
    async ({ asked, focus }) => {
      const mock = new MockNavigation(`${ORIGIN}/home`);

      for (const focusReset of asked) {
        listen(mock, () => ({ handler, ...(focusReset && { focusReset }) }));
      }

      await mock.navigate(`${ORIGIN}/about`).finished;

      expect(focused()).toBe(focus);
    },
  );

  it("a rejected handler has the focus reset", async () => {
    const mock = new MockNavigation(`${ORIGIN}/home`);

    listen(mock, () => ({
      handler: () => Promise.reject(new Error("refused")),
    }));

    await expect(mock.navigate(`${ORIGIN}/about`).finished).rejects.toThrow(
      "refused",
    );

    expect(focused()).toBe("body");
  });

  it("a focus that moves meanwhile stays, back where it was included", async () => {
    const mock = new MockNavigation(`${ORIGIN}/home`);

    listen(mock, () => ({
      handler: () => {
        element("other").focus();
        element("field").focus();

        return Promise.resolve();
      },
    }));
    await mock.navigate(`${ORIGIN}/about`).finished;

    expect(focused()).toBe("field");
  });

  it("a navigation another one has aborted resets nothing", async () => {
    const mock = new MockNavigation(`${ORIGIN}/home`);

    listen(mock, (event) => ({
      handler,
      ...(event.info === "last" && { focusReset: "manual" }),
    }));
    mock.navigate(`${ORIGIN}/about`);
    await mock.navigate(`${ORIGIN}/list`, { info: "last" }).finished;
    await settle();

    expect(focused()).toBe("field");
  });

  it("what the abort of a running navigation queues runs before the event of the traversal that aborts it", async () => {
    const mock = new MockNavigation(`${ORIGIN}/home`);
    const [home] = mock.entries();
    const seen: string[] = [];

    mock.deferTraversals();
    listen(mock, (event) => {
      seen.push(event.navigationType);
      event.signal.addEventListener("abort", () => {
        seen.push("abort");
        queueMicrotask(() => {
          seen.push("microtask");
        });
      });

      return {
        handler: () =>
          event.navigationType === "push"
            ? new Promise<undefined>(() => {})
            : Promise.resolve(),
      };
    });
    mock.navigate(`${ORIGIN}/about`);
    await mock.traverseTo(home.key).finished;

    expect(seen).toStrictEqual(["push", "abort", "microtask", "traverse"]);
  });
});
