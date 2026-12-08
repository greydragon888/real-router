import { getLifecycleApi } from "@real-router/core/api";
import {
  screen,
  render,
  act,
  fireEvent,
  waitFor,
} from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { useState } from "react";
import { describe, beforeEach, afterEach, it, expect } from "vitest";

import { Link, RouterProvider } from "@real-router/react";

import { createTestRouterWithADefaultRouter } from "../helpers";

import type { Router, State } from "@real-router/core";
import type { ReactNode } from "react";

describe("Link - Integration Tests", () => {
  let router: Router;
  const user = userEvent.setup();

  const wrapper = ({ children }: { children: ReactNode }) => (
    <RouterProvider router={router}>{children}</RouterProvider>
  );

  beforeEach(async () => {
    router = createTestRouterWithADefaultRouter();
    await router.start("/");
  });

  afterEach(() => {
    router.stop();
  });

  describe("Complex Navigation Scenarios", () => {
    it("should handle navigation interruption correctly", async () => {
      render(
        <>
          <Link routeName="one-more-test" data-testid="link1">
            Link 1
          </Link>
          <Link routeName="users" data-testid="link2">
            Link 2
          </Link>
        </>,
        { wrapper },
      );

      await user.click(screen.getByTestId("link1"));

      await waitFor(() => {
        expect(router.getState()?.name).toBe("one-more-test");
      });

      await user.click(screen.getByTestId("link2"));

      await waitFor(() => {
        expect(router.getState()?.name).toBe("users");
      });
    });

    it("should handle multiple rapid clicks correctly", async () => {
      render(
        <Link routeName="one-more-test" data-testid="link">
          Test Link
        </Link>,
        { wrapper },
      );

      const link = screen.getByTestId("link");

      for (let i = 0; i < 10; i++) {
        await user.click(link);
      }

      await waitFor(() => {
        expect(router.getState()?.name).toBe("one-more-test");
      });
    });

    it("should recover from navigation error", async () => {
      let shouldFail = true;

      getLifecycleApi(router).addActivateGuard("one-more-test", () => () => {
        if (shouldFail) {
          return Promise.reject(new Error("Navigation blocked"));
        }

        return true;
      });

      render(
        <Link routeName="one-more-test" data-testid="link">
          Test Link
        </Link>,
        { wrapper },
      );

      await user.click(screen.getByTestId("link"));

      await waitFor(() => {
        expect(router.getState()?.name).not.toBe("one-more-test");
      });

      shouldFail = false;
      await user.click(screen.getByTestId("link"));

      await waitFor(() => {
        expect(router.getState()?.name).toBe("one-more-test");
      });
    });

    it("should handle sequential navigation to different routes", async () => {
      const routes = ["one-more-test", "users", "items"];
      const links = routes.map((route) => (
        <Link key={route} routeName={route} data-testid={`link-${route}`}>
          {route}
        </Link>
      ));

      render(<div>{links}</div>, { wrapper });

      for (const route of routes) {
        await user.click(screen.getByTestId(`link-${route}`));
        await waitFor(() => {
          expect(router.getState()?.name).toBe(route);
        });
      }
    });

    it("should handle navigation with plugin side effects", async () => {
      const sideEffects: string[] = [];

      router.usePlugin(() => ({
        onTransitionSuccess: (toState: State) => {
          sideEffects.push(toState.name);
        },
      }));

      render(
        <Link routeName="one-more-test" data-testid="link">
          Test
        </Link>,
        { wrapper },
      );

      await user.click(screen.getByTestId("link"));

      await waitFor(() => {
        expect(router.getState()?.name).toBe("one-more-test");
        expect(sideEffects).toContain("one-more-test");
      });
    });
  });

  describe("Edge Cases with Events", () => {
    it("should prevent navigation with multiple modifiers", () => {
      render(
        <Link routeName="one-more-test" data-testid="link">
          Test Link
        </Link>,
        { wrapper },
      );

      const link = screen.getByTestId("link");

      fireEvent.click(link, { shiftKey: true, ctrlKey: true });

      expect(router.getState()?.name).not.toBe("one-more-test");

      fireEvent.click(link, { altKey: true, metaKey: true });

      expect(router.getState()?.name).not.toBe("one-more-test");
    });

    it("should still call onClick with modifier keys", () => {
      const onClickSpy = vi.fn();

      render(
        <Link routeName="one-more-test" onClick={onClickSpy} data-testid="link">
          Test Link
        </Link>,
        { wrapper },
      );

      fireEvent.click(screen.getByTestId("link"), { shiftKey: true });

      expect(onClickSpy).toHaveBeenCalled();
    });

    it("should handle keyboard navigation (Enter key)", async () => {
      render(
        <Link routeName="one-more-test" data-testid="link">
          Test
        </Link>,
        { wrapper },
      );

      const link = screen.getByTestId("link");

      link.focus();

      await user.keyboard("{Enter}");

      await waitFor(() => {
        expect(router.getState()?.name).toBe("one-more-test");
      });
    });
  });

  describe("ActiveClassName Edge Cases", () => {
    it("should handle empty activeClassName", async () => {
      await router.navigate("one-more-test");

      render(
        <Link
          routeName="one-more-test"
          activeClassName=""
          className="base-class"
          data-testid="link"
        >
          Test
        </Link>,
        { wrapper },
      );

      const link = screen.getByTestId("link");

      expect(link).toHaveClass("base-class");
      expect(link.className).toBe("base-class");
    });

    it("should handle multiple classes correctly", async () => {
      await router.navigate("one-more-test");

      render(
        <Link
          routeName="one-more-test"
          className="class1 class2"
          activeClassName="active1 active2"
          data-testid="link"
        >
          Test
        </Link>,
        { wrapper },
      );

      const link = screen.getByTestId("link");

      expect(link).toHaveClass("class1", "class2", "active1", "active2");
    });

    it("should update activeClassName dynamically", async () => {
      await router.navigate("one-more-test");

      const TestComponent = () => {
        const [activeClass, setActiveClass] = useState("active1");

        return (
          <>
            <Link
              routeName="one-more-test"
              activeClassName={activeClass}
              data-testid="link"
            >
              Test
            </Link>
            <button
              onClick={() => {
                setActiveClass("active2");
              }}
              data-testid="change-class"
            >
              Change Class
            </button>
          </>
        );
      };

      render(<TestComponent />, { wrapper });

      expect(screen.getByTestId("link")).toHaveClass("active1");

      await user.click(screen.getByTestId("change-class"));

      expect(screen.getByTestId("link")).toHaveClass("active2");
      expect(screen.getByTestId("link")).not.toHaveClass("active1");
    });

    it("should handle className changes while active", async () => {
      await router.navigate("one-more-test");

      const { rerender } = render(
        <Link
          routeName="one-more-test"
          className="base1"
          activeClassName="active"
          data-testid="link"
        >
          Test
        </Link>,
        { wrapper },
      );

      expect(screen.getByTestId("link")).toHaveClass("base1", "active");

      rerender(
        <Link
          routeName="one-more-test"
          className="base2"
          activeClassName="active"
          data-testid="link"
        >
          Test
        </Link>,
      );

      expect(screen.getByTestId("link")).toHaveClass("base2", "active");
      expect(screen.getByTestId("link")).not.toHaveClass("base1");
    });

    it("should correctly toggle active class on route changes", async () => {
      render(
        <>
          <Link
            routeName="one-more-test"
            activeClassName="active"
            data-testid="link1"
          >
            Link 1
          </Link>
          <Link routeName="users" activeClassName="active" data-testid="link2">
            Link 2
          </Link>
        </>,
        { wrapper },
      );

      await user.click(screen.getByTestId("link1"));

      await waitFor(() => {
        expect(screen.getByTestId("link1")).toHaveClass("active");
      });

      expect(screen.getByTestId("link2")).not.toHaveClass("active");

      await user.click(screen.getByTestId("link2"));

      await waitFor(() => {
        expect(screen.getByTestId("link2")).toHaveClass("active");
      });

      expect(screen.getByTestId("link1")).not.toHaveClass("active");
    });
  });

  describe("Accessibility and Semantics", () => {
    it("should preserve all passed props", () => {
      render(
        <Link
          routeName="one-more-test"
          aria-label="Test link"
          role="link"
          tabIndex={0}
          data-testid="link"
        >
          Test
        </Link>,
        { wrapper },
      );

      const link = screen.getByTestId("link");

      expect(link).toHaveAttribute("aria-label", "Test link");
      expect(link).toHaveAttribute("role", "link");
      expect(link).toHaveAttribute("tabIndex", "0");
    });

    it("should support aria-current for active links", () => {
      render(
        <Link routeName="one-more-test" aria-current="page" data-testid="link">
          Test
        </Link>,
        { wrapper },
      );

      expect(screen.getByTestId("link")).toHaveAttribute(
        "aria-current",
        "page",
      );
    });

    it("should maintain accessibility with custom className", () => {
      render(
        <Link
          routeName="one-more-test"
          className="custom-link"
          activeClassName="custom-active"
          aria-label="Custom link"
          data-testid="link"
        >
          Test
        </Link>,
        { wrapper },
      );

      const link = screen.getByTestId("link");

      expect(link).toHaveClass("custom-link");
      expect(link).toHaveAttribute("aria-label", "Custom link");
    });
  });

  describe("Browser Plugin Integration", () => {
    it("should use buildUrl when available", () => {
      const buildUrlSpy = vi.fn(() => "/custom-url");

      router.buildUrl = buildUrlSpy;

      render(
        <Link routeName="one-more-test" data-testid="link">
          Test
        </Link>,
        { wrapper },
      );

      // buildHref hands buildUrl all four slots: the query channel at
      // position 3 and the hash options at position 4, both `undefined` for a
      // Link with no `routeSearch` and no `hash`.
      expect(buildUrlSpy).toHaveBeenCalledWith(
        "one-more-test",
        {},
        undefined,
        undefined,
      );
      expect(screen.getByTestId("link")).toHaveAttribute("href", "/custom-url");
    });

    it("still renders an href with no URL plugin installed", () => {
      // The fallback door is `buildNavigationState`, not `router.buildPath`
      // (#2250) — it resolves `forwardTo`, which is what an href promises. It
      // lives on the frozen plugin surface, so the observable here is the
      // rendered attribute; the door itself is pinned in
      // `tests/functional/dom-utils/forwarding-link-href-2250.test.ts`.
      render(
        <Link routeName="one-more-test" data-testid="link">
          Test
        </Link>,
        { wrapper },
      );

      expect(screen.getByTestId("link")).toHaveAttribute("href", "/test");
    });

    it("should pass hash option to buildUrl when hash prop is set (#532)", () => {
      const buildUrlSpy = vi.fn(
        (
          _name: string,
          _params?: object,
          _search?: object,
          opts?: { hash?: string },
        ): string => (opts?.hash ? `/url#${opts.hash}` : "/url"),
      );

      router.buildUrl = buildUrlSpy;

      render(
        <Link routeName="one-more-test" hash="anchor" data-testid="link">
          Test
        </Link>,
        { wrapper },
      );

      expect(buildUrlSpy).toHaveBeenCalledWith("one-more-test", {}, undefined, {
        hash: "anchor",
      });
      expect(screen.getByTestId("link")).toHaveAttribute("href", "/url#anchor");
    });

    it("should pass routeSearch to buildUrl at the query slot (#1548)", () => {
      const buildUrlSpy = vi.fn(
        (
          _name: string,
          _params?: object,
          search?: Record<string, string>,
          _opts?: { hash?: string },
        ): string =>
          search ? `/url?${new URLSearchParams(search).toString()}` : "/url",
      );

      router.buildUrl = buildUrlSpy;

      render(
        <Link
          routeName="one-more-test"
          routeSearch={{ tab: "posts" }}
          data-testid="link"
        >
          Test
        </Link>,
        { wrapper },
      );

      // The query channel rides at position 3 (RFC-4 M2), hash options at 4.
      expect(buildUrlSpy).toHaveBeenCalledWith(
        "one-more-test",
        {},
        { tab: "posts" },
        undefined,
      );
      expect(screen.getByTestId("link")).toHaveAttribute(
        "href",
        "/url?tab=posts",
      );
    });

    it("should navigate with routeSearch at the query slot on click (#1548)", () => {
      const navigateSpy = vi.spyOn(router, "navigate");

      render(
        <Link
          routeName="one-more-test"
          routeSearch={{ tab: "posts" }}
          data-testid="link"
        >
          Test
        </Link>,
        { wrapper },
      );

      fireEvent.click(screen.getByTestId("link"));

      // navigate(name, params, search, opts) — search at position 3.
      expect(navigateSpy).toHaveBeenCalledWith(
        "one-more-test",
        {},
        { tab: "posts" },
        expect.anything(),
      );
    });

    it("should decompose a `to` descriptor into name/params/search (#1548)", () => {
      const navigateSpy = vi.spyOn(router, "navigate");

      render(
        <Link
          to={{
            name: "one-more-test",
            params: { id: "7" },
            search: { tab: "posts" },
          }}
          data-testid="link"
        >
          Test
        </Link>,
        { wrapper },
      );

      fireEvent.click(screen.getByTestId("link"));

      // The descriptor's three fields land in the positional navigate channels.
      expect(navigateSpy).toHaveBeenCalledWith(
        "one-more-test",
        { id: "7" },
        { tab: "posts" },
        expect.anything(),
      );
    });

    it("should warn when `to` and channel props are both supplied (#1548)", () => {
      const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

      render(
        // @ts-expect-error — the union rejects mixing `to` with channel props;
        // this exercises the runtime backstop for JS consumers / spreads.
        <Link
          to={{ name: "one-more-test" }}
          routeName="users"
          data-testid="link"
        >
          Test
        </Link>,
        { wrapper },
      );

      // `to` wins, and the conflict is surfaced. The href resolves from
      // `to.name` ("one-more-test" → "/test"), NOT the ignored channel
      // `routeName="users"` (→ "/users") — proof the descriptor took over.
      expect(warnSpy).toHaveBeenCalledWith(
        expect.stringContaining("received both `to` and channel props"),
      );
      expect(screen.getByTestId("link")).toHaveAttribute("href", "/test");

      warnSpy.mockRestore();
    });

    it("should re-render href when the hash prop changes (#532)", () => {
      const buildUrlSpy = vi.fn(
        (
          _name: string,
          _params?: object,
          _search?: object,
          opts?: { hash?: string },
        ): string => (opts?.hash ? `/url#${opts.hash}` : "/url"),
      );

      router.buildUrl = buildUrlSpy;

      const { rerender } = render(
        <Link routeName="one-more-test" hash="a" data-testid="link">
          Test
        </Link>,
        { wrapper },
      );

      expect(screen.getByTestId("link")).toHaveAttribute("href", "/url#a");

      rerender(
        <RouterProvider router={router}>
          <Link routeName="one-more-test" hash="b" data-testid="link">
            Test
          </Link>
        </RouterProvider>,
      );

      // areLinkPropsEqual must include the `hash` field so the memoized
      // component re-renders when the prop changes.
      expect(screen.getByTestId("link")).toHaveAttribute("href", "/url#b");
    });

    it("should generate correct href with query params", () => {
      render(
        <Link
          routeName="one-more-test"
          routeSearch={{ id: "123", filter: "active" }}
          data-testid="link"
        >
          Test
        </Link>,
        { wrapper },
      );

      const href = screen.getByTestId("link").getAttribute("href");

      expect(href).toContain("id=123");
      expect(href).toContain("filter=active");
    });

    it("should update href when routeParams change", () => {
      const { rerender } = render(
        <Link
          routeName="one-more-test"
          routeSearch={{ id: "1" }}
          data-testid="link"
        >
          Test
        </Link>,
        { wrapper },
      );

      let href = screen.getByTestId("link").getAttribute("href");

      expect(href).toContain("id=1");

      rerender(
        <Link
          routeName="one-more-test"
          routeSearch={{ id: "2" }}
          data-testid="link"
        >
          Test
        </Link>,
      );

      href = screen.getByTestId("link").getAttribute("href");

      expect(href).toContain("id=2");
      expect(href).not.toContain("id=1");
    });

    it("should handle complex query parameters", () => {
      render(
        <Link
          routeName="one-more-test"
          routeSearch={{
            search: "test query",
            sort: "asc",
            page: "1",
            filters: "active,pending",
          }}
          data-testid="link"
        >
          Test
        </Link>,
        { wrapper },
      );

      const href = screen.getByTestId("link").getAttribute("href");

      expect(href).toContain("search=test");
      expect(href).toContain("sort=asc");
      expect(href).toContain("page=1");
      expect(href).toContain("filters=active");
    });
  });

  describe("State Management Integration", () => {
    it("should respond to router state changes", async () => {
      render(
        <Link
          routeName="one-more-test"
          activeClassName="active"
          data-testid="link"
        >
          Test
        </Link>,
        { wrapper },
      );

      expect(screen.getByTestId("link")).not.toHaveClass("active");

      await act(async () => {
        await router.navigate("one-more-test");
      });

      await waitFor(() => {
        expect(screen.getByTestId("link")).toHaveClass("active");
      });
    });

    it("should handle router restart", async () => {
      const { rerender } = render(
        <Link routeName="one-more-test" data-testid="link">
          Test
        </Link>,
        { wrapper },
      );

      await user.click(screen.getByTestId("link"));

      await waitFor(() => {
        expect(router.getState()?.name).toBe("one-more-test");
      });

      router.stop();
      await router.start("/");

      rerender(
        <Link routeName="users" data-testid="link">
          Test
        </Link>,
      );

      await user.click(screen.getByTestId("link"));

      await waitFor(() => {
        expect(router.getState()?.name).toBe("users");
      });
    });
  });
});
