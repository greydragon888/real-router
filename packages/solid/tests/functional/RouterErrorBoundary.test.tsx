import { createRouter, errorCodes } from "@real-router/core";
import { getLifecycleApi } from "@real-router/core/api";
import { render, screen, waitFor } from "@solidjs/testing-library";
import { fireEvent } from "@testing-library/dom";
import { createSignal } from "solid-js";
import { describe, beforeEach, afterEach, it, expect, vi } from "vitest";

import { Link, RouterErrorBoundary, RouterProvider } from "@real-router/solid";

import { labelOf } from "../helpers";

import type { Router, RouterError, State } from "@real-router/core";
import type { JSX } from "solid-js";

describe("RouterErrorBoundary", () => {
  let router: Router;

  const wrapper = (props: { children: JSX.Element }) => (
    <RouterProvider router={router}>{props.children}</RouterProvider>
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
      () => (
        <RouterErrorBoundary
          fallback={(error) => (
            <div data-testid="fallback">{labelOf(error)}</div>
          )}
        >
          <div data-testid="children">App Content</div>
        </RouterErrorBoundary>
      ),
      { wrapper },
    );

    expect(screen.getByTestId("children")).toBeInTheDocument();
    expect(screen.queryByTestId("fallback")).not.toBeInTheDocument();
  });

  it("shows fallback alongside children on error", async () => {
    const lifecycle = getLifecycleApi(router);

    lifecycle.addActivateGuard("dashboard", () => () => false);

    render(
      () => (
        <RouterErrorBoundary
          fallback={(error) => (
            <div data-testid="fallback">{labelOf(error)}</div>
          )}
        >
          <div data-testid="children">App Content</div>
        </RouterErrorBoundary>
      ),
      { wrapper },
    );

    await expect(router.navigate("dashboard")).rejects.toMatchObject({
      code: errorCodes.CANNOT_ACTIVATE,
    });

    await waitFor(() => {
      expect(screen.getByTestId("fallback")).toBeInTheDocument();
    });

    expect(screen.getByTestId("children")).toBeInTheDocument();
  });

  it("fallback receives correct RouterError", async () => {
    const lifecycle = getLifecycleApi(router);

    lifecycle.addActivateGuard("dashboard", () => () => false);

    render(
      () => (
        <RouterErrorBoundary
          fallback={(error) => (
            <div data-testid="fallback">{labelOf(error)}</div>
          )}
        >
          <div>App</div>
        </RouterErrorBoundary>
      ),
      { wrapper },
    );

    await expect(router.navigate("dashboard")).rejects.toMatchObject({
      code: errorCodes.CANNOT_ACTIVATE,
    });

    await waitFor(() => {
      expect(screen.getByTestId("fallback")).toBeInTheDocument();
    });

    expect(screen.getByTestId("fallback").textContent).toBe(
      errorCodes.CANNOT_ACTIVATE,
    );
  });

  it("auto-resets on successful navigation", async () => {
    const lifecycle = getLifecycleApi(router);

    lifecycle.addActivateGuard("dashboard", () => () => false);

    render(
      () => (
        <RouterErrorBoundary
          fallback={(error) => (
            <div data-testid="fallback">{labelOf(error)}</div>
          )}
        >
          <div data-testid="children">App</div>
        </RouterErrorBoundary>
      ),
      { wrapper },
    );

    await expect(router.navigate("dashboard")).rejects.toMatchObject({
      code: errorCodes.CANNOT_ACTIVATE,
    });

    await waitFor(() => {
      expect(screen.getByTestId("fallback")).toBeInTheDocument();
    });

    await router.navigate("settings");

    await waitFor(() => {
      expect(screen.queryByTestId("fallback")).not.toBeInTheDocument();
    });

    expect(screen.getByTestId("children")).toBeInTheDocument();
  });

  it("resetError() hides fallback manually", async () => {
    const lifecycle = getLifecycleApi(router);

    lifecycle.addActivateGuard("dashboard", () => () => false);

    render(
      () => (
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
        </RouterErrorBoundary>
      ),
      { wrapper },
    );

    await expect(router.navigate("dashboard")).rejects.toMatchObject({
      code: errorCodes.CANNOT_ACTIVATE,
    });

    await waitFor(() => {
      expect(screen.getByTestId("fallback")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByTestId("dismiss"));

    expect(screen.queryByTestId("fallback")).not.toBeInTheDocument();
    expect(screen.getByTestId("children")).toBeInTheDocument();
  });

  it("resetError() does not hide next error", async () => {
    const lifecycle = getLifecycleApi(router);

    lifecycle.addActivateGuard("dashboard", () => () => false);
    lifecycle.addActivateGuard("settings", () => () => false);

    render(
      () => (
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
        </RouterErrorBoundary>
      ),
      { wrapper },
    );

    await expect(router.navigate("dashboard")).rejects.toMatchObject({
      code: errorCodes.CANNOT_ACTIVATE,
    });

    await waitFor(() => {
      expect(screen.getByTestId("fallback")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByTestId("dismiss"));

    expect(screen.queryByTestId("fallback")).not.toBeInTheDocument();

    await expect(router.navigate("settings")).rejects.toMatchObject({
      code: errorCodes.CANNOT_ACTIVATE,
    });

    await waitFor(() => {
      expect(screen.getByTestId("fallback")).toBeInTheDocument();
    });
  });

  it("onError called on error", async () => {
    const lifecycle = getLifecycleApi(router);

    lifecycle.addActivateGuard("dashboard", () => () => false);

    const onError = vi.fn();

    render(
      () => (
        <RouterErrorBoundary
          fallback={(error) => (
            <div data-testid="fallback">{labelOf(error)}</div>
          )}
          onError={onError}
        >
          <div>App</div>
        </RouterErrorBoundary>
      ),
      { wrapper },
    );

    await expect(router.navigate("dashboard")).rejects.toMatchObject({
      code: errorCodes.CANNOT_ACTIVATE,
    });

    await waitFor(() => {
      expect(onError).toHaveBeenCalledTimes(1);
    });

    const [error, toRoute, fromRoute] = onError.mock.calls[0] as [
      RouterError,
      State | null,
      State | null,
    ];

    expect(error.code).toBe(errorCodes.CANNOT_ACTIVATE);
    expect(toRoute?.name).toBe("dashboard");
    expect(fromRoute?.name).toBe("home");
  });

  it("onError not called without error", () => {
    const onError = vi.fn();

    render(
      () => (
        <RouterErrorBoundary
          fallback={(error) => (
            <div data-testid="fallback">{labelOf(error)}</div>
          )}
          onError={onError}
        >
          <div>App</div>
        </RouterErrorBoundary>
      ),
      { wrapper },
    );

    expect(onError).not.toHaveBeenCalled();
  });

  it("picks up onError reassignment after mount", async () => {
    const lifecycle = getLifecycleApi(router);

    lifecycle.addActivateGuard("dashboard", () => () => false);
    lifecycle.addActivateGuard("settings", () => () => false);

    const firstOnError = vi.fn();
    const secondOnError = vi.fn();
    const [handler, setHandler] = createSignal(firstOnError);

    render(
      () => (
        <RouterErrorBoundary
          fallback={(error) => (
            <div data-testid="fallback">{labelOf(error)}</div>
          )}
          onError={handler()}
        >
          <div>App</div>
        </RouterErrorBoundary>
      ),
      { wrapper },
    );

    await expect(router.navigate("dashboard")).rejects.toMatchObject({
      code: errorCodes.CANNOT_ACTIVATE,
    });

    await waitFor(() => {
      expect(firstOnError).toHaveBeenCalled();
    });

    // audit-2026-05-17 §1 MEDIUM #9 — lock that exactly one nav error
    // fired before the handler swap (a regression that double-emits
    // would silently inflate this and pass the post-swap check below).
    expect(firstOnError).toHaveBeenCalledTimes(1);

    const firstOnErrorCallsBeforeSwap = firstOnError.mock.calls.length;

    setHandler(() => secondOnError);

    await expect(router.navigate("settings")).rejects.toMatchObject({
      code: errorCodes.CANNOT_ACTIVATE,
    });

    await waitFor(() => {
      expect(secondOnError).toHaveBeenCalled();
    });

    // audit-2026-05-17 §1 MEDIUM #10 — secondOnError fires at least once
    // for the post-swap navigation. The reactive effect re-runs whenever
    // the snapshot accessor flips, so the handler may pick up BOTH the
    // pre-swap snapshot (still error-flagged) and the new error — total
    // ≥ 1 calls. The `.at(-1)` check below verifies the LAST call carries
    // the post-swap error code; here we only lock the lower bound.
    expect(secondOnError.mock.calls.length).toBeGreaterThanOrEqual(1);

    // After reassignment, new navigation errors land on secondOnError — the
    // latest one must be SAME_STATES-free and carry the CANNOT_ACTIVATE code
    // for "settings".
    const lastCall = secondOnError.mock.calls.at(-1);
    const [error] = lastCall as [RouterError];

    expect(error.code).toBe(errorCodes.CANNOT_ACTIVATE);

    // firstOnError must NOT receive the post-swap navigation error. Its call
    // count must not grow past what it had before the handler swap.
    expect(firstOnError).toHaveBeenCalledTimes(firstOnErrorCallsBeforeSwap);
  });

  it("works with Link", async () => {
    const lifecycle = getLifecycleApi(router);

    lifecycle.addActivateGuard("dashboard", () => () => false);

    render(
      () => (
        <RouterErrorBoundary
          fallback={(error) => (
            <div data-testid="fallback">{labelOf(error)}</div>
          )}
        >
          <Link routeName="dashboard" data-testid="link">
            Go to Dashboard
          </Link>
        </RouterErrorBoundary>
      ),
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
      () => (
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
        </RouterErrorBoundary>
      ),
      { wrapper },
    );

    await expect(router.navigate("dashboard")).rejects.toMatchObject({
      code: errorCodes.CANNOT_ACTIVATE,
    });

    await waitFor(() => {
      expect(screen.getByTestId("outer-fallback")).toBeInTheDocument();
      expect(screen.getByTestId("inner-fallback")).toBeInTheDocument();
    });

    // Pin the exact code (not just equality between two boundaries) — a
    // regression that renders empty fallbacks would still satisfy
    // .toBe(other.textContent) but fail these explicit checks.
    expect(screen.getByTestId("outer-fallback").textContent).toBe(
      errorCodes.CANNOT_ACTIVATE,
    );
    expect(screen.getByTestId("inner-fallback").textContent).toBe(
      errorCodes.CANNOT_ACTIVATE,
    );
  });

  it("unsubscribes on unmount", async () => {
    const lifecycle = getLifecycleApi(router);

    lifecycle.addActivateGuard("dashboard", () => () => false);

    const onError = vi.fn();

    const { unmount } = render(
      () => (
        <RouterErrorBoundary
          fallback={(error) => (
            <div data-testid="fallback">{labelOf(error)}</div>
          )}
          onError={onError}
        >
          <div>App</div>
        </RouterErrorBoundary>
      ),
      { wrapper },
    );

    unmount();

    await expect(router.navigate("dashboard")).rejects.toMatchObject({
      code: errorCodes.CANNOT_ACTIVATE,
    });

    expect(onError).not.toHaveBeenCalled();
  });

  it("resetError then same cached error", async () => {
    const observedErrors: (RouterError | Error)[] = [];

    render(
      () => (
        <RouterErrorBoundary
          fallback={(error, resetError) => {
            observedErrors.push(error);

            return (
              <div data-testid="fallback">
                {labelOf(error)}
                <button data-testid="dismiss" onClick={resetError}>
                  Dismiss
                </button>
              </div>
            );
          }}
        >
          <div data-testid="children">App</div>
        </RouterErrorBoundary>
      ),
      { wrapper },
    );

    await router.navigate("home").catch((error: unknown) => {
      if ((error as RouterError).code !== errorCodes.SAME_STATES) {
        throw error;
      }
    });

    await waitFor(() => {
      expect(screen.getByTestId("fallback")).toBeInTheDocument();
    });

    expect(screen.getByTestId("fallback").textContent).toContain(
      errorCodes.SAME_STATES,
    );

    fireEvent.click(screen.getByTestId("dismiss"));

    expect(screen.queryByTestId("fallback")).not.toBeInTheDocument();

    await router.navigate("home").catch((error: unknown) => {
      if ((error as RouterError).code !== errorCodes.SAME_STATES) {
        throw error;
      }
    });

    await waitFor(() => {
      expect(screen.getByTestId("fallback")).toBeInTheDocument();
    });

    expect(screen.getByTestId("fallback").textContent).toContain(
      errorCodes.SAME_STATES,
    );

    // Identity check — the dedup invariant requires that the error object
    // surfaced after reset is the SAME reference as the one cached before
    // dismissal (createDismissableError shares a single error source). If
    // the implementation ever clones the error, this assertion fails.
    expect(observedErrors.length).toBeGreaterThanOrEqual(2);
    expect(observedErrors.at(-1)).toBe(observedErrors[0]);
  });
});
