// packages/preact/tests/stress/routeview-mass-match.stress.tsx

/**
 * Stress test for `RouteView` with a large number of `<RouteView.Match>` children.
 *
 * Closes review §7 #8 (MEDIUM): "RouteView.Match × 1000 узлов — `link-mass-
 * rendering` тестирует 500 Links, но RouteView с 1000 Match отсутствует.
 * `combined-spa.stress.tsx` использует 5 Match. На 1000 Match можно увидеть
 * >16ms render → пропущенный кадр." Hot consumer: admin panels, feature-flag
 * dashboards, large segment-based router trees.
 *
 * Pipeline under test:
 *   - `collectElements` walks children once, O(N) for N siblings
 *   - `buildRenderList` walks the collected list, O(N), first-Match-wins
 *     short-circuit means only ONE Match contributes a render entry
 *   - On every navigation: useRoute re-renders RouteView, both walks re-run
 *
 * Invariants:
 *   - Only the matching Match contributes — sibling Matches do not render
 *   - Navigation across 50 cycles stays under a throughput ceiling on heap
 */

import { createRouter } from "@real-router/core";
import { act, cleanup, render } from "@testing-library/preact";
import { afterEach, describe, expect, it } from "vitest";

import { RouteView, RouterProvider } from "@real-router/preact";

import { forceGC, getHeapUsedBytes, MB } from "./helpers";

import type { Route, Router } from "@real-router/core";

const MATCH_COUNT = 1000;

function createMassRouter(count: number): Router {
  const routes: Route[] = Array.from({ length: count }, (_, i) => ({
    name: `route${i}`,
    path: `/route${i}`,
  }));

  return createRouter(routes, { defaultRoute: "route0" });
}

function MassRouteView({ count }: { readonly count: number }) {
  // Inline children array — RouteView walks `slotChildren` via collectElements.
  const matches = [];

  for (let i = 0; i < count; i++) {
    matches.push(
      <RouteView.Match segment={`route${i}`} key={`route${i}`}>
        <div data-testid={`match-${i}`}>Match {i}</div>
      </RouteView.Match>,
    );
  }

  return <RouteView nodeName="">{matches}</RouteView>;
}

describe("preact stress — RouteView × 1000 Match", () => {
  afterEach(() => {
    cleanup();
  });

  it("1000 Match siblings mount and render the active one only", async () => {
    const router = createMassRouter(MATCH_COUNT);

    await router.start("/route0");

    const { container, getByTestId } = render(
      <RouterProvider router={router}>
        <MassRouteView count={MATCH_COUNT} />
      </RouterProvider>,
    );

    // Only the active Match renders content.
    expect(getByTestId("match-0").textContent).toBe("Match 0");
    expect(container.querySelectorAll('[data-testid^="match-"]')).toHaveLength(
      1,
    );

    router.stop();
  });

  it("navigation across 50 cycles through 1000 Match siblings stays bounded", async () => {
    const router = createMassRouter(MATCH_COUNT);

    await router.start("/route0");

    render(
      <RouterProvider router={router}>
        <MassRouteView count={MATCH_COUNT} />
      </RouterProvider>,
    );

    forceGC();
    const baseline = getHeapUsedBytes();

    // 50 round-robin navigations — touch a different Match each time so the
    // pipeline cannot cache a single active result across iterations. Start
    // at i=1 (i=0 would target route0 — the start state — and trigger
    // core's SAME_STATES rejection on the first iteration).
    for (let i = 1; i <= 50; i++) {
      const target = `route${(i * 13) % MATCH_COUNT}`;

      await act(async () => {
        await router.navigate(target);
      });
    }

    forceGC();
    const final = getHeapUsedBytes();
    const heapGrowth = final - baseline;

    // A throughput ceiling, max(8–10× the healthy maximum, 256 KB) over the
    // whole stress suite (root CLAUDE.md): a reference the pipeline keeps per
    // navigation is too small for 50 navigations to show.
    expect(heapGrowth).toBeLessThan(5 * MB);

    router.stop();
  });

  it("first-Match-wins short-circuit: duplicate segments → only first renders", async () => {
    // Lock the `alreadyActive` guard at scale: 100 Match siblings all with the
    // same segment must render exactly one entry, not 100. A regression that
    // dropped the short-circuit would surface as 100× duplicate DOM nodes.
    const router = createMassRouter(MATCH_COUNT);

    await router.start("/route0");

    const matches = Array.from({ length: 100 }, (_, i) => (
      <RouteView.Match segment="route0" key={`dup-${i}`}>
        <div data-testid={`dup-${i}`}>Dup {i}</div>
      </RouteView.Match>
    ));

    const { getAllByTestId, queryAllByTestId } = render(
      <RouterProvider router={router}>
        <RouteView nodeName="">{matches}</RouteView>
      </RouterProvider>,
    );

    // Only the first Match in source order activates.
    expect(getAllByTestId("dup-0")).toHaveLength(1);

    for (let i = 1; i < 100; i++) {
      expect(queryAllByTestId(`dup-${i}`)).toHaveLength(0);
    }

    router.stop();
  });
});
