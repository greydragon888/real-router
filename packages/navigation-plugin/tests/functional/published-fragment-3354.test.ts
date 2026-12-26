import { createRouter } from "@real-router/core";
import { getLifecycleApi } from "@real-router/core/api";
import { afterEach, describe, expect, it, vi } from "vitest";

import { navigationPluginFactory } from "@real-router/navigation-plugin";

import { MockNavigation } from "../helpers/mockNavigation";
import { createMockNavigationBrowser } from "../helpers/testUtils";

import type { Router } from "@real-router/core";
import type { NavigationBrowser } from "@real-router/navigation-plugin";

/**
 * The fragment the router publishes, `state.context.url.hash`, once a
 * navigation of the browser reaches the page it shows. One that changes the
 * fragment of the entry the router stands on publishes its own, one that leaves
 * the URL of a held navigation too; a write of another script publishes none
 * (#3354).
 */

const ORIGIN = "http://localhost";

const settle = async (): Promise<void> => {
  for (let i = 0; i < 8; i++) {
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
  }
};

const link =
  (path: string) =>
  (mock: MockNavigation): void => {
    mock.clickLink(`${ORIGIN}${path}`, document.createElement("a"));
  };

interface Arc {
  readonly name: string;
  /** The entries the router starts with, on the last one. */
  readonly entries: readonly [string, ...string[]];
  /** What comes before the navigation. */
  readonly before?: (mock: MockNavigation) => void;
  readonly make: (mock: MockNavigation) => unknown;
  /** The URL the browser ends on. */
  readonly url: string;
  readonly published: string;
  readonly transitions: number;
}

const ARCS: readonly Arc[] = [
  {
    name: "a link to the page without its fragment",
    entries: ["/list#part"],
    make: link("/list"),
    url: "/list",
    published: "",
    transitions: 1,
  },
  {
    name: "location.href to the page without its fragment",
    entries: ["/list#part"],
    make: (mock) => mock.navigate(`${ORIGIN}/list`),
    url: "/list",
    published: "",
    transitions: 1,
  },
  // `hashChange` alone tells it from `history.pushState()` of that URL.
  {
    name: "location.href to # of the page",
    entries: ["/list"],
    make: (mock) => mock.navigate(`${ORIGIN}/list#`),
    url: "/list#",
    published: "",
    transitions: 1,
  },
  {
    name: "a link to the page without the fragment another script has written",
    entries: ["/list"],
    before: (mock) => mock.historyReplaceState(`${ORIGIN}/list#part`),
    make: link("/list"),
    url: "/list",
    published: "",
    transitions: 1,
  },
  {
    name: "a link to a part of the page, over a held link",
    entries: ["/list"],
    before: link("/slow"),
    make: link("/list#part"),
    url: "/list#part",
    published: "part",
    transitions: 1,
  },
  {
    name: "a link to # over a held link",
    entries: ["/list"],
    before: link("/slow"),
    make: link("/list#"),
    url: "/list#",
    published: "",
    transitions: 1,
  },
  {
    name: "a link to the page without its fragment, over a held link",
    entries: ["/list#part"],
    before: link("/slow"),
    make: link("/list"),
    url: "/list",
    published: "",
    transitions: 1,
  },
  {
    name: "a link to the published fragment, over a held link and one another script has written",
    entries: ["/list#part"],
    before: (mock) => {
      mock.historyReplaceState(`${ORIGIN}/list#other`);
      link("/slow")(mock);
    },
    make: link("/list#part"),
    url: "/list#part",
    published: "part",
    transitions: 1,
  },
  {
    name: "history.go(-2) to a part of the page, over a held link",
    entries: ["/list#part", "/list"],
    before: link("/slow"),
    make: (mock) => mock.go(-2),
    url: "/list#part",
    published: "part",
    transitions: 1,
  },
  {
    name: "history.pushState() to an alias of the page",
    entries: ["/list"],
    make: (mock) => mock.historyPushState(`${ORIGIN}/old#part`),
    url: "/list#part",
    published: "part",
    transitions: 1,
  },
  // To the published fragment as well: a page that scrolls by itself does so
  // on a commit.
  {
    name: "a link to the published fragment, over one another script has written",
    entries: ["/list#part"],
    before: (mock) => mock.historyReplaceState(`${ORIGIN}/list#other`),
    make: link("/list#part"),
    url: "/list#part",
    published: "part",
    transitions: 1,
  },
  {
    name: "a link to # over the fragment another script has written",
    entries: ["/list"],
    before: (mock) => mock.historyReplaceState(`${ORIGIN}/list#part`),
    make: link("/list#"),
    url: "/list#",
    published: "",
    transitions: 1,
  },
  {
    name: "a Back over the fragment another script has pushed",
    entries: ["/list"],
    before: (mock) => mock.historyPushState(`${ORIGIN}/list#part`),
    make: (mock) => mock.back(),
    url: "/list",
    published: "",
    transitions: 1,
  },
  // Controls: the page has the fragment already, or a script writes it.
  {
    name: "a link to the fragment the page has",
    entries: ["/list#part"],
    make: link("/list#part"),
    url: "/list#part",
    published: "part",
    transitions: 0,
  },
  {
    name: "a link to the fragment another script has written",
    entries: ["/list"],
    before: (mock) => mock.historyReplaceState(`${ORIGIN}/list#part`),
    make: link("/list#part"),
    url: "/list#part",
    published: "",
    transitions: 0,
  },
  {
    name: "a Back that closes a dialog over the fragment another script has written",
    entries: ["/list"],
    before: (mock) => {
      mock.historyReplaceState(`${ORIGIN}/list#part`);
      mock.historyPushState(`${ORIGIN}/list#part`);
    },
    make: (mock) => mock.back(),
    url: "/list#part",
    published: "",
    transitions: 0,
  },
  {
    name: "a Back over a held link",
    entries: ["/list#part"],
    before: link("/slow"),
    make: (mock) => mock.back(),
    url: "/list#part",
    published: "part",
    transitions: 0,
  },
  {
    name: "history.replaceState() of a fragment",
    entries: ["/list"],
    make: (mock) => mock.historyReplaceState(`${ORIGIN}/list#part`),
    url: "/list#part",
    published: "",
    transitions: 0,
  },
  {
    name: "history.pushState() of a fragment",
    entries: ["/list"],
    make: (mock) => mock.historyPushState(`${ORIGIN}/list#part`),
    url: "/list#part",
    published: "",
    transitions: 0,
  },
  // The router prints that query as `it's`, and the URL stays as it is.
  {
    name: "history.pushState() of a fragment to a URL the browser spells its own way",
    entries: ["/list?q=it%27s"],
    make: (mock) => mock.historyPushState(`${ORIGIN}/list?q=it%27s#part`),
    url: "/list?q=it%27s#part",
    published: "",
    transitions: 0,
  },
  {
    name: "history.replaceState() of a fragment, over a held link",
    entries: ["/list"],
    before: link("/slow"),
    make: (mock) => mock.historyReplaceState(`${ORIGIN}/list#part`),
    url: "/list#part",
    published: "",
    transitions: 0,
  },
];

describe("the fragment the router publishes for the page it shows (#3354)", () => {
  let router: Router | undefined;

  const startAt = async (browser: NavigationBrowser): Promise<Router> => {
    const started = createRouter(
      [
        { name: "home", path: "/" },
        { name: "list", path: "/list?q" },
        { name: "old", path: "/old", forwardTo: "list" },
        {
          name: "slow",
          path: "/slow",
          canActivate: () => () => new Promise<boolean>(() => {}),
        },
      ],
      { defaultRoute: "home" },
    );

    router = started;
    started.usePlugin(navigationPluginFactory({}, browser));
    await started.start();

    return started;
  };

  afterEach(() => {
    router?.stop();
    router = undefined;
  });

  it.each(ARCS)(
    "$name",
    async ({ entries, before, make, url, published, transitions }) => {
      const [first, ...rest] = entries;
      const mock = new MockNavigation(`${ORIGIN}${first}`);

      for (const path of rest) {
        mock.historyPushState(`${ORIGIN}${path}`);
      }

      const started = await startAt(createMockNavigationBrowser(mock));

      before?.(mock);
      await settle();

      let count = 0;

      started.subscribe(() => {
        count += 1;
      });
      await mock.byUser(() => make(mock));
      await settle();

      expect({
        url: mock.currentUrl.replace(ORIGIN, ""),
        published: started.getState()?.context.url?.hash,
        transitions: count,
      }).toStrictEqual({ url, published, transitions });
    },
  );

  // `NavigationBrowser` allows a browser that names no current entry: the
  // event alone tells what it changes then.
  it.each([
    {
      name: "another fragment",
      to: "/list#other",
      published: "other",
      transitions: 1,
    },
    {
      name: "the fragment it has",
      to: "/list#part",
      published: "part",
      transitions: 0,
    },
  ])(
    "a link to $name of the page, under a browser without a current entry",
    async ({ to, published, transitions }) => {
      const mock = new MockNavigation(`${ORIGIN}/list#part`);
      const started = await startAt({
        ...createMockNavigationBrowser(mock),
        currentEntry: null,
      });
      const heard = vi.fn(() => {});

      started.subscribe(heard);
      await mock.byUser(() => {
        link(to)(mock);
      });
      await settle();

      expect({
        published: started.getState()?.context.url?.hash,
        transitions: heard.mock.calls.length,
      }).toStrictEqual({ published, transitions });
    },
  );

  // The navigation has replaced the entry it started from, and its URL is the
  // router's: a write would be one of the same URL (#580).
  it("a navigation the router's own cancels at its URL writes nothing when that one is refused", async () => {
    const mock = new MockNavigation(`${ORIGIN}/list`);
    const started = await startAt(createMockNavigationBrowser(mock));
    const leave = vi.fn(async () => {});

    getLifecycleApi(started).addActivateGuard("home", () => () => false);
    started.subscribeLeave(leave.mockReturnValueOnce(new Promise(() => {})));
    mock.historyReplaceState(`${ORIGIN}/list#part`);
    mock.navigate(`${ORIGIN}/list`, { history: "replace" });
    await settle();

    const write = vi.spyOn(mock, "navigate");

    expect(leave).toHaveBeenCalledTimes(1);

    await expect(started.navigate("home")).rejects.toMatchObject({
      code: "CANNOT_ACTIVATE",
    });

    await settle();

    expect(write).not.toHaveBeenCalled();
    expect(mock.currentUrl).toBe(`${ORIGIN}/list`);
  });
});
