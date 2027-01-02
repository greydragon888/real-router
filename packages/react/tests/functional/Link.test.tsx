import { createRouter } from "@real-router/core";
import { getLifecycleApi } from "@real-router/core/api";
import { createActiveRouteSource } from "@real-router/sources";
import { screen, render, act, fireEvent } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { describe, beforeEach, afterEach, it, expect } from "vitest";

import { Link, RouterProvider, useRouterTransition } from "@real-router/react";

import { createTestRouterWithADefaultRouter } from "../helpers";

import type { Params, Router } from "@real-router/core";
import type { LinkProps } from "@real-router/react";
import type { MouseEvent, ReactNode } from "react";

describe("Link component", () => {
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

  it("should render component, href and children correctly", () => {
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

      await act(() =>
        router.navigate(linkRouteName, linkRouteParams, {
          a: "b",
          c: "d",
        }),
      );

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

      await act(() =>
        router.navigate(linkRouteName, linkRouteParams, {
          e: "f",
          g: "h",
        }),
      );

      expect(screen.getByTestId("link")).not.toHaveClass("active");
    });

    it("should re-render when routeParams contain different non-serializable values (BigInt)", () => {
      const consoleError = vi
        .spyOn(console, "error")
        .mockImplementation(() => {});
      // BigInt is intentionally incompatible with Record<string,string> — the double
      // cast is required to exercise shallowEqual's Object.is path: Object.is(1n, 2n) === false.
      const bigintParams1 = { id: 1n } as unknown as Record<string, string>;
      const bigintParams2 = { id: 2n } as unknown as Record<string, string>;

      const { rerender } = render(
        <Link
          routeName="items.item"
          routeParams={bigintParams1}
          activeClassName="active"
          data-testid="link"
        >
          Test
        </Link>,
        { wrapper },
      );

      const link = screen.getByTestId("link");

      // BigInt coerces to string in URI encoding: {id: 1n} → "/items/1"
      expect(link).toHaveAttribute("href", "/items/1");

      // Different BigInt values → Object.is(1n, 2n) === false → areLinkPropsEqual returns false → re-render.
      rerender(
        <Link
          routeName="items.item"
          routeParams={bigintParams2}
          activeClassName="active"
          data-testid="link"
        >
          Test
        </Link>,
      );

      // Href changed to /items/2, proving Link re-rendered with new params.
      expect(link).toHaveAttribute("href", "/items/2");

      consoleError.mockRestore();
    });

    it("should re-render when routeParams toggles between undefined and defined", () => {
      // `routeParams={id ? { id } : undefined}`: this repository's
      // `exactOptionalPropertyTypes` refuses it, a consumer's `strict` does not.
      const item = (routeParams?: Params) => (
        <Link
          routeName="items.item"
          {...({ routeParams } as { routeParams: Params })}
          activeClassName="active"
          data-testid="link"
        >
          Test
        </Link>
      );
      const { rerender } = render(item(), { wrapper });
      const link = screen.getByTestId("link");

      // The route needs an `id`: without it the link has no href.
      expect(link.getAttribute("href")).toBeNull();

      rerender(item({ id: "7" }));

      expect(link).toHaveAttribute("href", "/items/7");

      rerender(item());

      expect(link.getAttribute("href")).toBeNull();
    });

    it("should re-render when routeParams contain Symbol/Date/Map/nested-object values with different references", () => {
      // The gotcha "Object Params and Memoization" of CLAUDE.md: `shallowEqual` uses Object.is per key,
      // so Symbol / Date / Map / nested-object values that look "the same"
      // structurally but are different references do NOT bail out memo().
      // Observable: `buildHref` runs on every Link render (no useMemo since
      // §8.2). A rerender with a different-ref params bumps the call count; a
      // bail-out would keep it flat.
      //
      // ⚠ The probe sits on the `buildUrl` door, not `buildPath` (#2250). The
      // no-plugin fallback asks `forwardState`, which lives on the frozen plugin
      // surface and cannot be spied — and this cell is about `memo`, not about
      // which door answers.
      const buildHrefSpy = vi.fn(() => "/stub");

      router.buildUrl = buildHrefSpy;
      const consoleError = vi
        .spyOn(console, "error")
        .mockImplementation(() => {});

      const cases: { name: string; refA: unknown; refB: unknown }[] = [
        // Symbols are unique per construction — same description, different identity.
        { name: "Symbol", refA: Symbol("x"), refB: Symbol("x") },
        // Distinct Date instances even when they encode the same epoch.
        {
          name: "Date",
          refA: new Date(2026, 0, 1),
          refB: new Date(2026, 0, 1),
        },
        // Distinct Map instances with identical entries.
        {
          name: "Map",
          refA: new Map([["k", "v"]]),
          refB: new Map([["k", "v"]]),
        },
        // Nested objects — CLAUDE.md, "Object Params and Memoization":
        // "different refs → re-render". Consumers stabilize via useMemo if needed.
        {
          name: "nested object",
          refA: { filters: [1, 2] },
          refB: { filters: [1, 2] },
        },
      ];

      const { rerender } = render(
        <Link
          routeName="items.item"
          routeParams={
            { id: "1", n: cases[0].refA } as unknown as Record<string, string>
          }
          data-testid="link"
        >
          Test
        </Link>,
        { wrapper },
      );

      for (const { name, refA, refB } of cases) {
        // First, rerender with the "A" reference to establish a baseline
        // (covers all four cases on the same Link instance).
        rerender(
          <Link
            routeName="items.item"
            routeParams={
              { id: "1", n: refA } as unknown as Record<string, string>
            }
            data-testid="link"
          >
            Test
          </Link>,
        );

        const callsBefore = buildHrefSpy.mock.calls.length;

        // Rerender with the "B" reference — same structural content, different identity.
        rerender(
          <Link
            routeName="items.item"
            routeParams={
              { id: "1", n: refB } as unknown as Record<string, string>
            }
            data-testid="link"
          >
            Test
          </Link>,
        );

        expect(
          buildHrefSpy.mock.calls.length,
          `memo() must NOT bail out for ${name} value identity change`,
        ).toBeGreaterThan(callsBefore);
      }

      consoleError.mockRestore();
    });

    it("should default ignoreQueryParams=true when prop omitted (gotcha)", async () => {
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

      // Navigate with extra query params — default behavior ignores them.
      await act(() =>
        router.navigate(linkRouteName, {
          ...linkRouteParams,
          page: "2",
        }),
      );

      expect(screen.getByTestId("link")).toHaveClass("active");
    });

    it("should add active class based on activeStrict", async () => {
      const activeClassName = "active";
      const parentRouteName = "items";
      const childRouteName = "items.item";
      const childRouteParams = { id: 6 };

      await act(() => router.navigate(childRouteName, childRouteParams));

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

      await act(() => router.navigate(childRouteName, childRouteParams));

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

      // Middle click
      fireEvent.click(screen.getByTestId("link"), { button: 1 });

      expect(onClickMock).toHaveBeenCalledTimes(1);

      expect(router.navigate).not.toHaveBeenCalled();
      expect(router.getState()?.name).toStrictEqual(currentRouteName);

      vi.clearAllMocks();

      // Click with modifier keys
      await user.keyboard("{Meta>}");
      await user.click(screen.getByTestId("link"));
      await user.keyboard("{/Meta}");

      expect(onClickMock).toHaveBeenCalledTimes(1);

      expect(router.navigate).not.toHaveBeenCalled();
      expect(router.getState()?.name).toStrictEqual(currentRouteName);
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
      // Create router without browser plugin (no buildUrl method)
      const routerWithoutBuildUrl = createRouter([
        { name: "test", path: "/" },
        { name: "users", path: "/users" },
      ]);

      await routerWithoutBuildUrl.start("/");

      const wrapperWithoutBuildUrl = ({
        children,
      }: {
        children: ReactNode;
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

      // Without buildUrl, core prints the path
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
      vi.spyOn(router, "navigate").mockResolvedValue(router.getState()!);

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
        {},
        undefined,
        { replace: true },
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
        {},
        undefined,
        { reload: true },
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
  });

  describe("navigation to blocked route", () => {
    it("should not throw unhandled rejection when navigating to blocked route", async () => {
      const lifecycle = getLifecycleApi(router);
      const guard = vi.fn(() => () => false);

      lifecycle.addActivateGuard("home", guard);

      const initialState = router.getState();

      render(
        <Link routeName="home" data-testid="link">
          Go Home
        </Link>,
        { wrapper },
      );

      fireEvent.click(screen.getByTestId("link"));

      // Give time for any unhandled rejection to surface
      await act(async () => {
        await new Promise((resolve) => {
          setTimeout(resolve, 50);
        });
      });

      expect(guard).toHaveBeenCalled();
      expect(router.getState()?.name).toBe(initialState?.name);
    });
  });

  // The visitor opens a page, changes their mind and clicks the link of the page
  // they are on.
  it("keeps the page, and ends the transition, when the page shown is clicked while another is on the way (#3513)", async () => {
    let open!: (allowed: boolean) => void;
    const Pending = (): ReactNode => (
      <output>{useRouterTransition().isTransitioning ? "busy" : "idle"}</output>
    );

    getLifecycleApi(router).addActivateGuard(
      "one-more-test",
      () => () =>
        new Promise<boolean>((resolve) => {
          open = resolve;
        }),
    );
    render(
      <>
        <Link routeName="test">Page shown</Link>
        <Link routeName="one-more-test">Another page</Link>
        <Pending />
      </>,
      { wrapper },
    );

    await user.click(screen.getByText("Another page"));

    expect(screen.getByRole("status")).toHaveTextContent("busy");

    await user.click(screen.getByText("Page shown"));

    expect(screen.getByRole("status")).toHaveTextContent("idle");

    await act(async () => {
      open(true);
      await Promise.resolve();
    });

    expect(router.getState()?.name).toBe("test");
  });

  it("should render without href and log error for invalid routeName", () => {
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
      expect.stringMatching(/@@nonexistent-route/),
    );

    consoleError.mockRestore();
  });

  describe("hash prop tri-state (#532)", () => {
    it("hash={undefined} calls navigate without hash option (preserves current hash)", async () => {
      vi.spyOn(router, "navigate");

      render(
        <Link routeName="one-more-test" data-testid="link">
          Test
        </Link>,
        { wrapper },
      );

      await user.click(screen.getByTestId("link"));

      expect(router.navigate).toHaveBeenCalledWith(
        "one-more-test",
        {},
        undefined,
        {},
      );
    });

    it('hash="" calls navigate with hash: "" (clears hash)', async () => {
      vi.spyOn(router, "navigate");

      render(
        <Link routeName="one-more-test" hash="" data-testid="link">
          Test
        </Link>,
        { wrapper },
      );

      await user.click(screen.getByTestId("link"));

      expect(router.navigate).toHaveBeenCalledWith(
        "one-more-test",
        {},
        undefined,
        {
          hash: "",
        },
      );
    });

    it('hash="section" on same route adds force + hashChange (bypasses SAME_STATES)', async () => {
      vi.spyOn(router, "navigate");

      // router already started at "/" = "test" route in beforeEach
      render(
        <Link routeName="test" hash="section" data-testid="link">
          Test
        </Link>,
        { wrapper },
      );

      await user.click(screen.getByTestId("link"));

      // Slot 3 is `current.search` since #1925 — the bypass navigates with the
      // query it asked about. This route carries no query, so the value is
      // core's own EMPTY_SEARCH singleton and the committed path is unchanged.
      expect(router.navigate).toHaveBeenCalledWith(
        "test",
        {},
        {},
        {
          hash: "section",
          force: true,
          hashChange: true,
        },
      );
    });

    // An empty array prints no query key, so this link's URL is the one the
    // router shows, and core would refuse the click as SAME_STATES. The helper
    // re-commits the page with the new fragment instead (#3040).
    it('hash="reviews" with routeSearch={{ tags: [] }} on the page it prints re-commits the page', async () => {
      const own = createRouter([
        { name: "home", path: "/" },
        { name: "products", path: "/products?tags" },
      ]);

      await own.start("/products");

      const spy = vi.spyOn(own, "navigate");

      render(
        <RouterProvider router={own}>
          <Link
            routeName="products"
            routeSearch={{ tags: [] }}
            hash="reviews"
            data-testid="link"
          >
            Reviews
          </Link>
        </RouterProvider>,
      );

      await user.click(screen.getByTestId("link"));

      expect(spy.mock.calls).toStrictEqual([
        [
          "products",
          {},
          {},
          { hash: "reviews", force: true, hashChange: true },
        ],
      ]);

      own.dispose();
    });
  });

  describe("no-params active-route source dedup (#776)", () => {
    it("a no-params <Link> shares the canonical undefined-params source (cache key '', not '{}')", () => {
      // A no-params `<Link routeName="users">` and any other consumer asking the same
      // question (params === undefined) must resolve the SAME cached active-route
      // source so they share a single router subscription (#766), not two.
      // `createActiveRouteSource` keys params as
      // `params === undefined ? "" : canonicalJson(params)`, so defaulting routeParams
      // to EMPTY_PARAMS ({}) before the call keys "{}", splitting from the canonical
      // undefined key "".
      //
      // Discriminator (no module spying, timing-robust): a cache HIT returns the shared
      // source without re-running `computeActive` → `router.isActiveRoute`; a cache MISS
      // constructs a fresh source and calls `isActiveRoute` exactly once for its initial
      // value. So if the canonical undefined-params lookup is a HIT, the Link already
      // owns that exact instance.
      // #1248 re-target: the default-options fast path no longer builds a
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

      // Exactly what the Link's internal
      // `useIsActiveRoute("users", undefined, undefined, false, false)` builds.
      createActiveRouteSource(router, "users", undefined, undefined, {
        strict: false,
        ignoreQueryParams: false,
      });

      // GREEN: the Link created this same "" entry → cache hit → no recompute.
      // RED (bug): the Link created a "{}" entry → this misses → constructs a second
      // source and calls isActiveRoute once.
      expect(isActiveRouteSpy).not.toHaveBeenCalled();
    });
  });
});
