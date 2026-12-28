import { createRouter, UNKNOWN_ROUTE } from "@real-router/core";
import { fireEvent, render, screen } from "@solidjs/testing-library";
import {
  createEffect,
  createMemo,
  createSignal,
  Errored,
  Loading,
  Show,
} from "solid-js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  RouterProvider,
  RouteView,
  useRoute,
  useRouteNode,
  useRouteNodeStore,
  useRouter,
  useRouteStore,
} from "@real-router/solid";

import type { Router, State } from "@real-router/core";
import type { JSX } from "@solidjs/web";
import type { Accessor, Component } from "solid-js";

// The URL matches a route, and its page finds nothing behind it: the page calls
// `navigateToNotFound()`, which shows the 404 at the same URL (#2946).
//
// A page that ran its code for the route of the next page would find nothing
// there either, and show the 404 over it. Solid disposes of a page before it
// runs what the page has created, so the cells also hold what each ran for.

const TITLES: Record<string, string | undefined> = {
  "1": "chair",
  "2": "table",
};

const loadTitle = (id: string): Promise<string | undefined> =>
  Promise.resolve(TITLES[id]);

// The ids the page's code ran for.
let ids: unknown[];

type RouteReader = () => Accessor<State | undefined>;

const READERS: Record<string, RouteReader> = {
  "useRoute()": () => {
    const route = useRoute();

    return () => route().route;
  },
  "useRouteNode()": () => {
    const node = useRouteNode("item");

    return () => node().route;
  },
  "useRouteStore()": () => {
    const store = useRouteStore();

    return () => store.route;
  },
  "useRouteNodeStore()": () => {
    const store = useRouteNodeStore("item");

    return () => store.route;
  },
};

type Page = Component<{ item: RouteReader }>;

const LoadingPage: Page = (props) => {
  const router = useRouter();
  const item = props.item();
  const [title, setTitle] = createSignal("");

  createEffect(
    () => item()?.params.id as string,
    (id) => {
      ids.push(id);
      void loadTitle(id).then((loaded) => {
        if (loaded === undefined) {
          router.navigateToNotFound();
        } else {
          setTitle(loaded);
        }
      });
    },
  );

  return <p>item {title()}</p>;
};

const CheckingPage: Page = (props) => {
  const router = useRouter();
  const item = props.item();
  const title = createMemo(() => {
    const id = item()?.params.id as string;

    ids.push(id);

    return TITLES[id];
  });

  createEffect(title, (found) => {
    if (found === undefined) {
      router.navigateToNotFound();
    }
  });

  return <p>item {title()}</p>;
};

const AsyncPage: Page = (props) => {
  const router = useRouter();
  const item = props.item();
  const title = createMemo(async () => {
    const id = item()?.params.id as string;

    ids.push(id);

    const loaded = await loadTitle(id);

    if (loaded === undefined) {
      router.navigateToNotFound();
    }

    return loaded;
  });

  return (
    <Loading fallback="loading">
      <p>item {title()}</p>
    </Loading>
  );
};

type Outlet = Component<{ page: JSX.Element }>;

const ViewOutlet: Outlet = (props) => (
  <RouteView nodeName="">
    <RouteView.Match segment="home">home</RouteView.Match>
    <RouteView.Match segment="user">user</RouteView.Match>
    <RouteView.Match segment="item">{props.page}</RouteView.Match>
    <RouteView.NotFound>not found</RouteView.NotFound>
  </RouteView>
);

const ShowOutlet: Outlet = (props) => {
  const route = useRoute();
  const name = (): string => route().route.name;

  return (
    <Show
      when={name() === "item"}
      fallback={name() === UNKNOWN_ROUTE ? "not found" : name()}
    >
      {props.page}
    </Show>
  );
};

describe("a page that finds its own record missing (#2946)", () => {
  let router: Router;

  beforeEach(async () => {
    ids = [];
    router = createRouter(
      [
        { name: "home", path: "/" },
        { name: "user", path: "/users/:id" },
        { name: "slow", path: "/slow" },
        { name: "item", path: "/items/:id" },
      ],
      { allowNotFound: true },
    );
    await router.start("/");

    let commits = 0;

    router.subscribe(() => {
      commits += 1;

      // A page that every commit shows and that commits again would hang the
      // cell: on a stopped router its next call throws.
      if (commits === 20) {
        router.stop();
      }
    });
  });

  afterEach(() => {
    router.dispose();
  });

  function mount(App: Component) {
    const { container } = render(() => (
      <RouterProvider router={router}>
        <Errored fallback={(error) => `failed: ${String(error())}`}>
          <App />
        </Errored>
      </RouterProvider>
    ));

    const text = (): string => container.textContent.trim();

    return {
      text,
      // The text on the screen once the page's own requests are answered.
      go: async (name: string, id?: string): Promise<string> => {
        await router.navigate(name, id === undefined ? {} : { id });
        await new Promise((resolve) => setTimeout(resolve));

        return text();
      },
    };
  }

  describe.each([
    { shown: "RouteView", Outlet: ViewOutlet },
    { shown: "a <Show> of the app", Outlet: ShowOutlet },
  ])("shown by $shown", ({ Outlet }) => {
    describe.each(Object.keys(READERS))("reading %s", (reader) => {
      it.each([
        { check: "an effect that loads the record", Page: LoadingPage },
        { check: "a memo that looks the record up", Page: CheckingPage },
        { check: "an async memo", Page: AsyncPage },
      ])(
        "$check shows the 404, and runs for its own page only",
        async ({ Page }) => {
          const { go } = mount(() => (
            <Outlet page={<Page item={READERS[reader]} />} />
          ));

          expect([
            await go("item", "1"),
            await go("home"),
            await go("item", "2"),
            await go("user", "7"),
            await go("item", "9"),
          ]).toStrictEqual([
            "item chair",
            "home",
            "item table",
            "user",
            "not found",
          ]);
          expect(router.getState()?.path).toBe("/items/9");
          await expect(go("home")).resolves.toBe("home");
          expect(ids).toStrictEqual(["1", "2", "9"]);
        },
      );
    });
  });

  it("a page that stays on the screen while the next one waits runs for its own route", async () => {
    let finish: (title: string) => void = () => {};

    const SlowPage: Component = () => {
      const title = createMemo(
        () =>
          new Promise<string>((resolve) => {
            finish = resolve;
          }),
      );

      return <p>slow {title()}</p>;
    };

    const { go, text } = mount(() => (
      <RouteView nodeName="">
        <RouteView.Match segment="slow">
          <SlowPage />
        </RouteView.Match>
        <RouteView.Match segment="item">
          <LoadingPage item={READERS["useRoute()"]} />
        </RouteView.Match>
        <RouteView.NotFound>not found</RouteView.NotFound>
      </RouteView>
    ));

    await expect(go("item", "1")).resolves.toBe("item chair");
    await expect(go("slow")).resolves.toBe("item chair");
    expect(router.getState()?.name).toBe("slow");

    finish("page");
    await new Promise((resolve) => setTimeout(resolve));

    expect(text()).toBe("slow page");
    expect(router.getState()?.name).toBe("slow");
    expect(ids).toStrictEqual(["1"]);
  });

  it("a layout whose effect follows the route shows the 404, and calls once more", async () => {
    let calls = 0;

    // Stays mounted while the 404 is shown, and shows it itself.
    const Layout: Component = () => {
      const layoutRouter = useRouter();
      const route = useRoute();
      const [missing, setMissing] = createSignal(false);

      createEffect(
        () => ({ isMissing: missing(), shown: route().route }),
        ({ isMissing }) => {
          if (isMissing) {
            calls += 1;
            layoutRouter.navigateToNotFound();
          }
        },
      );

      return (
        <button onClick={() => setMissing(true)}>
          {route().route.name === UNKNOWN_ROUTE ? "not found" : "found"}
        </button>
      );
    };

    const { go, text } = mount(Layout);

    await expect(go("item", "9")).resolves.toBe("found");

    fireEvent.click(screen.getByRole("button"));
    await new Promise((resolve) => setTimeout(resolve));

    expect(text()).toBe("not found");
    expect(router.isActive()).toBe(true);
    expect(calls).toBe(2);
  });
});
