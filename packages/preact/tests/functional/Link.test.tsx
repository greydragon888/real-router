import { createRouter, UNKNOWN_ROUTE } from "@real-router/core";
import { getRoutesApi } from "@real-router/core/api";
import { createActiveRouteSource } from "@real-router/sources";
import { screen, render, act, fireEvent } from "@testing-library/preact";
import { userEvent } from "@testing-library/user-event";
import { describe, beforeEach, afterEach, it, expect, vi } from "vitest";

import { Link, RouterProvider } from "@real-router/preact";

import { createTestRouterWithADefaultRouter } from "../helpers";

import type { Router, State } from "@real-router/core";
import type { LinkProps } from "@real-router/preact";
import type { ComponentChildren } from "preact";

describe("Link component", () => {
  let router: Router;
  const user = userEvent.setup();

  const wrapper = ({ children }: { children: ComponentChildren }) => (
    <RouterProvider router={router}>{children}</RouterProvider>
  );

  beforeEach(async () => {
    router = createTestRouterWithADefaultRouter();
    await router.start("/");
  });

  afterEach(() => {
    router.stop();
  });

  it("should renders component, href and children correctly", () => {
    render(
      <Link routeName="one-more-test" data-testid="link">
        Test
      </Link>,
      { wrapper },
    );

    expect(screen.getByTestId("link")).toBeInTheDocument();
    expect(screen.getByTestId("link")).toHaveTextContent("Test");
    expect(screen.getByTestId("link")).toHaveAttribute("href", "/test");
  });

  it("should renders component with passed class name", () => {
    const testClass = "test-class";

    render(
      <Link className={testClass} routeName="one-more-test" data-testid="link">
        Test
      </Link>,
      { wrapper },
    );

    expect(screen.getByTestId("link")).toBeInTheDocument();
    expect(screen.getByTestId("link")).toHaveClass(testClass);
  });

  describe("activeClassName", () => {
    it("should set active class if name current router state is same with link's route name", async () => {
      const linkRouteName = "one-more-test";

      render(
        <Link
          routeName={linkRouteName}
          activeClassName="active"
          data-testid="link"
        >
          Test
        </Link>,
        { wrapper },
      );

      expect(router.getState()?.name).not.toStrictEqual(linkRouteName);
      expect(screen.getByTestId("link")).not.toHaveClass("active");

      await user.click(screen.getByTestId("link"));

      expect(router.getState()?.name).toStrictEqual(linkRouteName);
      expect(screen.getByTestId("link")).toHaveClass("active");
    });

    it("should set active class with route params", async () => {
      const linkRouteName = "items.item";
      const linkRouteParams = { id: 6 };

      const { rerender } = render(
        <Link
          routeName={linkRouteName}
          routeParams={linkRouteParams}
          activeClassName="active"
          data-testid="link"
        >
          Test
        </Link>,
        { wrapper },
      );

      expect(router.getState()?.name).not.toStrictEqual(linkRouteName);
      expect(screen.getByTestId("link")).not.toHaveClass("active");

      await user.click(screen.getByTestId("link"));

      expect(router.getState()?.name).toStrictEqual(linkRouteName);
      expect(router.getState()?.params).toStrictEqual(linkRouteParams);
      expect(screen.getByTestId("link")).toHaveClass("active");

      const newLinkRouteParams = {
        ...linkRouteParams,
        a: "b",
        c: "d",
      };

      rerender(
        <Link
          routeName={linkRouteName}
          routeParams={newLinkRouteParams}
          activeClassName="active"
          data-testid="link"
        >
          Test
        </Link>,
      );

      expect(router.getState()?.name).toStrictEqual(linkRouteName);
      expect(router.getState()?.params).toStrictEqual(linkRouteParams);
      expect(screen.getByTestId("link")).toHaveClass("active");
    });

    it("should toggle active class based on ignoreQueryParams", async () => {
      const linkRouteName = "items.item";
      const linkRouteParams = { id: 6 };

      const { rerender } = render(
        <Link
          routeName={linkRouteName}
          routeParams={linkRouteParams}
          ignoreQueryParams={true}
          activeClassName="active"
          data-testid="link"
        >
          Test
        </Link>,
        { wrapper },
      );

      expect(screen.getByTestId("link")).not.toHaveClass("active");

      await act(async () => {
        await router.navigate(linkRouteName, linkRouteParams, {
          a: "b",
          c: "d",
        });
      });

      expect(screen.getByTestId("link")).toHaveClass("active");

      rerender(
        <Link
          routeName={linkRouteName}
          routeParams={linkRouteParams}
          ignoreQueryParams={false}
          activeClassName="active"
          data-testid="link"
        >
          Test
        </Link>,
      );

      await act(async () => {
        await router.navigate(linkRouteName, linkRouteParams, {
          e: "f",
          g: "h",
        });
      });

      expect(screen.getByTestId("link")).not.toHaveClass("active");
    });

    it("should default ignoreQueryParams to true when prop is omitted (gotcha)", async () => {
      const linkRouteName = "items.item";
      const linkRouteParams = { id: 6 };

      render(
        <Link
          routeName={linkRouteName}
          routeParams={linkRouteParams}
          activeClassName="active"
          data-testid="link"
        >
          Test
        </Link>,
        { wrapper },
      );

      await act(async () => {
        await router.navigate(linkRouteName, {
          ...linkRouteParams,
          page: 2,
        });
      });

      // Without an explicit `ignoreQueryParams` prop, the default is `true`:
      // the link is active even though the current URL carries `?page=2` that
      // the link does not declare. Locks the documented CLAUDE.md gotcha.
      expect(screen.getByTestId("link")).toHaveClass("active");
    });

    it("should add active class based on activeStrict", async () => {
      const activeClassName = "active";
      const parentRouteName = "items";
      const childRouteName = "items.item";
      const childRouteParams = { id: 6 };

      await act(async () => {
        await router.navigate(childRouteName, childRouteParams);
      });

      const { rerender } = render(
        <Link
          routeName={parentRouteName}
          activeStrict={false}
          activeClassName={activeClassName}
          data-testid="link"
        >
          Test
        </Link>,
        { wrapper },
      );

      expect(screen.getByTestId("link")).toHaveClass(activeClassName);

      await user.click(screen.getByTestId("link"));

      expect(router.getState()?.name).toStrictEqual(parentRouteName);
      expect(screen.getByTestId("link")).toHaveClass(activeClassName);

      rerender(
        <Link
          routeName={parentRouteName}
          activeStrict={true}
          activeClassName={activeClassName}
          data-testid="link"
        >
          Test
        </Link>,
      );

      await act(async () => {
        await router.navigate(childRouteName, childRouteParams);
      });

      expect(screen.getByTestId("link")).not.toHaveClass(activeClassName);
    });
  });

  describe("clickHandler", () => {
    it("should call onClick callback", async () => {
      const onClickMock = vi.fn();

      render(
        <Link routeName="test" onClick={onClickMock} data-testid="link">
          Test
        </Link>,
        { wrapper },
      );

      await user.click(screen.getByTestId("link"));

      expect(onClickMock).toHaveBeenCalledTimes(1);
    });

    it("still navigates (isolated) when the onClick handler throws (#1436)", async () => {
      // Native <a> semantics: a throwing click listener is logged and the
      // default action still runs — mirrors vue's #1352 isolation. Pre-fix the
      // throw escapes handleClick before navigateWithHash, aborting navigation.
      const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

      vi.spyOn(router, "navigate");
      const onClickMock = vi.fn(() => {
        throw new Error("boom");
      });

      render(
        <Link
          routeName="one-more-test"
          onClick={onClickMock}
          data-testid="link"
        >
          Test
        </Link>,
        { wrapper },
      );

      // Swallow the pre-fix propagated throw so the discriminating asserts run.
      try {
        await user.click(screen.getByTestId("link"));
      } catch {
        /* pre-fix: unisolated throw */
      }

      expect(onClickMock).toHaveBeenCalledTimes(1);
      expect(router.navigate).toHaveBeenCalledTimes(1);
      expect(errorSpy).toHaveBeenCalledWith(
        expect.stringContaining("[real-router]"),
        expect.any(Error),
      );

      errorSpy.mockRestore();
    });

    it("should prevent navigation on non-left click", async () => {
      const user = userEvent.setup();

      vi.spyOn(router, "navigate");

      const onClickMock = vi.fn();
      const currentRouteName = router.getState()?.name;
      const newRouteName = "one-more-test";

      render(
        <Link routeName={newRouteName} onClick={onClickMock} data-testid="link">
          Test
        </Link>,
        { wrapper },
      );

      fireEvent.click(screen.getByTestId("link"), { button: 1 });

      expect(onClickMock).toHaveBeenCalledTimes(1);

      expect(router.navigate).not.toHaveBeenCalled();
      expect(router.getState()?.name).toStrictEqual(currentRouteName);

      vi.clearAllMocks();

      await user.keyboard("{Meta>}");
      await user.click(screen.getByTestId("link"));
      await user.keyboard("{/Meta}");

      expect(onClickMock).toHaveBeenCalledTimes(1);

      expect(router.navigate).not.toHaveBeenCalled();
      expect(router.getState()?.name).toStrictEqual(currentRouteName);
    });

    it("should not navigate on altKey click", async () => {
      vi.spyOn(router, "navigate");

      render(
        <Link routeName="one-more-test" data-testid="link">
          Test
        </Link>,
        { wrapper },
      );

      fireEvent.click(screen.getByTestId("link"), { altKey: true });

      expect(router.navigate).not.toHaveBeenCalled();
    });

    it("should not navigate on shiftKey click", async () => {
      vi.spyOn(router, "navigate");

      render(
        <Link routeName="one-more-test" data-testid="link">
          Test
        </Link>,
        { wrapper },
      );

      fireEvent.click(screen.getByTestId("link"), { shiftKey: true });

      expect(router.navigate).not.toHaveBeenCalled();
    });

    it("should not navigate on ctrlKey click", async () => {
      vi.spyOn(router, "navigate");

      render(
        <Link routeName="one-more-test" data-testid="link">
          Test
        </Link>,
        { wrapper },
      );

      fireEvent.click(screen.getByTestId("link"), { ctrlKey: true });

      expect(router.navigate).not.toHaveBeenCalled();
    });

    it("should not navigate when onClick prevents default", async () => {
      vi.spyOn(router, "navigate");
      const onClickMock = vi.fn((event: MouseEvent) => {
        event.preventDefault();
      });
      const currentRouteName = router.getState()?.name;

      render(
        <Link
          routeName="one-more-test"
          onClick={onClickMock}
          data-testid="link"
        >
          Test
        </Link>,
        { wrapper },
      );

      await user.click(screen.getByTestId("link"));

      expect(onClickMock).toHaveBeenCalledTimes(1);

      expect(router.navigate).not.toHaveBeenCalled();
      expect(router.getState()?.name).toStrictEqual(currentRouteName);
    });

    it("does not navigate when a handler inside the link prevents default (#3328)", async () => {
      vi.spyOn(router, "navigate");

      render(
        <Link routeName="one-more-test">
          <button
            onClick={(event) => {
              event.preventDefault();
            }}
          >
            Like
          </button>
        </Link>,
        { wrapper },
      );

      await user.click(screen.getByRole("button"));

      expect(router.navigate).not.toHaveBeenCalled();
    });

    // The browser follows the `<a href>` all the same.
    it("navigates when its own handler stops the click (#3328)", async () => {
      vi.spyOn(router, "navigate");

      render(
        <Link
          routeName="one-more-test"
          onClick={(event) => {
            event.stopPropagation();
          }}
        >
          Test
        </Link>,
        { wrapper },
      );

      await user.click(screen.getByRole("link"));

      expect(router.navigate).toHaveBeenCalledTimes(1);
    });

    it("should not navigate when target is _blank", () => {
      vi.spyOn(router, "navigate");
      const currentRouteName = router.getState()?.name;

      render(
        <Link routeName="one-more-test" target="_blank" data-testid="link">
          Test
        </Link>,
        { wrapper },
      );

      fireEvent.click(screen.getByTestId("link"));

      expect(router.navigate).not.toHaveBeenCalled();
      expect(router.getState()?.name).toStrictEqual(currentRouteName);
    });
  });

  describe("target — the anchor's browsing context (#1834)", () => {
    it("renders the target prop on the anchor", () => {
      render(
        <Link routeName="one-more-test" target="_blank" data-testid="link">
          Test
        </Link>,
        { wrapper },
      );

      expect(screen.getByTestId("link")).toHaveAttribute("target", "_blank");
    });

    it.each(["_blank", "_BLANK", "_top", "_parent", "_unfencedTop", "myframe"])(
      "leaves the click to the browser when target is %s",
      (target) => {
        vi.spyOn(router, "navigate");
        const currentRouteName = router.getState()?.name;

        // Anchors the comparison below: without it a `getState()` that started
        // returning `undefined` would satisfy both sides at once.
        expect(currentRouteName).toBe("test");

        render(
          <Link routeName="one-more-test" target={target} data-testid="link">
            Test
          </Link>,
          { wrapper },
        );

        const link = screen.getByTestId("link");
        const evt = new MouseEvent("click", {
          bubbles: true,
          cancelable: true,
          button: 0,
        });

        fireEvent(link, evt);

        // In every cell, not just the render test above: these three components
        // gate on the PROP, so without this the whole table survives a revert
        // of the `target={target}` half of the fix.
        expect(link).toHaveAttribute("target", target);
        expect(evt.defaultPrevented).toBe(false);
        expect(router.navigate).not.toHaveBeenCalled();
        expect(router.getState()?.name).toStrictEqual(currentRouteName);
      },
    );

    // Control — the two values that name the CURRENT browsing context still
    // navigate in-app, so the cells above measure the target and not a
    // component that stopped navigating altogether.
    it.each([
      { props: { target: "" }, attribute: "" },
      { props: { target: "_self" }, attribute: "_self" },
      // No prop at all: the anchor must carry no `target`, which is the one
      // rendered state the negative table above cannot reach.
      { props: {}, attribute: null },
    ])(
      "navigates in-app for $props — the current browsing context",
      ({ props: targetProp, attribute }) => {
        vi.spyOn(router, "navigate");

        render(
          <Link routeName="one-more-test" {...targetProp} data-testid="link">
            Test
          </Link>,
          { wrapper },
        );

        const evt = new MouseEvent("click", {
          bubbles: true,
          cancelable: true,
          button: 0,
        });

        const link = screen.getByTestId("link");

        fireEvent(link, evt);

        expect(link.getAttribute("target")).toBe(attribute);
        expect(evt.defaultPrevented).toBe(true);
        expect(router.navigate).toHaveBeenCalledTimes(1);
      },
    );
  });

  describe("URL Building", () => {
    it("should use buildPath when router has no buildUrl", async () => {
      const routerWithoutBuildUrl = createRouter([
        { name: "test", path: "/" },
        { name: "users", path: "/users" },
      ]);

      await routerWithoutBuildUrl.start("/");

      const wrapperWithoutBuildUrl = ({
        children,
      }: {
        children: ComponentChildren;
      }) => (
        <RouterProvider router={routerWithoutBuildUrl}>
          {children}
        </RouterProvider>
      );

      render(
        <Link routeName="users" data-testid="link">
          Users
        </Link>,
        { wrapper: wrapperWithoutBuildUrl },
      );

      expect(screen.getByTestId("link")).toHaveAttribute("href", "/users");

      routerWithoutBuildUrl.stop();
    });
  });

  describe("Props and Updates", () => {
    it("should update href when routeName changes", () => {
      const { rerender } = render(
        <Link routeName="users.list" data-testid="changing-link">
          Users
        </Link>,
        { wrapper },
      );

      const link = screen.getByTestId("changing-link");

      expect(link.getAttribute("href")).toContain("/users/list");

      rerender(
        <Link
          routeName="users.view"
          routeParams={{ id: "123" }}
          data-testid="changing-link"
        >
          User
        </Link>,
      );

      expect(link.getAttribute("href")).toContain("/users/123");
    });

    it("should update children when props change", () => {
      const { rerender } = render(
        <Link routeName="one-more-test" data-testid="link">
          Original Text
        </Link>,
        { wrapper },
      );

      expect(screen.getByTestId("link")).toHaveTextContent("Original Text");

      rerender(
        <Link routeName="one-more-test" data-testid="link">
          Updated Text
        </Link>,
      );

      expect(screen.getByTestId("link")).toHaveTextContent("Updated Text");
    });

    it("should handle routeOptions updates", async () => {
      vi.spyOn(router, "navigate").mockResolvedValue({} as State);

      const { rerender } = render(
        <Link
          routeName="one-more-test"
          routeOptions={{ replace: true }}
          data-testid="link"
        >
          Test
        </Link>,
        { wrapper },
      );

      expect(screen.getByTestId("link")).toBeInTheDocument();

      await user.click(screen.getByTestId("link"));

      expect(router.navigate).toHaveBeenCalledWith(
        "one-more-test",
        expect.any(Object),
        undefined,
        expect.objectContaining({ replace: true }),
      );

      vi.mocked(router.navigate).mockClear();

      rerender(
        <Link
          routeName="one-more-test"
          routeOptions={{ reload: true }}
          data-testid="link"
        >
          Test
        </Link>,
      );

      await user.click(screen.getByTestId("link"));

      expect(router.navigate).toHaveBeenCalledWith(
        "one-more-test",
        expect.any(Object),
        undefined,
        expect.objectContaining({ reload: true }),
      );
    });
  });

  describe("default activeClassName", () => {
    it("should apply default 'active' class without explicit activeClassName prop", async () => {
      render(
        <Link routeName="one-more-test" data-testid="link">
          Test
        </Link>,
        { wrapper },
      );

      expect(screen.getByTestId("link")).not.toHaveClass("active");

      await user.click(screen.getByTestId("link"));

      expect(router.getState()?.name).toStrictEqual("one-more-test");
      expect(screen.getByTestId("link")).toHaveClass("active");
    });

    it("should fall back to baseClassName when activeClassName is whitespace-only", async () => {
      render(
        <Link
          routeName="one-more-test"
          className="base"
          activeClassName="   "
          data-testid="link"
        >
          Test
        </Link>,
        { wrapper },
      );

      expect(screen.getByTestId("link")).toHaveClass("base");

      await user.click(screen.getByTestId("link"));

      // Active, but `parseTokens(' ')` → []; result must equal baseClassName,
      // not " base" (no double-space, no leading whitespace, no extra tokens).
      expect(screen.getByTestId("link").className).toBe("base");
    });
  });

  describe("event handlers", () => {
    it("should call onMouseOver callback", () => {
      const onMouseOverMock = vi.fn();

      render(
        <Link routeName="test" onMouseOver={onMouseOverMock} data-testid="link">
          Test
        </Link>,
        { wrapper },
      );

      fireEvent.mouseOver(screen.getByTestId("link"));

      expect(onMouseOverMock).toHaveBeenCalledTimes(1);
    });
  });

  describe("aria attribute forwarding", () => {
    it("should forward aria-label to the rendered anchor", () => {
      render(
        <Link routeName="test" aria-label="Go home" data-testid="link">
          Test
        </Link>,
        { wrapper },
      );

      expect(screen.getByTestId("link")).toHaveAttribute(
        "aria-label",
        "Go home",
      );
    });
  });

  describe("a re-render that changes only the props of the <a> (#3249)", () => {
    type AnchorProps = Pick<LinkProps, "title" | "aria-label" | "onMouseOver">;

    const inbox = (props: AnchorProps) => (
      <Link routeName="users.list" {...props} data-testid="link">
        Inbox
      </Link>
    );

    it.each<[string, "title" | "aria-label", AnchorProps, AnchorProps]>([
      ["changes", "title", { title: "1 unread" }, { title: "2 unread" }],
      ["comes", "aria-label", {}, { "aria-label": "1 unread" }],
      ["goes", "aria-label", { "aria-label": "1 unread" }, {}],
      [
        "was undefined",
        "aria-label",
        { "aria-label": undefined },
        { "aria-label": "1 unread" },
      ],
      [
        "becomes undefined",
        "aria-label",
        { "aria-label": "1 unread" },
        { "aria-label": undefined },
      ],
      [
        "comes in the place of an undefined one",
        "aria-label",
        { title: undefined },
        { "aria-label": "1 unread" },
      ],
    ])(
      "should show an attribute that %s as the last render has it",
      (_change, attribute, before, after) => {
        const { rerender } = render(inbox(before), { wrapper });
        const link = screen.getByTestId("link");

        expect(link.getAttribute(attribute)).toBe(before[attribute] ?? null);

        rerender(inbox(after));

        expect(link.getAttribute(attribute)).toBe(after[attribute] ?? null);
      },
    );

    it("should run the handler of the last render", () => {
      const ran = vi.fn();
      const hovered = (render: string): AnchorProps => ({
        onMouseOver: () => {
          ran(render);
        },
      });
      const { rerender } = render(inbox(hovered("first")), { wrapper });
      const link = screen.getByTestId("link");

      rerender(inbox(hovered("last")));
      fireEvent.mouseOver(link);

      expect(ran.mock.calls).toStrictEqual([["last"]]);
    });
  });

  describe("memoization (areLinkPropsEqual)", () => {
    // The nested objects are compared by reference, so this one is kept.
    const PARAMS = { id: "1" };

    it.each([
      [
        "routeParams",
        (className: string) => (
          <Link
            routeName="users.view"
            routeParams={{ id: "1" }}
            className={className}
          />
        ),
      ],
      [
        "routeSearch",
        (className: string) => (
          <Link
            routeName="users.list"
            routeSearch={{ page: "2" }}
            className={className}
          />
        ),
      ],
      [
        "to",
        (className: string) => (
          <Link
            to={{ name: "users.view", params: PARAMS }}
            className={className}
          />
        ),
      ],
      [
        "routeOptions",
        (className: string) => (
          <Link
            routeName="users.list"
            routeOptions={{ replace: true }}
            className={className}
          />
        ),
      ],
      [
        "dangerouslySetInnerHTML",
        (className: string) => (
          <Link
            routeName="users.list"
            // eslint-disable-next-line @eslint-react/dom-no-dangerously-set-innerhtml -- the prop under test, with a constant
            dangerouslySetInnerHTML={{ __html: "<b>Users</b>" }}
            className={className}
          />
        ),
      ],
    ])(
      "should not render again when %s is a new object with the same content",
      (_prop, link) => {
        // The link asks for its href on every render.
        const buildUrl = vi.fn(() => "/stub");

        router.buildUrl = buildUrl;

        const { container, rerender } = render(<>1{link("nav")}</>, {
          wrapper,
        });

        buildUrl.mockClear();
        rerender(<>2{link("nav")}</>);

        expect(container).toHaveTextContent(/^2/);
        expect(buildUrl).not.toHaveBeenCalled();

        // Control: a render of this link does ask.
        rerender(<>3{link("nav wide")}</>);

        expect(buildUrl).toHaveBeenCalled();
      },
    );

    it("should render again when routeParams holds a nested object that is new (gotcha)", () => {
      // The values inside are compared by reference: a consumer that cares
      // keeps the nested object stable with `useMemo`.
      const buildUrl = vi.fn(() => "/stub");

      router.buildUrl = buildUrl;

      const link = () => (
        <Link
          routeName="users.view"
          routeParams={{ id: "1", filters: { sort: "asc" } }}
        >
          User
        </Link>
      );
      const { rerender } = render(link(), { wrapper });

      buildUrl.mockClear();
      rerender(link());

      expect(buildUrl).toHaveBeenCalled();
    });

    it("should not throw when routeParams contains a circular reference", () => {
      interface Circular {
        id: string;
        self?: Circular;
      }
      const circular: Circular = { id: "1" };

      circular.self = circular;

      expect(() => {
        render(
          <Link
            routeName="users.view"
            // @ts-expect-error -- Circular has no index signature; testing runtime resilience with structurally invalid params
            routeParams={circular}
            data-testid="link"
          >
            Profile
          </Link>,
          { wrapper },
        );
      }).not.toThrow();

      expect(screen.getByTestId("link")).toBeInTheDocument();
      // href IS present: buildHref's catch branch did not fire. The circular
      // `self` rides the PATH bag and the route declares no such query name, so
      // since Phase 2 step 2-1 it is not printed — what this test guards is that
      // the build survives it, not where it lands.
      expect(screen.getByTestId("link")).toHaveAttribute("href", "/users/1");
    });

    it("should not throw when routeParams contains a BigInt value", () => {
      expect(() => {
        render(
          <Link
            routeName="users.view"
            // @ts-expect-error -- bigint is not a valid Params value; testing runtime resilience
            routeParams={{ id: 1n }}
            data-testid="link"
          >
            Profile
          </Link>,
          { wrapper },
        );
      }).not.toThrow();

      expect(screen.getByTestId("link")).toBeInTheDocument();
      expect(screen.getByTestId("link")).toHaveAttribute("href", "/users/1");
    });

    it("should not throw when routeParams contains NaN or Infinity", () => {
      expect(() => {
        render(
          <Link
            routeName="users.view"
            routeParams={{ id: Number.NaN, page: Infinity }}
            data-testid="link"
          >
            Profile
          </Link>,
          { wrapper },
        );
      }).not.toThrow();

      expect(screen.getByTestId("link")).toBeInTheDocument();
      // NaN path segment → "NaN". `page` is undeclared on this route and rides
      // the path bag, so it is not printed (Phase 2 step 2-1); the point of the
      // test is that neither value throws.
      expect(screen.getByTestId("link")).toHaveAttribute("href", "/users/NaN");
    });

    it("should treat two distinct circular-ref params as unequal (comparator catch branch)", () => {
      interface Circular {
        id: string;
        self?: Circular;
      }
      const first: Circular = { id: "1" };

      first.self = first;
      const second: Circular = { id: "2" };

      second.self = second;

      const { rerender } = render(
        <Link
          routeName="users.view"
          // @ts-expect-error -- Circular has no index signature; testing runtime resilience with structurally invalid params
          routeParams={first}
          data-testid="link"
        >
          Profile
        </Link>,
        { wrapper },
      );

      expect(() => {
        rerender(
          <Link
            routeName="users.view"
            // @ts-expect-error -- Circular has no index signature; testing runtime resilience with structurally invalid params
            routeParams={second}
            data-testid="link"
          >
            Profile
          </Link>,
        );
      }).not.toThrow();

      expect(screen.getByTestId("link")).toBeInTheDocument();
      // href changed to reflect `second` (id "2") — proves memo did NOT bail out:
      // shallowEqual(first, second) is false because id "1" ≠ "2", so a re-render
      // happened and buildHref was called with the new params.
      expect(screen.getByTestId("link")).toHaveAttribute("href", "/users/2");
    });
  });

  it("should render without href and log error for invalid routeName", async () => {
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});

    render(
      <Link routeName="@@nonexistent-route" data-testid="link">
        Test
      </Link>,
      { wrapper },
    );

    expect(screen.getByTestId("link")).toBeInTheDocument();
    expect(screen.getByTestId("link")).not.toHaveAttribute("href");
    expect(consoleError).toHaveBeenCalledWith(
      expect.stringContaining("@@nonexistent-route"),
    );

    // Clicking a no-href link fires navigate (which rejects for unknown route),
    // but the .catch(() => {}) in handleClick swallows the error — router state
    // stays unchanged, confirming the click is a no-op from the user's view.
    fireEvent.click(screen.getByTestId("link"));
    await Promise.resolve();

    expect(router.getState()).toBeDefined();
    expect(router.getState()?.name).toBe("test");

    consoleError.mockRestore();
  });

  it("should handle empty routeName gracefully", async () => {
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});

    render(
      <Link routeName="" data-testid="link">
        Test
      </Link>,
      { wrapper },
    );

    expect(screen.getByTestId("link")).toBeInTheDocument();
    expect(screen.getByTestId("link")).not.toHaveAttribute("href");
    expect(consoleError).toHaveBeenCalled();

    // Same no-op contract: clicking leaves the router state unchanged.
    fireEvent.click(screen.getByTestId("link"));
    await Promise.resolve();

    expect(router.getState()).toBeDefined();
    expect(router.getState()?.name).toBe("test");

    consoleError.mockRestore();
  });

  describe("hash prop (buildHref edge cases)", () => {
    it("hash prop appends encoded fragment to href", () => {
      render(
        <Link routeName="one-more-test" hash="section" data-testid="link">
          Test
        </Link>,
        { wrapper },
      );

      const href = screen.getByTestId("link").getAttribute("href");

      expect(href).toMatch(/#section$/);
    });

    it("hash with leading '#' strips the prefix (hash='#section' === hash='section')", () => {
      const { rerender } = render(
        <Link routeName="one-more-test" hash="section" data-testid="link">
          Test
        </Link>,
        { wrapper },
      );

      const hrefWithout = screen.getByTestId("link").getAttribute("href");

      rerender(
        <Link routeName="one-more-test" hash="#section" data-testid="link">
          Test
        </Link>,
      );

      const hrefWith = screen.getByTestId("link").getAttribute("href");

      expect(hrefWith).toBe(hrefWithout);
    });

    it("empty hash prop produces no fragment in href", () => {
      render(
        <Link routeName="one-more-test" hash="" data-testid="link">
          Test
        </Link>,
        { wrapper },
      );

      const href = screen.getByTestId("link").getAttribute("href");

      expect(href).not.toContain("#");
    });

    it("hash containing '#' encodes inner '#' as %23", () => {
      // A fragment value that itself contains a '#' must be encoded as %23
      // so the browser does not interpret it as a second fragment delimiter.
      render(
        <Link routeName="one-more-test" hash="a#b" data-testid="link">
          Test
        </Link>,
        { wrapper },
      );

      const href = screen.getByTestId("link").getAttribute("href");

      // Inner '#' must be %23; the URL must have exactly one real '#'.
      expect(href).toMatch(/%23/);
      expect(href?.split("#").length).toBe(2);
    });

    it("buildActiveClassName: duplicate tokens in base are NOT deduped (behaviour lock)", async () => {
      // Confirmed gotcha: `buildActiveClassName(true, "active", "x x")` keeps both "x"
      // tokens from base — it only dedups the active class itself, not duplicates in base.
      render(
        <Link
          routeName="one-more-test"
          className="x x"
          activeClassName="y"
          data-testid="link"
        >
          Test
        </Link>,
        { wrapper },
      );

      await act(async () => {
        await router.navigate("one-more-test");
      });

      // "x x" base preserved verbatim; "y" appended once.
      expect(screen.getByTestId("link").className).toBe("x x y");
    });

    it("buildHref falls through when buildUrl returns undefined", () => {
      // `buildUrl` may exist on the router yet return `undefined` for routes
      // that fall outside its URL universe (e.g. unmatched name, no-base
      // configuration). buildHref must not propagate `undefined` to the
      // anchor's `href` — it falls through to the resolving door
      // (`forwardState`, #2250) so the link still resolves to a
      // navigable path. That door is on the frozen plugin surface and cannot be
      // spied, so the rendered attribute is the observable.
      router.buildUrl = ((): string | undefined =>
        undefined) as Router["buildUrl"];

      render(
        <Link routeName="one-more-test" data-testid="link">
          Test
        </Link>,
        { wrapper },
      );

      expect(screen.getByTestId("link")).toHaveAttribute("href", "/test");
    });

    it("buildActiveClassName: empty activeClassName ('') falls through to base only (no active suffix)", async () => {
      // Locks the branch `isActive && activeClassName` — when activeClassName
      // is an empty string, the active-tokens path is skipped entirely and
      // the base className is returned unchanged, regardless of active state.
      render(
        <Link
          routeName="one-more-test"
          className="base"
          activeClassName=""
          data-testid="link"
        >
          Test
        </Link>,
        { wrapper },
      );

      // Inactive: base preserved.
      expect(screen.getByTestId("link").className).toBe("base");

      await act(async () => {
        await router.navigate("one-more-test");
      });

      // Active: still just "base" — empty activeClassName contributes nothing.
      expect(screen.getByTestId("link").className).toBe("base");
    });
  });

  describe("hash tri-state navigation (#532)", () => {
    it("should call router.navigate without `hash` option when hash prop is undefined (preserve)", async () => {
      const navigateSpy = vi.spyOn(router, "navigate");

      render(
        <Link routeName="one-more-test" data-testid="link">
          Test
        </Link>,
        { wrapper },
      );

      await user.click(screen.getByTestId("link"));

      // navigateWithHash only sets `opts.hash` when the prop is defined;
      // omitting it preserves the browser's current fragment (tri-state).
      const call = navigateSpy.mock.calls.find(
        ([name]) => name === "one-more-test",
      );

      expect(call).toBeDefined();

      const opts = call?.[3] as Record<string, unknown> | undefined;

      expect(opts?.hash).toBeUndefined();
    });

    it("should call router.navigate with `hash: ''` when hash prop is empty (clear)", async () => {
      const navigateSpy = vi.spyOn(router, "navigate");

      render(
        <Link routeName="one-more-test" hash="" data-testid="link">
          Test
        </Link>,
        { wrapper },
      );

      await user.click(screen.getByTestId("link"));

      const call = navigateSpy.mock.calls.find(
        ([name]) => name === "one-more-test",
      );

      expect(call).toBeDefined();

      const opts = call?.[3] as Record<string, unknown> | undefined;

      expect(opts?.hash).toBe("");
    });

    it("should auto-add force + hashChange when navigating same route+params with new hash", async () => {
      // Pre-condition: land on the destination route with hash="a" so the
      // next click is a same-route+params navigation that only differs in
      // hash — exactly the SAME_STATES bypass case navigateWithHash handles.
      await act(async () => {
        await router.navigate("one-more-test", {}, undefined, { hash: "a" });
      });

      const navigateSpy = vi.spyOn(router, "navigate");

      render(
        <Link routeName="one-more-test" hash="b" data-testid="link">
          Test
        </Link>,
        { wrapper },
      );

      await user.click(screen.getByTestId("link"));

      const call = navigateSpy.mock.calls.find(
        ([name]) => name === "one-more-test",
      );

      expect(call).toBeDefined();

      const opts = call?.[3] as Record<string, unknown> | undefined;

      expect(opts?.hash).toBe("b");
      expect(opts?.force).toBe(true);
      expect(opts?.hashChange).toBe(true);
    });

    it("should make active state hash-aware when hash prop is set (tab-style UI)", async () => {
      // Two Links share the same routeName but differ in `hash`. Navigate to
      // the route with hash="profile" — only the matching link lights up.
      // This validates the hash-aware active source documented in CLAUDE.md.
      render(
        <>
          <Link
            routeName="one-more-test"
            hash="profile"
            activeClassName="active"
            data-testid="link-profile"
          >
            Profile
          </Link>
          <Link
            routeName="one-more-test"
            hash="account"
            activeClassName="active"
            data-testid="link-account"
          >
            Account
          </Link>
        </>,
        { wrapper },
      );

      expect(screen.getByTestId("link-profile")).not.toHaveClass("active");
      expect(screen.getByTestId("link-account")).not.toHaveClass("active");

      await act(async () => {
        await router.navigate("one-more-test", {}, undefined, {
          hash: "profile",
        });
      });

      expect(screen.getByTestId("link-profile")).toHaveClass("active");
      expect(screen.getByTestId("link-account")).not.toHaveClass("active");
    });
  });

  // An index route and its parent print one URL, and so do a 404 and a route
  // added for its address. The link names the page that the router does not show.
  describe("a link to the other page of the URL shown (#3320)", () => {
    let own: Router;

    beforeEach(() => {
      own = createRouter(
        [
          {
            name: "users",
            path: "/users",
            children: [{ name: "index", path: "/" }],
          },
        ],
        { allowNotFound: true },
      );
    });

    afterEach(() => {
      own.dispose();
    });

    it("opens the parent of the index route, with the hash of the link", async () => {
      await own.start("/users");

      expect(own.getState()?.name).toBe("users.index");

      const navigate = vi.spyOn(own, "navigate");

      render(
        <RouterProvider router={own}>
          <Link routeName="users" hash="team" data-testid="link">
            Test
          </Link>
        </RouterProvider>,
      );

      await user.click(screen.getByTestId("link"));

      expect(navigate.mock.lastCall?.[3]).toStrictEqual({ hash: "team" });
      expect(own.getState()?.name).toBe("users");
    });

    it("opens the route of the URL that a 404 stands at", async () => {
      await own.start("/reports/q3");

      expect(own.getState()?.name).toBe(UNKNOWN_ROUTE);

      getRoutesApi(own).add({ name: "report", path: "/reports/:id" });

      render(
        <RouterProvider router={own}>
          <Link
            routeName="report"
            routeParams={{ id: "q3" }}
            data-testid="link"
          >
            Test
          </Link>
        </RouterProvider>,
      );

      await user.click(screen.getByTestId("link"));

      expect(own.getState()?.name).toBe("report");
    });
  });

  describe("no-params active-route source dedup (#776)", () => {
    it("a no-params <Link> shares the canonical undefined-params source (cache key '', not '{}')", () => {
      // A no-params `<Link routeName="users">` and any other consumer asking the same
      // question (params === undefined) must resolve the SAME cached active-route
      // source — one router subscription, not two (#766).
      // `createActiveRouteSource` keys params as
      // `params === undefined ? "" : canonicalJson(params)`, so defaulting routeParams
      // to EMPTY_PARAMS ({}) before the call keys "{}" and splits the source.
      //
      // Discriminator: a cache HIT returns the shared source without re-running
      // `router.isActiveRoute`; a cache MISS constructs a fresh source and calls it
      // once for its initial value.
      // #1249 re-target: the default-options fast path no longer builds a
      // `createActiveRouteSource` (it uses the shared name-selector), so this
      // #776 undefined-vs-"{}" dedup guard now exercises the SLOW path via
      // `ignoreQueryParams={false}` — which still passes `routeParams` straight
      // through as `undefined` (keying "", not "{}").
      render(
        <Link routeName="users" ignoreQueryParams={false} data-testid="link">
          Users
        </Link>,
        { wrapper },
      );

      const isActiveRouteSpy = vi.spyOn(router, "isActiveRoute");

      createActiveRouteSource(router, "users", undefined, undefined, {
        strict: false,
        ignoreQueryParams: false,
      });

      expect(isActiveRouteSpy).not.toHaveBeenCalled();
    });
  });
});
