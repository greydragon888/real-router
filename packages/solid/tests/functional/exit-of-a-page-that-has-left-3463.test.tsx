import { createRouter, getNavigator } from "@real-router/core";
import { getRoutesApi } from "@real-router/core/api";
import { render } from "@solidjs/testing-library";
import {
  Errored,
  Match,
  Show,
  Switch,
  createEffect,
  createMemo,
  createRenderEffect,
  createRoot,
  createSignal,
  flush,
  onSettled,
  untrack,
} from "solid-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  RouterContext,
  RouterProvider,
  RouteView,
  useRoute,
  useRouteExit,
} from "@real-router/solid";

import type { Router, State } from "@real-router/core";
import type { JSX } from "@solidjs/web";

// Solid creates the next page before it removes the one that the visitor has left,
// and keeps that one on the screen while the next one waits for its data. Its exit is
// over by then: it is asked about no other, for a page that waits for its own
// animation would never answer (#3463).

const createSite = (): Router =>
  createRouter([
    {
      name: "site",
      path: "/",
      children: [
        { name: "home", path: "/home" },
        { name: "account", path: "/account" },
        { name: "login", path: "/login" },
        { name: "terms", path: "/terms" },
        { name: "user", path: "/user/:id" },
      ],
    },
  ]);

const SIGNED_OUT = [
  { name: "site", path: "/", children: [{ name: "login", path: "/login" }] },
];

type Hears = (
  whose: string,
  route: State,
  nextRoute: State,
) => void | Promise<void>;

type Pages = Record<"home" | "account" | "login" | "terms", () => JSX.Element>;

/** What of a page Solid runs before it removes the page before it. */
const AS_IT_IS_CREATED: Record<string, (run: () => void) => JSX.Element> = {
  body: (run) => {
    run();

    return "account";
  },
  "render effect": (run) => {
    createRenderEffect(() => {}, run);

    return "account";
  },
  "body of a component in it": (run) => {
    const Part = (): JSX.Element => {
      run();

      return "part";
    };

    return <p>account {<Part />}</p>;
  },
};

const settled = () => new Promise((resolve) => setTimeout(resolve));

describe("the exit of a page that has left (#3463)", () => {
  let router: Router;
  let heard: Record<string, string[]>;
  let hears: Hears;

  beforeEach(async () => {
    heard = {};
    hears = (whose, route, nextRoute) => {
      const [from, to] = [route, nextRoute].map(({ name }) =>
        name.replace("site.", ""),
      );

      heard[whose] = [...(heard[whose] ?? []), `${from} to ${to}`];
    };
    router = createSite();
    await router.start("/home");
  });

  afterEach(() => {
    router.stop();
  });

  const on = () => router.getState()?.name;

  const Part = (props: { name: string }): JSX.Element => {
    useRouteExit(({ route, nextRoute }) => hears(props.name, route, nextRoute));

    return null;
  };

  // The page plays its exit in its own markup, and says when it is over.
  const Home = (): JSX.Element => {
    const [isLeaving, setLeaving] = createSignal(false);
    let over: () => void;

    useRouteExit(async ({ route, nextRoute }) => {
      const isHeard = hears("home", route, nextRoute);

      setLeaving(true);
      await new Promise<void>((resolve) => {
        over = resolve;
      });
      await isHeard;
    });
    createEffect(isLeaving, (leaving) => {
      if (leaving) {
        over();
      }
    });

    return <p class={isLeaving() ? "leaving" : ""}>home</p>;
  };

  const PassingAccount = (): JSX.Element => {
    void router.navigate("site.login");

    return "account";
  };

  const WaitingAccount = (): JSX.Element => {
    const data = createMemo(() => new Promise<string>(() => {}));

    return <p>{data()}</p>;
  };

  const View = (props: { pages: Pages }): JSX.Element => (
    <RouteView nodeName="site">
      <RouteView.Match segment="home">{props.pages.home()}</RouteView.Match>
      <RouteView.Match segment="account">
        {props.pages.account()}
      </RouteView.Match>
      <RouteView.Match segment="login">{props.pages.login()}</RouteView.Match>
      <RouteView.Match segment="terms">{props.pages.terms()}</RouteView.Match>
    </RouteView>
  );

  const VIEWS: Record<string, (props: { pages: Pages }) => JSX.Element> = {
    "a <RouteView>": View,
    "a <RouteView> in a page of a <RouteView>": (props) => (
      <RouteView nodeName="">
        <RouteView.Match segment="site">
          <Part name="site" />
          <View pages={props.pages} />
        </RouteView.Match>
      </RouteView>
    ),
    "a <RouteView> in a provider of its own": (props) => (
      <RouterProvider router={router}>
        <View pages={props.pages} />
      </RouterProvider>
    ),
    "a <Switch> of the app": (props) => {
      const route = useRoute();
      const isOn = (name: string): boolean => route().route.name === name;

      return (
        <Switch>
          <Match when={isOn("site.home")}>{props.pages.home()}</Match>
          <Match when={isOn("site.account")}>{props.pages.account()}</Match>
          <Match when={isOn("site.login")}>{props.pages.login()}</Match>
          <Match when={isOn("site.terms")}>{props.pages.terms()}</Match>
        </Switch>
      );
    },
    "a <Switch> of the app in a page of a <RouteView>": (props) => {
      const Pages = VIEWS["a <Switch> of the app"];

      return (
        <RouteView nodeName="">
          <RouteView.Match segment="site">
            <Part name="site" />
            <Pages pages={props.pages} />
          </RouteView.Match>
        </RouteView>
      );
    },
    "a condition of the app": (props) => {
      const route = useRoute();
      const name = () => route().route.name.replace("site.", "") as keyof Pages;

      return <>{(props.pages[name()] as Pages["home"] | undefined)?.()}</>;
    },
    // Solid comes to the page before the conditions, and then removes it.
    "conditions of the app over a memo": (props) => {
      const route = useRoute();
      const name = createMemo(() => route().route.name);

      return (
        <>
          {name() === "site.home" && props.pages.home()}
          {name() === "site.account" && props.pages.account()}
          {name() === "site.login" && props.pages.login()}
          {name() === "site.terms" && props.pages.terms()}
        </>
      );
    },
  };

  const [isOpen] = createSignal(true);

  /** The deeper a component is, the later Solid comes to it: here, behind the pages. */
  const Deep = (props: {
    levels: number;
    children: JSX.Element;
  }): JSX.Element => (
    <Show when={isOpen()}>
      {props.levels === 0 ? (
        props.children
      ) : (
        <Deep levels={props.levels - 1}>{props.children}</Deep>
      )}
    </Show>
  );

  const open = (
    view: string,
    Account: () => JSX.Element = () => "account",
    Footer: () => JSX.Element = () => <Part name="footer" />,
  ): HTMLElement => {
    const Pages = VIEWS[view];

    return render(() => (
      <RouterProvider router={router}>
        <Part name="header" />
        <Pages
          pages={{
            home: () => <Home />,
            account: () => <Account />,
            login: () => "login",
            terms: () => (
              <>
                <Part name="terms" />
                terms
              </>
            ),
          }}
        />
        <Deep levels={8}>
          <Footer />
        </Deep>
      </RouterProvider>
    )).container;
  };

  /** The components that stay hear each navigation once. */
  const heardIn = (view: string, ...navigations: string[]) => ({
    header: navigations,
    footer: navigations,
    ...(view.endsWith("in a page of a <RouteView>") && { site: navigations }),
  });

  // What the cells below ask of the footer stands on it.
  it("Solid comes to the footer behind the next page of a <Switch>", async () => {
    const order: string[] = [];

    open(
      "a <Switch> of the app",
      () => {
        order.push("account opens");

        return "account";
      },
      () => {
        const route = useRoute();

        createMemo(() => {
          order.push(`the footer is on ${route().route.name}`);
        });

        return null;
      },
    );
    await router.navigate("site.account");
    await settled();

    expect(order).toStrictEqual([
      "the footer is on site.home",
      "account opens",
      "the footer is on site.account",
    ]);
  });

  describe.each(Object.keys(VIEWS))("%s", (view) => {
    it.each(Object.keys(AS_IT_IS_CREATED))(
      "the next page sends the visitor on from its %s",
      async (moment) => {
        const container = open(view, () =>
          AS_IT_IS_CREATED[moment](() => void router.navigate("site.login")),
        );

        await router.navigate("site.account");
        await settled();

        expect(on()).toBe("site.login");
        expect(container.textContent).toBe("login");
        expect(heard).toStrictEqual({
          home: ["home to account"],
          ...heardIn(view, "home to account", "account to login"),
        });
      },
    );

    it("the next page, opened by an effect of the app, sends the visitor on from its body", async () => {
      const [target, setTarget] = createSignal<string>();

      await router.navigate("site.terms");
      open(view, PassingAccount);

      const dispose = createRoot((end) => {
        createEffect(target, (name) => {
          if (name !== undefined) {
            void router.navigate(name);
          }
        });

        return end;
      });

      setTarget("site.account");
      await settled();
      dispose();

      expect(on()).toBe("site.login");
      expect(heard).toStrictEqual({
        terms: ["terms to account"],
        ...heardIn(view, "terms to account", "account to login"),
      });
    });

    it.each([
      { whose: "home", from: "site.home", to: "site.account" },
      { whose: "footer", from: "site.account", to: "site.login" },
    ])(
      "$whose holds the visitor for as long as it asks to",
      async ({ whose, from, to }) => {
        let letGo = (): void => {};

        hears = (name, _route, nextRoute) =>
          name === whose && nextRoute.name === to
            ? new Promise<void>((resolve) => {
                letGo = resolve;
              })
            : undefined;
        open(view, PassingAccount);
        void router.navigate("site.account");
        await settled();

        expect(on()).toBe(from);

        letGo();
        await settled();

        expect(on()).toBe("site.login");
      },
    );

    it("a component that stays hears the exit from a 404 shown twice", async () => {
      open(view);
      router.navigateToNotFound("/nowhere");
      router.navigateToNotFound("/nowhere");
      await settled();
      heard = {};
      await router.navigate("site.login");

      expect(heard.footer).toStrictEqual(["@@router/UNKNOWN_ROUTE to login"]);
    });

    it("a page hears its exit as a log-out takes its route away", async () => {
      await router.navigate("site.terms");
      open(view);
      // The router puts a 404 in the place of the route, and asks no handler.
      getRoutesApi(router).replace(SIGNED_OUT);
      await router.navigate("site.login");

      expect(on()).toBe("site.login");
      expect(heard.terms).toStrictEqual(["@@router/UNKNOWN_ROUTE to login"]);
    });
  });

  it("a component that stays hears no navigation that another has replaced", async () => {
    open("a condition of the app", () => {
      router.navigate("site.login").catch(() => {});
      void router.navigate("site.terms");

      return "account";
    });
    await router.navigate("site.account");
    await settled();

    expect(on()).toBe("site.terms");
    expect(heard.footer).toStrictEqual(["home to account", "account to terms"]);
  });

  // Solid comes to the page before a condition over a memo, and removes it once the data
  // is there. Until then nothing tells that it goes.
  it.each(Object.keys(VIEWS).filter((view) => !view.endsWith("over a memo")))(
    "%s: the visitor follows a link while the next page waits for its data",
    async (view) => {
      const container = open(view, WaitingAccount);

      await router.navigate("site.account");
      await settled();

      expect(container.textContent).toBe("home");

      void router.navigate("site.login");
      await settled();

      expect(on()).toBe("site.login");
      expect(container.textContent).toBe("login");
      expect(heard).toStrictEqual({
        home: ["home to account"],
        ...heardIn(view, "home to account", "account to login"),
      });
    },
  );

  it("a form is asked about the exit while the one of another user waits for its data", async () => {
    const Form = (props: { user: string }): JSX.Element => {
      const user = untrack(() => props.user);
      const data = createMemo(() =>
        user === "1" ? "form of 1" : new Promise<string>(() => {}),
      );

      return (
        <p>
          <Part name={`form of ${user}`} />
          {data()}
        </p>
      );
    };
    const User = (): JSX.Element => {
      const route = useRoute();

      return (
        <Show keyed when={route().route.params.id as string}>
          {(id) => <Form user={id} />}
        </Show>
      );
    };

    await router.navigate("site.user", { id: "1" });

    const { container } = render(() => (
      <RouterProvider router={router}>
        <RouteView nodeName="site">
          <RouteView.Match segment="user">
            <User />
          </RouteView.Match>
          <RouteView.Match segment="login">login</RouteView.Match>
        </RouteView>
      </RouterProvider>
    ));

    await router.navigate("site.user", { id: "2" });
    await settled();

    // It is on the screen, and by default another user is no exit.
    expect(container.textContent).toBe("form of 1");
    expect(heard).toStrictEqual({});

    await router.navigate("site.login");

    expect(heard).toStrictEqual({ "form of 1": ["user to login"] });
  });

  it("a page of a <RouteView> opens its menu while the next one waits for its data", async () => {
    const mounted = vi.fn();

    const Menu = (): JSX.Element => {
      let element: HTMLElement | undefined;

      onSettled(() => {
        mounted(element?.isConnected);
      });

      return (
        <menu
          ref={(it) => {
            element = it;
          }}
        >
          menu
        </menu>
      );
    };
    const PageWithMenu = (): JSX.Element => {
      const [isMenuOpen, setMenuOpen] = createSignal(false);

      return (
        <>
          <button onClick={() => setMenuOpen(true)}>open</button>
          <Show when={isMenuOpen()}>
            <Menu />
          </Show>
        </>
      );
    };
    const { container } = render(() => (
      <RouterProvider router={router}>
        <main>
          <RouteView nodeName="site">
            <RouteView.Match segment="home">
              <PageWithMenu />
            </RouteView.Match>
            <RouteView.Match segment="account">
              <WaitingAccount />
            </RouteView.Match>
          </RouteView>
        </main>
      </RouterProvider>
    ));

    await router.navigate("site.account");
    await settled();
    container.querySelector("button")?.click();
    await settled();

    expect(container.textContent).toBe("openmenu");
    // The page has it on the screen by then.
    expect(mounted.mock.calls).toStrictEqual([[true]]);
  });

  it("a menu that the app opens by a condition right in a page of a <RouteView> is created once", async () => {
    const created = vi.fn();
    const [isMenuOpen, setMenuOpen] = createSignal(false);
    const Menu = (): JSX.Element => {
      created();

      return <menu>menu</menu>;
    };
    const { container } = render(() => (
      <RouterProvider router={router}>
        <RouteView nodeName="site">
          <RouteView.Match segment="home">
            {isMenuOpen() ? <Menu /> : "home"}
          </RouteView.Match>
        </RouteView>
      </RouterProvider>
    ));

    setMenuOpen(true);
    await settled();

    expect(container.textContent).toBe("menu");
    expect(created).toHaveBeenCalledTimes(1);
  });

  it("a condition that is all of a <RouteView.Match> takes effect while the next page waits for its data", async () => {
    const [isMenuOpen, setMenuOpen] = createSignal(false);
    const { container } = render(() => (
      <RouterProvider router={router}>
        <main>
          <RouteView nodeName="site">
            <RouteView.Match segment="home">
              {isMenuOpen() ? "menu" : "home"}
            </RouteView.Match>
            <RouteView.Match segment="account">
              <WaitingAccount />
            </RouteView.Match>
          </RouteView>
        </main>
      </RouterProvider>
    ));

    await router.navigate("site.account");
    await settled();
    setMenuOpen(true);
    await settled();

    expect(container.textContent).toBe("menu");
  });

  it.each([
    "a <RouteView>",
    "a <RouteView> in a page of a <RouteView>",
    "a <RouteView> in a provider of its own",
  ])(
    "%s never mounts a page that sends the visitor on from its body",
    async (view) => {
      const mounted = vi.fn();
      let isSignedIn = false;

      // What an arrow function around a `push()` gives: the router does not wait for it.
      hears = () => 1 as never;
      open(view, () => {
        onSettled(mounted);

        return isSignedIn ? "account" : <PassingAccount />;
      });
      await router.navigate("site.account");
      await settled();

      expect(on()).toBe("site.login");
      expect(mounted).not.toHaveBeenCalled();

      isSignedIn = true;
      await router.navigate("site.account");
      await settled();

      expect(on()).toBe("site.account");
      expect(mounted).toHaveBeenCalledTimes(1);
    },
  );

  describe("a component that the app shows beside a <RouteView> does not hold the visitor", () => {
    const Beside = (props: { children: JSX.Element }): JSX.Element => {
      const route = useRoute();

      return (
        <Deep levels={8}>
          <Show when={route().route.name === "site.home"}>
            {props.children}
          </Show>
        </Deep>
      );
    };

    // The view has its next page at once, and nothing tells yet that this one goes.
    const both = ["home to account", "account to login"];

    it("once it has left", async () => {
      render(() => (
        <RouterProvider router={router}>
          <RouteView nodeName="site">
            <RouteView.Match segment="account">
              <PassingAccount />
            </RouteView.Match>
            <RouteView.Match segment="login">login</RouteView.Match>
          </RouteView>
          <Beside>
            <Home />
          </Beside>
        </RouterProvider>
      ));
      await router.navigate("site.account");
      await settled();

      expect(on()).toBe("site.login");
      expect(heard.home).toStrictEqual(both);
    });

    // Solid keeps it on the screen until then.
    it("while the next page waits for its data", async () => {
      const isHeard = hears;

      hears = (whose, route, nextRoute) => {
        void isHeard(whose, route, nextRoute);

        return route.name === "site.home"
          ? undefined
          : new Promise<void>(() => {});
      };
      const { container } = render(() => (
        <RouterProvider router={router}>
          <RouteView nodeName="site">
            <RouteView.Match segment="account">
              <PassingAccount />
              <WaitingAccount />
            </RouteView.Match>
            <RouteView.Match segment="login">login</RouteView.Match>
          </RouteView>
          <Beside>
            home
            <Part name="home" />
          </Beside>
        </RouterProvider>
      ));
      const seen: string[] = [];

      router.subscribe(({ route }) => {
        seen.push(`${container.textContent} on ${route.name}`);
      });
      await router.navigate("site.account");
      await settled();

      expect(on()).toBe("site.login");
      expect(heard.home).toStrictEqual(both);
      expect(seen).toStrictEqual([
        "home on site.account",
        "home on site.login",
      ]);
    });
  });

  it("a page of a <RouteView> that closes hears its exit alone, though another one opens the next page", async () => {
    render(() => (
      <RouterProvider router={router}>
        <RouteView nodeName="site.home">
          <RouteView.Self>
            <Part name="aside" />
          </RouteView.Self>
        </RouteView>
        <RouteView nodeName="site">
          <RouteView.Match segment="home">home</RouteView.Match>
          <RouteView.Match segment="account">
            <PassingAccount />
          </RouteView.Match>
        </RouteView>
      </RouterProvider>
    ));
    await router.navigate("site.account");
    await settled();

    expect(on()).toBe("site.login");
    expect(heard).toStrictEqual({ aside: ["home to account"] });
  });

  // The view opens its first page, and the page before goes.
  it("a page under a <Switch> of the app is asked about its own exit alone, though the next one has a <RouteView> in it", async () => {
    const Sections = (): JSX.Element => {
      const route = useRoute();

      return (
        <Switch fallback="login">
          <Match when={route().route.name === "site.home"}>
            <Home />
          </Match>
          <Match when={route().route.name === "site.account"}>
            <RouteView nodeName="site">
              <RouteView.Match segment="account">
                <PassingAccount />
              </RouteView.Match>
            </RouteView>
          </Match>
        </Switch>
      );
    };

    render(() => (
      <RouterProvider router={router}>
        <Sections />
      </RouterProvider>
    ));
    await router.navigate("site.account");
    await settled();

    expect(on()).toBe("site.login");
    expect(heard).toStrictEqual({ home: ["home to account"] });
  });

  // The view in the page closes with it, and opens no other page.
  it("a page with a <RouteView> in it, under a condition of the app, is asked about its own exit alone", async () => {
    const Sections = (): JSX.Element => {
      const route = useRoute();
      const name = createMemo(() => route().route.name);
      const Terms = (): JSX.Element => (
        <>
          <Part name="terms" />
          <RouteView nodeName="site.terms">
            <RouteView.Self>terms</RouteView.Self>
          </RouteView>
        </>
      );

      return <>{name() === "site.terms" ? <Terms /> : <PassingAccount />}</>;
    };

    await router.navigate("site.terms");

    const { container } = render(() => (
      <RouterProvider router={router}>
        <Sections />
        <Part name="footer" />
      </RouterProvider>
    ));

    expect(container).toHaveTextContent("terms");

    await router.navigate("site.account");
    await settled();

    expect(on()).toBe("site.login");
    expect(heard).toStrictEqual({
      terms: ["terms to account"],
      footer: ["terms to account", "account to login"],
    });
  });

  it("a page keeps its state while the app shows something else in place of its <RouteView>", async () => {
    const [isMenuOpen, setMenuOpen] = createSignal(false);
    const Counter = (): JSX.Element => {
      const [count, setCount] = createSignal(0);

      return (
        <button onClick={() => setCount((last) => last + 1)}>{count()}</button>
      );
    };
    const App = (): JSX.Element => {
      const view = (
        <RouteView nodeName="site">
          <RouteView.Match segment="home">
            <Counter />
          </RouteView.Match>
        </RouteView>
      );

      return (
        <Show when={isMenuOpen()} fallback={view}>
          menu
        </Show>
      );
    };
    const { container } = render(() => (
      <RouterProvider router={router}>
        <App />
      </RouterProvider>
    ));

    container.querySelector("button")?.click();
    flush();

    expect(container.textContent).toBe("1");

    setMenuOpen(true);
    flush();

    expect(container.textContent).toBe("menu");

    setMenuOpen(false);
    flush();

    expect(container.textContent).toBe("1");
  });

  it("a layout writes a signal as a page sends the visitor on from its body", async () => {
    const warn = vi.spyOn(console, "warn");
    const Layout = (): JSX.Element => {
      const [isMenuOpen, setMenuOpen] = createSignal(true);

      useRouteExit(({ route }) => {
        if (route.name === "site.account" && isMenuOpen()) {
          setMenuOpen(false);
        }
      });

      return (
        <main class={isMenuOpen() ? "menu" : ""}>
          <RouteView nodeName="site">
            <RouteView.Match segment="account">
              <PassingAccount />
            </RouteView.Match>
            <RouteView.Match segment="login">login</RouteView.Match>
          </RouteView>
        </main>
      );
    };
    const { container } = render(() => (
      <RouterProvider router={router}>
        <Layout />
      </RouterProvider>
    ));

    await router.navigate("site.account");
    await settled();

    expect(on()).toBe("site.login");
    expect(container.innerHTML).toBe('<main class="">login</main>');
    expect(warn).not.toHaveBeenCalled();
  });

  const OwnProvider = (props: {
    router: Router;
    children: JSX.Element;
  }): JSX.Element => {
    const ownRouter = untrack(() => props.router);

    return (
      <RouterContext
        value={{
          router: ownRouter,
          navigator: getNavigator(ownRouter),
          routeSelector: () => false,
        }}
      >
        {props.children}
      </RouterContext>
    );
  };

  it.each([
    ["the adapter", RouterProvider],
    ["the app", OwnProvider],
  ])(
    "a widget on a page hears the navigations of a router of its own, in a provider of %s",
    async (_whose, Provider) => {
      const widgetRouter = createSite();

      await widgetRouter.start("/account");
      render(() => (
        <RouterProvider router={router}>
          <RouteView nodeName="site">
            <RouteView.Match segment="home">
              <Provider router={widgetRouter}>
                <Part name="widget" />
              </Provider>
            </RouteView.Match>
            <RouteView.Match segment="account">
              <WaitingAccount />
            </RouteView.Match>
          </RouteView>
        </RouterProvider>
      ));
      await router.navigate("site.account");
      await settled();
      // The next page waits for its data, with the widget on the screen.
      await widgetRouter.navigate("site.login");
      widgetRouter.stop();

      expect(heard).toStrictEqual({ widget: ["account to login"] });
    },
  );

  it("a widget on a page, in a provider of its own for the same router, hears the exit from the page alone", async () => {
    render(() => (
      <RouterProvider router={router}>
        <RouteView nodeName="site">
          <RouteView.Match segment="home">
            <RouterProvider router={router}>
              <Part name="widget" />
            </RouterProvider>
          </RouteView.Match>
          <RouteView.Match segment="account">
            <PassingAccount />
          </RouteView.Match>
        </RouteView>
      </RouterProvider>
    ));
    await router.navigate("site.account");
    await settled();

    expect(on()).toBe("site.login");
    expect(heard).toStrictEqual({ widget: ["home to account"] });
  });

  // What the app writes around a page may not stand it, and an `<Errored>` shows its fallback.
  it("the visitor leaves a view that has broken", async () => {
    const [user, setUser] = createSignal<{ name: string } | undefined>({
      name: "Ada",
    });

    render(() => (
      <RouterProvider router={router}>
        <Errored fallback="broken">
          <RouteView nodeName="site">
            <Show when={(user() as { name: string }).name === "Ada"}>
              <RouteView.Match segment="terms">terms</RouteView.Match>
            </Show>
            <RouteView.Match segment="home">
              <Part name="home" />
            </RouteView.Match>
          </RouteView>
        </Errored>
      </RouterProvider>
    ));
    setUser(undefined);
    await settled();
    await router.navigate("site.login");

    expect(on()).toBe("site.login");
    expect(heard).toStrictEqual({ home: ["home to login"] });
  });

  it("a page of the app's own switch hears its exit alone, though a <RouteView> beside it has turned before", async () => {
    await router.navigate("site.terms");

    const Pages = VIEWS["a <Switch> of the app"];

    render(() => (
      <RouterProvider router={router}>
        <RouteView nodeName="site">
          <RouteView.Match segment="terms">terms</RouteView.Match>
          <RouteView.Match segment="home">home</RouteView.Match>
        </RouteView>
        <Pages
          pages={{
            home: () => <Home />,
            account: () => <PassingAccount />,
            login: () => "login",
            terms: () => "terms",
          }}
        />
      </RouterProvider>
    ));
    await router.navigate("site.home");
    await settled();
    await router.navigate("site.account");
    await settled();

    expect(on()).toBe("site.login");
    expect(heard).toStrictEqual({ home: ["home to account"] });
  });

  it("in a provider of the app's own a page hears its exit alone, and what is around it each one", async () => {
    render(() => (
      <OwnProvider router={router}>
        <Part name="header" />
        <RouteView nodeName="site">
          <RouteView.Match segment="home">
            <Home />
          </RouteView.Match>
          <RouteView.Match segment="account">
            <PassingAccount />
          </RouteView.Match>
        </RouteView>
      </OwnProvider>
    ));
    await router.navigate("site.account");
    await settled();

    expect(on()).toBe("site.login");
    expect(heard).toStrictEqual({
      home: ["home to account"],
      header: ["home to account", "account to login"],
    });
  });
});
