import { createRouter } from "@real-router/core";
import { getPluginApi } from "@real-router/core/api";
import { createContext, hydrate, options, render } from "preact";
import {
  createPortal,
  lazy,
  memo,
  PureComponent,
  Suspense,
  use,
} from "preact/compat";
import { useContext, useEffect, useLayoutEffect, useState } from "preact/hooks";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  onTestFinished,
  vi,
} from "vitest";

import {
  RouterProvider,
  RouteView,
  useNavigator,
  useRoute,
  useRouteEnter,
  useRouteNode,
  useRouter,
} from "@real-router/preact";
import { Await } from "@real-router/preact/ssr";

import type { Navigator, Router } from "@real-router/core";
import type { ComponentChildren, ComponentProps } from "preact";

type UserId = "1" | "2" | "3";

type ProviderOptions = Omit<
  ComponentProps<typeof RouterProvider>,
  "children" | "router"
>;

interface Data {
  /** Settles when the data has come. */
  loaded: Promise<string>;
  /** Throws `loaded` until then, as `use()` does. */
  read: () => string;
  arrive: () => void;
}

function createData(text: string): Data {
  let resolve!: (text: string) => void;
  let ready = false;
  const loaded = new Promise<string>((done) => {
    resolve = done;
  });

  return {
    loaded,
    read: () => {
      if (!ready) {
        // eslint-disable-next-line @typescript-eslint/only-throw-error -- Suspense
        throw loaded;
      }

      return text;
    },
    arrive: () => {
      ready = true;
      resolve(text);
    },
  };
}

/** What the pages of the three users wait for. */
const createDataOf = (part: string): Record<UserId, Data> => ({
  1: createData(`${part} 1`),
  2: createData(`${part} 2`),
  3: createData(`${part} 3`),
});

// Preact drops what a context tells a component that waits for its data, or whose
// render has thrown. Nothing here goes through `act`: it runs the effects at once.
describe("a component follows the route, though Preact drops an update of a context (#3479)", () => {
  let router: Router;
  let container: HTMLDivElement;
  let users: Record<UserId, Data>;

  beforeEach(() => {
    vi.useFakeTimers();
    users = createDataOf("user");
    router = createRouter([
      {
        name: "user",
        path: "/user/:id?tab",
        children: [{ name: "posts", path: "/posts" }],
      },
    ]);
    container = document.createElement("div");
    document.body.append(container);
  });

  afterEach(() => {
    render(null, container);
    container.remove();
    router.stop();
    vi.runOnlyPendingTimers();
    vi.useRealTimers();
  });

  /** Past the paint, and the effects that Preact leaves until after it. */
  const settle = (): Promise<unknown> => vi.advanceTimersByTimeAsync(50);

  /** Opens the page of the first user over the markup of the server. */
  async function open(
    User: () => ComponentChildren,
    providerOptions?: ProviderOptions,
    markup = "<p>from the server</p>",
  ): Promise<void> {
    // Between the boundary and the component that waits.
    const Page = (): ComponentChildren => (
      <section>
        <User />
      </section>
    );

    await router.start("/user/1");
    container.innerHTML = `<section>${markup}</section>`;
    hydrate(
      <RouterProvider router={router} {...providerOptions}>
        <RouteView nodeName="">
          <RouteView.Match segment="user" fallback={<i>wait</i>}>
            <Page />
          </RouteView.Match>
        </RouteView>
      </RouterProvider>,
      container,
    );
    await settle();
  }

  async function go(id: UserId): Promise<void> {
    await router.navigate("user", { id });
    await settle();
  }

  /** The user goes on before the data of the first page has come. */
  async function goOnWhileItWaits(): Promise<void> {
    // Neither the fallback nor a page that has its data: it waits, and hydrates.
    expect(container.textContent).toBe("from the server");

    await go("2");
    users[1].arrive();
    users[2].arrive();
    await settle();
  }

  const useId = (): UserId => useRoute<{ id: UserId }>().route.params.id;
  const useNodeId = (): UserId =>
    useRouteNode("user").route!.params.id as UserId;

  /** The page hears the router by itself, and keeps the user in its own state. */
  const useOwnId = (
    heard: Pick<Navigator, "getState" | "subscribe">,
  ): UserId => {
    const [id, setId] = useState(heard.getState()!.params.id as UserId);

    useEffect(
      () =>
        heard.subscribe(({ route }) => {
          setId(route.params.id as UserId);
        }),
      [heard],
    );

    return id;
  };

  const User = (): ComponentChildren => <p>{users[useId()].read()}</p>;

  /** As one that reads a signal of `@preact/signals`: it refuses a draw with the props it has. */
  class PureUser extends PureComponent {
    render(): ComponentChildren {
      // eslint-disable-next-line @eslint-react/rules-of-hooks -- Preact runs hooks in the render of a class as well
      return <p>{users[useId()].read()}</p>;
    }
  }

  it.each<[string, () => ComponentChildren]>([
    ["a function", () => <User />],
    ["a component that refuses a draw with the same props", () => <PureUser />],
  ])(
    "useRoute() shows the page that the user went on to while it waited: %s",
    async (_what, createPage) => {
      await open(createPage);
      await goOnWhileItWaits();

      expect(container.textContent).toBe("user 2");

      users[3].arrive();
      await go("3");

      expect(container.textContent).toBe("user 3");
    },
  );

  // The effects of that part are yet to run: Preact leaves them until after the
  // paint, and here it runs them as it draws the part for the next page.
  it.each([
    ["useRoute()", useId],
    ["useRouteNode()", useNodeId],
  ])(
    "%s shows the page that the user goes on to in the frame in which a part of the one before has come",
    async (_hook, useGivenId) => {
      const posts = createDataOf("posts");
      const onPaint = vi.fn();

      const Posts = (): ComponentChildren => (
        <i>{posts[useGivenId()].read()}</i>
      );

      await open(
        () => {
          useEffect(() => {
            onPaint();
          }, []);

          return (
            <p>
              {users[useGivenId()].read()}
              <Posts />
            </p>
          );
        },
        {},
        "<p>from the server<i>, and its posts</i></p>",
      );
      users[1].arrive();
      await vi.advanceTimersByTimeAsync(0);

      expect(container.textContent).toBe("user 1, and its posts");
      expect(onPaint).not.toHaveBeenCalled();

      await go("2");
      users[2].arrive();
      posts[1].arrive();
      posts[2].arrive();
      await settle();

      expect(container.textContent).toBe("user 2posts 2");
    },
  );

  // Its posts have waited from the start, so the page still hydrates, and stays on
  // the screen while it waits for the next user.
  it.each([
    ["useRoute()", useId],
    ["useRouteNode()", useNodeId],
    ["useRouter().subscribe()", () => useOwnId(useRouter())],
    ["useNavigator().subscribe()", () => useOwnId(useNavigator())],
  ])(
    "a page that hears of the route by %s goes on twice with the user, though its posts have not come",
    async (_hook, useGivenId) => {
      const posts = createDataOf("posts");

      const Posts = ({ id }: { id: UserId }): ComponentChildren => (
        <i>{posts[id].read()}</i>
      );

      await open(
        () => {
          const id = useGivenId();

          return (
            <p>
              {users[id].read()}
              <Posts id={id} />
            </p>
          );
        },
        {},
        "<p>from the server<i>, and its posts</i></p>",
      );
      users[1].arrive();
      await settle();
      await go("2");
      await go("3");

      expect(container.textContent).toBe("user 1, and its posts");

      for (const data of [users[2], users[3], posts[1], posts[3]]) {
        data.arrive();
      }

      await settle();

      expect(container.textContent).toBe("user 3posts 3");
    },
  );

  // The header sends the page behind its fallback, where the posts are drawn for
  // the next user, while the comments in them still hydrate.
  it("useRoute() shows every part of the page that the user goes on to, though they wait for one another", async () => {
    const posts = createDataOf("posts");
    const comments = createDataOf("comments");

    const Comments = (): ComponentChildren => <i>{comments[useId()].read()}</i>;
    const Posts = (): ComponentChildren => (
      <p>
        {posts[useId()].read()}
        <Comments />
      </p>
    );
    const Feed = (): ComponentChildren => <Posts />;
    const Header = (): ComponentChildren => <h1>{users[useId()].read()}</h1>;

    await open(
      () => (
        <>
          <Header />
          <Suspense fallback="the feed is loading">
            <Feed />
          </Suspense>
        </>
      ),
      {},
      "<h1>user 1</h1><p>posts 1<i>, and their comments</i></p>",
    );
    users[1].arrive();
    posts[1].arrive();
    await settle();

    expect(container.textContent).toBe("user 1posts 1, and their comments");

    await go("2");

    expect(container.textContent).toBe("wait");

    users[2].arrive();
    await settle();
    posts[2].arrive();
    await settle();
    comments[1].arrive();
    comments[2].arrive();
    await settle();

    expect(container.textContent).toBe("user 2posts 2comments 2");
  });

  // This page has been on the screen, so it comes back with its hooks and reads
  // the context no second time.
  it("useRoute() follows the route after the user has gone on twice while the page waited", async () => {
    await open(() => <p>{users[useId()].read()}</p>);
    users[1].arrive();
    await settle();

    expect(container.textContent).toBe("user 1");

    await go("2");
    await go("3");

    expect(container.textContent).toBe("wait");

    users[2].arrive();
    users[3].arrive();
    await settle();

    expect(container.textContent).toBe("user 3");

    await go("1");

    expect(container.textContent).toBe("user 1");
  });

  // The server has not drawn this page. Preact draws a page anew as it comes back from
  // behind its fallback, but no further than `memo()` once its layout was drawn there.
  it("useRoute() shows the user of the last of three clicks when the data come after them all", async () => {
    const Page = memo(User);

    const Layout = (): ComponentChildren => {
      useRoute();

      return (
        <section>
          <Page />
        </section>
      );
    };

    users[1].arrive();
    await router.start("/user/1");
    render(
      <RouterProvider router={router}>
        <Suspense fallback="loading">
          <Layout />
        </Suspense>
      </RouterProvider>,
      container,
    );
    await settle();
    await go("2");
    await go("3");
    await go("2");

    expect(container.textContent).toBe("loading");

    users[2].arrive();
    users[3].arrive();
    await settle();

    expect(container.textContent).toBe("user 2");
  });

  // The reviews keep their boundary waiting, so nothing but the tabs draws the page.
  it.each<[string, () => ComponentChildren, UserId[]]>([
    ["the page has hydrated", () => <User />, ["1"]],
    ["the page still waits for its data", () => <User />, []],
    ["the page refuses a draw with the same props", () => <PureUser />, ["1"]],
  ])(
    "useRoute() shows the page that the user goes on to at once, though a slow part beside it has not come: %s",
    async (_what, createPage, loaded) => {
      const reviews = createData("reviews");

      const Reviews = (): ComponentChildren => <i>{reviews.read()}</i>;

      /** Is drawn as the user opens the posts, and hands on the same page. */
      const Tabs = ({
        children,
      }: {
        children: ComponentChildren;
      }): ComponentChildren => {
        const { route } = useRouteNode("user.posts");

        return <div class={route ? "posts" : "user"}>{children}</div>;
      };

      loaded.forEach((id) => {
        users[id].arrive();
      });
      await open(
        () => (
          <>
            <Tabs>{createPage()}</Tabs>
            <Reviews />
          </>
        ),
        {},
        "<div><p>user 1</p></div><i>, and their reviews</i>",
      );
      await go("2");

      expect(container.textContent).toBe("user 1, and their reviews");

      users[3].arrive();
      await router.navigate("user.posts", { id: "3" });
      await settle();

      expect(container.textContent).toBe("user 3, and their reviews");
    },
  );

  // Preact gives the parts of a page that waited under one boundary the element
  // around one of them.
  describe("a part of the page that has waited stands in its own place", () => {
    interface LayoutProps {
      children: ComponentChildren;
    }

    let posts: Record<UserId, Data>;

    const Main = ({ children }: LayoutProps): ComponentChildren => (
      <main>{children}</main>
    );
    const Side = ({ children }: LayoutProps): ComponentChildren => (
      <aside>{children}</aside>
    );
    const NoElement = ({ children }: LayoutProps): ComponentChildren =>
      children;
    const RouteLayout = ({ children }: LayoutProps): ComponentChildren => {
      useRoute();

      return children;
    };

    /** The posts of the first user are a list, those of the others are not. */
    const PostsOf = ({ id }: { id: UserId }): ComponentChildren => {
      const text = posts[id].read();

      return id === "1" ? <ul>{text}</ul> : <b>{text}</b>;
    };
    const Posts = (): ComponentChildren => PostsOf({ id: useId() });
    const LazyPosts = lazy(() => Promise.resolve({ default: Posts }));
    /** Its part that waits calls no hook of the adapter. */
    const SideOfPosts = (): ComponentChildren => (
      <Side>
        <PostsOf id={useId()} />
      </Side>
    );

    /** Opens a page of one boundary over the markup of the server. */
    async function openPage(
      markup: string,
      page: ComponentChildren,
    ): Promise<void> {
      container.innerHTML = markup;
      hydrate(
        <RouterProvider router={router}>
          <Suspense fallback="loading">{page}</Suspense>
        </RouterProvider>,
        container,
      );
      await settle();
    }

    /** The user comes after the posts, so the posts get the element around the user. */
    async function load(...ids: UserId[]): Promise<void> {
      for (const data of [posts, users]) {
        ids.forEach((id) => {
          data[id].arrive();
        });
      }

      await settle();
    }

    beforeEach(async () => {
      posts = createDataOf("posts");
      await router.start("/user/1");
    });

    it.each<[string, ComponentChildren, string, string]>([
      [
        "in a layout",
        <Side key="posts">
          <Posts />
        </Side>,
        "<aside><ul>posts 1</ul></aside>",
        "<aside><b>posts 2</b></aside>",
      ],
      [
        "in the container of the application",
        <NoElement key="posts">
          <Posts />
        </NoElement>,
        "<ul>posts 1</ul>",
        "<b>posts 2</b>",
      ],
      [
        "in a layout, when it calls no hook of the adapter",
        <SideOfPosts key="posts" />,
        "<aside><ul>posts 1</ul></aside>",
        "<aside><b>posts 2</b></aside>",
      ],
      [
        "in a layout, when its code has come after the page",
        <Side key="posts">
          <LazyPosts />
        </Side>,
        "<aside><ul>posts 1</ul></aside>",
        "<aside><b>posts 2</b></aside>",
      ],
    ])("%s", async (_place, page, markup, shown) => {
      await openPage(
        `<main><p>user 1</p></main>${markup}`,
        <>
          <Main>
            <User />
          </Main>
          {page}
        </>,
      );
      await go("2");
      await load("1", "2");

      expect(container.innerHTML).toBe(`<main><p>user 2</p></main>${shown}`);
    });

    // Preact puts the weather before the posts, so both have to be in the dialog.
    it("in a portal, beside a part that calls no hook of the adapter", async () => {
      const dialog = document.createElement("dialog");
      const weather = createData("weather");

      const Weather = (): ComponentChildren => <i>{weather.read()}</i>;

      await openPage(
        "<main><p>user 1</p></main>",
        <>
          <Main>
            <User />
          </Main>
          {createPortal(
            <>
              <Weather />
              <Posts />
            </>,
            dialog,
          )}
        </>,
      );
      weather.arrive();
      await load("1");

      expect(container.innerHTML).toBe("<main><p>user 1</p></main>");
      expect(dialog.innerHTML).toBe("<i>weather</i><ul>posts 1</ul>");
    });

    it("in a layout, inside a part that has waited as well", async () => {
      const feed = createData("feed");

      const Feed = ({ children }: LayoutProps): ComponentChildren => {
        feed.read();

        return children;
      };

      await openPage(
        "<main><p>user 1</p></main><aside><ul>posts 1</ul></aside>",
        <>
          <Main>
            <User />
          </Main>
          <Side>
            <Feed>
              <Posts />
            </Feed>
          </Side>
        </>,
      );
      await go("2");
      feed.arrive();
      users[1].arrive();
      users[2].arrive();
      await settle();
      await load("1", "2");

      expect(container.innerHTML).toBe(
        "<main><p>user 2</p></main><aside><b>posts 2</b></aside>",
      );
    });

    // Nothing but the panel still waits, so the end of it wakes the posts, in the
    // middle of the draw that takes it away.
    it("beside a panel that the user has closed while it was loading", async () => {
      let close!: () => void;

      const Panel = ({ isOpen }: { isOpen: boolean }): ComponentChildren =>
        isOpen && (
          <Side>
            <User />
          </Side>
        );
      const Page = (): ComponentChildren => {
        const [isOpen, setIsOpen] = useState(true);

        close = () => {
          setIsOpen(false);
        };

        return (
          <Main>
            <Posts />
            <Panel isOpen={isOpen} />
          </Main>
        );
      };

      await openPage(
        "<main><ul>posts 1</ul><aside><p>user 1</p></aside></main>",
        <Page />,
      );
      posts[1].arrive();
      posts[2].arrive();
      await settle();
      close();
      await settle();

      expect(container.innerHTML).toBe("<main><ul>posts 1</ul></main>");

      await go("2");

      expect(container.innerHTML).toBe("<main><b>posts 2</b></main>");
    });

    // Preact keeps what is behind a fallback out of the document.
    it.each([
      ["in a layout with no element", NoElement],
      ["in a layout with no element, which reads the route", RouteLayout],
    ])(
      "%s, behind the fallback of a boundary right around its own",
      async (_place, Layout) => {
        const comments = createDataOf("comments");

        // `use()` waits at its first read of a promise, though the data have come.
        const Part = ({
          data,
          root: Root,
        }: {
          data: Record<UserId, Data>;
          root: "i" | "p" | "ul";
        }): ComponentChildren => <Root>{use(data[useId()].loaded)}</Root>;

        container.innerHTML =
          "<main><i>comments 1</i><p>user 1</p><ul>posts 1</ul></main>";
        hydrate(
          <RouterProvider router={router}>
            <main>
              <Suspense fallback="loading">
                <Part data={comments} root="i" />
                <Suspense fallback="loading the user">
                  <Layout>
                    <Part data={users} root="p" />
                  </Layout>
                  <Part data={posts} root="ul" />
                </Suspense>
              </Suspense>
            </main>
          </RouterProvider>,
          container,
        );
        await settle();
        comments[1].arrive();
        users[1].arrive();
        await settle();
        await go("2");

        for (const { arrive } of [posts[1], users[2], posts[2]]) {
          arrive();
          await settle();

          expect(container.innerHTML).toBe("<main>loading</main>");
        }

        await go("3");

        for (const { arrive } of [users[3], comments[3], comments[2]]) {
          arrive();
          await settle();
        }

        expect(container.innerHTML).toBe(
          "<main><i>comments 3</i>loading the user</main>",
        );

        posts[3].arrive();
        await settle();

        expect(container.innerHTML).toBe(
          "<main><i>comments 3</i><p>user 3</p><ul>posts 3</ul></main>",
        );
      },
    );

    // `memo()` ends the draw of the boundary once the page was drawn behind the fallback.
    it("in a layout in memo(), on a page that no server has drawn", async () => {
      const MemoMain = memo(Main);
      const MemoSide = memo(Side);
      const user = <User />;
      const list = <Posts />;

      const Page = (): ComponentChildren => {
        useRoute();

        return (
          <section>
            <MemoMain>{user}</MemoMain>
            <MemoSide>{list}</MemoSide>
          </section>
        );
      };

      render(
        <RouterProvider router={router}>
          <Suspense fallback="loading">
            <Page />
          </Suspense>
        </RouterProvider>,
        container,
      );
      await go("2");
      await go("3");

      expect(container.textContent).toBe("loading");

      await load("1", "2", "3");

      expect(container.innerHTML).toBe(
        "<section><main><p>user 3</p></main><aside><b>posts 3</b></aside></section>",
      );
    });
  });

  // One more draw of the search gives the field the text of its state.
  it("a field keeps what the user has typed, though the results beside it have come since", async () => {
    await open(
      () => {
        const [query, setQuery] = useState("");

        return (
          <>
            <input
              value={query}
              onInput={({ currentTarget }) => {
                setQuery(currentTarget.value);
              }}
            />
            <User />
          </>
        );
      },
      {},
      "<input><p>user 1</p>",
    );

    const field = container.querySelector("input")!;

    // As before the page has hydrated: with no event that the search hears.
    field.value = "typed";
    users[1].arrive();
    await settle();

    expect(field.value).toBe("typed");
  });

  // The adapter leaves the `forceUpdate()` of a component to Preact, but for the call
  // that Preact makes when the data have come.
  describe("a component that calls its own forceUpdate()", () => {
    let turnTo!: (id: UserId) => void;
    let drawn: UserId[];

    /** Shows the user that it was turned to, the third one in another element. */
    class OwnUser extends PureComponent {
      id: UserId = "1";

      render(): ComponentChildren {
        // eslint-disable-next-line @eslint-react/rules-of-hooks -- Preact runs hooks in the render of a class as well
        useRoute();
        turnTo = (id) => {
          this.id = id;
          this.forceUpdate();
        };
        drawn.push(this.id);

        const text = users[this.id].read();

        return this.id === "3" ? <b>{text}</b> : <p>{text}</p>;
      }
    }

    beforeEach(async () => {
      drawn = [];
      users[1].arrive();
      await router.start("/user/1");
    });

    it.each<[string, UserId[]]>([
      ["for its data", []],
      ["for the data of another part, though its own have come", ["2"]],
    ])("is not drawn while the page waits %s", async (_what, loaded) => {
      const posts = createData("posts");

      const Posts = (): ComponentChildren => <i>{posts.read()}</i>;

      render(
        <RouterProvider router={router}>
          <Suspense fallback="loading">
            <OwnUser />
            <Posts />
          </Suspense>
        </RouterProvider>,
        container,
      );
      await settle();
      turnTo("2");
      await settle();
      loaded.forEach((id) => {
        users[id].arrive();
      });
      await settle();
      users[3].arrive();
      turnTo("3");
      await settle();

      expect(container.textContent).toBe("loading");
      expect(drawn).not.toContain("3");

      users[2].arrive();
      posts.arrive();
      await settle();

      expect(container.innerHTML).toBe("<b>user 3</b><i>posts</i>");
    });

    it("is drawn behind the fallback that another part keeps there, and begins to wait, and is drawn on the page after that", async () => {
      const posts = createDataOf("posts");

      const Posts = (): ComponentChildren => <i>{posts[useId()].read()}</i>;

      posts[1].arrive();
      render(
        <RouterProvider router={router}>
          <Suspense fallback="loading">
            <OwnUser />
            <Posts />
          </Suspense>
        </RouterProvider>,
        container,
      );
      await settle();
      turnTo("2");
      await settle();
      users[2].arrive();
      await settle();

      expect(container.innerHTML).toBe("<p>user 2</p><i>posts 1</i>");

      await go("2");
      turnTo("3");
      await settle();

      expect(container.innerHTML).toBe("loading");
      expect(drawn).toContain("3");

      users[3].arrive();
      posts[2].arrive();
      await settle();

      expect(container.innerHTML).toBe("<b>user 3</b><i>posts 2</i>");

      turnTo("1");
      await settle();

      expect(container.innerHTML).toBe("<p>user 1</p><i>posts 2</i>");
    });

    it("takes back the one that it has given to a store, though it has waited since", async () => {
      const store = new Set<() => void>();

      class Listener extends OwnUser {
        componentDidMount(): void {
          store.add(this.forceUpdate);
        }

        componentWillUnmount(): void {
          store.delete(this.forceUpdate);
        }
      }

      render(
        <RouterProvider router={router}>
          <Suspense fallback="loading">
            <Listener />
          </Suspense>
        </RouterProvider>,
        container,
      );
      await settle();

      expect(store.size).toBe(1);

      turnTo("2");
      await settle();
      users[2].arrive();
      await settle();

      expect(container.innerHTML).toBe("<p>user 2</p>");

      render(null, container);

      expect(store.size).toBe(0);
    });
  });

  it("<Await> shows the data of the page that the user went on to while it waited", async () => {
    const claim = getPluginApi(router).claimContextNamespace("ssrDataDeferred");

    router.usePlugin(() => ({
      onTransitionLeaveApprove: (toState) => {
        claim.write(toState, {
          user: users[toState.params.id as UserId].loaded,
        });
      },
    }));

    await open(() => (
      <Await<string> name="user">{(name) => <p>{name}</p>}</Await>
    ));
    await goOnWhileItWaits();

    expect(container.textContent).toBe("user 2");
  });

  it("useRouteEnter() calls its handler for the page that the user went on to while it waited", async () => {
    const entered: unknown[] = [];

    await open(() => {
      useRouteEnter(({ route }) => entered.push(route.params.id), {
        skipSameRoute: false,
      });

      return <p>{users[useId()].read()}</p>;
    });
    await goOnWhileItWaits();

    expect(entered).toStrictEqual(["2"]);
  });

  // As this page begins to wait, it has called no hook of the adapter.
  it("useRoute() after the data shows the page that the user went on to, though the theme has changed meanwhile", async () => {
    const ThemeContext = createContext("light");
    let turnTheme!: (theme: string) => void;

    const ThemeProvider = ({
      children,
    }: {
      children: ComponentChildren;
    }): ComponentChildren => {
      const [theme, setTheme] = useState("light");

      turnTheme = setTheme;

      return (
        <ThemeContext.Provider value={theme}>{children}</ThemeContext.Provider>
      );
    };
    const Greeting = (): ComponentChildren => {
      const theme = useContext(ThemeContext);
      const name = users[1].read();

      return (
        <p>
          {name} on page {useId()} in the {theme}
        </p>
      );
    };

    const Page = (): ComponentChildren => <Greeting />;

    await open(() => (
      <ThemeProvider>
        <Page />
      </ThemeProvider>
    ));
    turnTheme("dark");
    await goOnWhileItWaits();

    expect(container.textContent).toBe("user 1 on page 2 in the dark");
  });

  /** Returns what the render queue of Preact throws from now on. */
  function catchFromQueue(): unknown[] {
    const thrown: unknown[] = [];

    options.debounceRendering = (flush) => {
      queueMicrotask(() => {
        try {
          flush();
        } catch (error) {
          thrown.push(error);
        }
      });
    };
    onTestFinished(() => {
      delete options.debounceRendering;
    });

    return thrown;
  }

  it("useRoute() shows the page after the one whose render has thrown", async () => {
    const error = new Error("no such user");
    const thrown = catchFromQueue();

    await open(() => {
      const id = useId();

      if (id === "2") {
        throw error;
      }

      return <p>user {id}</p>;
    });
    await go("2");

    expect(thrown).toStrictEqual([error]);

    await go("3");

    expect(container.textContent).toBe("user 3");
  });

  // Preact queues each part by itself, and goes on with the queue after one has thrown.
  it("useRoute() follows the route in a part, though the data of the one before it have failed", async () => {
    const error = new Error("no reviews");
    const thrown = catchFromQueue();
    let fail!: () => void;
    const reviews = new Promise<string>((_resolve, reject) => {
      fail = () => {
        reject(error);
      };
    });

    const Reviews = (): ComponentChildren => <i>{use(reviews)}</i>;

    await open(
      () => (
        <>
          <Reviews />
          <User />
        </>
      ),
      {},
      "<i>reviews</i><p>user 1</p>",
    );
    users[1].arrive();
    fail();
    await settle();

    expect(thrown).toStrictEqual([error]);

    users[2].arrive();
    await go("2");

    expect(container.textContent).toBe("user 2");
  });

  it("useRoute() follows the route after an effect above it has thrown", async () => {
    const error = new Error("no element to focus");
    let hasThrown = false;

    const opened = open(() => {
      useLayoutEffect(() => {
        if (!hasThrown) {
          hasThrown = true;

          throw error;
        }
      });

      return <p>user {useId()}</p>;
    });

    await expect(opened).rejects.toThrow(error);

    await settle();
    await go("2");

    expect(container.textContent).toBe("user 2");
  });

  // Preact draws anew all that comes back from behind the fallback, but not the
  // title, which the clock has drawn there.
  it("useRoute() shows the page that the user went on to behind a fallback above the provider", async () => {
    let tick!: () => void;

    const Title = memo(() => <h1>{useId()}, </h1>);
    const Clock = (): ComponentChildren => {
      const [time, setTime] = useState(0);

      tick = () => {
        setTime(time + 1);
      };

      return (
        <header>
          <Title />
        </header>
      );
    };

    users[1].arrive();
    await router.start("/user/1");
    render(
      <Suspense fallback="loading">
        <RouterProvider router={router}>
          <Clock />
          <User />
        </RouterProvider>
      </Suspense>,
      container,
    );
    await settle();
    await go("2");

    expect(container.textContent).toBe("loading");

    tick();
    await settle();
    await go("3");
    users[2].arrive();
    users[3].arrive();
    await settle();

    expect(container.textContent).toBe("3, user 3");
  });
});
