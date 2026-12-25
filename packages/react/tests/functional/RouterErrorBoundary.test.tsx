import { createRouter, errorCodes } from "@real-router/core";
import { getLifecycleApi } from "@real-router/core/api";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { useState } from "react";
import { describe, beforeEach, afterEach, it, expect, vi } from "vitest";

import { Link, RouterErrorBoundary, RouterProvider } from "@real-router/react";

import { labelOf } from "../helpers";

import type { Router, RouterError, State } from "@real-router/core";
import type { ReactNode } from "react";

describe("RouterErrorBoundary", () => {
  let router: Router;

  const wrapper = ({ children }: { children: ReactNode }) => (
    <RouterProvider router={router}>{children}</RouterProvider>
  );

  beforeEach(async () => {
    router = createRouter([
      { name: "home", path: "/" },
      { name: "dashboard", path: "/dashboard" },
      { name: "settings", path: "/settings" },
    ]);
    await router.start("/");
  });

  afterEach(() => {
    router.stop();
  });

  it("renders children without error", () => {
    render(
      <RouterErrorBoundary
        fallback={(error) => <div data-testid="fallback">{labelOf(error)}</div>}
      >
        <div data-testid="children">App Content</div>
      </RouterErrorBoundary>,
      { wrapper },
    );

    expect(screen.getByTestId("children")).toBeInTheDocument();
    expect(screen.queryByTestId("fallback")).not.toBeInTheDocument();
  });

  it("shows fallback alongside children on error", async () => {
    const lifecycle = getLifecycleApi(router);

    lifecycle.addActivateGuard("dashboard", () => () => false);

    render(
      <RouterErrorBoundary
        fallback={(error) => <div data-testid="fallback">{labelOf(error)}</div>}
      >
        <div data-testid="children">App Content</div>
      </RouterErrorBoundary>,
      { wrapper },
    );

    await act(async () => {
      await expect(router.navigate("dashboard")).rejects.toMatchObject({
        code: errorCodes.CANNOT_ACTIVATE,
      });
    });

    expect(screen.getByTestId("children")).toBeInTheDocument();
    expect(screen.getByTestId("fallback")).toBeInTheDocument();
  });

  it("fallback receives correct RouterError", async () => {
    const lifecycle = getLifecycleApi(router);

    lifecycle.addActivateGuard("dashboard", () => () => false);

    render(
      <RouterErrorBoundary
        fallback={(error) => <div data-testid="fallback">{labelOf(error)}</div>}
      >
        <div>App</div>
      </RouterErrorBoundary>,
      { wrapper },
    );

    await act(async () => {
      await expect(router.navigate("dashboard")).rejects.toMatchObject({
        code: errorCodes.CANNOT_ACTIVATE,
      });
    });

    expect(screen.getByTestId("fallback").textContent).toBe(
      errorCodes.CANNOT_ACTIVATE,
    );
  });

  it("auto-resets on successful navigation", async () => {
    const lifecycle = getLifecycleApi(router);

    lifecycle.addActivateGuard("dashboard", () => () => false);

    render(
      <RouterErrorBoundary
        fallback={(error) => <div data-testid="fallback">{labelOf(error)}</div>}
      >
        <div data-testid="children">App</div>
      </RouterErrorBoundary>,
      { wrapper },
    );

    await act(async () => {
      await expect(router.navigate("dashboard")).rejects.toMatchObject({
        code: errorCodes.CANNOT_ACTIVATE,
      });
    });

    expect(screen.getByTestId("fallback")).toBeInTheDocument();

    await act(async () => {
      await router.navigate("settings");
    });

    expect(screen.queryByTestId("fallback")).not.toBeInTheDocument();
    expect(screen.getByTestId("children")).toBeInTheDocument();
  });

  it("resetError() hides fallback manually", async () => {
    const lifecycle = getLifecycleApi(router);

    lifecycle.addActivateGuard("dashboard", () => () => false);

    render(
      <RouterErrorBoundary
        fallback={(error, resetError) => (
          <div data-testid="fallback">
            {labelOf(error)}
            <button data-testid="dismiss" onClick={resetError}>
              Dismiss
            </button>
          </div>
        )}
      >
        <div data-testid="children">App</div>
      </RouterErrorBoundary>,
      { wrapper },
    );

    await act(async () => {
      await expect(router.navigate("dashboard")).rejects.toMatchObject({
        code: errorCodes.CANNOT_ACTIVATE,
      });
    });

    expect(screen.getByTestId("fallback")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("dismiss"));

    expect(screen.queryByTestId("fallback")).not.toBeInTheDocument();
    expect(screen.getByTestId("children")).toBeInTheDocument();
  });

  it("resetError() does not hide next error", async () => {
    const lifecycle = getLifecycleApi(router);

    lifecycle.addActivateGuard("dashboard", () => () => false);
    lifecycle.addActivateGuard("settings", () => () => false);

    render(
      <RouterErrorBoundary
        fallback={(error, resetError) => (
          <div data-testid="fallback">
            {labelOf(error)}
            <button data-testid="dismiss" onClick={resetError}>
              Dismiss
            </button>
          </div>
        )}
      >
        <div>App</div>
      </RouterErrorBoundary>,
      { wrapper },
    );

    await act(async () => {
      await expect(router.navigate("dashboard")).rejects.toMatchObject({
        code: errorCodes.CANNOT_ACTIVATE,
      });
    });

    expect(screen.getByTestId("fallback")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("dismiss"));

    expect(screen.queryByTestId("fallback")).not.toBeInTheDocument();

    await act(async () => {
      await expect(router.navigate("settings")).rejects.toMatchObject({
        code: errorCodes.CANNOT_ACTIVATE,
      });
    });

    expect(screen.getByTestId("fallback")).toBeInTheDocument();
  });

  it("onError called on error", async () => {
    const lifecycle = getLifecycleApi(router);

    lifecycle.addActivateGuard("dashboard", () => () => false);

    const onError = vi.fn();

    render(
      <RouterErrorBoundary
        fallback={(error) => <div data-testid="fallback">{labelOf(error)}</div>}
        onError={onError}
      >
        <div>App</div>
      </RouterErrorBoundary>,
      { wrapper },
    );

    onError.mockClear();

    await act(async () => {
      await expect(router.navigate("dashboard")).rejects.toMatchObject({
        code: errorCodes.CANNOT_ACTIVATE,
      });
    });

    expect(onError).toHaveBeenCalledTimes(1);

    const [error, toRoute, fromRoute] = onError.mock.calls[0] as [
      RouterError,
      State,
      State,
    ];

    expect(error.code).toBe(errorCodes.CANNOT_ACTIVATE);
    expect(toRoute.name).toBe("dashboard");
    expect(fromRoute.name).toBe("home");
  });

  it("onError not called on re-render", async () => {
    const lifecycle = getLifecycleApi(router);

    lifecycle.addActivateGuard("dashboard", () => () => false);

    const onError = vi.fn();

    function Wrapper(): React.JSX.Element {
      const [, setCount] = useState(0);

      return (
        <RouterErrorBoundary
          fallback={(error) => (
            <div data-testid="fallback">{labelOf(error)}</div>
          )}
          onError={onError}
        >
          <button
            data-testid="rerender"
            onClick={() => {
              setCount((c) => c + 1);
            }}
          >
            Re-render
          </button>
        </RouterErrorBoundary>
      );
    }

    render(<Wrapper />, { wrapper });

    await act(async () => {
      await expect(router.navigate("dashboard")).rejects.toMatchObject({
        code: errorCodes.CANNOT_ACTIVATE,
      });
    });

    expect(onError).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTestId("rerender"));

    expect(onError).toHaveBeenCalledTimes(1);
  });

  it("works with Link", async () => {
    const lifecycle = getLifecycleApi(router);

    lifecycle.addActivateGuard("dashboard", () => () => false);

    render(
      <RouterErrorBoundary
        fallback={(error) => <div data-testid="fallback">{labelOf(error)}</div>}
      >
        <Link routeName="dashboard" data-testid="link">
          Go to Dashboard
        </Link>
      </RouterErrorBoundary>,
      { wrapper },
    );

    expect(screen.queryByTestId("fallback")).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId("link"));

    await waitFor(() => {
      expect(screen.getByTestId("fallback")).toBeInTheDocument();
    });

    expect(screen.getByTestId("fallback").textContent).toBe(
      errorCodes.CANNOT_ACTIVATE,
    );
  });

  it("nested boundaries both show error", async () => {
    const lifecycle = getLifecycleApi(router);

    lifecycle.addActivateGuard("dashboard", () => () => false);

    render(
      <RouterErrorBoundary
        fallback={(error) => (
          <div data-testid="outer-fallback">{labelOf(error)}</div>
        )}
      >
        <RouterErrorBoundary
          fallback={(error) => (
            <div data-testid="inner-fallback">{labelOf(error)}</div>
          )}
        >
          <div data-testid="children">App</div>
        </RouterErrorBoundary>
      </RouterErrorBoundary>,
      { wrapper },
    );

    await act(async () => {
      await expect(router.navigate("dashboard")).rejects.toMatchObject({
        code: errorCodes.CANNOT_ACTIVATE,
      });
    });

    expect(screen.getByTestId("outer-fallback")).toBeInTheDocument();
    expect(screen.getByTestId("inner-fallback")).toBeInTheDocument();
    expect(screen.getByTestId("outer-fallback").textContent).toBe(
      screen.getByTestId("inner-fallback").textContent,
    );
  });

  it("unmount cleanup — no error after boundary unmounts", async () => {
    const lifecycle = getLifecycleApi(router);

    lifecycle.addActivateGuard("dashboard", () => () => false);

    const { unmount } = render(
      <RouterErrorBoundary
        fallback={(error) => <div data-testid="fallback">{labelOf(error)}</div>}
      >
        <div data-testid="children">App</div>
      </RouterErrorBoundary>,
      { wrapper },
    );

    expect(screen.getByTestId("children")).toBeInTheDocument();

    unmount();

    await act(async () => {
      await expect(router.navigate("dashboard")).rejects.toMatchObject({
        code: errorCodes.CANNOT_ACTIVATE,
      });
    });

    expect(screen.queryByTestId("fallback")).not.toBeInTheDocument();
  });

  it("onError receives correct toRoute and fromRoute names", async () => {
    const lifecycle = getLifecycleApi(router);

    lifecycle.addActivateGuard("dashboard", () => () => false);

    const onError = vi.fn();

    render(
      <RouterErrorBoundary
        fallback={(error) => <div data-testid="fallback">{labelOf(error)}</div>}
        onError={onError}
      >
        <div>App</div>
      </RouterErrorBoundary>,
      { wrapper },
    );

    await act(async () => {
      await expect(router.navigate("dashboard")).rejects.toMatchObject({
        code: errorCodes.CANNOT_ACTIVATE,
      });
    });

    expect(onError).toHaveBeenCalledTimes(1);

    const [error, toRoute, fromRoute] = onError.mock.calls[0] as [
      RouterError,
      State,
      State,
    ];

    expect(error.code).toBe(errorCodes.CANNOT_ACTIVATE);
    expect(toRoute.name).toBe("dashboard");
    expect(fromRoute.name).toBe("home");
  });

  it("resetError then same cached error", async () => {
    render(
      <RouterErrorBoundary
        fallback={(error, resetError) => (
          <div data-testid="fallback">
            {labelOf(error)}
            <button data-testid="dismiss" onClick={resetError}>
              Dismiss
            </button>
          </div>
        )}
      >
        <div data-testid="children">App</div>
      </RouterErrorBoundary>,
      { wrapper },
    );

    await act(async () => {
      await expect(router.navigate("home")).rejects.toMatchObject({
        code: errorCodes.SAME_STATES,
      });
    });

    await waitFor(() => {
      expect(screen.getByTestId("fallback")).toBeInTheDocument();
    });

    // textContent starts with the error code; sibling Dismiss button text
    // appears after it, so anchor the match at the start.
    expect(screen.getByTestId("fallback").textContent).toMatch(
      new RegExp(`^${errorCodes.SAME_STATES}`),
    );

    fireEvent.click(screen.getByTestId("dismiss"));

    expect(screen.queryByTestId("fallback")).not.toBeInTheDocument();

    await act(async () => {
      await expect(router.navigate("home")).rejects.toMatchObject({
        code: errorCodes.SAME_STATES,
      });
    });

    await waitFor(() => {
      expect(screen.getByTestId("fallback")).toBeInTheDocument();
    });

    expect(screen.getByTestId("fallback").textContent).toMatch(
      new RegExp(`^${errorCodes.SAME_STATES}`),
    );
  });
});
