import { createRouter, getNavigator, UNKNOWN_ROUTE } from "@real-router/core";
import { getRoutesApi } from "@real-router/core/api";
import { render, screen } from "@solidjs/testing-library";
import { createEffect, createSignal, Show } from "solid-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  RouterContext,
  RouterProvider,
  RouteView,
  useRoute,
  useRouteExit,
} from "@real-router/solid";

import type { Router } from "@real-router/core";
import type { RouteExitContext } from "@real-router/solid";
import type { JSX } from "@solidjs/web";

// Solid shows the next page in a microtask of its own, and the router may leave that
// page before it: a listener that has registered ahead of the provider defers its
// redirect by a microtask too, and its own comes first. The page on the screen is the
// one before, which has had its exit (#3484).

let router: Router;
/** Whose handler has run, and for which navigations. */
let heard: Record<string, string[]>;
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

/** Solid has shown the route by the next task. */
const shown = () => new Promise((resolve) => setTimeout(resolve));

const open = async (App: () => JSX.Element): Promise<void> => {
  render(() => (
    <RouterProvider router={router}>
      <App />
    </RouterProvider>
  ));
  await shown();
};

/** Gives the router by a context of the app. */
const openByContext = async (App: () => JSX.Element): Promise<void> => {
  render(() => (
    <RouterContext
      value={{
        router,
        navigator: getNavigator(router),
        routeSelector: () => false,
      }}
    >
      <App />
    </RouterContext>
  ));
  await shown();
};

const on = () => router.getState()?.name;

const comesTo = (name: string) =>
  vi.waitFor(() => {
    expect(on()).toBe(name);
  });

/** Its handler waits for nothing. */
const Part = (props: { id: string; children?: JSX.Element }): JSX.Element => {
  useRouteExit((exit) => {
    hear(props.id, exit);
  });

  return (
    <section>
      {props.id}
      {props.children}
    </section>
  );
};

/** Plays its exit in its own markup, and says when it is over. */
const Animated = (props: { id: string }): JSX.Element => {
  const [isLeaving, setLeaving] = createSignal(false);
  let over: () => void;

  useRouteExit((exit) => {
    hear(props.id, exit);
    setLeaving(true);

    return new Promise<void>((resolve) => {
      over = resolve;
    });
  });
  createEffect(isLeaving, (leaving) => {
    if (leaving) {
      over();
    }
  });

  return <p class={isLeaving() ? "leaving" : ""}>{props.id}</p>;
};

/** Saves what the visitor has typed as they leave page B. */
const Saving = (): JSX.Element => {
  useRouteExit(({ route }) =>
    route.name === "b"
      ? new Promise<void>((resolve, reject) => {
          saved = resolve;
          failed = reject;
        })
      : undefined,
  );

  return null;
};

const Views = (props: { a?: JSX.Element }): JSX.Element => (
  <>
    <Part id="header" />
    <RouteView nodeName="">
      <RouteView.Match segment="a">{props.a}</RouteView.Match>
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

/** Shows page A by a condition of the application's own. */
const Condition = (): JSX.Element => {
  const route = useRoute();

  return (
    <Show when={route().route.name === "a"}>
      <Animated id="a" />
    </Show>
  );
};

/** Shows the section that the router is in. On a 404 its node is the 404 itself. */
const Section = (): JSX.Element => {
  const route = useRoute();

  return (
    <Show keyed when={route().route.name.replace(/\..*/, "")}>
      {(nodeName) => (
        <RouteView nodeName={nodeName}>
          <RouteView.Match segment="list">
            <Part id="list" />
          </RouteView.Match>
          <RouteView.NotFound>
            <Part id="404" />
          </RouteView.NotFound>
        </RouteView>
      )}
    </Show>
  );
};

describe("the exit of a page before the next one is shown (#3484)", () => {
  beforeEach(async () => {
    heard = {};
    router = createRouter([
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
    ]);
    await router.start("/a");
  });

  afterEach(() => {
    router.dispose();
  });

  it("a page hears its own alone, and what is around the view hears each one", async () => {
    sendOn("b", "c");
    await open(() => <Views a={<Animated id="a" />} />);
    go("b");

    await comesTo("c");

    expect(heard).toStrictEqual({
      a: ["a to b"],
      header: ["a to b", "b to c"],
    });
  });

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
      await open(() => <Views a={<Animated id="a" />} />);
      takeAway();
      go("c");

      expect(on()).toBe(UNKNOWN_ROUTE);

      await comesTo("c");

      expect(heard).toStrictEqual({ a: ["404 to c"], header: ["404 to c"] });
    },
  );

  it("a page that a condition of the app removes does not hold the visitor", async () => {
    sendOn("b", "c");
    await open(Condition);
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
    await open(() => <Views />);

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
      await open(Section);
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
      await open(() => (
        <RouteView nodeName="users">
          <RouteView.Match segment="list">
            <Part id="list" />
          </RouteView.Match>
          <RouteView.Self>
            <Part id="self" />
          </RouteView.Self>
        </RouteView>
      ));

      for (const name of path) {
        go(name);
      }

      await comesTo(path.at(-1)!);

      expect(heard).toStrictEqual(exits);
    },
  );

  it("a page hears that the visitor is sent back to it, and its next exit", async () => {
    await open(() => <Views a={<Part id="a" />} />);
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
    await open(() => <Views a={<Animated id="a" />} />);
    go("b");
    await vi.waitFor(() => {
      expect(heard.header).toStrictEqual(["a to b", "b to a"]);
    });
    await comesTo("a");
    await shown();

    expect(screen.getByText("a").className).toBe("");

    go("c");

    await comesTo("c");

    expect(heard.a).toStrictEqual(["a to b", "b to a", "a to c"]);
  });

  it.each([
    ["", open],
    [", by a context of the app", openByContext],
  ])(
    "the router waits for the handler of a component that the app removes, once its route has been shown%s",
    async (_name, openApp) => {
      const [isOpen, setOpen] = createSignal(true);

      await openApp(() => (
        <Show when={isOpen()}>
          <Saving />
        </Show>
      ));
      go("b");
      await shown();
      go("c");
      setOpen(false);
      await shown();

      expect(on()).toBe("b");

      saved();

      await comesTo("c");
    },
  );

  it("a late error of a component that the app has removed refuses nothing, unless its route had been shown", async () => {
    const [isOpen, setOpen] = createSignal(true);

    await open(() => (
      <Show when={isOpen()}>
        <Saving />
      </Show>
    ));
    go("b");
    const navigation = router.navigate("c");

    setOpen(false);
    await shown();
    failed(new Error("not saved"));

    await expect(navigation).resolves.toHaveProperty("name", "c");
  });

  // A nested view is not told of a navigation below the page that it shows (#3434).
  it("a page that stays on the screen hears the next one", async () => {
    await router.navigate("users.list");
    await open(() => (
      <RouteView nodeName="users">
        <RouteView.Match segment="list" exact>
          <Part id="list" />
        </RouteView.Match>
      </RouteView>
    ));
    go("users.list.edit");
    await shown();

    expect(screen.getByText("list")).toBeInTheDocument();

    go("c");

    await comesTo("c");

    expect(heard).toStrictEqual({
      list: ["users.list to users.list.edit", "users.list.edit to c"],
    });
  });

  it("a widget on the page, in a provider of its own for the same router, hears the exit from the page alone", async () => {
    await open(() => (
      <Views
        a={
          <RouterProvider router={router}>
            <Part id="widget" />
          </RouterProvider>
        }
      />
    ));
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
    const inner = createRouter([
      { name: "one", path: "/one" },
      { name: "two", path: "/two" },
      { name: "three", path: "/three" },
    ]);

    await inner.start("/one");
    await open(() => (
      <Views
        a={
          <RouterProvider router={inner}>
            <Part id="widget" />
          </RouterProvider>
        }
      />
    ));
    router = inner;
    go("two");
    go("three");

    await comesTo("three");

    expect(heard).toStrictEqual({ widget: ["one to two", "two to three"] });

    page.dispose();
  });
});
