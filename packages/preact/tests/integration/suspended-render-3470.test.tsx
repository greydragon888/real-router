import { createRouter } from "@real-router/core";
import { getTransitionSource } from "@real-router/sources";
import { act, within } from "@testing-library/preact";
import { hydrate, options, render } from "preact";
import { Suspense } from "preact/compat";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  Link,
  RouterProvider,
  useRoute,
  useRouteExit,
  useRouteNode,
  useRouterTransition,
} from "@real-router/preact";

import type { Router } from "@real-router/core";
import type { ComponentChildren, RefObject } from "preact";

interface Data {
  /** Throws a promise until the data has come, as `use()` does. */
  read: () => void;
  arrive: () => Promise<void>;
}

function pending(): Data {
  let resolve!: () => void;
  let ready = false;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });

  return {
    read: () => {
      if (!ready) {
        // eslint-disable-next-line @typescript-eslint/only-throw-error -- Suspense
        throw promise;
      }
    },
    arrive: async () => {
      ready = true;
      resolve();
      await promise;
    },
  };
}

type Hooks = (ref: RefObject<HTMLElement | null>, id: string) => void;

/** `subscribe`, and how many listen through it. */
function counted<Listener>(
  subscribe: (listener: Listener) => () => void,
): [typeof subscribe, () => number] {
  let listeners = 0;

  return [
    (listener) => {
      const unsubscribe = subscribe(listener);

      listeners++;

      return () => {
        listeners--;
        unsubscribe();
      };
    },
    () => listeners,
  ];
}

function countTransition(router: Router): () => number {
  const source = getTransitionSource(router);
  const [subscribe, listeners] = counted(source.subscribe);

  source.subscribe = subscribe;

  return listeners;
}

// Preact runs the layout effects of a render that suspended with those of the
// render that succeeds, and never cleans them up.
describe("a page that suspends leaves nothing behind (#3470)", () => {
  let router: Router;
  let container: HTMLDivElement;
  /** What the page waits for, by its `id`. */
  const waits = new Map<string, Data[]>();

  beforeEach(async () => {
    router = createRouter([
      { name: "home", path: "/" },
      { name: "about", path: "/about" },
      { name: "page", path: "/page/:id" },
    ]);
    await router.start("/");

    container = document.createElement("div");
    document.body.append(container);
    waits.clear();
  });

  afterEach(async () => {
    await act(() => {
      render(null, container);
    });
    container.remove();
    router.stop();
  });

  const go = (name: string, id?: string): Promise<void> =>
    act(async () => {
      await router.navigate(name, id === undefined ? {} : { id });
    });

  /** Longer than the hook keeps the listener of a render that was dropped. */
  const settle = (): Promise<void> =>
    act(async () => {
      await new Promise((resolve) => {
        setTimeout(resolve, 150);
      });
    });

  function app(useHooks: Hooks): ComponentChildren {
    const Page = ({ id }: Readonly<{ id: string }>): ComponentChildren => {
      const ref = useRef<HTMLParagraphElement>(null);

      useHooks(ref, id);
      waits.get(id)?.forEach((data) => {
        data.read();
      });

      return <p ref={ref}>page {id}</p>;
    };

    const App = (): ComponentChildren => {
      const { route } = useRoute();

      return (
        <Suspense fallback={<i>wait</i>}>
          {route.name === "page" ? (
            <Page id={route.params.id as string} />
          ) : (
            <b>{route.name}</b>
          )}
        </Suspense>
      );
    };

    return (
      <RouterProvider router={router}>
        <App />
      </RouterProvider>
    );
  }

  /** Each brings the page to the screen, and it suspends on the way. */
  const ways: [string, (useHooks: Hooks) => Promise<void>][] = [
    [
      "on its first render",
      async (useHooks) => {
        const data = pending();

        waits.set("1", [data]);
        await act(() => {
          render(app(useHooks), container);
        });
        await go("page", "1");
        await act(data.arrive);
      },
    ],
    [
      "on its first render, twice",
      async (useHooks) => {
        const first = pending();
        const second = pending();

        waits.set("1", [first, second]);
        await act(() => {
          render(app(useHooks), container);
        });
        await go("page", "1");
        await act(first.arrive);
        await act(second.arrive);
      },
    ],
    [
      "while it hydrates",
      async (useHooks) => {
        const data = pending();

        waits.set("1", [data]);
        await go("page", "1");
        container.innerHTML = "<p>page 1</p>";
        await act(() => {
          hydrate(app(useHooks), container);
        });
        await act(data.arrive);
      },
    ],
    [
      "again, for its next data",
      async (useHooks) => {
        const data = pending();

        waits.set("2", [data]);
        await act(() => {
          render(app(useHooks), container);
        });
        await go("page", "1");
        await go("page", "2");
        await act(data.arrive);
      },
    ],
    [
      "again, as it names another node",
      async (useHooks) => {
        const data = pending();

        waits.set("root", [data]);
        await act(() => {
          render(app(useHooks), container);
        });
        await go("page", "1");
        await go("page", "root");
        await act(data.arrive);
      },
    ],
  ];

  describe.each(ways)("%s", (_way, open) => {
    it("no listener of a source", async () => {
      // A source of `useRouteNode` listens to the router while it has a listener.
      const [subscribe, nodes] = counted(router.subscribe);
      const listeners = countTransition(router);

      router.subscribe = subscribe;

      await open((_ref, id) => {
        useRouteNode(id === "root" ? "" : "page");
        useRouterTransition();
      });
      await settle();

      expect(container.innerHTML).toMatch(/^<p>page \w+<\/p>$/);
      // The provider reads the route from a source of its own.
      expect([nodes(), listeners()]).toStrictEqual([2, 1]);

      await go("home");
      await settle();

      expect(container.innerHTML).toBe("<b>home</b>");
      expect([nodes(), listeners()]).toStrictEqual([1, 0]);
    });

    it("no exit handler", async () => {
      const exits: string[] = [];
      const [subscribeLeave, listeners] = counted(router.subscribeLeave);

      router.subscribeLeave = subscribeLeave;

      await open((ref) => {
        useRouteExit(({ route, nextRoute }) => {
          exits.push(`${route.name} to ${nextRoute.name}`);
          // As an exit animation does.
          ref.current!.classList.add("leaving");
        });
      });

      expect(listeners()).toBe(1);

      await go("home");

      expect(listeners()).toBe(0);

      await go("about");

      expect(container.innerHTML).toBe("<b>about</b>");
      expect(exits).toStrictEqual(["page to home"]);
    });
  });

  // The page has no element of its own yet, or no longer.
  describe("a page left while it waits has no exit", () => {
    const exits: string[] = [];
    const useExit: Hooks = (ref) => {
      useRouteExit(({ nextRoute }) => {
        exits.push(nextRoute.name);
        ref.current!.classList.add("leaving");
      });
    };

    beforeEach(() => {
      exits.length = 0;
    });

    // Each step to another page draws the one that waits again. Preact runs the
    // `useEffect` of a render that has suspended as it starts the next one, so
    // the page hears the router though it has never been on the screen.
    it("while it hydrates", async () => {
      for (const id of ["1", "2", "3"]) {
        waits.set(id, [pending()]);
      }

      await go("page", "1");
      container.innerHTML = "<p>page 1</p>";
      await act(() => {
        hydrate(app(useExit), container);
      });
      await go("page", "2");
      await go("page", "3");
      await go("home");

      expect(router.getState()?.name).toBe("home");
      expect(exits).toStrictEqual([]);
    });

    it("while it shows its fallback again", async () => {
      waits.set("2", [pending()]);
      await act(() => {
        render(app(useExit), container);
      });
      await go("page", "1");
      await go("page", "2");

      expect(container.textContent).toBe("wait");

      await go("home");

      expect(router.getState()?.name).toBe("home");
      expect(exits).toStrictEqual([]);
    });
  });
});

// Here the paint comes when the test says so, and `useEffect` runs after it.
describe("ahead of the paint (#3470)", () => {
  let router: Router;
  let root: HTMLDivElement;
  let paint: () => void;

  const Page = (): ComponentChildren => {
    useRouterTransition();

    return useRouteNode("").route?.name;
  };
  const Param = ({ node }: Readonly<{ node: string }>): ComponentChildren =>
    useRouteNode(node).route?.path;
  const mount = (children: ComponentChildren): void => {
    render(<RouterProvider router={router}>{children}</RouterProvider>, root);
  };
  const pass = (ms: number): Promise<unknown> =>
    vi.advanceTimersByTimeAsync(ms);

  beforeEach(async () => {
    vi.useFakeTimers();
    router = createRouter([
      { name: "home", path: "/" },
      { name: "about", path: "/about" },
      { name: "contact", path: "/contact" },
      { name: "user", path: "/user/:id" },
    ]);
    await router.start("/");
    root = document.createElement("div");
    options.requestAnimationFrame = (callback) => {
      paint = callback;
    };
  });

  afterEach(async () => {
    delete options.requestAnimationFrame;
    await act(() => {
      render(null, root);
    });
    vi.runOnlyPendingTimers();
    vi.useRealTimers();
    router.stop();
  });

  // Until the `useEffect` of the hook runs, it hears the store in its place.
  describe("the early listener", () => {
    it("goes when the paint has come, and the source stays connected", () => {
      const listeners = countTransition(router);
      const connect = vi.spyOn(router, "subscribe");

      mount(<Page />);

      const connections = connect.mock.calls.length;

      paint();

      expect(listeners()).toBe(1);
      expect(connect).toHaveBeenCalledTimes(connections);
    });

    it("goes with a page that leaves before the paint", () => {
      const listeners = countTransition(router);

      mount(<Page />);
      render(null, root);

      expect(listeners()).toBe(0);
    });

    it("hears a navigation while the paint is late", async () => {
      mount(<Page />);
      await pass(50);
      await router.navigate("about");
      await pass(0);

      expect(root.textContent).toBe("about");
    });

    // Of the two on one source, only the first is told as it subscribes.
    it("goes before a paint that is later still, which shows what was missed", async () => {
      mount([<Page key="1" />, "-", <Page key="2" />]);
      await pass(100);
      await router.navigate("about");
      await pass(0);

      expect(root.textContent).toBe("home-home");

      paint();
      await pass(0);

      expect(root.textContent).toBe("about-about");
    });

    // Preact runs the `useEffect` of a component that it draws again.
    it("stays with a component while another one is drawn again", async () => {
      mount([
        <Link key="about" routeName="about">
          about
        </Link>,
        <Link key="contact" routeName="contact">
          contact
        </Link>,
      ]);
      await router.navigate("about");
      await pass(0);
      await router.navigate("contact");
      await pass(0);

      expect(
        within(root)
          .getAllByRole("link")
          .filter((link) => link.classList.contains("active"))
          .map((link) => link.textContent),
      ).toStrictEqual(["contact"]);
    });

    it("goes over to the source that a component is given, and so does the one after it", async () => {
      await router.navigate("user", { id: "1" });
      mount(<Param node="home" />);
      paint();
      mount(<Param node="user" />);
      await pass(0);
      await router.navigate("user", { id: "2" });
      await pass(0);

      expect(root.textContent).toBe("/user/2");

      paint();
      await pass(100);
      await router.navigate("user", { id: "3" });
      await pass(0);

      expect(root.textContent).toBe("/user/3");
    });

    it("takes one timer for all that mounts together, until the paint", () => {
      mount(Array.from({ length: 20 }, (_, index) => <Page key={index} />));

      expect(vi.getTimerCount()).toBe(1);

      paint();

      expect(vi.getTimerCount()).toBe(0);
    });

    it("does not go with the timer of the mount before", async () => {
      await router.navigate("user", { id: "1" });
      mount(<Param node="home" />);
      paint();
      await pass(60);
      mount(<Param node="user" />);
      await pass(60);
      await router.navigate("user", { id: "2" });
      await pass(0);

      expect(root.textContent).toBe("/user/2");
    });
  });

  // Preact runs the `useEffect` of the second render as it starts the third, when
  // the data has come. A state set there makes it drop the layout effects whose
  // deps have not changed.
  describe("a page that is drawn again while it waits and hydrates", () => {
    const hydrated = async (Page: () => ComponentChildren): Promise<void> => {
      let drawAgain!: () => void;

      const App = (): ComponentChildren => {
        const [, setDraws] = useState(1);

        drawAgain = () => {
          setDraws(2);
        };

        return (
          <Suspense fallback="wait">
            <Page />
          </Suspense>
        );
      };

      await router.navigate("user", { id: "1" });
      root.innerHTML = "<p>1</p>";
      hydrate(
        <RouterProvider router={router}>
          <App />
        </RouterProvider>,
        root,
      );
      drawAgain();
      await pass(0);
    };

    it("keeps its layout effects when the route has changed meanwhile", async () => {
      const data = pending();
      const onScreen = vi.fn();

      await hydrated(() => {
        const { route } = useRouteNode("user");

        useLayoutEffect(() => {
          onScreen();
        }, []);
        data.read();

        return <p>{route?.params.id}</p>;
      });
      await router.navigate("user", { id: "2" });
      await data.arrive();
      await pass(0);

      expect(root.innerHTML).toBe("<p>2</p>");
      expect(onScreen).toHaveBeenCalled();
    });

    it("follows the route and hears its exit, though it sets a state of its own", async () => {
      const data = pending();
      const exits: string[] = [];

      await hydrated(() => {
        const { route } = useRouteNode("user");
        const [ready, setReady] = useState("");

        useEffect(() => {
          // eslint-disable-next-line @eslint-react/set-state-in-effect -- the case under test
          setReady(" ready");
        }, []);
        useRouteExit(({ nextRoute }) => {
          exits.push(nextRoute.name);
        });
        data.read();

        return (
          <p>
            {route?.params.id}
            {ready}
          </p>
        );
      });
      await data.arrive();
      await pass(0);
      paint();
      await router.navigate("user", { id: "2" });
      await pass(0);

      expect(root.innerHTML).toBe("<p>2 ready</p>");

      await router.navigate("home");

      expect(exits).toStrictEqual(["home"]);
    });
  });
});
