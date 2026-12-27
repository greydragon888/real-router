// @vitest-environment node
// What a server renders: the HTML that the first render of the browser has to
// match, and nothing of what needs a page.

import { createRouter, errorCodes } from "@real-router/core";
import { getPluginApi } from "@real-router/core/api";
import { isServer, renderToStream, renderToString } from "@solidjs/web";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  Link,
  link,
  RouterErrorBoundary,
  RouterProvider,
  RouteView,
} from "@real-router/solid";
import {
  Await,
  ClientOnly,
  createHttpStatusSink,
  HttpStatusCode,
  HttpStatusProvider,
  ServerOnly,
  Streamed,
} from "@real-router/solid/ssr";

import type { Router, RouterError } from "@real-router/core";
import type { JSX } from "@solidjs/web";
import type { ComponentProps } from "solid-js";

// The builds that Node resolves: this suite's conditions name the browser's. The
// plugin compiles the JSX of a node suite for a server.
vi.mock(import("solid-js"), () =>
  vi.importActual("../../node_modules/solid-js/dist/server.js"),
);
vi.mock(import("@solidjs/web"), () =>
  vi.importActual("../../node_modules/@solidjs/web/dist/server.js"),
);

const textOf = (html: string): string => html.replaceAll(/<!--.*?-->/g, "");

/** A component that says it was built, for a branch that must not be. */
function createBranches() {
  const built: string[] = [];
  const Branch = (props: Readonly<{ name: string }>): JSX.Element => {
    built.push(props.name);

    return props.name;
  };

  return { built, Branch };
}

describe("the /ssr components on a server", () => {
  it("runs Solid's server build", () => {
    expect(isServer).toBe(true);
  });

  it("<ClientOnly> renders its fallback and does not build its children", () => {
    const { built, Branch } = createBranches();
    const html = renderToString(() => (
      <ClientOnly fallback={<Branch name="fallback" />}>
        <Branch name="children" />
      </ClientOnly>
    ));

    expect(textOf(html)).toBe("fallback");
    expect(built).toStrictEqual(["fallback"]);
  });

  it("<ServerOnly> renders its children and does not build its fallback", () => {
    const { built, Branch } = createBranches();
    const html = renderToString(() => (
      <ServerOnly fallback={<Branch name="fallback" />}>
        <Branch name="children" />
      </ServerOnly>
    ));

    expect(textOf(html)).toBe("children");
    expect(built).toStrictEqual(["children"]);
  });

  it("<HttpStatusCode> gives its code to the sink and nothing to the page", () => {
    const sink = createHttpStatusSink();
    const html = renderToString(() => (
      <HttpStatusProvider sink={sink}>
        <HttpStatusCode code={404} />
      </HttpStatusProvider>
    ));

    expect(textOf(html)).toBe("");
    expect(sink.code).toBe(404);
  });
});

describe("a routed page on a server", () => {
  let router: Router;

  beforeEach(async () => {
    router = createRouter([
      { name: "home", path: "/" },
      { name: "docs", path: "/docs" },
    ]);

    const claim = getPluginApi(router).claimContextNamespace("ssrDataDeferred");

    router.usePlugin(() => ({
      onTransitionSuccess: (toState) => {
        claim.write(toState, {
          reviews: new Promise((resolve) => {
            setTimeout(() => {
              resolve("three reviews");
            }, 0);
          }),
        });
      },
    }));
    await router.start("/docs");
  });

  afterEach(() => {
    router.stop();
  });

  it("<RouteView> and <Link> render the page of the route, and its link lit", () => {
    const html = renderToString(() => (
      <RouterProvider router={router}>
        <Link routeName="home">Home</Link>
        <Link routeName="docs" class="nav" activeClassName="here">
          Docs
        </Link>
        <RouteView nodeName="">
          <RouteView.Match segment="home">
            <h1>Home</h1>
          </RouteView.Match>
          <RouteView.Match segment="docs">
            <h1>Docs</h1>
          </RouteView.Match>
        </RouteView>
      </RouterProvider>
    ));

    expect(textOf(html).match(/<a [^>]*>/g)).toStrictEqual([
      '<a href="/">',
      '<a href="/docs" class="nav here">',
    ]);
    expect(textOf(html).match(/<h1>.*?<\/h1>/g)).toStrictEqual([
      "<h1>Docs</h1>",
    ]);
  });

  it("link() leaves an element as it is written, and nothing of it stays with the router", async () => {
    const asked = vi.spyOn(router, "isActiveRoute");
    const html = renderToString(() => (
      <RouterProvider router={router}>
        <a ref={link({ routeName: "docs", activeClassName: "here" })}>Docs</a>
      </RouterProvider>
    ));

    expect(textOf(html)).toBe("<a>Docs</a>");
    expect(asked).toHaveBeenCalled();

    asked.mockClear();
    await router.navigate("home");

    expect(asked).not.toHaveBeenCalled();
  });

  it("<RouterErrorBoundary> renders its fallback for a navigation that has failed", async () => {
    const page = (): string =>
      textOf(
        renderToString(() => (
          <RouterProvider router={router}>
            <RouterErrorBoundary
              fallback={(error) => (error as RouterError).code}
            >
              the page
            </RouterErrorBoundary>
          </RouterProvider>
        )),
      );

    expect(page()).toBe("the page");

    await expect(router.navigate("missing")).rejects.toThrow();

    expect(page()).toBe(`the page${errorCodes.ROUTE_NOT_FOUND}`);
  });

  it("<Await> shows the fallback of its <Streamed> until the data has come", async () => {
    const page = (): JSX.Element => (
      <RouterProvider router={router}>
        <Streamed fallback="loading">
          <Await<string> name="reviews">{(reviews) => reviews}</Await>
        </Streamed>
      </RouterProvider>
    );
    const shell = renderToString(page);
    const html = await renderToStream(page);

    expect(shell).toContain("loading");
    expect(shell).not.toContain("three reviews");
    expect(html).toContain("three reviews");
  });

  // Each of them would subscribe to the router.
  it("<RouterProvider> starts none of its features", () => {
    const commits = vi.spyOn(router, "subscribe");
    const leaves = vi.spyOn(router, "subscribeLeave");
    const count = (): number =>
      commits.mock.calls.length + leaves.mock.calls.length;
    const subscriptionsWith = (
      options: Omit<
        ComponentProps<typeof RouterProvider>,
        "router" | "children"
      >,
    ): number => {
      const before = count();
      const html = renderToString(() => (
        <RouterProvider router={router} {...options}>
          the page
        </RouterProvider>
      ));

      expect(textOf(html)).toBe("the page");

      return count() - before;
    };

    expect(
      subscriptionsWith({
        announceNavigation: true,
        scrollRestoration: { mode: "restore" },
        scrollSpy: { selector: "[id]" },
        viewTransitions: true,
      }),
    ).toBe(subscriptionsWith({}));
  });
});
