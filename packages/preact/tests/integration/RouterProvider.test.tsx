import {
  render,
  screen,
  act,
  waitFor,
  fireEvent,
} from "@testing-library/preact";
import { Component } from "preact";
import { PureComponent, Suspense } from "preact/compat";
import { useState, useEffect, useLayoutEffect } from "preact/hooks";
import { describe, beforeEach, afterEach, it, expect } from "vitest";

import {
  RouterProvider,
  RouteView,
  useRouter,
  useRoute,
  useRouteNode,
} from "@real-router/preact";

import { createTestRouterWithADefaultRouter } from "../helpers";

import type { Router } from "@real-router/core";
import type { FunctionComponent, ComponentChildren } from "preact";

const RouteDisplay: FunctionComponent = () => {
  const { route } = useRoute();

  return <div data-testid="route">{route.name}</div>;
};

/** Provides by `getChildContext()` a store that refuses a name it does not have. */
class StoreProvider extends Component<{ children: ComponentChildren }> {
  // eslint-disable-next-line @eslint-react/no-unused-class-component-members -- Preact calls it
  getChildContext(): object {
    const store = new Proxy(
      { getState: () => ({}) },
      {
        get: (_store, name) => {
          throw new Error(`The store has no ${String(name)}`);
        },
      },
    );

    return { store };
  }

  render(): ComponentChildren {
    return this.props.children;
  }
}

describe("RouterProvider - Integration Tests", () => {
  let router: Router;

  beforeEach(() => {
    router = createTestRouterWithADefaultRouter();
  });

  afterEach(() => {
    router.stop();
  });

  describe("Basic Integration", () => {
    it("should provide router instance via useRouter()", async () => {
      await router.start("/users/list");

      let capturedRouter: Router | null = null;

      const RouterCapture: FunctionComponent = () => {
        capturedRouter = useRouter();

        return null;
      };

      render(
        <RouterProvider router={router}>
          <RouterCapture />
        </RouterProvider>,
      );

      expect(capturedRouter).toBe(router);
    });

    it("should provide route state via useRoute()", async () => {
      await router.start("/users/list");

      let capturedRoute: string | undefined;
      let capturedPreviousRoute: string | undefined;

      const RouteCapture: FunctionComponent = () => {
        const context = useRoute();

        capturedRoute = context.route.name;
        capturedPreviousRoute = context.previousRoute?.name;

        return <div data-testid="route">{capturedRoute}</div>;
      };

      render(
        <RouterProvider router={router}>
          <RouteCapture />
        </RouterProvider>,
      );

      expect(capturedRoute).toBe("users.list");
      expect(capturedPreviousRoute).toBeUndefined();
      expect(screen.getByTestId("route")).toHaveTextContent("users.list");
    });

    it("should render children correctly", async () => {
      await router.start("/");

      render(
        <RouterProvider router={router}>
          <div data-testid="child-1">Child 1</div>
          <div data-testid="child-2">Child 2</div>
        </RouterProvider>,
      );

      expect(screen.getByTestId("child-1")).toBeInTheDocument();
      expect(screen.getByTestId("child-2")).toBeInTheDocument();
    });

    it("should throw error when useRouter() is called without provider", () => {
      const consoleSpy = vi
        .spyOn(console, "error")
        .mockImplementation(() => {});

      const ComponentWithoutProvider: FunctionComponent = () => {
        useRouter();

        return <div>should not render</div>;
      };

      expect(() => {
        render(<ComponentWithoutProvider />);
      }).toThrow("useRouter must be used within a RouterProvider");

      consoleSpy.mockRestore();
    });
  });

  describe("Context Values", () => {
    it("should provide navigator in useRoute()", async () => {
      await router.start("/users/list");

      let capturedNavigator: any;

      const ContextCapture: FunctionComponent = () => {
        const context = useRoute();

        capturedNavigator = context.navigator;

        return null;
      };

      render(
        <RouterProvider router={router}>
          <ContextCapture />
        </RouterProvider>,
      );

      expect(capturedNavigator).toBeDefined();
      expect(capturedNavigator.navigate).toBeDefined();
      expect(capturedNavigator.getState).toBeDefined();
      expect(capturedNavigator.isActiveRoute).toBeDefined();
      expect(capturedNavigator.subscribe).toBeDefined();
    });

    it("should have undefined previousRoute on initial render", async () => {
      await router.start("/users/list");

      let previousRoute: string | undefined = "not-set";

      const RouteCapture: FunctionComponent = () => {
        const context = useRoute();

        previousRoute = context.previousRoute?.name;

        return null;
      };

      render(
        <RouterProvider router={router}>
          <RouteCapture />
        </RouterProvider>,
      );

      expect(previousRoute).toBeUndefined();
    });

    it("should include route params in route object", async () => {
      await router.start("/users/list");

      let routeParams: Record<string, string> | undefined;

      const ParamsCapture: FunctionComponent = () => {
        const context = useRoute();

        routeParams = context.route.params as
          Record<string, string> | undefined;

        return <div data-testid="id">{routeParams?.id ?? "no-id"}</div>;
      };

      render(
        <RouterProvider router={router}>
          <ParamsCapture />
        </RouterProvider>,
      );

      await act(async () => {
        await router.navigate("users.view", { id: "123" });
      });

      expect(routeParams).toStrictEqual({ id: "123" });
      expect(screen.getByTestId("id")).toHaveTextContent("123");
    });
  });

  describe("Navigation Updates", () => {
    it("should draw a header that reads the route together with the page", async () => {
      await router.start("/users/list");

      let headerOfThePage: string | null = null;

      const Header: FunctionComponent = () => {
        const { route } = useRoute();

        useEffect(() => {
          document.title = `Shop: ${route.name}`;
        }, [route]);

        return <header data-testid="header">{route.name}</header>;
      };

      // Sets a title of its own over the one of the header.
      const AboutPage: FunctionComponent = () => {
        useLayoutEffect(() => {
          headerOfThePage = screen.getByTestId("header").textContent;
        }, []);

        useEffect(() => {
          document.title = "About us";
        }, []);

        return <p>About us</p>;
      };

      render(
        <RouterProvider router={router}>
          <Header />
          <RouteView nodeName="">
            <RouteView.Match segment="about">
              <AboutPage />
            </RouteView.Match>
          </RouteView>
        </RouterProvider>,
      );

      expect(document.title).toBe("Shop: users.list");

      await act(async () => {
        await router.navigate("about");
      });

      expect(headerOfThePage).toBe("about");
      expect(document.title).toBe("About us");
    });

    it.each([
      ["the first waits for its data as it mounts", true, false],
      // To measure its element, say.
      ["the second draws itself as it mounts", false, true],
    ])(
      "should keep the order of two neighbours when %s",
      async (_what, waits, measures) => {
        await router.start("/users/list");

        const sent: string[] = [];
        let hasData = !waits;
        const loaded = Promise.resolve().then(() => {
          hasData = true;
        });

        const Title: FunctionComponent = () => {
          const { route } = useRoute();

          if (!hasData) {
            // eslint-disable-next-line @typescript-eslint/only-throw-error -- Suspense
            throw loaded;
          }

          useEffect(() => {
            document.title = route.name;
          }, [route]);

          return null;
        };

        const Analytics: FunctionComponent = () => {
          const { route } = useRoute();
          const [, setElement] = useState<HTMLElement | null>(null);

          useEffect(() => {
            sent.push(`${route.name}, titled ${document.title}`);
          }, [route]);

          return <aside ref={measures ? setElement : null} />;
        };

        const App: FunctionComponent = () => (
          <Suspense fallback={null}>
            <Title />
            <Analytics />
          </Suspense>
        );

        render(
          <RouterProvider router={router}>
            <App />
          </RouterProvider>,
        );
        await act(() => loaded);
        sent.length = 0;

        for (const name of ["about", "home"]) {
          await act(async () => {
            await router.navigate(name);
          });
        }

        expect(sent).toStrictEqual([
          "about, titled about",
          "home, titled home",
        ]);
      },
    );

    it("should update useRoute() under a library that has no context of createContext()", async () => {
      await router.start("/users/list");

      render(
        <StoreProvider>
          <RouterProvider router={router}>
            <RouteDisplay />
          </RouterProvider>
        </StoreProvider>,
      );

      expect(screen.getByTestId("route")).toHaveTextContent("users.list");

      await act(async () => {
        await router.navigate("about");
      });

      expect(screen.getByTestId("route")).toHaveTextContent("about");
    });

    it("should draw a component that calls useRoute() on its forceUpdate(), and call back", async () => {
      await router.start("/users/list");

      const onDraw = vi.fn();

      class Counter extends PureComponent {
        count = 0;

        readonly add = (): void => {
          this.count++;
          this.forceUpdate(onDraw);
        };

        render(): ComponentChildren {
          // eslint-disable-next-line @eslint-react/rules-of-hooks -- Preact runs hooks in the render of a class as well
          const { route } = useRoute();

          return (
            <button onClick={this.add}>
              {route.name} {this.count}
            </button>
          );
        }
      }

      render(
        <RouterProvider router={router}>
          <Counter />
        </RouterProvider>,
      );
      fireEvent.click(screen.getByRole("button"));

      await waitFor(() => {
        expect(screen.getByRole("button")).toHaveTextContent("users.list 1");
      });

      expect(onDraw).toHaveBeenCalledTimes(1);
    });

    it("should update useRoute() on navigation", async () => {
      await router.start("/users/list");

      const RouteDisplay: FunctionComponent = () => {
        const context = useRoute();

        return (
          <div>
            <span data-testid="current">{context.route.name}</span>
            <span data-testid="previous">
              {context.previousRoute?.name ?? "none"}
            </span>
          </div>
        );
      };

      render(
        <RouterProvider router={router}>
          <RouteDisplay />
        </RouterProvider>,
      );

      expect(screen.getByTestId("current")).toHaveTextContent("users.list");
      expect(screen.getByTestId("previous")).toHaveTextContent("none");

      await act(async () => {
        await router.navigate("about");
      });

      expect(screen.getByTestId("current")).toHaveTextContent("about");
      expect(screen.getByTestId("previous")).toHaveTextContent("users.list");
    });

    it("should track previousRoute through multiple navigations", async () => {
      await router.start("/users/list");

      const RouteTracker: FunctionComponent = () => {
        const context = useRoute();

        return (
          <div data-testid="previous">
            {context.previousRoute?.name ?? "none"}
          </div>
        );
      };

      render(
        <RouterProvider router={router}>
          <RouteTracker />
        </RouterProvider>,
      );

      expect(screen.getByTestId("previous")).toHaveTextContent("none");

      await act(async () => {
        await router.navigate("about");
      });

      expect(screen.getByTestId("previous")).toHaveTextContent("users.list");

      await act(async () => {
        await router.navigate("home");
      });

      expect(screen.getByTestId("previous")).toHaveTextContent("about");

      await act(async () => {
        await router.navigate("users.view", { id: "1" });
      });

      expect(screen.getByTestId("previous")).toHaveTextContent("home");
    });

    it("should update route params on navigation", async () => {
      await router.start("/users/list");

      const ParamsDisplay: FunctionComponent = () => {
        const context = useRoute();
        const params = context.route.params as
          Record<string, string> | undefined;

        return <div data-testid="id">{params?.id ?? "no-id"}</div>;
      };

      render(
        <RouterProvider router={router}>
          <ParamsDisplay />
        </RouterProvider>,
      );

      expect(screen.getByTestId("id")).toHaveTextContent("no-id");

      await act(async () => {
        await router.navigate("users.view", { id: "1" });
      });

      await waitFor(() => {
        expect(screen.getByTestId("id")).toHaveTextContent("1");
      });

      await act(async () => {
        await router.navigate("users.view", { id: "42" });
      });

      await waitFor(() => {
        expect(screen.getByTestId("id")).toHaveTextContent("42");
      });

      await act(async () => {
        await router.navigate("users.view", { id: "999" });
      });

      await waitFor(() => {
        expect(screen.getByTestId("id")).toHaveTextContent("999");
      });
    });
  });

  describe("Hook Integration", () => {
    it("should work with useRouter hook", async () => {
      await router.start("/users/list");

      const UseRouterComponent: FunctionComponent = () => {
        useRouter();

        return <div data-testid="router-exists">yes</div>;
      };

      render(
        <RouterProvider router={router}>
          <UseRouterComponent />
        </RouterProvider>,
      );

      expect(screen.getByTestId("router-exists")).toHaveTextContent("yes");
    });

    it("should work with useRoute hook", async () => {
      await router.start("/users/list");

      const UseRouteComponent: FunctionComponent = () => {
        const { route, previousRoute } = useRoute();

        return (
          <div>
            <span data-testid="route">{route.name}</span>
            <span data-testid="previous">{previousRoute?.name ?? "none"}</span>
            <span data-testid="has-router">yes</span>
          </div>
        );
      };

      render(
        <RouterProvider router={router}>
          <UseRouteComponent />
        </RouterProvider>,
      );

      expect(screen.getByTestId("route")).toHaveTextContent("users.list");
      expect(screen.getByTestId("previous")).toHaveTextContent("none");
      expect(screen.getByTestId("has-router")).toHaveTextContent("yes");
    });

    it("should allow programmatic navigation via useRouter", async () => {
      await router.start("/users/list");

      const NavigationComponent: FunctionComponent = () => {
        const routerFromHook = useRouter();
        const { route } = useRoute();

        return (
          <div>
            <span data-testid="route">{route.name}</span>
            <button
              data-testid="navigate-btn"
              onClick={() => {
                void routerFromHook.navigate("about");
              }}
            >
              Go to About
            </button>
          </div>
        );
      };

      render(
        <RouterProvider router={router}>
          <NavigationComponent />
        </RouterProvider>,
      );

      expect(screen.getByTestId("route")).toHaveTextContent("users.list");

      fireEvent.click(screen.getByTestId("navigate-btn"));

      await waitFor(() => {
        expect(screen.getByTestId("route")).toHaveTextContent("about");
      });
    });
  });

  describe("Nested Providers", () => {
    it("should support nested RouterProviders with different routers", async () => {
      const router1 = createTestRouterWithADefaultRouter();
      const router2 = createTestRouterWithADefaultRouter();

      await router1.start("/users/list");
      await router2.start("/about");

      const OuterRouteDisplay: FunctionComponent = () => {
        const context = useRoute();

        return <div data-testid="outer">{context.route.name}</div>;
      };

      const InnerRouteDisplay: FunctionComponent = () => {
        const context = useRoute();

        return <div data-testid="inner">{context.route.name}</div>;
      };

      render(
        <RouterProvider router={router1}>
          <OuterRouteDisplay />
          <RouterProvider router={router2}>
            <InnerRouteDisplay />
          </RouterProvider>
        </RouterProvider>,
      );

      expect(screen.getByTestId("outer")).toHaveTextContent("users.list");
      expect(screen.getByTestId("inner")).toHaveTextContent("about");

      await act(async () => {
        await router1.navigate("home");
      });

      expect(screen.getByTestId("outer")).toHaveTextContent("home");
      expect(screen.getByTestId("inner")).toHaveTextContent("about");

      await act(async () => {
        await router2.navigate("home");
      });

      expect(screen.getByTestId("outer")).toHaveTextContent("home");
      expect(screen.getByTestId("inner")).toHaveTextContent("home");

      router1.stop();
      router2.stop();
    });

    it("should isolate router instances in nested providers", async () => {
      const router1 = createTestRouterWithADefaultRouter();
      const router2 = createTestRouterWithADefaultRouter();

      await router1.start("/users/list");
      await router2.start("/about");

      let outerRouter: Router | null = null;
      let innerRouter: Router | null = null;

      const OuterRouterCapture: FunctionComponent = () => {
        outerRouter = useRouter();

        return null;
      };

      const InnerRouterCapture: FunctionComponent = () => {
        innerRouter = useRouter();

        return null;
      };

      render(
        <RouterProvider router={router1}>
          <OuterRouterCapture />
          <RouterProvider router={router2}>
            <InnerRouterCapture />
          </RouterProvider>
        </RouterProvider>,
      );

      expect(outerRouter).toBe(router1);
      expect(innerRouter).toBe(router2);
      expect(outerRouter).not.toBeNull();
      expect(innerRouter).not.toBeNull();
      expect(Object.is(outerRouter, innerRouter)).toBe(false);

      router1.stop();
      router2.stop();
    });
  });

  describe("Component Integration", () => {
    it("should work with component local state", async () => {
      await router.start("/users/list");

      const StatefulComponent: FunctionComponent = () => {
        const { route } = useRoute();
        const [count, setCount] = useState(0);

        return (
          <div>
            <span data-testid="route">{route.name}</span>
            <span data-testid="count">{count}</span>
            <button
              data-testid="increment"
              onClick={() => {
                setCount((c) => c + 1);
              }}
            >
              +
            </button>
          </div>
        );
      };

      render(
        <RouterProvider router={router}>
          <StatefulComponent />
        </RouterProvider>,
      );

      expect(screen.getByTestId("route")).toHaveTextContent("users.list");
      expect(screen.getByTestId("count")).toHaveTextContent("0");

      fireEvent.click(screen.getByTestId("increment"));

      expect(screen.getByTestId("count")).toHaveTextContent("1");

      await act(async () => {
        await router.navigate("about");
      });

      await waitFor(() => {
        expect(screen.getByTestId("route")).toHaveTextContent("about");
      });

      expect(screen.getByTestId("count")).toHaveTextContent("1");
    });

    it("should support conditional rendering based on route", async () => {
      await router.start("/users/list");

      const ConditionalComponent: FunctionComponent = () => {
        const { route } = useRoute();

        if (route.name.startsWith("users")) {
          return <div data-testid="users-section">Users Section</div>;
        }

        return <div data-testid="other-section">Other Section</div>;
      };

      render(
        <RouterProvider router={router}>
          <ConditionalComponent />
        </RouterProvider>,
      );

      expect(screen.getByTestId("users-section")).toBeInTheDocument();

      await act(async () => {
        await router.navigate("about");
      });

      expect(screen.getByTestId("other-section")).toBeInTheDocument();
    });

    it("should support multiple consumers", async () => {
      await router.start("/users/list");

      const Consumer1: FunctionComponent = () => {
        const { route } = useRoute();

        return <div data-testid="consumer-1">{route.name}</div>;
      };

      const Consumer2: FunctionComponent = () => {
        const context = useRoute();

        return <div data-testid="consumer-2">{context.route.name}</div>;
      };

      const Consumer3: FunctionComponent = () => {
        const { route } = useRoute();

        return <div data-testid="consumer-3">{route.name}</div>;
      };

      render(
        <RouterProvider router={router}>
          <Consumer1 />
          <Consumer2 />
          <Consumer3 />
        </RouterProvider>,
      );

      expect(screen.getByTestId("consumer-1")).toHaveTextContent("users.list");
      expect(screen.getByTestId("consumer-2")).toHaveTextContent("users.list");
      expect(screen.getByTestId("consumer-3")).toHaveTextContent("users.list");

      await act(async () => {
        await router.navigate("about");
      });

      expect(screen.getByTestId("consumer-1")).toHaveTextContent("about");
      expect(screen.getByTestId("consumer-2")).toHaveTextContent("about");
      expect(screen.getByTestId("consumer-3")).toHaveTextContent("about");
    });
  });

  describe("Edge Cases", () => {
    it("should handle router not started", () => {
      let route: string | undefined = "not-set";

      const RouteCapture: FunctionComponent = () => {
        route = useRouteNode("").route?.name;

        return <div data-testid="route">{route ?? "no-route"}</div>;
      };

      render(
        <RouterProvider router={router}>
          <RouteCapture />
        </RouterProvider>,
      );

      expect(route).toBeUndefined();
      expect(screen.getByTestId("route")).toHaveTextContent("no-route");
    });

    it("should handle router restart", async () => {
      await router.start("/users/list");

      render(
        <RouterProvider router={router}>
          <RouteDisplay />
        </RouterProvider>,
      );

      expect(screen.getByTestId("route")).toHaveTextContent("users.list");

      await act(async () => {
        router.stop();
        await router.start("/about");
      });

      expect(screen.getByTestId("route")).toHaveTextContent("about");
    });

    it("should handle rapid navigation", async () => {
      await router.start("/");

      render(
        <RouterProvider router={router}>
          <RouteDisplay />
        </RouterProvider>,
      );

      await act(async () => {
        await router.navigate("users.list");
      });

      await act(async () => {
        await router.navigate("about");
      });

      await act(async () => {
        await router.navigate("home");
      });

      await act(async () => {
        await router.navigate("users.view", { id: "42" });
      });

      await waitFor(() => {
        expect(screen.getByTestId("route")).toHaveTextContent("users.view");
      });
    });

    it("should handle unmount correctly", async () => {
      await router.start("/users/list");

      const { unmount } = render(
        <RouterProvider router={router}>
          <RouteDisplay />
        </RouterProvider>,
      );

      expect(screen.getByTestId("route")).toHaveTextContent("users.list");

      unmount();

      await act(async () => {
        await router.navigate("about");
      });

      expect(router.getState()?.name).toBe("about");
    });

    it("should handle effect cleanup during navigation", async () => {
      await router.start("/users/list");

      const cleanupCalls: string[] = [];

      const EffectComponent: FunctionComponent = () => {
        const { route } = useRoute();

        useEffect(() => {
          return () => {
            cleanupCalls.push(route.name);
          };
        }, [route.name]);

        return <div data-testid="route">{route.name}</div>;
      };

      render(
        <RouterProvider router={router}>
          <EffectComponent />
        </RouterProvider>,
      );

      await act(async () => {
        await router.navigate("about");
      });

      expect(cleanupCalls).toContain("users.list");

      await act(async () => {
        await router.navigate("home");
      });

      expect(cleanupCalls).toContain("about");
    });
  });

  describe("Store Behavior", () => {
    it("should maintain stable router reference across navigations", async () => {
      await router.start("/users/list");

      const routerReferences: Router[] = [];

      const RouterCapture: FunctionComponent = () => {
        // Drawn again by each navigation.
        useRoute();
        routerReferences.push(useRouter());

        return null;
      };

      render(
        <RouterProvider router={router}>
          <RouterCapture />
        </RouterProvider>,
      );

      await act(async () => {
        await router.navigate("about");
      });

      await act(async () => {
        await router.navigate("home");
      });

      expect(routerReferences).toHaveLength(3);

      routerReferences.forEach((r) => {
        expect(r).toBe(router);
      });
    });

    it("should create new store when router prop changes", async () => {
      const router1 = createTestRouterWithADefaultRouter();
      const router2 = createTestRouterWithADefaultRouter();

      await router1.start("/users/list");
      await router2.start("/about");

      const Wrapper: FunctionComponent<{
        routerInstance: Router;
        children: ComponentChildren;
      }> = ({ routerInstance, children }) => (
        <RouterProvider router={routerInstance}>{children}</RouterProvider>
      );

      const { rerender } = render(
        <Wrapper routerInstance={router1}>
          <RouteDisplay />
        </Wrapper>,
      );

      expect(screen.getByTestId("route")).toHaveTextContent("users.list");

      rerender(
        <Wrapper routerInstance={router2}>
          <RouteDisplay />
        </Wrapper>,
      );

      expect(screen.getByTestId("route")).toHaveTextContent("about");

      router1.stop();
      router2.stop();
    });
  });
});
