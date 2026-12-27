import { browserPluginFactory } from "@real-router/browser-plugin";
import { createRouter } from "@real-router/core";
import { render, screen, waitFor } from "@solidjs/testing-library";
import { createMemo, Errored, flush, lazy, Loading } from "solid-js";
import { describe, beforeEach, afterEach, it, expect } from "vitest";

import { Link, RouteView, RouterProvider, useRoute } from "@real-router/solid";

import { createTestRouterWithADefaultRouter } from "../helpers";

import type { Router } from "@real-router/core";
import type { JSX } from "@solidjs/web";
import type { ParentProps } from "solid-js";

/** Makes a page that shows `title` once it is there. */
type PageThatWaits = (title: Promise<string>) => () => JSX.Element;

describe("RouteView - Integration Tests", () => {
  let router: Router;

  beforeEach(() => {
    router = createTestRouterWithADefaultRouter();
  });

  afterEach(() => {
    router.stop();
  });

  describe("Nested RouteView", () => {
    function NestedApp() {
      return (
        <RouterProvider router={router}>
          <RouteView nodeName="">
            <RouteView.Match segment="users">
              <RouteView nodeName="users">
                <RouteView.Match segment="list">
                  <div data-testid="users-list">Users List</div>
                </RouteView.Match>
                <RouteView.Match segment="view">
                  <div data-testid="users-view">Users View</div>
                </RouteView.Match>
                <RouteView.Match segment="edit">
                  <div data-testid="users-edit">Users Edit</div>
                </RouteView.Match>
              </RouteView>
            </RouteView.Match>
            <RouteView.Match segment="about">
              <div data-testid="about">About</div>
            </RouteView.Match>
            <RouteView.Match segment="home">
              <div data-testid="home">Home</div>
            </RouteView.Match>
          </RouteView>
        </RouterProvider>
      );
    }

    it("should render correct nested chain", async () => {
      await router.start("/users/list");

      render(() => <NestedApp />);

      expect(screen.getByTestId("users-list")).toBeInTheDocument();
      expect(screen.queryByTestId("users-view")).not.toBeInTheDocument();
      expect(screen.queryByTestId("about")).not.toBeInTheDocument();
    });

    it("should switch Match at root level on navigation", async () => {
      await router.start("/users/list");

      render(() => <NestedApp />);

      expect(screen.getByTestId("users-list")).toBeInTheDocument();

      await router.navigate("about");

      await waitFor(() => {
        expect(screen.queryByTestId("users-list")).not.toBeInTheDocument();
        expect(screen.getByTestId("about")).toBeInTheDocument();
      });
    });

    it("should switch nested Match on navigation", async () => {
      await router.start("/users/list");

      render(() => <NestedApp />);

      expect(screen.getByTestId("users-list")).toBeInTheDocument();

      await router.navigate("users.view", { id: "1" });

      await waitFor(() => {
        expect(screen.queryByTestId("users-list")).not.toBeInTheDocument();
        expect(screen.getByTestId("users-view")).toBeInTheDocument();
      });

      await router.navigate("users.edit", { id: "1" });

      await waitFor(() => {
        expect(screen.queryByTestId("users-view")).not.toBeInTheDocument();
        expect(screen.getByTestId("users-edit")).toBeInTheDocument();
      });
    });

    it("should handle full navigation chain: nested → root → nested", async () => {
      await router.start("/users/list");

      render(() => <NestedApp />);

      expect(screen.getByTestId("users-list")).toBeInTheDocument();

      await router.navigate("about");

      await waitFor(() => {
        expect(screen.getByTestId("about")).toBeInTheDocument();
      });

      await router.navigate("users.view", { id: "42" });

      await waitFor(() => {
        expect(screen.queryByTestId("about")).not.toBeInTheDocument();
        expect(screen.getByTestId("users-view")).toBeInTheDocument();
      });
    });
  });

  describe("NotFound with allowNotFound", () => {
    let notFoundRouter: Router;

    beforeEach(() => {
      notFoundRouter = createRouter(
        [
          { name: "home", path: "/" },
          {
            name: "users",
            path: "/users",
            children: [{ name: "list", path: "/list" }],
          },
          { name: "about", path: "/about" },
        ],
        { defaultRoute: "home", allowNotFound: true },
      );
      notFoundRouter.usePlugin(browserPluginFactory({}));
    });

    afterEach(() => {
      notFoundRouter.stop();
    });

    it("should render NotFound when the router starts on an unmatched path", async () => {
      await notFoundRouter.start("/non-existent");

      render(() => (
        <RouterProvider router={notFoundRouter}>
          <RouteView nodeName="">
            <RouteView.Match segment="users">
              <div data-testid="users">Users</div>
            </RouteView.Match>
            <RouteView.NotFound>
              <div data-testid="not-found">404</div>
            </RouteView.NotFound>
          </RouteView>
        </RouterProvider>
      ));

      expect(screen.getByTestId("not-found")).toBeInTheDocument();
      expect(screen.queryByTestId("users")).not.toBeInTheDocument();
    });
  });

  describe("Multiple RouteView at same level", () => {
    it("should work independently", async () => {
      await router.start("/users/list");

      render(() => (
        <RouterProvider router={router}>
          <RouteView nodeName="">
            <RouteView.Match segment="users">
              <div data-testid="nav-users">Nav Users</div>
            </RouteView.Match>
            <RouteView.Match segment="about">
              <div data-testid="nav-about">Nav About</div>
            </RouteView.Match>
          </RouteView>
          <RouteView nodeName="">
            <RouteView.Match segment="users">
              <div data-testid="content-users">Content Users</div>
            </RouteView.Match>
            <RouteView.Match segment="about">
              <div data-testid="content-about">Content About</div>
            </RouteView.Match>
          </RouteView>
        </RouterProvider>
      ));

      expect(screen.getByTestId("nav-users")).toBeInTheDocument();
      expect(screen.getByTestId("content-users")).toBeInTheDocument();

      await router.navigate("about");

      await waitFor(() => {
        expect(screen.getByTestId("nav-about")).toBeInTheDocument();
        expect(screen.getByTestId("content-about")).toBeInTheDocument();
      });
    });
  });

  describe("Component integration", () => {
    it("should work with components inside matched children", async () => {
      await router.start("/users/list");

      function UsersList() {
        return <div data-testid="inner-list">Inner List</div>;
      }

      render(() => (
        <RouterProvider router={router}>
          <RouteView nodeName="">
            <RouteView.Match segment="users">
              <UsersList />
            </RouteView.Match>
          </RouteView>
        </RouterProvider>
      ));

      expect(screen.getByTestId("inner-list")).toBeInTheDocument();
    });
  });

  describe.each<[what: string, pageThatWaits: PageThatWaits]>([
    [
      "data",
      (title) => () => {
        const shown = createMemo(() => title);

        return <main>{shown()}</main>;
      },
    ],
    [
      "code",
      (title) =>
        lazy(async () => {
          const shown = await title;

          return { default: () => <main>{shown}</main> };
        }),
    ],
  ])("A page that waits for its %s", (_, pageThatWaits) => {
    const Bare = (props: ParentProps): JSX.Element => props.children;

    const InLoading = (props: ParentProps): JSX.Element => (
      <Loading fallback={<main>loading</main>}>{props.children}</Loading>
    );

    const InLoadingOfTheRoute = (props: ParentProps): JSX.Element => {
      const state = useRoute();

      return (
        <Loading on={state().route.name} fallback={<main>loading</main>}>
          {props.children}
        </Loading>
      );
    };

    const ShownRoute = (): JSX.Element => {
      const state = useRoute();

      return <output>{state().route.name}</output>;
    };

    /** Opens `about`, and tells what is on screen while it waits and after. */
    async function openPageThatWaits(
      Around: (props: ParentProps) => JSX.Element,
      fallback?: () => JSX.Element,
    ): Promise<Record<"meanwhile" | "after", unknown>> {
      let resolveTitle: (title: string) => void = () => {};
      const About = pageThatWaits(
        new Promise<string>((resolve) => {
          resolveTitle = resolve;
        }),
      );

      await router.start("/home");

      const { container } = render(() => (
        <RouterProvider router={router}>
          <Link routeName="home">to home</Link>
          <Link routeName="about">to about</Link>
          <ShownRoute />
          <Around>
            <RouteView nodeName="">
              <RouteView.Match segment="home">
                <main>home</main>
              </RouteView.Match>
              <RouteView.Match segment="about" fallback={fallback?.()}>
                <About />
              </RouteView.Match>
            </RouteView>
          </Around>
        </RouterProvider>
      ));
      const onScreen = (): unknown => ({
        page: container.querySelector("main")?.textContent,
        route: container.querySelector("output")?.textContent,
        lit: container.querySelector("a.active")?.textContent,
      });

      await router.navigate("about");
      flush();

      const meanwhile = onScreen();

      resolveTitle("about");
      await waitFor(() => {
        expect(container.querySelector("main")).toHaveTextContent("about");
      });

      return { meanwhile, after: onScreen() };
    }

    const after = { page: "about", route: "about", lit: "to about" };

    it.each([
      ["on its own", Bare],
      ["in a <Loading> that has shown a page", InLoading],
    ])(
      "keeps the one before it, its route and its link: %s",
      async (_name, Around) => {
        await expect(openPageThatWaits(Around)).resolves.toStrictEqual({
          meanwhile: { page: "home", route: "home", lit: "to home" },
          after,
        });
      },
    );

    it.each<
      [
        name: string,
        Around: (props: ParentProps) => JSX.Element,
        fallback?: () => JSX.Element,
      ]
    >([
      ["of the <Loading> that the route starts over", InLoadingOfTheRoute],
      ["of its <RouteView.Match>", Bare, () => <main>loading</main>],
    ])("shows the fallback %s at once", async (_name, Around, fallback) => {
      await expect(openPageThatWaits(Around, fallback)).resolves.toStrictEqual({
        meanwhile: { page: "loading", route: "about", lit: "to about" },
        after,
      });
    });
  });

  it("an error of a page is the <Errored>'s around, and the next page comes", async () => {
    const Broken = (): JSX.Element => {
      throw new Error("broken page");
    };

    await router.start("/home");

    const { container } = render(() => (
      <RouterProvider router={router}>
        <Errored fallback={(error) => (error() as Error).message}>
          <RouteView nodeName="">
            <RouteView.Match segment="home">home</RouteView.Match>
            <RouteView.Match segment="about">
              <Broken />
            </RouteView.Match>
          </RouteView>
        </Errored>
      </RouterProvider>
    ));

    await router.navigate("about");

    expect(container.textContent).toBe("broken page");

    await router.navigate("home");

    expect(container.textContent).toBe("home");
  });
});
