import { render, screen } from "@solidjs/testing-library";
import { createSignal } from "solid-js";
import { describe, it, expect } from "vitest";

import { Link, RouterProvider } from "@real-router/solid";

import { createStressRouter, forceGC, takeHeapSnapshot, MB } from "./helpers";

/**
 * §7.3 audit scenarios #19 + #22 — Link slow-path init-capture stress
 * + routeSelector re-evaluation count under high Link count.
 *
 * #19 — Link Props Captured at Init (Slow Path) gotcha:
 *   When `activeStrict=true` / `ignoreQueryParams=false` / custom
 *   `routeParams` / `hash` is set, Link uses `createActiveRouteSource`
 *   which captures `routeName` at component init. Dynamic parent-side
 *   changes to routeName are NOT reactive. Lock the gotcha under stress:
 *   100+ navigations with a dynamically-changing parent-supplied routeName
 *   must NOT update the slow-path active class.
 *
 * #22 — routeSelector re-evaluation count:
 *   `RouterProvider` builds its routeSelector over the shared
 *   `createActiveNameSelector`, which notifies a name only when core's answer
 *   for it flips. With 200+ Links and 1000+ navs, the
 *   selector should only notify the Links of the two routes a navigation
 *   touches (prev-active + new-active). A counter on each Link's
 *   `routeName` getter holds it; the wall time stays as a catastrophe
 *   guard.
 */
describe("LSP1 — Link slow-path init-capture (§7.3 #19)", () => {
  it("LSP1.1: 150 navs with reactive parent routeName on slow-path Link — active class DOES NOT update", async () => {
    // activeStrict=true triggers the slow path in Link. The parent provides
    // routeName via a signal that we flip 150 times — the slow path captured
    // the INITIAL value at mount and must not see subsequent changes.
    const router = createStressRouter(20);

    await router.start("/route0");

    const [dynamicName, setDynamicName] = createSignal("route1");

    render(() => (
      <RouterProvider router={router}>
        <Link
          routeName={dynamicName()}
          activeStrict
          activeClassName="active"
          data-testid="link"
        >
          Dynamic
        </Link>
      </RouterProvider>
    ));

    const link = screen.getByTestId("link");

    // Captured initial: routeName === "route1". Current state: route0.
    // Not active.
    expect(link.classList.contains("active")).toBe(false);

    // Navigate to route1 — captured matches, Link should be active.
    await router.navigate("route1");

    expect(link.classList.contains("active")).toBe(true);

    // Now stress: 150 cycles. Each cycle flips the signal to a route
    // and navigates to that route. If the slow path was reactive (gotcha
    // broken), the Link would toggle. The gotcha says it does NOT — the
    // captured "route1" is the only routeName the source ever sees.
    let unexpectedReactivity = 0;

    for (let i = 0; i < 150; i++) {
      const target = `route${(i % 18) + 2}`; // route2..route19

      setDynamicName(target);
      await router.navigate(target);

      // Per the gotcha: slow path is hash-aware / activeStrict-locked at
      // init. The captured routeName === "route1" mismatches the current
      // state ("route2"+), so the Link must NOT have the active class.
      // (Even though the JSX is rendering `routeName={dynamicName()}` —
      // that's the value the JSX prop displays, but the active source
      // captured the OLD value.)
      if (link.classList.contains("active")) {
        unexpectedReactivity++;
      }
    }

    // The gotcha must hold every iteration — the slow path is frozen.
    expect(unexpectedReactivity).toBe(0);

    router.stop();
  }, 60_000);
});

describe("LSP2 — routeSelector re-evaluates O(1) Links under 200 Links × 1000 navs (§7.3 #22)", () => {
  it("LSP2.1: 200 fast-path Links + 1000 navs — each navigation re-evaluates only the Links of the two routes it touches", async () => {
    const router = createStressRouter(30);

    await router.start("/route0");

    const N_LINKS = 200;
    const LINK_INDICES = Array.from({ length: N_LINKS }, (_, i) => i);
    const nameOf = (i: number): string => `route${i % 30}`;
    const linksNamed = (name: string): number =>
      LINK_INDICES.filter((i) => nameOf(i) === name).length;
    let reads = 0;

    // 200 Links with the FAST path (no activeStrict/custom params/hash),
    // six or seven per route name. A fast-path Link reads its name each
    // time its active state is re-evaluated; the getter counts the reads.
    render(() => (
      <RouterProvider router={router}>
        {LINK_INDICES.map((i) => (
          <Link
            {...{
              get routeName() {
                reads++;

                return nameOf(i);
              },
            }}
            data-testid={`l-${i}`}
          >
            L{i}
          </Link>
        ))}
      </RouterProvider>
    ));

    // Warm up jit/microtask machinery.
    await router.navigate("route1");
    await router.navigate("route0");

    const heapBefore = takeHeapSnapshot();
    const ITERATIONS = 1000;
    let expectedReads = 0;

    reads = 0;

    const start = performance.now();

    for (let i = 0; i < ITERATIONS; i++) {
      const from = router.getState()!.name;
      const target = `route${(i + 1) % 30}`;

      await router.navigate(target);

      expectedReads += linksNamed(from) + linksNamed(target);
    }

    const elapsed = performance.now() - start;

    forceGC();

    const heapAfter = takeHeapSnapshot();

    // The selector notifies only the keys whose answer flips: the Links
    // of the route left and of the route entered.
    expect(reads).toBe(expectedReads);
    expect(screen.getByTestId("l-10")).toHaveClass("active");
    expect(document.querySelectorAll(".active")).toHaveLength(
      linksNamed("route10"),
    );

    // Catastrophe guard: a margin of ~100× over the healthy wall time.
    expect(elapsed).toBeLessThan(60_000);

    // Throughput guard, not a leak detector: the ceiling is
    // max(8–10× the healthy delta, 256 KB).
    expect(heapAfter - heapBefore).toBeLessThan(3 * MB);

    router.stop();
  }, 120_000);
});

// §7.2 audit scenario G16 — routeSelector under concurrent navigate
// via Promise.all. Sequential navs are covered by LSP2; this section
// stress-tests the "Promise.all(N navs)" pattern where earlier navs
// get cancelled by later ones (TRANSITION_CANCELLED). Locks: only the
// FINAL winner's Link carries the active class, no stale active state
// on an intermediate route.
describe("LSP3 — concurrent navigate via Promise.all (§7.2 G16)", () => {
  it("LSP3.1: Promise.all of 10 navs → only the LAST winner has the active class", async () => {
    const router = createStressRouter(20);

    await router.start("/route0");

    render(() => (
      <RouterProvider router={router}>
        {Array.from({ length: 20 }, (_, i) => (
          <Link
            routeName={`route${i}`}
            activeClassName="active"
            data-testid={`link-${i}`}
          >
            Link {i}
          </Link>
        ))}
      </RouterProvider>
    ));

    // Fire 10 navs concurrently. Core processes them serially — earlier
    // navs that are superseded by later ones reject with
    // TRANSITION_CANCELLED; the LAST nav wins. Suppress rejections from
    // cancelled navs since they are EXPECTED here.
    const navs = Array.from({ length: 10 }, (_, i) =>
      router.navigate(`route${i + 1}`).catch(() => undefined),
    );

    await Promise.all(navs);

    // The final committed route should be one of route1..route10 — the
    // last successful (uncancelled) nav. Core's serialization usually
    // commits route10 (the last one fired), but timing can vary; the
    // critical invariant is that the active class is on the SAME route
    // as router.getState(), not on a stale intermediate.
    const finalRouteName = router.getState()?.name;

    expect(finalRouteName).toMatch(/^route\d+$/);

    // Active class follows the actual final state.
    const finalIndex = Number(finalRouteName!.replace("route", ""));

    expect(screen.getByTestId(`link-${finalIndex}`)).toHaveClass("active");

    // Spot-check 4 other Links — none should have it.
    const otherIndices = [0, 5, 11, 19].filter((i) => i !== finalIndex);

    for (const i of otherIndices) {
      expect(screen.getByTestId(`link-${i}`)).not.toHaveClass("active");
    }

    router.stop();
  }, 60_000);

  it("LSP3.2: 30 burst Promise.all rounds — selector always settles on the final state", async () => {
    const router = createStressRouter(15);

    await router.start("/route0");

    render(() => (
      <RouterProvider router={router}>
        {Array.from({ length: 15 }, (_, i) => (
          <Link
            routeName={`route${i}`}
            activeClassName="active"
            data-testid={`link-${i}`}
          >
            Link {i}
          </Link>
        ))}
      </RouterProvider>
    ));

    const ROUNDS = 30;

    for (let round = 0; round < ROUNDS; round++) {
      // Each round fires 5 concurrent navs to different routes.
      // Suppress cancellation rejections.
      const navs = Array.from({ length: 5 }, (_, i) => {
        const target = (i + round + 1) % 14; // skip 0; cross-route

        return router.navigate(`route${target}`).catch(() => undefined);
      });

      await Promise.all(navs);

      const finalName = router.getState()?.name;

      expect(finalName).toBeDefined();

      // The active class must be exactly on the route reflected by
      // getState() — no stale leftovers from intermediate cancelled
      // navs. This is the invariant from G16.
      const finalIndex = Number(finalName!.replace("route", ""));
      const activeLinks = Array.from({ length: 15 })
        .map((_, i) => screen.getByTestId(`link-${i}`))
        .filter((element) => element.classList.contains("active"));

      expect(activeLinks).toHaveLength(1);
      expect(activeLinks[0].dataset.testid).toBe(`link-${finalIndex}`);
    }

    router.stop();
  }, 120_000);
});
