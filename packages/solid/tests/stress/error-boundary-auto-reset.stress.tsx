import { createRouter, errorCodes } from "@real-router/core";
import { createDismissableError } from "@real-router/sources";
import { cleanup, render, screen, waitFor } from "@solidjs/testing-library";
import { describe, it, expect, vi } from "vitest";

import { RouterErrorBoundary, RouterProvider } from "@real-router/solid";

import { labelOf } from "../helpers";
import {
  countLiveSubscriptions,
  takeHeapSnapshot,
  forceGC,
  MB,
} from "./helpers";

import type { Route } from "@real-router/core";
import type { JSX } from "solid-js";

/**
 * §7.3 audit scenario #25 — RouterErrorBoundary auto-reset на следующей
 * успешной навигации.
 *
 * Behavior under test:
 *   - Boundary subscribes to `createDismissableError(router)` from
 *     `@real-router/sources`. The source's `error` field is non-null while
 *     `underlying.version > dismissedVersion`.
 *   - On a successful navigation, the error source's `error` flips to
 *     `null` (TRANSITION_SUCCESS resets it). The boundary's `<Show when=>`
 *     unmounts the fallback automatically.
 *
 * Stress dimension: 100 error → success cycles must
 *   (a) consistently mount the fallback on error,
 *   (b) consistently unmount the fallback on success,
 *   (c) not leak subscribers / dismissedVersion state across cycles.
 *
 * Functional integration tests already cover the happy path (see
 * `RouterErrorBoundary.test.tsx`); this stress probes the repeat-cycle
 * behavior and dismissal-version bookkeeping.
 */
describe("EBR1 — RouterErrorBoundary auto-reset stress (§7.3 #25)", () => {
  it("EBR1.1: 100 error → success cycles — fallback toggles cleanly, heap within its throughput ceiling", async () => {
    const routes: Route[] = [
      { name: "home", path: "/" },
      { name: "users", path: "/users" },
      {
        name: "guarded",
        path: "/guarded",
        canActivate: () => () => false,
      },
    ];
    const router = createRouter(routes, { defaultRoute: "home" });

    await router.start("/");

    const ErrorConsumer = (): JSX.Element => (
      <RouterErrorBoundary
        fallback={(error): JSX.Element => (
          <div data-testid="fallback">{labelOf(error)}</div>
        )}
      >
        <div data-testid="children" />
      </RouterErrorBoundary>
    );

    render(() => (
      <RouterProvider router={router}>
        <ErrorConsumer />
      </RouterProvider>
    ));

    expect(screen.getByTestId("children")).toBeInTheDocument();
    expect(screen.queryByTestId("fallback")).not.toBeInTheDocument();

    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});

    const heapBefore = takeHeapSnapshot();
    const ITERATIONS = 100;

    for (let i = 0; i < ITERATIONS; i++) {
      // Error path — guard rejection mounts the fallback via the
      // dismissable error source.
      await router.navigate("guarded").catch(() => {});

      await waitFor(() => {
        expect(screen.getByTestId("fallback")).toBeInTheDocument();
      });

      const fallbackElement = screen.getByTestId("fallback");

      expect(fallbackElement.textContent).toContain(errorCodes.CANNOT_ACTIVATE);

      // Success path — alternate between "home" and "users" to avoid
      // SAME_STATES rejection on the success leg (the router stays on
      // the success target after each iteration). The boundary's
      // `<Show>` over the dismissable source unmounts the fallback on
      // TRANSITION_SUCCESS regardless of which sibling we land on.
      const successTarget = i % 2 === 0 ? "users" : "home";

      await router.navigate(successTarget);

      await waitFor(() => {
        expect(screen.queryByTestId("fallback")).not.toBeInTheDocument();
      });

      expect(screen.getByTestId("children")).toBeInTheDocument();
    }

    forceGC();

    const heapAfter = takeHeapSnapshot();

    // Throughput guard, not a leak detector: the boundary stays mounted, and
    // EBR1.4 counts what an unmount releases. The ceiling is
    // max(8–10× the healthy delta, 256 KB).
    expect(heapAfter - heapBefore).toBeLessThan(9 * MB);

    consoleError.mockRestore();
    router.stop();
  }, 60_000);

  it("EBR1.2: alternating error → SAME_STATES error → success — boundary shows and reports each error, then resets", async () => {
    // Between error and success, fire ANOTHER error of a different code
    // (SAME_STATES on the current route). The boundary must show and report
    // each newer error and reset on the success that follows.
    const routes: Route[] = [
      { name: "home", path: "/" },
      { name: "users", path: "/users" },
      {
        name: "guarded",
        path: "/guarded",
        canActivate: () => () => false,
      },
    ];
    const router = createRouter(routes, { defaultRoute: "home" });

    await router.start("/");

    const reported: string[] = [];

    render(() => (
      <RouterProvider router={router}>
        <RouterErrorBoundary
          onError={(error) => {
            reported.push(labelOf(error));
          }}
          fallback={(error): JSX.Element => (
            <div data-testid="fallback">{labelOf(error)}</div>
          )}
        >
          <div data-testid="children" />
        </RouterErrorBoundary>
      </RouterProvider>
    ));

    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});

    // Round 1: error.
    await router.navigate("guarded").catch(() => {});

    await waitFor(() => {
      expect(screen.getByTestId("fallback").textContent).toContain(
        errorCodes.CANNOT_ACTIVATE,
      );
    });

    // Round 2: SAME_STATES — same-route nav on /home rejects.
    await router.navigate("home").catch(() => {});

    expect(screen.getByTestId("fallback").textContent).toBe(
      errorCodes.SAME_STATES,
    );

    // Round 3: the guard again.
    await router.navigate("guarded").catch(() => {});

    expect(screen.getByTestId("fallback").textContent).toBe(
      errorCodes.CANNOT_ACTIVATE,
    );

    expect(reported).toStrictEqual([
      errorCodes.CANNOT_ACTIVATE,
      errorCodes.SAME_STATES,
      errorCodes.CANNOT_ACTIVATE,
    ]);

    // Round 4: success — boundary auto-resets.
    await router.navigate("users");

    await waitFor(() => {
      expect(screen.queryByTestId("fallback")).not.toBeInTheDocument();
    });

    expect(screen.getByTestId("children")).toBeInTheDocument();

    consoleError.mockRestore();
    router.stop();
  }, 60_000);

  // §7.2 audit scenario G8 — RouterErrorBoundary zombie-effect protection.
  //
  // Concern: `createEffect` inside RouterErrorBoundary reads the
  // dismissable error source and calls `props.onError?.(...)` whenever
  // an error fires. If a TRANSITION_ERROR lands AFTER the boundary
  // component unmounts (race between error emission and Solid cleanup),
  // `onError` must NOT be invoked — the effect must already be disposed.
  //
  // Solid runtime guarantees `onCleanup` runs before further effect
  // triggers, but a regression in the createSignalFromSource bridge
  // (setValue after dispose silently no-ops, but the effect tick still
  // reads stale subscription state) could leak a single "zombie"
  // onError call.
  it("EBR1.3: error fires → unmount → late nav → onError NOT invoked (zombie effect protection)", async () => {
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);

    const routes: Route[] = [
      { name: "home", path: "/home" },
      {
        name: "guarded",
        path: "/guarded",
        canActivate: () => () => Promise.resolve(false),
      },
    ];
    const router = createRouter(routes, { defaultRoute: "home" });

    await router.start("/home");

    const onErrorSpy = vi.fn();

    const { unmount } = render(() => (
      <RouterProvider router={router}>
        <RouterErrorBoundary
          onError={onErrorSpy}
          fallback={(err) => <div data-testid="fallback">{labelOf(err)}</div>}
        >
          <div data-testid="children">app</div>
        </RouterErrorBoundary>
      </RouterProvider>
    ));

    // Round 1: trigger an error to confirm onError WAS invoked while mounted.
    const navError = await router
      .navigate("guarded")
      .catch((error: unknown) => error);

    expect((navError as { code?: string } | undefined)?.code).toBe(
      errorCodes.CANNOT_ACTIVATE,
    );

    await waitFor(() => {
      expect(screen.queryByTestId("fallback")).toBeInTheDocument();
    });

    const callsBeforeUnmount = onErrorSpy.mock.calls.length;

    expect(callsBeforeUnmount).toBeGreaterThanOrEqual(1);

    // Unmount BEFORE another error fires. Effect is disposed.
    unmount();

    // Fire another error AFTER unmount. The onCleanup chain MUST have
    // released the subscription — onError must not be called for the
    // post-unmount error.
    await router.navigate("guarded").catch(() => undefined);

    // Allow microtasks to drain.
    await Promise.resolve();
    await Promise.resolve();

    expect(onErrorSpy).toHaveBeenCalledTimes(callsBeforeUnmount);

    consoleError.mockRestore();
    router.stop();
  });

  it("EBR1.4: 50 mount/error/unmount cycles — no onError leak per cycle, every unmount releases the provider's and the boundary's subscriptions", async () => {
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);

    const routes: Route[] = [
      { name: "home", path: "/home" },
      { name: "other", path: "/other" },
      {
        name: "guarded",
        path: "/guarded",
        canActivate: () => () => Promise.resolve(false),
      },
    ];
    const router = createRouter(routes, { defaultRoute: "home" });

    await router.start("/home");

    // A counter, not a spy: a spy keeps every error it receives.
    let onErrorCalls = 0;
    const onError = (): void => {
      onErrorCalls++;
    };
    const routerSubscriptions = countLiveSubscriptions(router);
    const errorListeners = countLiveSubscriptions(
      createDismissableError(router),
    );
    const heapBefore = takeHeapSnapshot();
    const ITERATIONS = 50;

    // Per-cycle invariant: zero onError calls happen BETWEEN unmount and
    // the next mount. Late errors fired against a disposed boundary must
    // not bump onErrorSpy — even if the error remains "latent" in the
    // dismissable source. (We don't assert the TOTAL call count because
    // a fresh mount may legitimately see and fire on a pre-existing
    // latent error — that's not a zombie, it's a re-mount handler.)
    let zombieDetected = false;

    for (let i = 0; i < ITERATIONS; i++) {
      // Alternate between home and other to guarantee cross-route nav.
      const safe = i % 2 === 0 ? "other" : "home";

      render(() => (
        <RouterProvider router={router}>
          <RouterErrorBoundary
            onError={onError}
            fallback={(err) => <div data-testid="fallback">{labelOf(err)}</div>}
          >
            <div data-testid="children">app</div>
          </RouterErrorBoundary>
        </RouterProvider>
      ));

      // The provider's three router subscriptions — the shared active-name
      // selector it holds from mount, its route source and its delivery
      // listener — and the boundary's error source.
      expect(routerSubscriptions()).toBe(3);
      expect(errorListeners()).toBe(1);

      // Mid-cycle error.
      await router.navigate("guarded").catch(() => undefined);

      // Snapshot call count BEFORE unmount.
      const callsBeforeUnmount = onErrorCalls;

      // `cleanup()` disposes the tree and drops Testing Library's hold on
      // the container.
      cleanup();

      expect(routerSubscriptions()).toBe(0);
      expect(errorListeners()).toBe(0);

      // Late error AFTER unmount — Solid's onCleanup MUST have released
      // the subscription. If a zombie effect fires onError now, the call
      // count bumps.
      await router.navigate("guarded").catch(() => undefined);
      // Allow microtasks to drain in case a late callback queued.
      await Promise.resolve();
      await Promise.resolve();

      const callsAfterLateError = onErrorCalls;

      if (callsAfterLateError !== callsBeforeUnmount) {
        zombieDetected = true;

        break;
      }

      // Successful navigation to clear state for next iteration.
      await router.navigate(safe).catch(() => undefined);
    }

    forceGC();
    const heapAfter = takeHeapSnapshot();

    // The key zombie-effect invariant: no late-error invocations across
    // 50 cycles. Each cycle's late nav (post-unmount) MUST NOT bump the
    // spy.
    expect(zombieDetected).toBe(false);

    // Control arm: each mount reports its own error exactly once. The
    // success that ends a cycle clears the error, so the next mount starts
    // without one.
    expect(onErrorCalls).toBe(ITERATIONS);

    // Throughput guard, not a leak detector: the subscription counts above
    // hold the release. The ceiling is max(8–10× the healthy delta, 256 KB).
    expect(heapAfter - heapBefore).toBeLessThan(2 * MB);

    consoleError.mockRestore();
    router.stop();
  }, 60_000);
});
