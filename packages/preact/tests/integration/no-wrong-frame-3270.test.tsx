import { createRouter } from "@real-router/core";
import { createRouteSource } from "@real-router/sources";
import { act, render, screen } from "@testing-library/preact";
import { render as mount } from "preact";
import { Suspense, useSyncExternalStore } from "preact/compat";
import { useLayoutEffect, useState } from "preact/hooks";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  Link,
  RouterProvider,
  RouteView,
  useNavigator,
  useRoute,
  useRouteNode,
} from "@real-router/preact";

import type { Router } from "@real-router/core";
import type { ComponentChildren } from "preact";

async function started(path: string): Promise<Router> {
  const router = createRouter([
    { name: "home", path: "/" },
    { name: "login", path: "/login" },
    { name: "closed", path: "/closed" },
    { name: "list", path: "/list/:page" },
    {
      name: "users",
      path: "/users",
      children: [
        { name: "table", path: "/table" },
        { name: "profile", path: "/profile" },
      ],
    },
    {
      name: "settings",
      path: "/settings",
      children: [{ name: "account", path: "/account" }],
    },
  ]);

  await router.start(path);

  return router;
}

// Preact renders in microtasks and runs `useEffect` after the paint. Here the
// clock stands, so the paint does not come, and after `untilPaint()` the DOM is
// what it would show. `act` runs `useEffect` at once and hides that frame, so a
// cell about it navigates, or clicks, outside `act`.
describe("no painted frame is behind the router (#3270)", () => {
  const untilPaint = (): Promise<unknown> => vi.advanceTimersByTimeAsync(0);

  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.runOnlyPendingTimers();
    vi.useRealTimers();
  });

  describe("a component given another source answers from it at once", () => {
    it("a link whose params change is not painted active for its new target", async () => {
      const router = await started("/list/2");

      const Next = (): ComponentChildren => {
        const { route } = useRoute<{ page: string }>();
        const page = String(Number(route.params.page) + 1);

        return (
          <Link routeName="list" routeParams={{ page }}>
            Next
          </Link>
        );
      };

      render(
        <RouterProvider router={router}>
          <Next />
        </RouterProvider>,
      );

      await router.navigate("list", { page: "3" });
      await untilPaint();

      const link = screen.getByText("Next");

      expect([link.getAttribute("href"), link.className]).toStrictEqual([
        "/list/4",
        "",
      ]);
    });

    it("a RouteView whose nodeName follows the route paints the new page", async () => {
      const router = await started("/users/table");

      const Section = (): ComponentChildren => {
        const { route } = useRoute();

        return (
          <RouteView nodeName={route.name.split(".", 1)[0]}>
            <RouteView.Match segment="table">table</RouteView.Match>
            <RouteView.Match segment="account">account</RouteView.Match>
          </RouteView>
        );
      };

      const { container } = render(
        <RouterProvider router={router}>
          <Section />
        </RouterProvider>,
      );

      await router.navigate("settings.account");
      await untilPaint();

      expect(container.textContent).toBe("account");
    });

    it("every render of useRouteNode answers for the name it is given", async () => {
      const router = await started("/users/table");
      const renders: string[] = [];

      const Node = (): ComponentChildren => {
        const [node] = useRoute().route.name.split(".", 1);

        renders.push(`${node}: ${useRouteNode(node).route?.name}`);

        return null;
      };

      render(
        <RouterProvider router={router}>
          <Node />
        </RouterProvider>,
      );
      renders.length = 0;

      await act(async () => {
        await router.navigate("settings.account");
      });

      expect(new Set(renders)).toStrictEqual(
        new Set(["settings: settings.account"]),
      );
    });

    it("another router hands down its navigator and its route together", async () => {
      const router = await started("/login");
      const other = await started("/closed");
      const renders: string[] = [];

      const Reader = (): ComponentChildren => {
        const { navigator, route } = useRoute();

        renders.push(`${navigator.getState()?.name}: ${route.name}`);

        return null;
      };

      const { rerender } = render(
        <RouterProvider router={router}>
          <Reader />
        </RouterProvider>,
      );

      renders.length = 0;
      rerender(
        <RouterProvider router={other}>
          <Reader />
        </RouterProvider>,
      );

      expect(new Set(renders)).toStrictEqual(new Set(["closed: closed"]));
    });

    it("a component that waited in Suspense paints the route the router is on", async () => {
      const router = await started("/");
      let ready = false;
      let load = (): void => {};
      let open = (): void => {};

      const loading = new Promise<void>((resolve) => {
        load = () => {
          ready = true;
          resolve();
        };
      });

      const Crumb = (): ComponentChildren => useRouteNode("").route?.name;

      const Slow = (): ComponentChildren => {
        if (!ready) {
          // eslint-disable-next-line @typescript-eslint/only-throw-error
          throw loading;
        }

        return null;
      };

      const Page = (): ComponentChildren => {
        const [opened, setOpened] = useState(false);

        open = () => {
          setOpened(true);
        };

        return (
          <Suspense fallback="loading">
            <Crumb />
            {opened && <Slow />}
          </Suspense>
        );
      };

      const { container } = render(
        <RouterProvider router={router}>
          <Page />
        </RouterProvider>,
      );

      await act(open);
      await act(async () => {
        await router.navigate("login");
      });

      expect(container.textContent).toBe("loading");

      load();
      await untilPaint();

      expect(container.textContent).toBe("login");
    });
  });

  // The components of a commit subscribe before its paint, so a navigation made
  // in between reaches them, and the frame shows where it led.
  describe("a navigation made before the paint is in the painted frame", () => {
    /** Leaves for `to` before the browser has painted the page. */
    const Closed = ({ to }: Readonly<{ to: string }>): ComponentChildren => {
      const navigator = useNavigator();

      useLayoutEffect(() => {
        void navigator.navigate(to);
      }, [navigator, to]);

      return "closed page";
    };

    const Pages = ({ to }: Readonly<{ to: string }>): ComponentChildren => (
      <main>
        <RouteView nodeName="">
          <RouteView.Match segment="home">home page</RouteView.Match>
          <RouteView.Match segment="login">login page</RouteView.Match>
          <RouteView.Match segment="closed">
            <Closed to={to} />
          </RouteView.Match>
        </RouteView>
      </main>
    );

    /** The page on the screen, and the links drawn as active. */
    const shown = (): unknown[] => [
      screen.getByRole("main").textContent,
      ...screen
        .getAllByRole("link")
        .filter((link) => link.classList.contains("active"))
        .map((link) => link.textContent),
    ];

    it("two navigations in a row paint the second page", async () => {
      const router = await started("/");

      const { container } = render(
        <RouterProvider router={router}>
          <RouteView nodeName="">
            <RouteView.Match segment="home">home</RouteView.Match>
            <RouteView.Match segment="users">
              <RouteView nodeName="users">
                <RouteView.Match segment="table">table</RouteView.Match>
                <RouteView.Match segment="profile">profile</RouteView.Match>
              </RouteView>
            </RouteView.Match>
          </RouteView>
        </RouterProvider>,
      );

      await router.navigate("users.table");
      await router.navigate("users.profile");
      await untilPaint();

      expect(container.textContent).toBe("profile");
    });

    it("a page that redirects from its layout effect is not painted at the start", async () => {
      const router = await started("/closed");
      const root = document.createElement("div");

      // Not the library's `render`, which mounts inside `act`.
      mount(
        <RouterProvider router={router}>
          <Pages to="login" />
        </RouterProvider>,
        root,
      );
      await untilPaint();

      expect(root.textContent).toBe("login page");

      await act(() => {
        mount(null, root);
      });
    });

    it("a page that picks its part by useRoute() paints the part it redirects to", async () => {
      const router = await started("/closed");
      const root = document.createElement("div");

      const Part = (): ComponentChildren => {
        const { navigator, route } = useRoute();

        useLayoutEffect(() => {
          void navigator.navigate("login");
        }, [navigator]);

        return route.name;
      };

      mount(
        <RouterProvider router={router}>
          <Part />
        </RouterProvider>,
        root,
      );
      await untilPaint();

      expect(root.textContent).toBe("login");

      await act(() => {
        mount(null, root);
      });
    });

    it("a menu that mounts with such a page paints the link of the page it leads to", async () => {
      const router = await started("/");

      const Shell = (): ComponentChildren =>
        useRoute().route.name === "home" ? null : (
          <>
            <Link routeName="login">login</Link>
            <Link routeName="closed">closed</Link>
            <Pages to="login" />
          </>
        );

      render(
        <RouterProvider router={router}>
          <Shell />
        </RouterProvider>,
      );

      await router.navigate("closed");
      await untilPaint();

      expect(shown()).toStrictEqual(["login page", "login"]);
    });

    // The click closes the menu, so its link is drawn active in one commit with
    // the page. The page leaves before the effect of the link, whose answer is
    // then again the one it had before the click.
    it("a page that sends the user back leaves no link active", async () => {
      const router = await started("/");

      const Layout = (): ComponentChildren => {
        const [open, setOpen] = useState(true);

        return (
          <>
            <Pages to="home" />
            <nav className={open ? "open" : ""}>
              <Link
                routeName="closed"
                onClick={() => {
                  setOpen(false);
                }}
              >
                closed
              </Link>
            </nav>
          </>
        );
      };

      render(
        <RouterProvider router={router}>
          <Layout />
        </RouterProvider>,
      );

      screen
        .getByText("closed")
        .dispatchEvent(
          new MouseEvent("click", { bubbles: true, cancelable: true }),
        );
      await untilPaint();

      expect(shown()).toStrictEqual(["home page"]);
    });

    // The hook of the adapter can go once this fails on every Preact of the
    // peer range.
    it("the hook of preact/compat misses it, so the adapter has its own", async () => {
      const router = await started("/");
      const { getSnapshot, subscribe } = createRouteSource(router);
      const root = document.createElement("div");

      const Reader = (): ComponentChildren =>
        useSyncExternalStore(subscribe, getSnapshot).route?.name;

      mount(<Reader />, root);
      await router.navigate("login");
      await untilPaint();

      expect(root.textContent).toBe("home");

      await act(() => {
        mount(null, root);
      });
    });
  });
});
