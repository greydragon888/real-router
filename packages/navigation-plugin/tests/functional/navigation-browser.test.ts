import { createRouter } from "@real-router/core";
import { afterEach, describe, expect, it, vi } from "vitest";

import { PLUGIN_SYNC_INFO } from "@real-router/navigation-plugin";

import { MockNavigation } from "../helpers/mockNavigation";
import { navigationPluginOver, routerConfig } from "../helpers/testUtils";

import type { Router } from "@real-router/core";
import type { NavigationPluginOptions } from "@real-router/navigation-plugin";

/**
 * The plugin's own `NavigationBrowser`: the one `navigationPluginFactory()`
 * builds when it is given none, over the page's `globalThis.navigation`, here
 * a `MockNavigation`. The router's calls reach it, and the page's `navigation`
 * and `location` show what it did.
 */

let router: Router | undefined;

function routerOver(
  mock: MockNavigation,
  options?: Partial<NavigationPluginOptions>,
): Router {
  router = createRouter(routerConfig, { defaultRoute: "home" });
  router.usePlugin(navigationPluginOver(mock, options));

  return router;
}

describe("the plugin's own NavigationBrowser, over globalThis.navigation", () => {
  afterEach(() => {
    router?.stop();
    router = undefined;
    globalThis.history.pushState({}, "", "/");
    vi.restoreAllMocks();
  });

  describe("the address the router starts from is the document's location", () => {
    it.each([
      ["", "/users/list?page=2", "/users/list?page=2"],
      ["/app", "/app/users/list", "/users/list"],
      // #1920: a reserved character in a param travels escaped, and an
      // `encodeURI(decodeURI(p))` doubled %2F into %252F.
      ["", "/files/a%2Fb", "/files/a%2Fb"],
      // `|` is left raw in a pathname by the URL parser.
      ["/app", "/app/files/a%2Fb|c", "/files/a%2Fb%7Cc"],
      ["/app", "/app", "/"],
      ["/app", "/users", "/users"],
      ["/app", "/application/users", "/application/users"],
      ["/app", "/app-v2/users", "/app-v2/users"],
    ])("base %j, location %s: getLocation() is %s", (base, location, path) => {
      globalThis.history.pushState({}, "", location);

      expect(routerOver(new MockNavigation(), { base }).getLocation()).toBe(
        path,
      );
    });

    it("start() without a path lands on that address", async () => {
      globalThis.history.pushState({}, "", "/app/users/view/42");

      const state = await routerOver(new MockNavigation(), {
        base: "/app",
      }).start();

      expect(state.name).toBe("users.view");
      expect(state.params).toStrictEqual({ id: "42" });
    });
  });

  describe("the fragment the first transition publishes is the document's", () => {
    it.each([
      ["/home#section", "section"],
      ["/home", ""],
    ])("location %s: state.context.url.hash is %j", async (location, hash) => {
      globalThis.history.pushState({}, "", location);

      const state = await routerOver(new MockNavigation()).start("/home");

      expect(state.context.url?.hash).toBe(hash);
    });
  });

  describe("the writes go through navigation.navigate, tagged as the plugin's own (#518, #580)", () => {
    it("a navigation pushes the router's URL, and the event it fires starts no transition", async () => {
      const mock = new MockNavigation("http://localhost/");
      const r = routerOver(mock);

      await r.start("/");

      const navigate = vi.spyOn(mock, "navigate");
      const transitions = vi.fn();

      r.subscribe(transitions);
      await r.navigate("users.list");

      expect(navigate).toHaveBeenCalledTimes(1);
      expect(navigate).toHaveBeenCalledWith("/users/list", {
        state: {
          name: "users.list",
          params: {},
          search: {},
          path: "/users/list",
        },
        history: "push",
        info: PLUGIN_SYNC_INFO,
      });
      expect(transitions).toHaveBeenCalledTimes(1);
      expect(mock.entries().map((entry) => entry.url)).toStrictEqual([
        "http://localhost/",
        "http://localhost/users/list",
      ]);
    });

    it("replaceHistoryState() replaces the entry", async () => {
      const mock = new MockNavigation("http://localhost/");
      const r = routerOver(mock);

      await r.start("/");

      const navigate = vi.spyOn(mock, "navigate");

      r.replaceHistoryState("home");

      expect(navigate).toHaveBeenCalledWith(
        "/home",
        expect.objectContaining({ history: "replace", info: PLUGIN_SYNC_INFO }),
      );
      expect(mock.entries().map((entry) => entry.url)).toStrictEqual([
        "http://localhost/home",
      ]);
    });

    it("a commit to the URL the entry has updates its state, with no navigate event (#580)", async () => {
      const mock = new MockNavigation("http://localhost/");
      const navigate = vi.spyOn(mock, "navigate");
      const update = vi.spyOn(mock, "updateCurrentEntry");

      await routerOver(mock).start("/");

      expect(navigate).not.toHaveBeenCalled();
      expect(update).toHaveBeenCalledTimes(1);
      expect(update).toHaveBeenCalledWith({
        state: { name: "index", params: {}, search: {}, path: "/" },
      });
    });

    // #2877: `committed` rejects only for a write that did not happen, and it is
    // the only signal of that the plugin gets.
    it("leaves the rejection of a write's committed for the browser to report", async () => {
      const mock = new MockNavigation("http://localhost/");
      const r = routerOver(mock);

      await r.start("/");

      const committed = Promise.reject(new DOMException("", "AbortError"));
      const caught = vi.spyOn(committed, "catch");
      const chained = vi.spyOn(committed, "then");

      vi.spyOn(mock, "navigate").mockReturnValueOnce({
        committed,
        finished: Promise.resolve(mock.currentEntry!),
      });
      await r.navigate("users.list");

      expect(caught).not.toHaveBeenCalled();
      expect(chained).not.toHaveBeenCalled();

      await expect(committed).rejects.toThrow();
    });
  });

  describe("the traversals go through navigation.traverseTo, tagged as the plugin's own", () => {
    it("traverseToLast() traverses to the entry, and the event it fires starts no transition", async () => {
      const mock = new MockNavigation("http://localhost/");
      const r = routerOver(mock);

      await r.start("/");
      await r.navigate("home");
      await r.navigate("users.list");

      const home = mock.entries()[1].key;
      const traverseTo = vi.spyOn(mock, "traverseTo");
      const transitions = vi.fn();

      r.subscribe(transitions);
      await r.traverseToLast("home");

      expect(traverseTo).toHaveBeenCalledTimes(1);
      expect(traverseTo).toHaveBeenCalledWith(home, { info: PLUGIN_SYNC_INFO });
      expect(transitions).toHaveBeenCalledTimes(1);
      expect(mock.currentEntry?.key).toBe(home);
      expect(r.getState()?.name).toBe("home");
    });
  });

  describe("the history extensions read navigation.entries() and navigation.currentEntry", () => {
    it("answer the entries the router wrote", async () => {
      const mock = new MockNavigation("http://localhost/");
      const r = routerOver(mock);

      await r.start("/");
      await r.navigate("home");
      await r.navigate("users.list");
      await mock.goBack();

      expect(r.canGoBack()).toBe(true);
      expect(r.canGoForward()).toBe(true);
      expect(r.peekBack()?.name).toBe("index");
      expect(r.peekForward()?.name).toBe("users.list");
      expect(r.getVisitedRoutes()).toStrictEqual([
        "index",
        "home",
        "users.list",
      ]);
    });
  });

  describe("the first transition takes the type of navigation.activation (#531)", () => {
    it.each(["push", "replace", "reload", "traverse"] as const)(
      "activation %s",
      async (navigationType) => {
        const mock = new MockNavigation("http://localhost/");

        mock.activation = {
          entry: mock.currentEntry!,
          from: null,
          navigationType,
        };

        const state = await routerOver(mock).start("/");

        expect(state.context.navigation?.navigationType).toBe(navigationType);
      },
    );

    it("CONTROL — without an activation the start derives its type", async () => {
      const state = await routerOver(new MockNavigation()).start("/");

      expect(state.context.navigation?.navigationType).toBe("replace");
    });
  });

  describe("the router listens to navigation's navigate event while it runs", () => {
    it("a navigation the page starts reaches the router", async () => {
      const mock = new MockNavigation("http://localhost/");
      const r = routerOver(mock);

      await r.start("/");
      await mock.navigate("http://localhost/users/list").finished;

      expect(r.getState()?.name).toBe("users.list");
    });

    it("stop() removes the listener start() added", async () => {
      const mock = new MockNavigation("http://localhost/");
      const added = vi.spyOn(mock, "addEventListener");
      const removed = vi.spyOn(mock, "removeEventListener");
      const r = routerOver(mock);

      await r.start("/");

      expect(added).toHaveBeenCalledTimes(1);
      expect(removed).not.toHaveBeenCalled();

      r.stop();

      expect(removed).toHaveBeenCalledTimes(1);
      expect(removed.mock.calls[0]).toStrictEqual(added.mock.calls[0]);
    });
  });
});
