// @vitest-environment node
// #3170 — on a server both store hooks give the page the router's states
// themselves: Solid's server store writes into none of them, and a store that a
// plugin published is no different from plain data there.

import { createRouter } from "@real-router/core";
import { getPluginApi } from "@real-router/core/api";
import { createStore } from "solid-js/store";
import { isServer, renderToString } from "solid-js/web";
import { describe, expect, it, vi } from "vitest";

import {
  RouterProvider,
  useRouteNodeStore,
  useRouteStore,
} from "@real-router/solid";

import type { RouteState } from "@real-router/solid";
import type { JSX } from "solid-js";

// The builds that Node resolves: this suite's conditions name the browser's.
vi.mock(import("solid-js"), () =>
  vi.importActual("../../node_modules/solid-js/dist/server.js"),
);
vi.mock(import("solid-js/store"), () =>
  vi.importActual("../../node_modules/solid-js/store/dist/server.js"),
);
vi.mock(import("solid-js/web"), async () => ({
  ...(await vi.importActual<object>(
    "../../node_modules/solid-js/web/dist/server.js",
  )),
  // The plugin compiles this suite's JSX for the DOM: the package's modules
  // call these two as they load, and the server's versions throw.
  template: () => () => document.body,
  delegateEvents: () => {},
}));

describe.each<[name: string, useStore: () => RouteState]>([
  ["useRouteStore()", () => useRouteStore()],
  ['useRouteNodeStore("docs")', () => useRouteNodeStore("docs")],
])("%s on a server (#3170)", (_name, useStore) => {
  it("shows what the page has written into a published store", async () => {
    const [page, setPage] = createStore({ title: "none" });
    const router = createRouter([{ name: "docs", path: "/docs" }]);
    const claim = getPluginApi(router).claimContextNamespace("page");

    router.usePlugin(() => ({
      onTransitionSuccess: (toState) => {
        claim.write(toState, page);
      },
    }));

    await router.start("/docs");

    const Page = (): JSX.Element => {
      setPage("title", "Docs");

      return "a page";
    };

    const Layout = (): JSX.Element => {
      const store = useStore();
      const main = <Page />;

      return [
        main,
        " titled ",
        (store.route?.context as { page: typeof page }).page.title,
      ];
    };

    const html = renderToString(() => (
      <RouterProvider router={router}>
        <Layout />
      </RouterProvider>
    ));

    expect(isServer).toBe(true);
    expect(html.replaceAll(/<!--.*?-->/g, "")).toBe("a page titled Docs");

    router.stop();
  });
});
