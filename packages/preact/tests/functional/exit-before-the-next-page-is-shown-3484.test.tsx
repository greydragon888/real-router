import { createRouter, getNavigator, UNKNOWN_ROUTE } from "@real-router/core";
import { getRoutesApi } from "@real-router/core/api";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/preact";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  NavigatorContext,
  RouterContext,
  RouterProvider,
  RouteView,
  useRoute,
  useRouteExit,
} from "@real-router/preact";

import type { Router } from "@real-router/core";
import type { RouteExitContext } from "@real-router/preact";
import type { ComponentChildren, JSX } from "preact";

// Preact shows the next page in a microtask of its own, and the router may leave that
// page before it: a listener that has registered ahead of the provider defers its
// redirect by a microtask too, and its own comes first. The page on the screen is the
// one before, which has had its exit (#3484).

const ROUTES = [
  { name: "a", path: "/a" },
  { name: "b", path: "/b" },
  { name: "c", path: "/c" },
  {
    name: "users",
    path: "/users",
    children: [
      {
        name: "list",
        path: "/list",
        children: [{ name: "edit", path: "/edit" }],
      },
      { name: "view", path: "/view" },
    ],
  },
];

let router: Router;
/** Whose handler has run, and for which navigations. */
let heard: Record<string, string[]>;
/** Whether page A plays its exit, as its last effect told. */
let isPlaying: boolean;
/** End what the handler of `Saving` waits for. */
let saved: () => void;
let failed: (error: Error) => void;

const hear = (id: string, { route, nextRoute }: RouteExitContext): void => {
  const from = route.name.replace(UNKNOWN_ROUTE, "404");

  heard[id] = [...(heard[id] ?? []), `${from} to ${nextRoute.name}`];
};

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

/** Preact has shown the route by the next task. */
const shown = () => new Promise((resolve) => setTimeout(resolve));

const open = async (app: ComponentChildren, on = router): Promise<void> => {
  render(<RouterProvider router={on}>{app}</RouterProvider>);
  await shown();
};

/** Gives the router by contexts of the app. */
const byContexts = (app: ComponentChildren): JSX.Element => (
  <RouterContext.Provider value={router}>
    <NavigatorContext.Provider value={getNavigator(router)}>
      {app}
    </NavigatorContext.Provider>
  </RouterContext.Provider>
);

const openByContexts = async (app: ComponentChildren): Promise<void> => {
  render(byContexts(app));
  await shown();
};

const openByContextsUnderAnother = async (
  app: ComponentChildren,
): Promise<void> => {
  const other = createRouter([{ name: "one", path: "/one" }]);

  await other.start("/one");
  await open(byContexts(app), other);
};

const on = () => router.getState()?.name;

const comesTo = (name: string) =>
  waitFor(() => {
    expect(on()).toBe(name);
  });

/** Preact runs effects, and cleans them up, some frames after it has shown a route. */
const frames = () => new Promise((resolve) => setTimeout(resolve, 80));

/** Its handler waits for nothing. */
function Part({
  id,
  children,
}: Readonly<{ id: string; children?: ComponentChildren }>): JSX.Element {
  useRouteExit((exit) => {
    hear(id, exit);
  });

  return (
    <section>
      {id}
      {children}
    </section>
  );
}

/** Plays its exit in its own markup, and says when it is over. */
function Animated({ id }: Readonly<{ id: string }>): JSX.Element {
  const [isLeaving, setIsLeaving] = useState(false);
  const overRef = useRef<() => void>(null);

  useRouteExit((exit) => {
    hear(id, exit);
    setIsLeaving(true);

    return new Promise<void>((resolve) => {
      overRef.current = resolve;
    });
  });
  useEffect(() => {
    isPlaying = isLeaving;

    if (isLeaving) {
      overRef.current!();
    }
  }, [isLeaving]);

  return <p class={isLeaving ? "leaving" : ""}>{id}</p>;
}

function Views({ a }: Readonly<{ a?: ComponentChildren }>): JSX.Element {
  return (
    <>
      <Part id="header" />
      <RouteView nodeName="">
        <RouteView.Match segment="a">{a}</RouteView.Match>
        <RouteView.Match segment="b">
          <Part id="b" />
        </RouteView.Match>
        <RouteView.Match segment="users.list.edit">
          <Part id="edit" />
        </RouteView.Match>
        <RouteView.Match segment="users">
          <Part id="section">
            <RouteView nodeName="users">
              <RouteView.Match segment="list">
                <Part id="list" />
              </RouteView.Match>
              <RouteView.Match segment="view">
                <Part id="view" />
              </RouteView.Match>
            </RouteView>
          </Part>
        </RouteView.Match>
      </RouteView>
    </>
  );
}

/** Saves what the visitor has typed as they leave a route. */
function Saving({ of }: Readonly<{ of: string }>): null {
  useRouteExit(({ route }) =>
    route.name === of
      ? new Promise<void>((resolve, reject) => {
          saved = resolve;
          failed = reject;
        })
      : undefined,
  );

  return null;
}

/** A form around the pages, which the visitor may close. */
function Form(): JSX.Element {
  const [isOpen, setIsOpen] = useState(true);

  return (
    <>
      {isOpen && <Saving of="b" />}
      <button
        onClick={() => {
          setIsOpen(false);
        }}
      >
        Close
      </button>
    </>
  );
}

/** Shows page A by a condition of the application's own. */
function Conditions(): ComponentChildren {
  return useRoute().route.name === "a" && <Animated id="a" />;
}

/** Sends the visitor on from page B. */
function Guard(): null {
  const { route } = useRoute();

  useLayoutEffect(() => {
    if (route.name === "b") {
      go("c");
    }
  }, [route]);

  return null;
}

function GuardedViews(): JSX.Element {
  return (
    <>
      <Guard />
      <Views a={<Animated id="a" />} />
    </>
  );
}

/** Has the section `users` once the visitor has opened it. */
function LateSection(): JSX.Element {
  const [isOpen, setIsOpen] = useState(false);

  return (
    <>
      <button
        onClick={() => {
          setIsOpen(true);
        }}
      >
        Open
      </button>
      <RouteView nodeName="">
        {isOpen && (
          <RouteView.Match segment="users">
            <Part id="page" />
          </RouteView.Match>
        )}
      </RouteView>
    </>
  );
}

/** Moves its view into the section `users` once the visitor has opened it. */
function LateNode(): JSX.Element {
  const [nodeName, setNodeName] = useState("");

  return (
    <>
      <button
        onClick={() => {
          setNodeName("users");
        }}
      >
        Open
      </button>
      <RouteView nodeName={nodeName}>
        <RouteView.Match segment="list">
          <Part id="page" />
        </RouteView.Match>
      </RouteView>
    </>
  );
}

/** Shows the section that the router is in. On a 404 its node is the 404 itself. */
function Section(): JSX.Element {
  const { name } = useRoute().route;

  return (
    <RouteView nodeName={name.replace(/\..*/, "")}>
      <RouteView.Match segment="list">
        <Part id="list" />
      </RouteView.Match>
      <RouteView.Self>
        <Part id="self" />
      </RouteView.Self>
      <RouteView.NotFound>
        <Part id="404" />
      </RouteView.NotFound>
    </RouteView>
  );
}

describe("the exit of a page before the next one is shown (#3484)", () => {
  beforeEach(async () => {
    heard = {};
    router = createRouter(ROUTES);
    await router.start("/a");
  });

  afterEach(() => {
    router.dispose();
  });

  it("a page hears its own alone, and what is around the view hears each one", async () => {
    sendOn("b", "c");
    await open(<Views a={<Animated id="a" />} />);
    go("b");

    await comesTo("c");

    expect(heard).toStrictEqual({
      a: ["a to b"],
      header: ["a to b", "b to c"],
    });
  });

  // Preact renders the provider with its children, and what is deeper after it. It
  // renders the component, and runs its effect, ahead of the view.
  it.each([
    ["a child of the provider", GuardedViews],
    ["a child of a component of the app", () => <GuardedViews />],
  ])(
    "a page hears its own alone as a component beside the view, %s, sends the visitor on",
    async (_where, app) => {
      await open(app());
      go("b");

      await comesTo("c");

      expect(heard).toStrictEqual({
        a: ["a to b"],
        header: ["a to b", "b to c"],
      });
    },
  );

  it.each([
    [
      "replace()",
      () => {
        getRoutesApi(router).replace([{ name: "c", path: "/c" }]);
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
      await open(<Views a={<Animated id="a" />} />);
      takeAway();
      go("c");

      expect(on()).toBe(UNKNOWN_ROUTE);

      await comesTo("c");

      expect(heard).toStrictEqual({ a: ["404 to c"], header: ["404 to c"] });
    },
  );

  it("a page that a condition of the app removes does not hold the visitor", async () => {
    sendOn("b", "c");
    await open(<Conditions />);
    go("b");

    await comesTo("c");

    expect(heard).toStrictEqual({ a: ["a to b", "b to c"] });
  });

  it.each([
    [
      "a section hears what happens in it and its own",
      ["users.view", "c", "b"],
      {
        list: ["users.list to users.view"],
        section: ["users.list to users.view", "users.view to c"],
        header: ["users.list to users.view", "users.view to c", "c to b"],
      },
    ],
    [
      "a section hears its own alone as a view around it opens the next page",
      ["users.list.edit", "c"],
      {
        list: ["users.list to users.list.edit"],
        section: ["users.list to users.list.edit"],
        header: ["users.list to users.list.edit", "users.list.edit to c"],
      },
    ],
  ])("%s", async (_name, path, exits) => {
    await router.navigate("users.list");
    await open(<Views />);

    for (const name of path) {
      go(name);
    }

    await comesTo(path.at(-1)!);

    expect(heard).toStrictEqual(exits);
  });

  it.each([
    [
      "a section",
      () => {
        go("users.list");
      },
      { list: ["users.list to c"] },
    ],
    [
      "a 404",
      () => {
        router.navigateToNotFound("/nowhere");
      },
      { "404": ["404 to c"] },
    ],
  ])(
    "a page of %s hears its own alone in a view whose node follows the route",
    async (_name, begin, exits) => {
      begin();
      await open(<Section />);
      go("c");
      go("b");

      await comesTo("b");

      expect(heard).toStrictEqual(exits);
    },
  );

  it.each([
    [
      "goes on inside a page of a section",
      "users.list",
      ["users.list.edit", "c"],
      { list: ["users.list to users.list.edit", "users.list.edit to c"] },
    ],
    [
      "is sent back to the page of the section itself",
      "users",
      ["b", "users"],
      { self: ["users to b", "b to users"] },
    ],
  ])(
    "a page hears both navigations as the visitor %s",
    async (_what, start, path, exits) => {
      await router.navigate(start);
      await open(
        <RouteView nodeName="users">
          <RouteView.Match segment="list">
            <Part id="list" />
          </RouteView.Match>
          <RouteView.Self>
            <Part id="self" />
          </RouteView.Self>
        </RouteView>,
      );

      for (const name of path) {
        go(name);
      }

      await comesTo(path.at(-1)!);

      expect(heard).toStrictEqual(exits);
    },
  );

  it("a page hears that the visitor is sent back to it, and its next exit", async () => {
    await open(<Views a={<Part id="a" />} />);
    go("b");
    go("a");
    await shown();
    go("c");

    await comesTo("c");

    expect(heard).toStrictEqual({
      a: ["a to b", "b to a", "a to c"],
      header: ["a to b", "b to a", "a to c"],
    });
  });

  // It has played its exit, and what it waits for once more never comes: the router
  // waits until the page goes, and opens a new one.
  it("a page that the visitor is sent back to opens anew, and lets them go on", async () => {
    sendOn("b", "a");
    await open(<Views a={<Animated id="a" />} />);
    go("b");
    await waitFor(() => {
      expect(heard.header).toStrictEqual(["a to b", "b to a"]);
    });
    await comesTo("a");
    await shown();

    expect(screen.getByText("a").className).toBe("");

    // The page listens from an effect, which Preact runs after the paint.
    await waitFor(() => {
      expect(isPlaying).toBe(false);
    });
    go("c");

    await comesTo("c");

    expect(heard.a).toStrictEqual(["a to b", "b to a", "a to c"]);
  });

  it("a page that a navigation has opened hears its own alone", async () => {
    await open(<Views a={<Part id="a" />} />);
    // The page listens from an effect, which Preact runs after the paint.
    await act(() => {
      go("users.list");
    });
    go("a");
    go("c");

    await comesTo("c");

    expect(heard).toStrictEqual({
      a: ["a to users.list"],
      list: ["users.list to a"],
      section: ["users.list to a"],
      header: ["a to users.list", "users.list to a", "a to c"],
    });
  });

  it("a page that a nested view shows for two routes hears the exit from each", async () => {
    await router.navigate("users.list");
    await open(
      <RouteView nodeName="users">
        <RouteView.Match segment="list">
          <Part id="list" />
        </RouteView.Match>
      </RouteView>,
    );
    go("users.list.edit");
    go("c");

    await comesTo("c");

    expect(heard).toStrictEqual({
      list: ["users.list to users.list.edit", "users.list.edit to c"],
    });
  });

  it("a page hears its own alone once the provider has another router", async () => {
    const page = router;
    const appWith = (on: Router) => (
      <RouterProvider router={on}>
        <Views a={<Part id="a" />} />
      </RouterProvider>
    );
    const { rerender } = render(appWith(page));

    await shown();
    router = createRouter(ROUTES);
    await router.start("/a");
    rerender(appWith(router));
    await shown();
    go("b");
    go("c");

    await comesTo("c");

    expect(heard).toStrictEqual({
      a: ["a to b"],
      header: ["a to b", "b to c"],
    });

    page.dispose();
  });

  it.each([
    ["its <RouteView.Match>", LateSection],
    ["the node of its view", LateNode],
  ])(
    "a page hears the exit from each route of its own, though %s has come late",
    async (_what, App) => {
      await router.navigate("users.list");
      await open(<App />);
      fireEvent.click(screen.getByText("Open"));
      await frames();
      go("users.list.edit");
      go("c");

      await comesTo("c");

      expect(heard).toStrictEqual({
        page: ["users.list to users.list.edit", "users.list.edit to c"],
      });
    },
  );

  it.each([
    ["around the views", "b", <Saving key="form" of="b" />],
    [
      "in a section that stays",
      "users.view",
      <RouteView key="view" nodeName="">
        <RouteView.Match segment="users">
          <Saving of="users.view" />
        </RouteView.Match>
      </RouteView>,
    ],
  ])(
    "the router waits for the handler of a component %s, though Preact shows the route meanwhile",
    async (_where, name, app) => {
      await router.navigate("users.list");
      await open(app);
      await frames();
      go(name);
      go("c");
      await frames();

      expect(on()).toBe(name);

      saved();

      await comesTo("c");
    },
  );

  it.each([
    ["", open],
    [", by contexts of the app", openByContexts],
  ])(
    "the router waits for the handler of a component that the app removes, once its route has been shown%s",
    async (_name, openApp) => {
      await openApp(<Form />);
      await frames();
      go("b");
      await shown();
      go("c");
      fireEvent.click(screen.getByText("Close"));
      await frames();

      expect(on()).toBe("b");

      saved();

      await comesTo("c");
    },
  );

  it("a page that sends the visitor on as its layout effect is cleaned up hears its own exit alone", async () => {
    function Redirecting({
      children,
    }: Readonly<{ children: ComponentChildren }>): JSX.Element {
      useLayoutEffect(
        () => () => {
          go("c");
        },
        [],
      );

      return <>{children}</>;
    }

    await open(
      <Views
        a={
          <Redirecting>
            <Part id="a" />
          </Redirecting>
        }
      />,
    );
    await frames();
    go("b");

    await comesTo("c");

    expect(heard).toStrictEqual({
      a: ["a to b"],
      header: ["a to b", "b to c"],
    });
  });

  it("a late error of a component that the app has removed refuses nothing, unless its route had been shown", async () => {
    await open(<Form />);
    await frames();
    go("b");
    const navigation = router.navigate("c");

    fireEvent.click(screen.getByText("Close"));
    await frames();
    failed(new Error("not saved"));

    await expect(navigation).resolves.toHaveProperty("name", "c");
  });

  it("a navigation does not render a page that listens for its exit", async () => {
    let times = 0;

    function Section(): null {
      useRouteExit(() => {});
      times++;

      return null;
    }

    await router.navigate("users.list");
    await open(
      <RouteView nodeName="">
        <RouteView.Match segment="users">
          <Section />
        </RouteView.Match>
      </RouteView>,
    );
    const timesAtFirst = times;

    await router.navigate("users.view");
    await shown();

    expect(times).toBe(timesAtFirst);
  });

  // A nested view is not told of a navigation below the page that it shows (#3434).
  it.each([
    ["", open],
    [", by contexts of the app", openByContexts],
    [
      ", by contexts of the app in a provider of another router",
      openByContextsUnderAnother,
    ],
  ])(
    "a page that stays on the screen hears the next one%s",
    async (_name, openApp) => {
      await router.navigate("users.list");
      await openApp(
        <RouteView nodeName="users">
          <RouteView.Match segment="list" exact>
            <Part id="list" />
          </RouteView.Match>
        </RouteView>,
      );
      go("users.list.edit");
      await shown();

      expect(screen.getByText("list")).toBeInTheDocument();

      go("c");

      await comesTo("c");

      expect(heard).toStrictEqual({
        list: ["users.list to users.list.edit", "users.list.edit to c"],
      });
    },
  );

  it("a widget on the page, in a provider of its own for the same router, hears the exit from the page alone", async () => {
    await open(
      <Views
        a={
          <RouterProvider router={router}>
            <Part id="widget" />
          </RouterProvider>
        }
      />,
    );
    go("b");
    go("c");

    await comesTo("c");

    expect(heard).toStrictEqual({
      widget: ["a to b"],
      header: ["a to b", "b to c"],
    });
  });

  it("a widget on the page, with a router of its own, hears each one of that router", async () => {
    const page = router;

    router = createRouter([
      { name: "one", path: "/one" },
      { name: "two", path: "/two" },
      { name: "three", path: "/three" },
    ]);
    await router.start("/one");
    render(
      <RouterProvider router={page}>
        <Views
          a={
            <RouterProvider router={router}>
              <Part id="widget" />
            </RouterProvider>
          }
        />
      </RouterProvider>,
    );
    await shown();
    go("two");
    go("three");

    await comesTo("three");

    expect(heard).toStrictEqual({ widget: ["one to two", "two to three"] });

    page.dispose();
  });
});
