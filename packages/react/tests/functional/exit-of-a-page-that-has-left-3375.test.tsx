import { createRouter } from "@real-router/core";
import { getRoutesApi } from "@real-router/core/api";
import {
  act,
  configure,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import {
  Suspense,
  lazy,
  startTransition,
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  RouterProvider,
  RouteView,
  useRoute,
  useRouteExit,
} from "@real-router/react";

import type { Router } from "@real-router/core";
import type { ComponentType, JSX, ReactNode } from "react";

/** A page whose chunk never arrives. */
const Never = lazy(() => new Promise<never>(() => {}));

let router: Router;
/** "A: b to c" — page A was asked about the navigation from b to c. */
let heard: string[];
/** Makes a `Waits` page show its fallback. */
let wait: () => void;

const go = (name: string) =>
  act(async () => {
    await router.navigate(name).catch(() => {});
  });

const goToC = () => {
  void router.navigate("c");
};

const outcome = () => ({ heard, on: router.getState()?.name });

function open(App: ComponentType) {
  return render(
    <RouterProvider router={router}>
      <App />
    </RouterProvider>,
  );
}

/** Reads its element as it leaves, as an exit animation does. */
function Page({
  id,
  children,
}: Readonly<{ id: string; children?: ReactNode }>): JSX.Element {
  const ref = useRef<HTMLElement>(null);

  useRouteExit(({ route, nextRoute }) => {
    heard.push(`${id}: ${route.name} to ${nextRoute.name}`);
    ref.current!.classList.add("leaving");
  });

  return (
    <section ref={ref}>
      {id}
      {children}
    </section>
  );
}

/** A page or a layout that may have no element as it leaves. */
function Waits({
  id,
  children,
}: Readonly<{ id: string; children?: ReactNode }>): JSX.Element {
  const [waiting, setWaiting] = useState(false);

  wait = () => {
    setWaiting(true);
  };
  useRouteExit(({ route, nextRoute }) => {
    heard.push(`${id}: ${route.name} to ${nextRoute.name}`);
  });

  return (
    <section>
      {waiting && <Never />}
      {children}
    </section>
  );
}

function Redirect(): null {
  useLayoutEffect(goToC, []);

  return null;
}

function BRedirects(): JSX.Element {
  useLayoutEffect(goToC, []);

  return <Page id="B" />;
}

const redirects: [from: string, B: () => JSX.Element][] = [
  ["its layout effect", BRedirects],
  [
    "a component inside it",
    () => (
      <Page id="B">
        <Redirect />
      </Page>
    ),
  ],
];

type AppOf = (props: { readonly b: ReactNode }) => ReactNode;

const waysToLeave: [way: string, App: AppOf][] = [
  [
    "<RouteView> removes it",
    ({ b }) => (
      <RouteView nodeName="">
        <RouteView.Match segment="a">
          <Page id="A" />
        </RouteView.Match>
        <RouteView.Match segment="b">{b}</RouteView.Match>
      </RouteView>
    ),
  ],
  [
    "<RouteView> keeps it, with keepAlive",
    ({ b }) => (
      <RouteView nodeName="">
        <RouteView.Match segment="a" keepAlive>
          <Page id="A" />
        </RouteView.Match>
        <RouteView.Match segment="b">{b}</RouteView.Match>
      </RouteView>
    ),
  ],
  [
    "a condition of the application removes it",
    function Conditions({ b }) {
      const { name } = useRoute().route;

      return (
        <>
          {name === "a" && <Page id="A" />}
          {name === "b" && b}
        </>
      );
    },
  ],
  [
    "a condition on a deferred value removes it",
    function Deferred({ b }) {
      const name = useDeferredValue(useRoute().route.name);

      return (
        <>
          {name === "a" && <Page id="A" />}
          {name === "b" && b}
        </>
      );
    },
  ],
];

/**
 * Each puts a 404 in the place of the page and asks no exit handler, so the
 * navigation that leaves the 404 is the only one that the page can hear.
 */
const waysToTakeAway: [call: string, takeAway: () => void][] = [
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
  // The state of these two does not say in whose place the 404 is.
  [
    "replace() with navigateToNotFound()",
    () => {
      getRoutesApi(router).replace([{ name: "c", path: "/c" }]);
      router.navigateToNotFound("/nowhere");
    },
  ],
  [
    "a restart at an address of no route",
    () => {
      router.stop();
      void router.start("/nowhere");
    },
  ],
];

/** A view whose `nodeName` is the section that the router is in. */
function Sections({ list }: Readonly<{ list: ReactNode }>): JSX.Element {
  const [section] = useRoute().route.name.split(".", 1);

  return (
    <Suspense fallback="loading">
      <RouteView nodeName={section}>
        <RouteView.Match segment="list">{list}</RouteView.Match>
        <RouteView.NotFound>
          <Page id="404" />
        </RouteView.NotFound>
      </RouteView>
    </Suspense>
  );
}

describe("useRouteExit and the page that is being left (#3375)", () => {
  beforeEach(async () => {
    heard = [];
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
    configure({ reactStrictMode: true });
    router.dispose();
  });

  describe("a page that has left hears nothing of the navigations after it", () => {
    // StrictMode runs the layout effect of the new page twice, and the second
    // redirect hides that the first one was refused.
    describe.each([true, false])("StrictMode %s", (reactStrictMode) => {
      beforeEach(() => {
        configure({ reactStrictMode });
      });

      describe.each(waysToLeave)("%s", (_way, App) => {
        it.each(redirects)(
          "the next page redirects from %s",
          async (_from, B) => {
            open(() => <App b={<B />} />);
            await go("b");

            expect(outcome()).toStrictEqual({ heard: ["A: a to b"], on: "c" });
          },
        );
      });

      it.each([true, false])(
        "the next page is still loading, under a <Suspense> around the view, keepAlive %s",
        async (keepAlive) => {
          open(() => (
            <Suspense fallback="loading">
              <RouteView nodeName="">
                <RouteView.Match segment="a" keepAlive={keepAlive}>
                  <Page id="A" />
                </RouteView.Match>
                <RouteView.Match segment="b">
                  <Never />
                </RouteView.Match>
              </RouteView>
            </Suspense>
          ));
          await go("b");
          await go("c");

          expect(outcome()).toStrictEqual({ heard: ["A: a to b"], on: "c" });
        },
      );

      it("the next page is still loading, with no <Suspense> around, and React keeps the page on the screen", async () => {
        open(() => (
          <RouteView nodeName="">
            <RouteView.Match segment="a">
              <Page id="A" />
            </RouteView.Match>
            <RouteView.Match segment="b">
              <Never />
            </RouteView.Match>
          </RouteView>
        ));
        await go("b");

        expect(screen.getByText("A")).toBeVisible();

        await go("c");

        expect(outcome()).toStrictEqual({ heard: ["A: a to b"], on: "c" });
      });

      it("the next page is still loading, and it opens in an outer view", async () => {
        open(() => (
          <Suspense fallback="loading">
            <RouteView nodeName="">
              <RouteView.Match segment="users.list.edit">
                <Never />
              </RouteView.Match>
              <RouteView.Match segment="users">
                <Page id="Layout">
                  <RouteView nodeName="users">
                    <RouteView.Match segment="list">
                      <Page id="List" />
                    </RouteView.Match>
                  </RouteView>
                </Page>
              </RouteView.Match>
            </RouteView>
          </Suspense>
        ));
        await go("users.list");
        await go("users.list.edit");
        await go("c");

        expect(outcome()).toStrictEqual({
          heard: [
            "List: users.list to users.list.edit",
            "Layout: users.list to users.list.edit",
          ],
          on: "c",
        });
      });

      // To the view inside the section the editor is a part of the list.
      it.each([
        ["a page that an outer view opens", () => {}],
        [
          "a 404 in the place of a page that an outer view opens",
          () => {
            router.navigateToNotFound("/nowhere");
          },
        ],
      ])(
        "the next page is still loading, and %s sends the visitor back (#3494)",
        async (_page, takeAway) => {
          open(() => (
            <RouteView nodeName="">
              <RouteView.Match segment="users.list.edit">
                <Page id="Edit" />
              </RouteView.Match>
              <RouteView.Match segment="users" fallback="loading">
                <RouteView nodeName="users">
                  <RouteView.Match segment="list">
                    <Page id="List" />
                  </RouteView.Match>
                  <RouteView.Match segment="view">
                    <Never />
                  </RouteView.Match>
                </RouteView>
              </RouteView.Match>
            </RouteView>
          ));
          await go("users.list");
          await go("users.view");
          await act(async () => {
            void router.navigate("users.list.edit");
            takeAway();
            await router.navigate("users.list").catch(() => {});
          });

          expect(outcome()).toStrictEqual({
            heard: ["List: users.list to users.view"],
            on: "users.list",
          });
        },
      );

      it("a 404, and the next page is still loading in a view that follows the section", async () => {
        open(() => <Sections list={<Never />} />);
        act(() => {
          router.navigateToNotFound("/nowhere");
        });
        await go("users.list");
        await go("c");

        expect(outcome()).toStrictEqual({
          heard: ["404: @@router/UNKNOWN_ROUTE to users.list"],
          on: "c",
        });
      });

      it("the next page is still loading, and a 404 takes its place", async () => {
        open(() => (
          <Suspense fallback="loading">
            <RouteView nodeName="">
              <RouteView.Match segment="a">
                <Page id="A" />
              </RouteView.Match>
              <RouteView.Match segment="b">
                <Never />
              </RouteView.Match>
            </RouteView>
          </Suspense>
        ));
        await go("b");
        await act(async () => {
          router.navigateToNotFound("/nowhere");
          await router.navigate("c").catch(() => {});
        });

        expect(outcome()).toStrictEqual({ heard: ["A: a to b"], on: "c" });
      });

      it.each([true, false])(
        "a 404 takes its place and redirects, keepAlive %s",
        async (keepAlive) => {
          open(() => (
            <RouteView nodeName="">
              <RouteView.Match segment="a" keepAlive={keepAlive}>
                <Page id="A" />
              </RouteView.Match>
              <RouteView.NotFound>
                <Redirect />
              </RouteView.NotFound>
            </RouteView>
          ));
          await act(async () => {
            router.navigateToNotFound("/nowhere");
          });

          expect(outcome()).toStrictEqual({ heard: [], on: "c" });
        },
      );

      it("a 404 takes its place and redirects, keepAlive on the section around it", async () => {
        open(() => (
          <RouteView nodeName="">
            <RouteView.Match segment="users" keepAlive>
              <RouteView nodeName="users">
                <RouteView.Match segment="list">
                  <Page id="List" />
                </RouteView.Match>
              </RouteView>
            </RouteView.Match>
            <RouteView.NotFound>
              <Redirect />
            </RouteView.NotFound>
          </RouteView>
        ));
        await go("users.list");
        await act(async () => {
          router.navigateToNotFound("/nowhere");
        });

        expect(outcome()).toStrictEqual({ heard: [], on: "c" });
      });

      it("keepAlive keeps it, and it was under its fallback as it left", async () => {
        open(() => (
          <RouteView nodeName="">
            <RouteView.Match segment="a" keepAlive fallback="loading">
              <Waits id="A" />
            </RouteView.Match>
            <RouteView.Match segment="b">
              <BRedirects />
            </RouteView.Match>
          </RouteView>
        ));
        act(() => {
          wait();
        });
        await go("b");

        expect(outcome()).toStrictEqual({ heard: ["A: a to b"], on: "c" });
      });
    });

    // Nothing resolves the second promise of a page that is going away, so the
    // router would wait for it on page B.
    it("its handler waits for its own animation, and the next page redirects", async () => {
      function A(): JSX.Element {
        const [exits, setExits] = useState(0);
        const finishRef = useRef<() => void>(undefined);

        useRouteExit(({ route, nextRoute }) => {
          heard.push(`A: ${route.name} to ${nextRoute.name}`);

          return new Promise<void>((resolve) => {
            finishRef.current = resolve;
            setExits((count) => count + 1);
          });
        });
        useEffect(() => {
          finishRef.current?.();
        }, [exits]);

        return <p>A</p>;
      }

      configure({ reactStrictMode: false });
      open(() => (
        <RouteView nodeName="">
          <RouteView.Match segment="a">
            <A />
          </RouteView.Match>
          <RouteView.Match segment="b">
            <Redirect />
          </RouteView.Match>
        </RouteView>
      ));
      // Outside act(), which would wait for the navigation, and the navigation
      // for a render of page A.
      void router.navigate("b");

      await waitFor(() => {
        expect(outcome()).toStrictEqual({ heard: ["A: a to b"], on: "c" });
      });
    });

    it("the page has a provider of its own, and the next one is still loading", async () => {
      open(() => (
        <Suspense fallback="loading">
          <RouteView nodeName="">
            <RouteView.Match segment="a">
              <RouterProvider router={router}>
                <Page id="A" />
              </RouterProvider>
            </RouteView.Match>
            <RouteView.Match segment="b">
              <Never />
            </RouteView.Match>
          </RouteView>
        </Suspense>
      ));
      await go("b");
      await go("c");

      expect(outcome()).toStrictEqual({ heard: ["A: a to b"], on: "c" });
    });

    it("the provider has been given another router, and the next page is still loading", async () => {
      const other = createRouter([
        { name: "a", path: "/a" },
        { name: "b", path: "/b" },
        { name: "c", path: "/c" },
      ]);
      const app = (
        <Suspense fallback="loading">
          <RouteView nodeName="">
            <RouteView.Match segment="a">
              <Page id="A" />
            </RouteView.Match>
            <RouteView.Match segment="b">
              <Never />
            </RouteView.Match>
          </RouteView>
        </Suspense>
      );

      await other.start("/a");

      const { rerender } = render(
        <RouterProvider router={router}>{app}</RouterProvider>,
      );

      rerender(<RouterProvider router={other}>{app}</RouterProvider>);
      router.dispose();
      router = other;
      await go("b");
      await go("c");

      expect(outcome()).toStrictEqual({ heard: ["A: a to b"], on: "c" });
    });

    it("the page that is still loading is beside its view", async () => {
      open(() => {
        const { name } = useRoute().route;

        return (
          <Suspense fallback="loading">
            <RouteView nodeName="">
              <RouteView.Match segment="a">
                <Page id="A" />
              </RouteView.Match>
            </RouteView>
            {name === "b" && <Never />}
          </Suspense>
        );
      });
      await go("b");
      await go("c");

      expect(outcome()).toStrictEqual({ heard: ["A: a to b"], on: "c" });
    });

    it("the page around it closes it as the visitor leaves", async () => {
      let openDialog!: () => void;

      function A(): JSX.Element {
        const [isOpen, setIsOpen] = useState(false);

        openDialog = () => {
          setIsOpen(true);
        };
        useRouteExit(({ route, nextRoute }) => {
          heard.push(`A: ${route.name} to ${nextRoute.name}`);
          // eslint-disable-next-line @eslint-react/dom-no-flush-sync -- the dialog has to go while the router is still asking
          flushSync(() => {
            setIsOpen(false);
          });
        });

        return <p>A {isOpen && <Page id="Dialog" />}</p>;
      }

      open(() => (
        <RouteView nodeName="">
          <RouteView.Match segment="a">
            <A />
          </RouteView.Match>
        </RouteView>
      ));
      act(() => {
        openDialog();
      });
      await go("c");

      expect(outcome()).toStrictEqual({ heard: ["A: a to c"], on: "c" });
    });

    it("the router does not wait for it", async () => {
      open(() => (
        <Suspense fallback="loading">
          <RouteView nodeName="">
            <RouteView.Match segment="a">
              <Page id="A" />
            </RouteView.Match>
            <RouteView.Match segment="b">
              <Never />
            </RouteView.Match>
          </RouteView>
        </Suspense>
      ));
      await go("b");
      act(() => {
        void router.navigate("c");

        expect(outcome()).toStrictEqual({ heard: ["A: a to b"], on: "c" });
      });
    });
  });

  describe("a page that is being left hears it", () => {
    const Section = () => (
      <Suspense fallback="loading">
        <RouteView nodeName="">
          <RouteView.Match segment="a">
            <p>A</p>
          </RouteView.Match>
          <RouteView.Match segment="users">
            <Waits id="Layout">
              <RouteView nodeName="users">
                <RouteView.Match segment="list">
                  <Page id="List" />
                </RouteView.Match>
                <RouteView.Match segment="view">
                  <Never />
                </RouteView.Match>
              </RouteView>
            </Waits>
          </RouteView.Match>
        </RouteView>
      </Suspense>
    );

    it("a layout under a fallback, while a page inside it is still loading", async () => {
      open(Section);
      await go("users.list");
      await go("users.view");
      await go("c");

      expect(outcome()).toStrictEqual({
        heard: [
          "List: users.list to users.view",
          "Layout: users.list to users.view",
          "Layout: users.view to c",
        ],
        on: "c",
      });
    });

    it("a layout, when the page that opens inside it redirects", async () => {
      open(() => (
        <RouteView nodeName="">
          <RouteView.Match segment="users">
            <Page id="Layout">
              <RouteView nodeName="users">
                <RouteView.Match segment="list">
                  <Page id="List" />
                </RouteView.Match>
                <RouteView.Match segment="view">
                  <Redirect />
                </RouteView.Match>
              </RouteView>
            </Page>
          </RouteView.Match>
        </RouteView>
      ));
      await go("users.list");
      await go("users.view");

      expect(outcome()).toStrictEqual({
        heard: [
          "List: users.list to users.view",
          "Layout: users.list to users.view",
          "Layout: users.view to c",
        ],
        on: "c",
      });
    });

    it("a layout, once, when two components inside it redirect, one after the other", async () => {
      configure({ reactStrictMode: false });

      function RedirectToB(): null {
        useLayoutEffect(() => {
          void router.navigate("b");
        }, []);

        return null;
      }

      open(() => (
        <RouteView nodeName="">
          <RouteView.Match segment="users">
            <Page id="Layout">
              <RouteView nodeName="users">
                <RouteView.Match segment="view">
                  <Redirect />
                  <RedirectToB />
                </RouteView.Match>
              </RouteView>
            </Page>
          </RouteView.Match>
        </RouteView>
      ));
      await go("users.list");
      await go("users.view");

      expect(outcome()).toStrictEqual({
        heard: ["Layout: users.list to users.view", "Layout: users.view to c"],
        on: "b",
      });
    });

    it("a layout, with the handler of the render that opens the page inside it", async () => {
      function Layout(): JSX.Element {
        const { name } = useRoute().route;

        useRouteExit(({ route }) => {
          heard.push(`left ${route.name}, rendered at ${name}`);
        });

        return <p>{name === "users.view" && <Redirect />}</p>;
      }

      open(() => (
        <RouteView nodeName="">
          <RouteView.Match segment="users">
            <Layout />
          </RouteView.Match>
        </RouteView>
      ));
      await go("users.list");
      await go("users.view");

      expect(outcome()).toStrictEqual({
        heard: [
          "left users.list, rendered at users.list",
          "left users.view, rendered at users.view",
        ],
        on: "c",
      });
    });

    it.each([
      ["list", "users.list"],
      ["<RouteView.Self>", "users"],
    ])(
      "a page of %s that waits under a fallback around its view",
      async (_slot, name) => {
        open(() => (
          <Suspense fallback="loading">
            <RouteView nodeName="">
              <RouteView.Match segment="users">
                <RouteView nodeName="users">
                  <RouteView.Match segment="list">
                    <Waits id="Page" />
                  </RouteView.Match>
                  <RouteView.Self>
                    <Waits id="Page" />
                  </RouteView.Self>
                </RouteView>
              </RouteView.Match>
            </RouteView>
          </Suspense>
        ));
        await go(name);
        act(() => {
          wait();
        });

        expect(screen.getByText("loading")).toBeInTheDocument();

        await go("c");

        expect(outcome()).toStrictEqual({
          heard: [`Page: ${name} to c`],
          on: "c",
        });
      },
    );

    describe.each(waysToTakeAway)(
      "whose route %s has taken away",
      (_call, takeAway) => {
        it("a page and its layout, under a fallback around the views", async () => {
          open(() => (
            <Suspense fallback="loading">
              <RouteView nodeName="">
                <RouteView.Match segment="users">
                  <Waits id="Layout">
                    <RouteView nodeName="users">
                      <RouteView.Match segment="list">
                        <Waits id="List" />
                      </RouteView.Match>
                    </RouteView>
                  </Waits>
                </RouteView.Match>
              </RouteView>
            </Suspense>
          ));
          await go("users.list");
          act(() => {
            wait();
          });

          expect(screen.getByText("loading")).toBeInTheDocument();

          await act(async () => {
            takeAway();
            await router.navigate("c");
          });

          expect(outcome()).toStrictEqual({
            heard: [
              "List: @@router/UNKNOWN_ROUTE to c",
              "Layout: @@router/UNKNOWN_ROUTE to c",
            ],
            on: "c",
          });
        });

        it("a page, while the page of the 404 is still loading", async () => {
          open(() => (
            <Suspense fallback="loading">
              <RouteView nodeName="">
                <RouteView.Match segment="a">
                  <Waits id="A" />
                </RouteView.Match>
                <RouteView.NotFound>
                  <Never />
                </RouteView.NotFound>
              </RouteView>
            </Suspense>
          ));
          act(takeAway);

          expect(screen.getByText("loading")).toBeInTheDocument();

          await go("c");

          expect(outcome()).toStrictEqual({
            heard: ["A: @@router/UNKNOWN_ROUTE to c"],
            on: "c",
          });
        });
      },
    );

    it("a page that has shown its fallback a moment ago", async () => {
      open(() => (
        <RouteView nodeName="">
          <RouteView.Match segment="a" fallback="loading">
            <Waits id="A" />
          </RouteView.Match>
        </RouteView>
      ));
      // The navigation begins in the task that has shown the fallback.
      act(() => {
        wait();
      });
      await go("c");

      expect(outcome()).toStrictEqual({ heard: ["A: a to c"], on: "c" });
    });

    it("a page under its fallback that the application takes away in the same task", () => {
      let signOut!: () => void;

      function App(): JSX.Element {
        const [isSignedIn, setIsSignedIn] = useState(true);

        signOut = () => {
          setIsSignedIn(false);
          void router.navigate("c");
        };

        return (
          <RouteView nodeName="">
            {isSignedIn && (
              <RouteView.Match segment="a" fallback="loading">
                <Waits id="A" />
              </RouteView.Match>
            )}
          </RouteView>
        );
      }

      open(App);
      act(() => {
        wait();
      });
      act(() => {
        signOut();
      });

      expect(outcome()).toStrictEqual({ heard: ["A: a to c"], on: "c" });
    });

    it("a page of a <RouteView.Match> that the application has added", async () => {
      let signIn!: () => void;

      function App(): JSX.Element {
        const [isSignedIn, setIsSignedIn] = useState(false);

        signIn = () => {
          setIsSignedIn(true);
        };

        return (
          <RouteView nodeName="">
            {isSignedIn && (
              <RouteView.Match segment="a">
                <Page id="A" />
              </RouteView.Match>
            )}
          </RouteView>
        );
      }

      open(App);
      act(() => {
        signIn();
      });
      await go("c");

      expect(heard).toStrictEqual(["A: a to c"]);
    });

    const View = () => (
      <RouteView nodeName="">
        <RouteView.Match segment="a">
          <Page id="A" />
        </RouteView.Match>
        <RouteView.Match segment="b">
          <Never />
        </RouteView.Match>
      </RouteView>
    );

    describe("a page on the screen", () => {
      it("before navigate() returns", () => {
        open(View);
        act(() => {
          void router.navigate("c");

          expect(outcome()).toStrictEqual({ heard: ["A: a to c"], on: "c" });
        });
      });

      it.each(waysToTakeAway)(
        "whose route %s has taken away in the same task",
        async (_call, takeAway) => {
          open(View);
          await act(async () => {
            takeAway();
            await router.navigate("c");
          });

          expect(outcome()).toStrictEqual({
            heard: ["A: @@router/UNKNOWN_ROUTE to c"],
            on: "c",
          });
        },
      );

      it("in a transition that has not taken it away yet", async () => {
        let takeAway!: () => void;

        open(() => {
          const [isOut, setIsOut] = useState(false);

          takeAway = () => {
            startTransition(() => {
              setIsOut(true);
            });
          };

          return (
            <Suspense fallback="loading">
              <RouteView nodeName="">
                {!isOut && (
                  <RouteView.Match segment="a">
                    <Page id="A" />
                  </RouteView.Match>
                )}
              </RouteView>
              {isOut && <Never />}
            </Suspense>
          );
        });
        await act(async () => {
          takeAway();
        });
        await go("c");

        expect(outcome()).toStrictEqual({ heard: ["A: a to c"], on: "c" });
      });
    });

    it.each([
      ["in a <RouteView>", View],
      ["outside of one", () => <Page id="A" />],
    ])(
      "a page %s, from the other router that its provider has been given",
      async (_place, App) => {
        const other = createRouter([
          { name: "a", path: "/a" },
          { name: "c", path: "/c" },
        ]);
        const app = <App />;

        await other.start("/a");

        const { rerender } = render(
          <RouterProvider router={router}>{app}</RouterProvider>,
        );

        rerender(<RouterProvider router={other}>{app}</RouterProvider>);
        await go("b");
        await act(async () => {
          await other.navigate("c");
        });
        other.dispose();

        expect(heard).toStrictEqual(["A: a to c"]);
      },
    );

    it("a kept page, each time the visitor leaves it", async () => {
      open(() => (
        <RouteView nodeName="">
          <RouteView.Match segment="a" keepAlive>
            <Page id="A" />
          </RouteView.Match>
          <RouteView.Match segment="b">
            <Page id="B" />
          </RouteView.Match>
        </RouteView>
      ));
      await go("b");
      await go("c");
      await go("a");
      await go("c");

      expect(heard).toStrictEqual(["A: a to b", "B: b to c", "A: a to c"]);
    });

    it("a page in <RouteView.Self> and one in <RouteView.NotFound>", async () => {
      open(() => (
        <RouteView nodeName="">
          <RouteView.Match segment="users">
            <RouteView nodeName="users">
              <RouteView.Self>
                <Page id="Index" />
              </RouteView.Self>
            </RouteView>
          </RouteView.Match>
          <RouteView.NotFound>
            <Page id="404" />
          </RouteView.NotFound>
        </RouteView>
      ));
      await go("users");
      await go("a");
      act(() => {
        router.navigateToNotFound("/nowhere");
      });
      await go("c");

      expect(heard).toStrictEqual([
        "Index: users to a",
        "404: @@router/UNKNOWN_ROUTE to c",
      ]);
    });

    it("a page of a view whose nodeName follows the section", async () => {
      open(() => <Sections list={<Page id="List" />} />);
      await go("users.list");
      await go("c");

      expect(heard).toStrictEqual(["List: users.list to c"]);
    });

    it("a page of a view that the application has given another nodeName", async () => {
      let setNodeName!: (nodeName: string) => void;
      const children = (
        <RouteView.Match segment="list">
          <Page id="List" />
        </RouteView.Match>
      );

      open(() => {
        const [nodeName, setName] = useState("");

        setNodeName = setName;

        return <RouteView nodeName={nodeName}>{children}</RouteView>;
      });
      await go("users.list");
      act(() => {
        setNodeName("users");
      });
      await go("c");

      expect(outcome()).toStrictEqual({
        heard: ["List: users.list to c"],
        on: "c",
      });
    });

    it("a page of <RouteView.Self>, in a view that follows the route and keeps its children", async () => {
      const self = (
        <RouteView.Self>
          <Page id="Index" />
        </RouteView.Self>
      );

      open(() => (
        <RouteView nodeName={useRoute().route.name}>{self}</RouteView>
      ));
      await go("b");
      await go("c");

      expect(heard).toStrictEqual(["Index: a to b", "Index: b to c"]);
    });

    it("a page of <RouteView.Self> that stays as the section changes, and then redirects", async () => {
      function Index({ section }: Readonly<{ section: string }>): JSX.Element {
        useLayoutEffect(() => {
          if (section === "b") {
            goToC();
          }
        }, [section]);

        return <Page id="Index" />;
      }

      function App(): JSX.Element {
        const section = useRoute().route.name;

        return (
          <RouteView nodeName={section}>
            <RouteView.Self>
              <Index section={section} />
            </RouteView.Self>
          </RouteView>
        );
      }

      open(App);
      await go("b");

      expect(outcome()).toStrictEqual({
        heard: ["Index: a to b", "Index: b to c"],
        on: "c",
      });
    });

    // A nested view is not told of a navigation below the child that it shows,
    // so the page stays on the screen there (#3434).
    it("a page that its view shows, whatever the route", async () => {
      open(() => (
        <RouteView nodeName="users">
          <RouteView.Match segment="list" exact>
            <Page id="List" />
          </RouteView.Match>
        </RouteView>
      ));
      await go("users.list");

      expect(screen.getByText("List")).toBeInTheDocument();

      await go("users.list.edit");

      const isShown = screen.queryByText("List") !== null;

      await go("c");

      expect(heard.includes("List: users.list.edit to c")).toBe(isShown);
    });

    describe("a page of a router of its own, when the page around it has left", () => {
      let inner: Router;

      const openWith = async (page: ReactNode) => {
        open(() => (
          <Suspense fallback="loading">
            <RouteView nodeName="">
              <RouteView.Match segment="a">
                <RouterProvider router={inner}>{page}</RouterProvider>
              </RouteView.Match>
              <RouteView.Match segment="b">
                <Never />
              </RouteView.Match>
            </RouteView>
          </Suspense>
        ));
        await go("b");
      };

      beforeEach(async () => {
        inner = createRouter([
          { name: "one", path: "/one" },
          { name: "two", path: "/two" },
        ]);
        await inner.start("/one");
      });

      afterEach(() => {
        inner.dispose();
      });

      it("whose route is being left", async () => {
        await openWith(<Waits id="Inner" />);
        await act(async () => {
          await inner.navigate("two");
        });

        expect(heard).toStrictEqual(["Inner: one to two"]);
      });

      it("whose route a 404 has taken away", async () => {
        await openWith(
          <RouteView nodeName="">
            <RouteView.Match segment="one">
              <Waits id="Inner" />
            </RouteView.Match>
          </RouteView>,
        );
        await act(async () => {
          inner.navigateToNotFound("/nowhere");
          await inner.navigate("two");
        });

        expect(heard).toStrictEqual(["Inner: @@router/UNKNOWN_ROUTE to two"]);
      });
    });

    it("a layout that stays, with one subscription", async () => {
      const subscribeLeave = vi.spyOn(router, "subscribeLeave");

      configure({ reactStrictMode: false });
      open(() => (
        <RouteView nodeName="">
          <RouteView.Match segment="a">
            <p>A</p>
          </RouteView.Match>
          <RouteView.Match segment="users">
            <Page id="Layout" />
          </RouteView.Match>
        </RouteView>
      ));
      await go("users.list");
      await go("users.view");
      await go("users.list");

      expect(heard).toHaveLength(2);
      expect(subscribeLeave).toHaveBeenCalledTimes(1);
    });
  });
});
