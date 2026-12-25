import { createRouter, errorCodes } from "@real-router/core";
import { getLifecycleApi } from "@real-router/core/api";
import { act, render, screen, waitFor } from "@testing-library/preact";
import { userEvent } from "@testing-library/user-event";
import { describe, beforeEach, afterEach, it, expect } from "vitest";

import { Link } from "../../src/components/Link";
import { RouterErrorBoundary } from "../../src/components/RouterErrorBoundary";
import { RouterProvider } from "../../src/RouterProvider";
import { labelOf } from "../helpers";

import type { Router } from "@real-router/core";
import type { ComponentChildren } from "preact";

describe("RouterErrorBoundary - Integration Tests", () => {
  let router: Router;
  const user = userEvent.setup();

  const wrapper = ({ children }: { children: ComponentChildren }) => (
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

  it("Link + RouterErrorBoundary end-to-end", async () => {
    const lifecycle = getLifecycleApi(router);

    lifecycle.addActivateGuard("dashboard", () => () => false);

    render(
      <RouterErrorBoundary
        fallback={(error) => <div data-testid="fallback">{labelOf(error)}</div>}
      >
        <Link routeName="dashboard" data-testid="link-dashboard">
          Dashboard
        </Link>
        <Link routeName="settings" data-testid="link-settings">
          Settings
        </Link>
      </RouterErrorBoundary>,
      { wrapper },
    );

    expect(screen.queryByTestId("fallback")).not.toBeInTheDocument();

    await user.click(screen.getByTestId("link-dashboard"));

    await waitFor(() => {
      expect(screen.getByTestId("fallback")).toBeInTheDocument();
    });

    expect(screen.getByTestId("fallback").textContent).toBe(
      errorCodes.CANNOT_ACTIVATE,
    );

    await user.click(screen.getByTestId("link-settings"));

    await waitFor(() => {
      expect(screen.queryByTestId("fallback")).not.toBeInTheDocument();
    });

    expect(router.getState()?.name).toBe("settings");
  });

  it("multiple Links in one boundary trigger different errors", async () => {
    const lifecycle = getLifecycleApi(router);

    lifecycle.addActivateGuard("dashboard", () => () => false);
    lifecycle.addActivateGuard("settings", () => () => false);

    render(
      <RouterErrorBoundary
        fallback={(error) => <div data-testid="fallback">{labelOf(error)}</div>}
      >
        <Link routeName="dashboard" data-testid="link-dashboard">
          Dashboard
        </Link>
        <Link routeName="settings" data-testid="link-settings">
          Settings
        </Link>
      </RouterErrorBoundary>,
      { wrapper },
    );

    await user.click(screen.getByTestId("link-dashboard"));

    await waitFor(() => {
      expect(screen.getByTestId("fallback")).toBeInTheDocument();
    });

    expect(screen.getByTestId("fallback").textContent).toBe(
      errorCodes.CANNOT_ACTIVATE,
    );

    await user.click(screen.getByTestId("link-settings"));

    await waitFor(() => {
      expect(screen.getByTestId("fallback").textContent).toBe(
        errorCodes.CANNOT_ACTIVATE,
      );
    });
  });

  it("error without transition (SAME_STATES)", async () => {
    render(
      <RouterErrorBoundary
        fallback={(error) => <div data-testid="fallback">{labelOf(error)}</div>}
      >
        <div data-testid="children">App</div>
      </RouterErrorBoundary>,
      { wrapper },
    );

    expect(screen.queryByTestId("fallback")).not.toBeInTheDocument();

    await act(async () => {
      await router.navigate("home").catch(() => {});
    });

    await waitFor(() => {
      expect(screen.getByTestId("fallback")).toBeInTheDocument();
    });

    expect(screen.getByTestId("fallback").textContent).toBe(
      errorCodes.SAME_STATES,
    );

    expect(router.getState()?.name).toBe("home");
  });
});
