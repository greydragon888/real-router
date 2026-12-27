// #3170 — a Solid store writes each next state into the objects it holds, so
// both store hooks give it copies: the states the router committed, and the
// arrays an application passed to navigate(), stay as they were.

import { createRouter } from "@real-router/core";
import { getPluginApi } from "@real-router/core/api";
import { render, renderHook, screen } from "@solidjs/testing-library";
import {
  createEffect,
  createResource,
  createSignal,
  For,
  startTransition,
  Suspense,
} from "solid-js";
import { createMutable, createStore } from "solid-js/store";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  RouterProvider,
  useRouteNodeStore,
  useRouteStore,
} from "@real-router/solid";

import type { Router, State } from "@real-router/core";
import type { RouteState } from "@real-router/solid";
import type { JSX } from "solid-js";

interface MenuItem {
  title: string;
  parent?: MenuItem;
  children: MenuItem[];
}

const visitOf = (state: State | undefined): unknown =>
  (state?.context as { visit?: unknown } | undefined)?.visit;

/** What a plugin has for a visit: rows, one of them absent, a bare object. */
const visitData = (visit: number) => ({
  visit,
  rows: [{ id: 1, marks: [visit] }, null],
  bare: Object.assign(Object.create(null) as object, { visit }),
});

/** A menu whose items know their parent: data that refers to itself. */
const createMenu = (): MenuItem => {
  const menu: MenuItem = { title: "menu", children: [] };

  menu.children.push({ title: "guide", parent: menu, children: [] });

  return menu;
};

/** Data of the application that is no plain object. */
class Draft {
  children = [{ title: "draft", children: [] }];
}

/** The list of a data client: a class of its own, made from the rows. */
class Page extends Array<{ visit: number }> {
  get total(): number {
    return this[0].visit;
  }

  constructor(rows: readonly { visit: number }[]) {
    super();
    this.push(...rows);
  }
}

/** Records of the application, and rows that read them: an `id` behind a signal. */
const USERS: Record<string, { id: number }> = {
  ann: { id: 1 },
  bob: { id: 2 },
};

interface UserRow {
  name: string;
  readonly id: number;
}

const userRows = (users: () => typeof USERS): UserRow[] =>
  Object.keys(USERS).map((name) => ({
    name,
    get id(): number {
      return users()[name].id;
    },
  }));

/** A store of the application. */
const storeOf = (title: string, id?: number) =>
  createStore(id === undefined ? { title } : { id, title })[0];

/** A plugin that publishes `make(1)`, `make(2)`, … in `state.context.visit`. */
function publishVisits(
  router: Router,
  make: (visit: number, toState: State) => unknown,
): void {
  const claim = getPluginApi(router).claimContextNamespace("visit");
  let visits = 0;

  router.usePlugin(() => ({
    onTransitionSuccess: (toState) => {
      visits++;
      claim.write(toState, make(visits, toState));
    },
  }));
}

describe.each<[name: string, useStore: () => RouteState]>([
  ["useRouteStore()", () => useRouteStore()],
  ['useRouteNodeStore("list")', () => useRouteNodeStore("list")],
])("%s holds copies of the router's states (#3170)", (_name, useStore) => {
  let router: Router;

  /** Mounts a component that calls the hook, and `setup` with the store. */
  const mountStore = (setup?: (store: RouteState) => void): RouteState =>
    renderHook(
      () => {
        const store = useStore();

        setup?.(store);

        return store;
      },
      {
        wrapper: (props: { children: JSX.Element }) => (
          <RouterProvider router={router}>{props.children}</RouterProvider>
        ),
      },
    ).result;

  const openList = (...tags: string[]): Promise<State> =>
    router.navigate("list", {}, { tags });

  beforeEach(() => {
    router = createRouter([
      { name: "home", path: "/" },
      { name: "list", path: "/list?tags&page" },
    ]);
  });

  afterEach(() => {
    router.stop();
  });

  it("a navigation leaves the state it left as it was", async () => {
    const first = await router.start("/list?tags=a&tags=b");
    const store = mountStore();

    await openList("c", "d");

    expect(store.route?.search.tags).toStrictEqual(["c", "d"]);
    expect(first.search.tags).toStrictEqual(["a", "b"]);
  });

  it("previousRoute keeps the values of the route before", async () => {
    await router.start("/list?tags=a&tags=b");

    const store = mountStore();

    await openList("c", "d");

    expect(store.route?.search.tags).toStrictEqual(["c", "d"]);
    expect(store.previousRoute?.search.tags).toStrictEqual(["a", "b"]);
  });

  it("shows the query of the current route, one navigation after another", async () => {
    await router.start("/list?tags=a&tags=b");

    const store = mountStore();

    await openList("c", "d");
    await openList("e", "f");

    expect(store.route?.search.tags).toStrictEqual(["e", "f"]);
    expect(store.previousRoute?.search.tags).toStrictEqual(["c", "d"]);
  });

  it("an array passed to navigate() stays the caller's", async () => {
    await router.start("/");

    const store = mountStore();
    const tags = ["a", "b"];

    await router.navigate("list", {}, { tags });
    await openList("c");

    expect(store.route?.search.tags).toStrictEqual(["c"]);
    expect(tags).toStrictEqual(["a", "b"]);
  });

  it("a state handed back to the router opens with its own query", async () => {
    const first = await router.start("/list?tags=a&tags=b");

    const Tags = (): JSX.Element => {
      const store = useStore();

      return (
        <p data-testid="tags">{JSON.stringify(store.route?.search.tags)}</p>
      );
    };

    render(() => (
      <RouterProvider router={router}>
        <Tags />
      </RouterProvider>
    ));

    await openList("c", "d");

    expect(screen.getByTestId("tags").textContent).toBe('["c","d"]');

    await getPluginApi(router).navigateToState(first);

    expect(screen.getByTestId("tags").textContent).toBe('["a","b"]');
  });

  it("each state keeps what a plugin published in it", async () => {
    publishVisits(router, visitData);

    const first = await router.start("/list?tags=a");

    mountStore();

    const second = await openList("b");

    await openList("c");

    expect(visitOf(first)).toStrictEqual(visitData(1));
    expect(visitOf(second)).toStrictEqual(visitData(2));
  });

  it("shows what a plugin published for the current and the previous route", async () => {
    publishVisits(router, visitData);
    await router.start("/list?tags=a");

    const store = mountStore();

    await openList("b");
    await openList("c");

    expect(visitOf(store.route)).toStrictEqual(visitData(3));
    expect(visitOf(store.previousRoute)).toStrictEqual(visitData(2));
  });

  it("an object that is not plain data is the same object in the store", async () => {
    const at = new Date(0);
    const pending = Promise.resolve("later");
    const ownKeys = vi.fn(Reflect.ownKeys);
    const pixels = new Proxy(new Draft(), { ownKeys });
    const defaults = Object.freeze(new Draft());

    publishVisits(router, () => ({ at, pending, pixels, defaults }));
    await router.start("/list?tags=a");

    const store = mountStore();

    await openList("b");

    const visit = visitOf(store.route) as Record<string, unknown>;

    expect(store.route?.search.tags).toStrictEqual(["b"]);
    expect(visit.at).toBe(at);
    expect(visit.pending).toBe(pending);
    expect(visit.defaults).toBe(defaults);
    // A long typed array has a key for each number.
    expect(visit.pixels).toBe(pixels);
    expect(ownKeys).not.toHaveBeenCalled();
  });

  it("a list with a Date in each row goes on, though its rows share an id", async () => {
    publishVisits(router, (visit) =>
      Array.from({ length: visit }, () => ({ id: 1, at: new Date(visit) })),
    );
    await router.start("/list?tags=a");

    const store = mountStore();
    const rows = visitOf(store.route);

    await openList("b");

    expect(visitOf(store.route)).toStrictEqual([
      { id: 1, at: new Date(2) },
      { id: 1, at: new Date(2) },
    ]);
    expect(visitOf(store.route)).toBe(rows);
  });

  it("an object without a prototype has none in the store", async () => {
    publishVisits(router, visitData);
    await router.start("/list?tags=a");

    const store = mountStore();

    await openList("b");

    const { bare } = visitOf(store.route) as { bare: object };

    expect(bare).toHaveProperty("visit", 2);
    expect("toString" in bare).toBe(false);
  });

  it("a key named __proto__ is a key in the store", async () => {
    publishVisits(router, () => JSON.parse('{"__proto__":{"rows":2}}'));
    await router.start("/list?tags=a");

    const visit = visitOf(mountStore().route) as object;

    expect(Object.keys(visit)).toStrictEqual(["__proto__"]);
  });

  it("an effect that navigates does not follow what a plugin published", async () => {
    const [user, setUser] = createSignal("");
    const [inbox, setInbox] = createStore({ unread: 1 });

    publishVisits(router, () => inbox);
    await router.start("/");

    const store = mountStore(() => {
      createEffect(() => {
        if (user()) {
          void router.navigate("list");
        }
      });
    });

    setUser("ann");

    expect(store.route?.name).toBe("list");
    expect(visitOf(store.route)).toStrictEqual({ unread: 1 });

    await router.navigate("home");
    setInbox("unread", 2);

    expect(router.getState()?.name).toBe("home");
  });

  it("an object published under two paths re-runs no reader of an unchanged field", async () => {
    const seen: unknown[] = [];

    publishVisits(router, (visit) => {
      const data = visitData(visit);

      return { ...data, current: data.rows[0] };
    });
    await router.start("/list?tags=a");

    const store = mountStore((own) => {
      createEffect(() => {
        const { rows, current } = visitOf(own.route) as ReturnType<
          typeof visitData
        > & { current: { id: number } };

        seen.push([rows[0]?.id, current.id]);
      });
    });

    await openList("b");

    expect(visitOf(store.route)).toHaveProperty("current.marks", [2]);
    expect(seen).toStrictEqual([[1, 1]]);
  });

  it("an array of the store passed to navigate() stays in its state", async () => {
    await router.start("/list?tags=a&tags=b");

    const store = mountStore();
    const second = await router.navigate(
      "list",
      {},
      { tags: store.route?.search.tags, page: "2" },
    );

    await openList("c", "d");

    expect(store.route?.search.tags).toStrictEqual(["c", "d"]);
    expect(second.search.tags).toStrictEqual(["a", "b"]);
  });

  it("an array of previousRoute passed to navigate() stays in its state", async () => {
    await router.start("/list?tags=a&tags=b");

    const store = mountStore();

    await openList("c", "d");

    const third = await router.navigate(
      "list",
      {},
      { ...store.previousRoute?.search },
    );

    expect(third.search.tags).toStrictEqual(["a", "b"]);
    expect(store.route?.search.tags).toStrictEqual(["a", "b"]);
    expect(store.previousRoute?.search.tags).toStrictEqual(["c", "d"]);
  });

  it("a frozen object with a getter re-runs no reader of an unchanged field", async () => {
    const seen: unknown[] = [];

    publishVisits(router, (visit) =>
      Object.freeze({
        rows: visitData(visit).rows,
        get latest(): number {
          return visit;
        },
      }),
    );
    await router.start("/list?tags=a");

    const store = mountStore((own) => {
      createEffect(() => {
        const { rows } = visitOf(own.route) as ReturnType<typeof visitData>;

        seen.push(rows[0]?.id);
      });
    });

    await openList("b");

    expect(visitOf(store.route)).toHaveProperty("latest", 2);
    expect(seen).toStrictEqual([1]);
  });

  it("an object in every row of a list stays in its own state", async () => {
    // One object for all the rows of an odd visit, one for each row of an even.
    const rowsOf = (visit: number) => {
      const make = (_: unknown, id: number) => ({
        author: { name: `author ${visit}` },
        marks: Object.freeze([{ visit }]),
        owner: Object.freeze({ card: { visit } }),
        id,
      });
      const shared = make(undefined, 0);

      return Array.from({ length: 20 }, (_, id) =>
        visit % 2 === 1 ? { ...shared, id } : make(undefined, id),
      );
    };

    publishVisits(router, rowsOf);

    const first = await router.start("/list?tags=a");
    const store = mountStore();
    const second = await openList("b");

    expect(visitOf(store.route)).toStrictEqual(rowsOf(2));

    await openList("c");

    expect(visitOf(store.route)).toStrictEqual(rowsOf(3));
    expect(visitOf(first)).toStrictEqual(rowsOf(1));
    expect(visitOf(second)).toStrictEqual(rowsOf(2));
  });

  it("an object that many rows share goes on in each of them", async () => {
    const postsOf = (visit: number) => {
      const author = { name: `author ${visit}` };
      const posts = Array.from({ length: 30 }, (_, id) => ({ id, author }));

      return visit === 2 ? posts.toReversed() : posts;
    };
    let built = 0;

    const Posts = (): JSX.Element => {
      const store = useStore();

      return (
        <ul data-testid="posts">
          <For each={visitOf(store.route) as ReturnType<typeof postsOf>}>
            {(post) => {
              const author = post.author;

              built++;

              return (
                <li>
                  {post.id} {author.name}
                </li>
              );
            }}
          </For>
        </ul>
      );
    };

    publishVisits(router, postsOf);
    await router.start("/list?tags=a");
    render(() => (
      <RouterProvider router={router}>
        <Posts />
      </RouterProvider>
    ));

    await openList("b");

    expect(
      [...screen.getByTestId("posts").children].map((row) => row.textContent),
    ).toStrictEqual(postsOf(2).map(({ id }) => `${id} author 2`));
    expect(built).toBe(30);
  });

  it.each([
    [
      "a field",
      (visit: number) => Object.assign([{ visit }], { total: visit }),
    ],
    ["a class", (visit: number) => new Page([{ visit }])],
  ])("a list with %s of its own keeps it", async (_, pageOf) => {
    publishVisits(router, pageOf);

    const first = await router.start("/list?tags=a");
    const store = mountStore();

    expect(visitOf(store.route)).toHaveProperty("total", 1);

    await openList("b");

    expect(visitOf(store.route)).toHaveProperty("total", 2);
    expect(visitOf(store.route)).toHaveProperty("[0].visit", 2);
    expect(visitOf(store.previousRoute)).toHaveProperty("total", 1);
    expect(visitOf(first)).toStrictEqual(pageOf(1));
  });

  it("a row whose id is a list goes on when its list is published again", async () => {
    const rows = [
      { id: ["ann", 1], title: "first" },
      { id: ["ann", 2], title: "second" },
    ];

    publishVisits(router, (visit) => ({
      rows: visit === 1 ? rows : rows.toReversed(),
    }));
    await router.start("/list?tags=a");

    const store = mountStore();
    const rowsOf = () => (visitOf(store.route) as { rows: object[] }).rows;
    const [first, second] = rowsOf();

    await openList("b");

    expect(rowsOf()).toStrictEqual(rows.toReversed());
    expect(rowsOf()[0]).toBe(second);
    expect(rowsOf()[1]).toBe(first);
  });

  it("a list of the visited states is not copied over and over", async () => {
    let walks = 0;
    const file = new Proxy(
      { name: "a.txt" },
      {
        ownKeys: (target) => {
          walks++;

          return Reflect.ownKeys(target);
        },
      },
    );
    const visited: State[] = [];

    publishVisits(router, (_visit, toState) => {
      const before = [...visited];

      visited.push(toState);

      return { file, before };
    });
    await router.start("/list?tags=0");

    const store = mountStore();

    for (let i = 1; i < 16; i++) {
      await openList(String(i));
    }

    walks = 0;
    await openList("16");

    // Each state has the list of its own time: 2 ** 16 ways lead to the file.
    expect(walks).toBeLessThan(20_000);

    const { before } = visitOf(store.route) as { before: State[] };

    expect(before.map(({ path }) => path)).toStrictEqual(
      Array.from({ length: 16 }, (_, i) => `/list?tags=${i}`),
    );
  });

  it("a state published in its own context stays as it was", async () => {
    const paths: (string | undefined)[] = [];
    const visits: unknown[] = [];

    publishVisits(router, (visit, toState) => ({
      visit,
      state: visit === 1 ? toState : { name: "none", context: { visit } },
    }));

    const first = await router.start("/list?tags=a");

    mountStore(({ route }) => {
      const context = route?.context as { visit: { visit: number } };

      createEffect(() => paths.push(route?.path));
      createEffect(() => visits.push(context.visit.visit));
    });

    await openList("b");

    expect(visitOf(first)).toHaveProperty("state.name", "list");
    expect(visitOf(first)).toHaveProperty("visit", 1);
    // A component that keeps the route, or its context, goes on.
    expect(paths).toStrictEqual(["/list?tags=a", "/list?tags=b"]);
    expect(visits).toStrictEqual([1, 2]);
  });

  // What a Solid store holds, an object with a getter, and one inside itself.
  describe("what is not plain data", () => {
    it("shows as it was published", async () => {
      const [guide] = createMenu().children;

      publishVisits(router, () => guide);
      await router.start("/list?tags=a");

      const store = mountStore();

      await openList("b");

      const item = visitOf(store.route) as MenuItem;

      expect(store.route?.search.tags).toStrictEqual(["b"]);
      expect(item.parent?.title).toBe("menu");
      expect(item.parent?.children[0]).toBe(item);
    });

    // A store is mounted at every visit: the second one of a node has the menu
    // in its previousRoute.
    it("stays as it was, and so do the states around it", async () => {
      const menu = createMenu();
      const visits = [1, 2, 3, 4, 5, 6, 7];
      const publishedAt = (visit: number, itsMenu: MenuItem): unknown =>
        visit % 3 === 1 ? itsMenu : visitData(visit);

      publishVisits(router, (visit) => publishedAt(visit, menu));

      const states = [await router.start("/list?tags=v1&tags=all")];
      const stores = [mountStore()];

      for (const visit of visits.slice(1)) {
        states.push(await openList(`v${visit}`, "all"));
        stores.push(mountStore());

        expect(stores.map(({ route }) => route?.search.tags)).toStrictEqual(
          stores.map(() => [`v${visit}`, "all"]),
        );
        expect(stores.map(({ route }) => visitOf(route))).toStrictEqual(
          stores.map(() => publishedAt(visit, createMenu())),
        );
      }

      expect(states.map((state) => state.search.tags)).toStrictEqual(
        visits.map((visit) => [`v${visit}`, "all"]),
      );
      expect(states.map((state) => visitOf(state))).toStrictEqual(
        visits.map((visit) => publishedAt(visit, createMenu())),
      );
    });

    it("is not walked lap after lap when it is inside itself", async () => {
      let walks = 0;
      const file = new Proxy(
        { name: "a.txt" },
        {
          ownKeys: (target) => {
            walks++;

            return Reflect.ownKeys(target);
          },
        },
      );
      const folder = { file, owner: { folders: [] as unknown[] } };

      folder.owner.folders.push(folder);
      publishVisits(router, () => folder);
      await router.start("/list?tags=a");
      mountStore();
      walks = 0;

      await openList("b");

      // A few walks for each of the two states, one of them the bridge's.
      expect(walks).toBeLessThan(20);
    });

    it("throws a getter's error at the reader, and the page goes on", async () => {
      const [expired, setExpired] = createSignal(false);
      const seen: (string | undefined)[] = [];

      const session = {
        get user(): string {
          if (expired()) {
            throw new Error("Session expired");
          }

          return "ann";
        },
      };

      const userOf = (state: State | undefined): string =>
        (visitOf(state) as typeof session).user;

      publishVisits(router, () => session);
      await router.start("/list?tags=a");

      const store = mountStore((own) => {
        createEffect(() => seen.push(own.route?.path));
      });

      await openList("b");
      setExpired(true);
      await openList("c");

      expect(store.route?.search.tags).toStrictEqual(["c"]);
      expect(() => userOf(store.route)).toThrow("Session expired");

      setExpired(false);
      await openList("d");

      expect(userOf(store.route)).toBe("ann");
      expect(seen).toStrictEqual(
        ["a", "b", "c", "d"].map((tag) => `/list?tags=${tag}`),
      );
    });

    // A record behind a signal: from the third page on, that of `ann` is gone.
    it.each([
      [
        "a field",
        (rows: UserRow[]) => ({ user: rows.length === 2 ? rows[0] : null }),
        { user: null },
      ],
      ["a row", (rows: UserRow[]) => rows, [{ name: "bob", id: 2 }]],
    ])("gives way when the id of %s throws", async (_, pageOf, shown) => {
      const [users, setUsers] = createSignal(USERS);
      const rows = userRows(users);

      publishVisits(router, () =>
        pageOf(rows.filter(({ name }) => name in users())),
      );
      await router.start("/list?tags=a");

      const store = mountStore();

      await openList("b");
      setUsers({ bob: USERS.bob });
      await openList("c");

      expect(store.route?.search.tags).toStrictEqual(["c"]);
      expect(visitOf(store.route)).toStrictEqual(shown);
    });

    it.each([
      ["a row that stays", "ann", ["ann", "bob"]],
      ["the last row, which goes,", "bob", ["ann"]],
    ])(
      "leaves the list in its place when the id of %s throws",
      async (_, deleted, left) => {
        const [users, setUsers] = createSignal(USERS);
        const rows = userRows(users);

        publishVisits(router, (visit) =>
          rows.filter(({ name }) => visit === 1 || left.includes(name)),
        );
        await router.start("/list?tags=a");

        const store = mountStore();
        const list = visitOf(store.route) as UserRow[];

        setUsers(
          Object.fromEntries(
            Object.entries(USERS).filter(([name]) => name !== deleted),
          ),
        );
        await openList("b");

        expect(store.route?.search.tags).toStrictEqual(["b"]);
        expect(visitOf(store.route)).toBe(list);
        expect(list.map(({ name }) => name)).toStrictEqual(left);
      },
    );

    it("stays as it was when an effect that reads it throws", async () => {
      publishVisits(router, (visit) =>
        visit === 1
          ? {
              visit,
              get user(): string {
                throw new Error("Session expired");
              },
            }
          : { visit, user: "ann" },
      );

      const first = await router.start("/");
      const store = mountStore((own) => {
        createEffect(
          () =>
            (visitOf(own.previousRoute) as { user: string } | undefined)?.user,
        );
      });

      // The source rethrows in a microtask what its listener throws.
      const rethrow = vi
        .spyOn(globalThis, "queueMicrotask")
        .mockImplementation(() => {});

      await openList("b", "x");

      expect(rethrow).toHaveBeenCalledTimes(1);

      rethrow.mockRestore();

      expect(store.route?.search.tags).toStrictEqual(["b", "x"]);
      expect(store.previousRoute?.path).toBe("/");

      await openList("c", "x");

      expect(visitOf(store.route)).toStrictEqual({ visit: 3, user: "ann" });
      expect(visitOf(first)).toHaveProperty("visit", 1);
    });

    it("re-runs no reader of what is beside it, and a kept route goes on", async () => {
      const ids: unknown[] = [];
      const paths: (string | undefined)[] = [];

      publishVisits(router, (visit) => {
        const { rows } = visitData(visit);

        return { rows: [...rows, createMenu()], menu: createMenu() };
      });
      await router.start("/list?tags=a");

      const store = mountStore(({ route }) => {
        createEffect(() => {
          const { rows } = visitOf(route) as ReturnType<typeof visitData>;

          ids.push(rows[0]?.id);
        });
        createEffect(() => paths.push(route?.path));
      });

      await openList("b");
      await openList("c");

      expect(visitOf(store.route)).toHaveProperty("rows[0].marks", [3]);
      expect(ids).toStrictEqual([1]);
      expect(paths).toStrictEqual(
        ["a", "b", "c"].map((tag) => `/list?tags=${tag}`),
      );
    });

    it("comes after a page that had nothing in its place, and goes", async () => {
      const [inbox] = createStore({ unread: 1 });
      const seen: unknown[] = [];

      publishVisits(router, (visit) => (visit === 2 ? [inbox] : undefined));
      await router.start("/list?tags=a");

      const store = mountStore((own) => {
        createEffect(() => seen.push(visitOf(own.route)));
      });

      await openList("b");

      expect(visitOf(store.route)).toStrictEqual([{ unread: 1 }]);

      await openList("c");

      expect(seen).toHaveLength(3);
      expect(seen[2]).toBeUndefined();
      expect(inbox.unread).toBe(1);
    });

    it("tells its readers when null takes its place", async () => {
      const [inbox] = createStore({ unread: 1 });
      const seen: unknown[] = [];

      publishVisits(router, (visit) => ({ inbox: visit === 1 ? inbox : null }));
      await router.start("/list?tags=a");
      mountStore((store) => {
        createEffect(() => {
          const visit = visitOf(store.route) as { inbox: typeof inbox | null };

          seen.push(visit.inbox?.unread);
        });
      });

      await openList("b");

      expect(seen).toStrictEqual([1, undefined]);
    });

    it("keeps its getter live, and the same object re-runs no reader", async () => {
      const [user, setUser] = createSignal("ann");
      const seen: string[] = [];

      const session = {
        get user(): string {
          return user();
        },
      };

      publishVisits(router, () => session);
      await router.start("/list?tags=a");
      mountStore((store) => {
        createEffect(() =>
          seen.push((visitOf(store.route) as typeof session).user),
        );
      });

      await openList("b");

      expect(seen).toStrictEqual(["ann"]);

      setUser("bob");

      expect(seen).toStrictEqual(["ann", "bob"]);
    });

    it("stays the application's own when it is a Solid store", async () => {
      const [inbox, setInbox] = createStore({ unread: 1 });
      const seen: number[] = [];

      publishVisits(router, (visit) => (visit === 3 ? { unread: 7 } : inbox));
      await router.start("/list?tags=a");
      mountStore((store) => {
        createEffect(() =>
          seen.push((visitOf(store.route) as typeof inbox).unread),
        );
      });

      await openList("b");
      setInbox("unread", 2);
      await openList("c");

      expect(seen).toStrictEqual([1, 2, 7]);
      expect(inbox.unread).toBe(2);

      await openList("d");
      setInbox("unread", 3);

      expect(seen).toStrictEqual([1, 2, 7, 2, 3]);
    });

    it("keeps its fields when the next page has a store in one of them", async () => {
      const [related] = createStore([{ title: "related", children: [] }]);
      const orders = createStore({
        children: [{ title: "order", children: [] }],
      })[0];
      const session = {
        get children(): object[] {
          return [{ title: "session", children: [] }];
        },
      };
      const draft = new Draft();
      const own = { menu: createMenu(), orders, session, draft };
      const titles = (state: State | undefined): unknown =>
        Object.entries(visitOf(state) as typeof own).map(([key, value]) => [
          key,
          value.children.map((child) => (child as MenuItem).title),
        ]);

      publishVisits(router, (visit) =>
        visit === 2
          ? Object.fromEntries(
              Object.keys(own).map((key) => [key, { children: related }]),
            )
          : own,
      );

      const first = await router.start("/list?tags=a");
      const store = mountStore();

      await openList("b");

      expect(titles(store.route)).toStrictEqual(
        Object.keys(own).map((key) => [key, ["related"]]),
      );

      await openList("c");

      const published = [
        ["menu", ["guide"]],
        ["orders", ["order"]],
        ["session", ["session"]],
        ["draft", ["draft"]],
      ];

      expect(titles(store.route)).toStrictEqual(published);
      expect(titles(first)).toStrictEqual(published);
    });

    it("leaves the keys around it in their order", async () => {
      const [inbox] = createStore({ unread: 1 });

      publishVisits(router, (visit) => ({
        inbox: visit === 1 ? inbox : { unread: 7 },
        visit,
      }));
      await router.start("/list?tags=a");

      const store = mountStore();

      await openList("b");

      expect(visitOf(store.route)).toStrictEqual({
        inbox: { unread: 7 },
        visit: 2,
      });
      expect(Object.keys(visitOf(store.route) as object)).toStrictEqual([
        "inbox",
        "visit",
      ]);
    });

    it.each([
      [
        "an object with another id",
        (inbox: object, id: number) => ({ id, inbox }),
        (inbox: object, id: number) => ({ id, inbox }),
      ],
      [
        "an object after a list",
        (inbox: object) => [inbox],
        (inbox: object) => ({ 0: inbox }),
      ],
      [
        "a list after an object",
        (inbox: object) => ({ 0: inbox }),
        (inbox: object) => [inbox],
      ],
    ])(
      "is still in what a component keeps when the next page has %s",
      async (_, pageOf, nextOf) => {
        publishVisits(router, (visit) =>
          visit === 1
            ? pageOf(storeOf("first"), 1)
            : nextOf({ title: "second" }, 2),
        );
        await router.start("/list?tags=a");

        const store = mountStore();
        const kept = visitOf(store.route);

        await openList("b");

        expect(visitOf(store.route)).toStrictEqual(
          nextOf({ title: "second" }, 2),
        );
        expect(kept).toStrictEqual(pageOf({ title: "first" }, 1));
      },
    );

    it("is still in a row that has left when two rows had one id", async () => {
      const visits = [["a", "b"], ["c"]];

      publishVisits(router, (visit) =>
        visits[visit - 1].map((title) => ({ id: 1, doc: storeOf(title) })),
      );
      await router.start("/list?tags=a");

      const store = mountStore();
      const [, left] = visitOf(store.route) as object[];

      await openList("b");

      expect(visitOf(store.route)).toStrictEqual([
        { id: 1, doc: { title: "c" } },
      ]);
      expect(left).toStrictEqual({ id: 1, doc: { title: "b" } });
    });

    it("is not written into when it is an instance under createMutable()", async () => {
      const [first, second] = [1, 2].map((visit) =>
        createMutable(Object.assign(new Draft(), { visit })),
      );

      publishVisits(router, (visit) => (visit === 1 ? first : second));
      await router.start("/list?tags=a");

      const store = mountStore();

      await openList("b");

      expect(visitOf(store.route)).toHaveProperty("visit", 2);
      expect(first).toHaveProperty("visit", 1);
    });

    it("is not written into when it comes under createMutable() after its page", async () => {
      const draft = Object.assign(new Draft(), { visit: 1 });

      publishVisits(router, (visit) => (visit === 1 ? draft : { visit }));
      await router.start("/list?tags=a");

      const store = mountStore();

      await openList("b");
      createMutable(draft);
      await openList("c");

      expect(visitOf(store.previousRoute)).toStrictEqual({ visit: 2 });
      expect(draft).toHaveProperty("visit", 1);
    });

    it("is not walked through when it is a Solid store", async () => {
      const walked = vi.fn((target: object) => Reflect.ownKeys(target));
      const [inbox] = createStore(
        new Proxy({ unread: 1 }, { ownKeys: walked }),
      );

      // Rows that share an id: the next list takes the place of this one.
      publishVisits(router, (visit) =>
        Array.from({ length: visit }, () => ({ id: 1, inbox })),
      );
      await router.start("/list?tags=a");
      walked.mockClear();

      const store = mountStore();

      await openList("b");

      expect(walked).not.toHaveBeenCalled();
      expect(visitOf(store.route)).toHaveProperty("[1].inbox.unread", 1);
    });

    it.each<[name: string, make: (visit: number) => object]>([
      ["a Solid store", (visit) => storeOf(`visit ${visit}`)],
      [
        "an object with a getter",
        (visit) => ({
          get title() {
            return `visit ${visit}`;
          },
        }),
      ],
      [
        "a list with a field",
        (visit) => Object.assign([visit], { title: `visit ${visit}` }),
      ],
    ])("tells its readers in their turn when it is %s", async (_kind, make) => {
      const told: string[] = [];

      publishVisits(router, (visit) => ({
        first: visit,
        page: make(visit),
        last: visit,
      }));
      await router.start("/list?tags=a");

      mountStore((store) => {
        const tell = (name: string, read: () => unknown): void => {
          createEffect(() => {
            read();
            told.push(name);
          });
        };
        const visit = () =>
          visitOf(store.route) as {
            first: number;
            page: { title: string };
            last: number;
          };

        tell("previousRoute", () => store.previousRoute?.path);
        tell("last", () => visit().last);
        tell("page", () => visit().page.title);
        tell("first", () => visit().first);
        tell("path", () => store.route?.path);
      });
      told.length = 0;

      await openList("b");

      expect(told).toStrictEqual([
        "path",
        "first",
        "page",
        "last",
        "previousRoute",
      ]);
    });

    it.each<[name: string, published: (page: object, own: object) => object]>([
      ["it", (page) => page],
      ["its store", (_page, own) => own],
    ])(
      "goes on when the application has frozen what its store holds, and publishes %s",
      async (_name, published) => {
        publishVisits(router, (visit) => {
          const page = { title: `visit ${visit}`, tags: [visit] };
          const [own] = createStore(page);

          Object.freeze(page);

          return published(page, own);
        });
        await router.start("/list?tags=a");

        const store = mountStore();

        await openList("b");
        await openList("c");

        expect(visitOf(store.route)).toStrictEqual({
          title: "visit 3",
          tags: [3],
        });
        expect(visitOf(store.previousRoute)).toStrictEqual({
          title: "visit 2",
          tags: [2],
        });
      },
    );

    it("leaves the page before it to who reads outside a pending transition", async () => {
      const titleOf = (state: State | undefined): string =>
        (visitOf(state) as { title: string }).title;
      const [visit, setVisit] = createSignal(1);
      let finish: (text: string) => void = () => {};
      const loaded = new Promise<string>((resolve) => {
        finish = resolve;
      });

      const Data = (): JSX.Element => {
        const [data] = createResource(visit, (at) => (at === 1 ? "" : loaded));

        return <p>{data()}</p>;
      };

      publishVisits(router, (at) => storeOf(`visit ${at}`));
      await router.start("/list?tags=a");

      const store = mountStore();

      render(() => (
        <Suspense>
          <Data />
        </Suspense>
      ));

      const done = startTransition(() => {
        setVisit(2);
        void openList("b");
      });

      await vi.waitFor(() => {
        expect(router.getState()?.path).toBe("/list?tags=b");
      });

      // Nobody has read it before.
      expect(titleOf(store.route)).toBe("visit 1");

      finish("");
      await done;

      expect(titleOf(store.route)).toBe("visit 2");
    });

    it("stays live when it is an object that the application's store holds too", async () => {
      const user = { name: "ann" };
      const [session, setSession] = createStore({ user });

      expect(session.user.name).toBe("ann");

      publishVisits(router, () => ({ user }));
      await router.start("/list?tags=a");

      const store = mountStore();

      await openList("b");
      setSession("user", "name", "bob");

      expect(visitOf(store.route)).toStrictEqual({ user: { name: "bob" } });
    });

    it("stays live for every component when it is a list of Solid stores", async () => {
      const [inbox, setInbox] = createStore({ unread: 1 });

      publishVisits(router, () => [inbox]);
      await router.start("/list?tags=a");

      const stores = [mountStore(), mountStore()];
      const unread = (): unknown[] =>
        stores.map(({ route }) => (visitOf(route) as [typeof inbox])[0].unread);

      setInbox("unread", 2);

      expect(unread()).toStrictEqual([2, 2]);

      await openList("b");
      setInbox("unread", 3);

      expect(unread()).toStrictEqual([3, 3]);
    });

    it("goes with its row when the rows of a list move", async () => {
      const [inbox, setInbox] = createStore({ unread: 1 });
      const visits = [
        [
          { id: 1, inbox: { unread: 10 } },
          { id: 2, inbox: { unread: 20 } },
        ],
        [
          { id: 2, inbox: { unread: 21 } },
          { id: 1, inbox },
        ],
        [
          { id: 1, inbox: { unread: 12 } },
          { id: 2, inbox: { unread: 22 } },
        ],
      ];

      publishVisits(router, (visit) => visits[visit - 1]);
      await router.start("/list?tags=a");

      const store = mountStore();
      const unread = (): unknown =>
        (visitOf(store.route) as { inbox: typeof inbox }[]).map(
          (row) => row.inbox.unread,
        );

      await openList("b");

      expect(unread()).toStrictEqual([21, 1]);

      setInbox("unread", 2);

      expect(unread()).toStrictEqual([21, 2]);

      await openList("c");

      expect(unread()).toStrictEqual([12, 22]);
      expect(inbox.unread).toBe(2);
    });

    it.each([
      [
        "a row with a store that has an id",
        (id: number, cart: object) => ({ id, cart }),
        [
          [1, 2, 3],
          [1, 2],
          [4, 2, 1],
          [2, 1, 4],
          [1, 4, 5],
        ],
      ],
      [
        "a row with a store that has no id",
        (_: number, cart: object) => ({ cart }),
        [
          [1, 2, 3],
          [1, 2],
          [1, 2, 4],
        ],
      ],
      [
        "a plain row beside a store",
        (id: number, cart: object) => ({
          ...(id === 2 && { id }),
          cart: { ...cart },
        }),
        [
          [1, 2, 3],
          [2, 1, 3],
          [2, 1, 3, 4],
        ],
      ],
    ])(
      "does not build %s again when others come and go",
      async (_, rowOf, visits) => {
        const carts = Array.from({ length: 6 }, (__, id) => storeOf(`${id}`));
        const pageOf = (visit: number) => ({
          rows: visits[visit - 1].map((id) => rowOf(id, carts[id])),
          inbox: storeOf(`inbox ${visit}`),
        });
        const built: string[] = [];

        const Rows = (): JSX.Element => {
          const store = useStore();
          const rows = () =>
            (visitOf(store.route) as { rows: { cart: { title: string } }[] })
              .rows;

          return (
            <p data-testid="rows">
              <For each={rows()}>
                {(row) => {
                  built.push(row.cart.title);

                  return <b>{row.cart.title}</b>;
                }}
              </For>
            </p>
          );
        };

        publishVisits(router, pageOf);
        await router.start("/list?tags=1");
        render(() => (
          <RouterProvider router={router}>
            <Rows />
          </RouterProvider>
        ));

        for (const ids of visits.slice(1)) {
          await openList(ids.join("-"));

          expect(screen.getByTestId("rows").textContent).toBe(ids.join(""));
        }

        // Each of them once.
        expect(built).toStrictEqual([...new Set(visits.flat().map(String))]);
      },
    );

    // The editor stays in its place, and what is around it changes.
    it.each([
      [
        "an empty row",
        (editor: object) => [
          [{ doc: storeOf("tree") }, { doc: editor }, { doc: storeOf("help") }],
          [null, { doc: editor }, { doc: storeOf("search") }],
        ],
      ],
      [
        "a row with an id among rows without one",
        (editor: object) => [
          [storeOf("tree", 1), { doc: editor }, { doc: storeOf("help") }],
          [storeOf("log", 1), { doc: editor }, { doc: storeOf("search") }],
        ],
      ],
      [
        "one id twice",
        (editor: object) => [
          [storeOf("tree", 1), { id: 2, doc: editor }],
          [
            storeOf("log", 1),
            { id: 2, doc: editor },
            { id: 2, doc: storeOf("search") },
          ],
        ],
      ],
      [
        "one id twice, the other row before it",
        (editor: object) => [
          [{ id: 2, doc: editor }],
          [
            { id: 2, doc: storeOf("search") },
            { id: 2, doc: editor },
          ],
        ],
      ],
      [
        "one id twice after a row without one",
        (editor: object) => [
          [{ title: "tree" }, { id: 2, doc: editor }],
          [
            { title: "log" },
            { id: 2, doc: editor },
            { id: 2, doc: storeOf("search") },
          ],
        ],
      ],
      [
        "one id twice until a plain row of the two goes",
        (editor: object) => [
          [
            { title: "tree" },
            { id: 2, doc: editor },
            { id: 2, doc: { title: "draft" } },
          ],
          [{ title: "log" }, { id: 2, doc: editor }],
        ],
      ],
    ])("stays the application's own in a list with %s", async (_, listsOf) => {
      const [editor, setEditor] = createStore({ title: "editor" });
      const lists = listsOf(editor);
      const texts = lists.map((list) => JSON.stringify(list));

      publishVisits(router, (visit) => lists[visit - 1]);
      await router.start("/list?tags=a");

      const store = mountStore();

      await openList("b");

      expect(lists.map((list) => JSON.stringify(list))).toStrictEqual(texts);
      expect(JSON.stringify(visitOf(store.route))).toBe(texts[1]);

      setEditor("title", "written");

      expect(JSON.stringify(visitOf(store.route))).toBe(
        texts[1].replace("editor", "written"),
      );
    });

    it.each(["__proto__", "constructor", "prototype"])(
      "comes and goes under %s, a key that updates leave out",
      async (key) => {
        // The second page alone has the key.
        const visitUnder = (visit: number) =>
          Object.fromEntries([
            ["visit", visit],
            ...(visit === 2 ? [[key, storeOf("screens")]] : []),
          ]);

        publishVisits(router, visitUnder);
        await router.start("/list?tags=a");

        const store = mountStore();

        const shown: string[] = [];

        for (const visit of [2, 3]) {
          await openList(String(visit));
          // As texts: a matcher reads `constructor` as the type of an object.
          shown.push(
            JSON.stringify([
              visitOf(store.previousRoute),
              visitOf(store.route),
            ]),
          );
        }

        expect(shown).toStrictEqual([
          JSON.stringify([visitUnder(1), visitUnder(2)]),
          JSON.stringify([visitUnder(2), visitUnder(3)]),
        ]);
      },
    );

    it("keeps the store that is in an object with a getter", async () => {
      publishVisits(router, (visit) => ({
        inbox: createStore({ unread: visit })[0],
        get latest(): number {
          return visit;
        },
      }));

      const first = await router.start("/list?tags=a");
      const store = mountStore();

      await openList("b");

      expect(visitOf(store.route)).toHaveProperty("inbox.unread", 2);
      expect(visitOf(first)).toHaveProperty("inbox.unread", 1);
    });
  });
});
