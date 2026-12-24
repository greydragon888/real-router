/**
 * Core hot-path benchmarks — DEFAULT matcher form (no option overrides).
 *
 * Covers (RFC §6.3):
 *   Axis A — synchronous `navigate()` paths (incl. deactivation-guard phase and
 *            `subscribe` success fan-out), and `navigateToState()`.
 *   Axis C — view-layer: `buildPath` (warm), `isActiveRoute`, `canNavigateTo`,
 *            `areStatesEqual`, `shouldUpdateNode`, `matchPath`.
 *   Axis B — worst-case route/tree inputs reachable under default options
 *            (splat backtracking, percent-decode, wide tree, deep nesting,
 *            constraints, optional params). HARVESTED from the removed
 *            path-matcher / route-tree leaf benches (§6.5 / §9.1).
 *   A route with a codec — `matchPath/codec` and `start/codec`; their twins
 *            under `rewritePathOnMatch: false` are in `source-path.bench.ts`.
 *
 * Different route data under the SAME (default) options is realistic
 * polymorphism, not megamorphism — option-specific forms (strict-query /
 * trailing-preserve / source-path / encoding) live in their own files (§9.2).
 * Setup (routers built + started, states captured) happens outside the measured
 * task fns.
 */
import { createRouter } from "../../src";
import { getLifecycleApi, getPluginApi } from "../../src/api";
import {
  batched,
  batchedAsync,
  CODEC_URL,
  codecRoutes,
  deepName,
  deepPath,
  deepRoutes,
  isMain,
  keep,
  makeBench,
  noopStartPlugin,
  noopSuccessPlugin,
  passthroughGuardFactory,
  settleHeap,
  splatRoutes,
  wideRoutes,
} from "./fixtures";

import type { Params, Route, SearchParams } from "../../src";
import type { Bench } from "tinybench";

/**
 * N `router.subscribe` success listeners (1 / 3 / 5) — the real view-layer
 * fan-out: every mounted component subscribes via useSyncExternalStore, so each
 * commit dispatches TRANSITION_SUCCESS to N listeners synchronously. This is the
 * most common production fan-out; `plugins-N` (onTransitionSuccess) is a
 * neighbouring dispatch path, not a substitute for N success subscribers.
 */
async function addSubscribeFanout(bench: Bench): Promise<void> {
  for (const [count, batch] of [
    [1, 150],
    [3, 148],
    [5, 148],
  ] as const) {
    const router = createRouter([
      { name: "home", path: "/" },
      { name: "page", path: "/page" },
    ]);

    for (let s = 0; s < count; s++) {
      router.subscribe(() => {});
    }

    await router.start("/");
    const targets = ["page", "home"] as const;
    let i = 0;

    bench.add(
      `navigate/subscribe-${String(count)}`,
      batched(batch, () => {
        void router.navigate(targets[i++ % targets.length]);
      }),
    );
  }
}

/**
 * 3 passthrough deactivate guards firing EVERY iteration (deactivation phase,
 * innermost→outermost, before LEAVE_APPROVE). `sync-guards` only exercises
 * activation; both siblings here carry deactivate guards so leaving either route
 * runs the full chain (AbortController alloc+release included).
 */
async function addDeactivateGuards(bench: Bench): Promise<void> {
  const router = createRouter([
    { name: "a", path: "/a" },
    { name: "b", path: "/b" },
  ]);

  for (const name of ["a", "b"] as const) {
    for (let g = 0; g < 3; g++) {
      getLifecycleApi(router).addDeactivateGuard(name, passthroughGuardFactory);
    }
  }

  await router.start("/a");
  const targets = ["b", "a"] as const;
  let i = 0;

  bench.add(
    "navigate/sync-deactivate-guards",
    batched(106, () => {
      void router.navigate(targets[i++ % targets.length]);
    }),
  );
}

/**
 * `canNavigateTo` — synchronous per-Link disabled-state (Navigator subset).
 * Guardless target hits the no-guard fast path (the common Link); the navbar
 * batch is the real fan-out (one check per rendered Link, one entry being the
 * current route → same-state short-circuit); the guarded target exercises
 * synchronous activation-guard evaluation (an async guard would resolve false).
 */
async function addCanNavigateTo(bench: Bench): Promise<void> {
  const nav = createRouter([
    { name: "home", path: "/" },
    { name: "dashboard", path: "/dashboard" },
    { name: "profile", path: "/profile" },
    { name: "settings", path: "/settings" },
    { name: "help", path: "/help" },
    { name: "admin", path: "/admin" },
  ]);

  for (let g = 0; g < 3; g++) {
    getLifecycleApi(nav).addActivateGuard("admin", passthroughGuardFactory);
  }

  await nav.start("/");
  const navbar = ["home", "dashboard", "profile", "settings", "help"];

  bench.add(
    "state/canNavigateTo-allowed",
    batched(402, () => {
      keep(nav.canNavigateTo("dashboard"));
    }),
  );
  bench.add(
    "state/canNavigateTo-navbar-5",
    batched(78, () => {
      for (const name of navbar) {
        keep(nav.canNavigateTo(name));
      }
    }),
  );
  bench.add(
    "state/canNavigateTo-guarded",
    batched(407, () => {
      keep(nav.canNavigateTo("admin"));
    }),
  );
}

export async function run(): Promise<void> {
  const bench = makeBench("default");

  // ========================================================================
  // Axis A — navigate() synchronous paths
  // ========================================================================

  // sync-baseline: flat, no guards, no leave listeners — purest sync path.
  {
    const router = createRouter([
      { name: "home", path: "/" },
      { name: "about", path: "/about" },
      { name: "users", path: "/users" },
    ]);

    await router.start("/");
    const targets = ["about", "users", "home"] as const;
    let i = 0;

    // K=282 (≈12 ms — several times the usual target): as TASK #1 of the CI
    // process this bench sits closest to startup noise (`--predictable` does
    // not virtualize wall-clock, and module-compile/IO jitter shifts the GC
    // alignment near the first measure window). At ~3.5 ms of mass a same-sha
    // pair straddled the 10% report threshold (3.7↔3.4 ms); the extra mass
    // turns that ±0.3 ms wiggle into a few percent.
    bench.add(
      "navigate/sync-baseline",
      batched(282, () => {
        void router.navigate(targets[i++ % targets.length]);
      }),
    );
  }

  // same-state fast-reject: navigate to the current route (cached rejection).
  {
    const router = createRouter([
      { name: "home", path: "/" },
      { name: "about", path: "/about" },
    ]);

    await router.start("/about");

    bench.add(
      "navigate/same-state-reject",
      batched(222, () => {
        void router.navigate("about");
      }),
    );
  }

  // navigateToState: the primitive a URL plugin commits through — popstate
  // (browser / hash), navigate events (navigation), back / forward (memory).
  // Two committed snapshots swap the way a history replay hands them in, so the
  // state arrives from outside and takes the foreign-bag adoption path.
  // K=436: in simulation an op costs about 0.75× a `sync-baseline` op, so a K
  // about 1.5× that bench's keeps the mass above it.
  {
    const router = createRouter([
      { name: "home", path: "/" },
      { name: "about", path: "/about" },
    ]);

    await router.start("/");
    await router.navigate("about");
    const about = router.getState();

    await router.navigate("home");
    const home = router.getState();

    if (about === undefined || home === undefined) {
      throw new Error("navigate/navigateToState: setup committed no state");
    }

    const api = getPluginApi(router);

    // Each call must commit before the next one starts; an asynchronous commit
    // would turn every call after the first into a cancellation.
    void api.navigateToState(about, { replace: true });
    const committed = router.getState()?.name;

    void api.navigateToState(home, { replace: true });

    if (committed !== "about" || router.getState()?.name !== "home") {
      throw new Error(
        "navigate/navigateToState: the commit is not synchronous",
      );
    }

    const targets = [about, home] as const;
    let i = 0;

    bench.add(
      "navigate/navigateToState",
      batched(436, () => {
        void api.navigateToState(targets[i++ % targets.length], {
          replace: true,
        });
      }),
    );
  }

  // sync-guards: 3 passthrough activate guards (AbortController alloc+release, #722).
  //
  // K=224 carries ~11 ms of operations, close to 4x the `batched` sizing floor
  // of ~3 ms. At ~3.6 ms (1.2x the floor) this arc had the thinnest margin of
  // any guard arc, and it is the arc where the documented failure mode actually
  // fired: PR #1642 reported -38.52 % on a delta that measures -0.62 % (p = 1)
  // in wall-clock over the SAME two commits, and -1.33 % under `--no-opt`.
  // `batched`'s own rationale is that a stray GC landing in CodSpeed's single
  // measured iteration costs 0.13-0.22 ms of simulated CPU and read as phantom
  // x5.1 / +82 % / +41 % swings in #984 — mass is the documented remedy, and it
  // puts this arc in line with its closest siblings (`sync-baseline` and
  // `same-state-reject`).
  //
  // NOT a threshold tweak: the measurement is unchanged, only its mass. And not
  // a proven cure — the observed gap is an order of magnitude larger than one
  // documented GC event, so a residual may remain and would then belong to
  // callgrind's cost model rather than to the harness.
  //
  // `navigate/params` is thinner still (~3.7 ms of operations, ~1.2x the
  // floor) and is deliberately left alone — it has not misfired, and widening
  // the change without that evidence would cost CI time on every run for a guess.
  {
    const router = createRouter([
      { name: "home", path: "/" },
      { name: "page", path: "/page" },
    ]);

    for (let g = 0; g < 3; g++) {
      getLifecycleApi(router).addActivateGuard("page", passthroughGuardFactory);
    }

    await router.start("/");
    const targets = ["page", "home"] as const;
    let i = 0;

    bench.add(
      "navigate/sync-guards",
      batched(224, () => {
        void router.navigate(targets[i++ % targets.length]);
      }),
    );
  }

  // sync-deactivate-guards: deactivation-phase guards every iteration — helper.
  await addDeactivateGuards(bench);

  // sync-guards-both-phases: the full three-phase pass in ONE navigation.
  // `sync-guards` carries activation guards only and `sync-deactivate-guards`
  // deactivation only, so until now no arc ran deactivate → leave → activate
  // end to end — the exact shape a phase-program interpreter walks. Composition
  // of two covered halves, so the risk it guards is low; the point is that the
  // composition itself is what the interpreter measures, and it had no arc.
  {
    const router = createRouter([
      { name: "a", path: "/a" },
      { name: "b", path: "/b" },
    ]);

    for (const name of ["a", "b"] as const) {
      for (let g = 0; g < 3; g++) {
        getLifecycleApi(router).addDeactivateGuard(
          name,
          passthroughGuardFactory,
        );
        getLifecycleApi(router).addActivateGuard(name, passthroughGuardFactory);
      }
    }

    await router.start("/a");
    const targets = ["b", "a"] as const;
    let i = 0;

    bench.add(
      "navigate/sync-guards-both-phases",
      batched(90, () => {
        void router.navigate(targets[i++ % targets.length]);
      }),
    );
  }

  // ------------------------------------------------------------------------
  // The two terms of the `immediate` predicate that nothing measured before
  // (RFC navigation-two-pipelines §7.2). An external `signal` and a pre-commit
  // listener each make a navigation SUSPENDABLE without making it asynchronous,
  // which is the axis divergence the RFC's central claim rests on and which had
  // no arc at all. A third arc (`async-guard-microtask`) was drafted and then
  // dropped before push: an async guard with real I/O dwarfs the ~800 ns async
  // tail by four orders of magnitude, so it would have been a CodSpeed number
  // nobody should tune against.
  // ------------------------------------------------------------------------

  // pre-commit-listener: an `onTransitionStart` plugin, no guards, no leave
  // listeners — `hasPreCommitListeners()` true, so `suspendable` is true and the
  // commit-gate runs, while `hasGuards` is false so NO AbortController is
  // allocated. The only shape where the two axes visibly disagree in flight.
  {
    const router = createRouter([
      { name: "home", path: "/" },
      { name: "about", path: "/about" },
      { name: "users", path: "/users" },
    ]);

    router.usePlugin(noopStartPlugin);

    await router.start("/");
    const targets = ["about", "users", "home"] as const;
    let i = 0;

    bench.add(
      "navigate/pre-commit-listener",
      batched(159, () => {
        void router.navigate(targets[i++ % targets.length]);
      }),
    );
  }

  // external-signal: a live (never aborted) `opts.signal`. Same suspendable-but-
  // synchronous shape as above, reached through the OTHER term — and the term
  // that allocates nothing: no AbortController is created, the caller supplied
  // the signal. The controller is reused across iterations precisely because it
  // must stay unaborted; aborting would measure the rejection path instead.
  {
    const router = createRouter([
      { name: "home", path: "/" },
      { name: "about", path: "/about" },
      { name: "users", path: "/users" },
    ]);

    await router.start("/");
    const controller = new AbortController();
    const opts = { signal: controller.signal };
    const targets = ["about", "users", "home"] as const;
    let i = 0;

    bench.add(
      "navigate/external-signal",
      batched(156, () => {
        void router.navigate(
          targets[i++ % targets.length],
          undefined,
          undefined,
          opts,
        );
      }),
    );
  }

  // deep transition: long activate/deactivate chain (nested 5 / 10).
  for (const depth of [5, 10]) {
    const router = createRouter(deepRoutes(depth));

    await router.start("/l0");
    const targets = [deepName(depth), "l0"] as const;
    let i = 0;

    bench.add(
      `navigate/deep-${String(depth)}`,
      batched(114, () => {
        void router.navigate(targets[i++ % targets.length]);
      }),
    );
  }

  // forwardTo redirect (members → users).
  {
    const router = createRouter([
      { name: "home", path: "/" },
      { name: "users", path: "/users" },
      { name: "members", path: "/members", forwardTo: "users" },
    ]);

    await router.start("/");
    const targets = ["members", "home"] as const;
    let i = 0;

    bench.add(
      "navigate/forwardTo",
      batched(150, () => {
        void router.navigate(targets[i++ % targets.length]);
      }),
    );
  }

  // param navigation: item→item on the same param route — the canonical list
  // click-through. Non-empty params hit the branches every navigate bench
  // above skips: normalizeParams' non-empty arm (the static-route benches all
  // reuse the frozen EMPTY_PARAMS singleton, #1027), freezeStateShell over a
  // real params object, the param-source lookup via getMetaForState (RFC-4 M2 /
  // #1548 — replaced the per-State setStateMetaParams sidecar), and the
  // param-encode inside buildNavigateState's buildPath. Two alternating ids keep
  // every iteration a real transition (paths differ → no same-state reject).
  {
    const router = createRouter([
      { name: "home", path: "/" },
      { name: "user", path: "/users/:id" },
    ]);

    await router.start("/");
    const targets: Params[] = [{ id: "17" }, { id: "42" }];
    let i = 0;

    bench.add(
      "navigate/params",
      batched(76, () => {
        void router.navigate("user", targets[i++ % targets.length]);
      }),
    );
  }

  // query navigation under the DEFAULT loose queryParamsMode — the form apps
  // run unless they opt into strict (that branch lives in
  // strict-query.bench.ts). Query values ride the search-params stringify on
  // every build; alternating sets keep the paths distinct (the same-state check
  // compares paths, and query params are part of the path), so every iteration
  // is a real transition.
  //
  // The bags go in the `search` argument, not `params` (RFC-4 M2 / #1548): the
  // single-bag spelling this arm used to carry now throws at the facade
  // (channel guard P1, #1572), so it is not a form that can be measured — the
  // same reason `navigate/search-single-bag` was retired below.
  {
    const router = createRouter([
      { name: "home", path: "/" },
      { name: "search", path: "/search?q&page" },
    ]);

    await router.start("/");
    const targets: SearchParams[] = [
      { q: "alpha", page: "1" },
      { q: "beta", page: "2" },
    ];
    let i = 0;

    bench.add(
      "navigate/query-params",
      batched(86, () => {
        void router.navigate("search", {}, targets[i++ % targets.length]);
      }),
    );
  }

  // N-plugin onTransitionSuccess fan-out (1 / 3 / 5).
  for (const [count, batch] of [
    [1, 150],
    [3, 150],
    [5, 148],
  ] as const) {
    const router = createRouter([
      { name: "home", path: "/" },
      { name: "page", path: "/page" },
    ]);

    for (let p = 0; p < count; p++) {
      router.usePlugin(noopSuccessPlugin);
    }

    await router.start("/");
    const targets = ["page", "home"] as const;
    let i = 0;

    bench.add(
      `navigate/plugins-${String(count)}`,
      batched(batch, () => {
        void router.navigate(targets[i++ % targets.length]);
      }),
    );
  }

  // N router.subscribe success listeners (1 / 3 / 5) — see helper docstring.
  await addSubscribeFanout(bench);

  // N sync subscribeLeave listeners (1 / 3) — AbortController + frozen LeaveState.
  for (const count of [1, 3]) {
    const router = createRouter([
      { name: "home", path: "/" },
      { name: "about", path: "/about" },
      { name: "users", path: "/users" },
    ]);

    for (let l = 0; l < count; l++) {
      router.subscribeLeave(() => {});
    }

    await router.start("/");
    const targets = ["about", "users", "home"] as const;
    let i = 0;

    bench.add(
      `navigate/leave-${String(count)}`,
      batched(78, () => {
        void router.navigate(targets[i++ % targets.length]);
      }),
    );
  }

  // ========================================================================
  // Axis C — view layer
  // ========================================================================

  const view = createRouter([
    { name: "home", path: "/" },
    {
      name: "users",
      path: "/users",
      children: [
        { name: "list", path: "/list" },
        {
          name: "view",
          path: "/view/:id",
          children: [{ name: "settings", path: "/settings" }],
        },
      ],
    },
    {
      name: "withDefaults",
      path: "/wd/:id?tab",
      // `tab` is `?`-declared, so it is a QUERY default — RFC-4 M2 / #1548, where
      // the slot became the channel. Spelling it in `defaultParams` is refused at
      // registration now (`assertRouteDefaultChannels`), which is exactly how this
      // suite died in CI: `createRouter` threw before a single benchmark ran, so
      // CodSpeed reported all 122 core benchmarks as "skipped" and silently reused
      // the master baseline.
      // The bench NAME below (`buildPath/warm-defaultParams`) deliberately keeps
      // its old identity: renaming archives the series on CodSpeed and starts a new
      // one, which costs the entire history to buy nothing measurable — what the
      // benchmark measures (a route default merged under the caller's value on the
      // way to a URL) is unchanged.
      defaultSearch: { tab: "overview" },
    },
    {
      name: "encoded",
      path: "/enc/:id",
      encodeParams: ({ params, search }) => ({
        params: { ...params, id: `e-${params.id as string}` },
        search,
      }),
    },
    { name: "files", path: "/files/*path" },
  ]);

  await view.start("/");
  const fromState = await view.navigate("users.list");
  const toState = await view.navigate("users.view", { id: "123" });

  // buildPath (warm — after start(), options cached).
  bench.add(
    "buildPath/warm-static",
    batched(2129, () => {
      keep(view.buildPath("users.list"));
    }),
  );
  bench.add(
    "buildPath/warm-params",
    batched(809, () => {
      keep(view.buildPath("users.view", { id: "123" }));
    }),
  );
  bench.add(
    "buildPath/warm-defaultParams",
    batched(380, () => {
      keep(view.buildPath("withDefaults", { id: "5" }));
    }),
  );
  bench.add(
    "buildPath/warm-encoder",
    batched(816, () => {
      keep(view.buildPath("encoded", { id: "x" }));
    }),
  );
  bench.add(
    "buildPath/warm-splat",
    batched(656, () => {
      keep(view.buildPath("files", { path: "a/b/c" }));
    }),
  );

  // isActiveRoute — active state is users.view {id:123}.
  bench.add(
    "state/isActiveRoute-exact",
    batched(1566, () => {
      keep(view.isActiveRoute("users.view", { id: "123" }));
    }),
  );
  bench.add(
    "state/isActiveRoute-parent",
    batched(3177, () => {
      keep(view.isActiveRoute("users"));
    }),
  );
  bench.add(
    "state/isActiveRoute-sibling",
    batched(6058, () => {
      keep(view.isActiveRoute("users.list"));
    }),
  );
  bench.add(
    "state/isActiveRoute-strict",
    batched(2374, () => {
      keep(view.isActiveRoute("users.view", { id: "123" }, undefined, true));
    }),
  );
  {
    const navbar = [
      "home",
      "users",
      "users.list",
      "users.view",
      "withDefaults",
    ];

    bench.add(
      "state/isActiveRoute-navbar-5",
      batched(375, () => {
        for (const name of navbar) {
          keep(view.isActiveRoute(name));
        }
      }),
    );
  }

  // canNavigateTo — synchronous per-Link disabled-state (Navigator) — helper.
  await addCanNavigateTo(bench);

  // shouldUpdateNode — N-node batch (legitimate getTransitionPath ref-cache, §6.6.2).
  {
    const names = ["home", "users", "users.list", "users.view", "withDefaults"];
    const predicates = names.map((name) => view.shouldUpdateNode(name));

    bench.add(
      "state/shouldUpdateNode-batch",
      batched(847, () => {
        for (const predicate of predicates) {
          keep(predicate(toState, fromState));
        }
      }),
    );
  }

  // areStatesEqual — two states differing only in a query param.
  {
    const eq = createRouter([
      { name: "home", path: "/" },
      { name: "search", path: "/search?q&page" },
    ]);

    await eq.start("/");
    // Two-channel spelling (RFC-4 M2 / #1548) — setup only, and it commits the
    // same two states the single-bag form used to: the query keys land in
    // `state.search` either way, so what `areStatesEqual` compares is unchanged.
    const sA = await eq.navigate("search", {}, { q: "a", page: "1" });
    const sB = await eq.navigate("search", {}, { q: "a", page: "2" });

    bench.add(
      "state/areStatesEqual-ignoreQuery",
      batched(2901, () => {
        keep(eq.areStatesEqual(sA, sB));
      }),
    );
    bench.add(
      "state/areStatesEqual-fullCompare",
      batched(3288, () => {
        keep(eq.areStatesEqual(sA, sB, false));
      }),
    );
  }

  // ========================================================================
  // Search channel (RFC-4 M2 / #1548) — the two-channel WRITE / active paths.
  // `matchPath/search-params` (Axis B below) covers the READ/parse side; these
  // cover navigate / buildPath / isActiveRoute with an explicit `search`
  // argument, the only way a caller reaches the query channel: a declared
  // query key in `params` makes `navigate` throw and prints nothing from
  // `buildPath`.
  // Separate routers per scenario: navigate mutates state, so isolation keeps
  // each measure independent (same discipline as the blocks above).
  // ========================================================================

  // navigate — explicit `search` channel. Alternating page keeps every
  // iteration a real transition (paths differ → no same-state reject).
  {
    const router = createRouter([
      { name: "home", path: "/" },
      { name: "search", path: "/search?q&page&sort" },
    ]);

    await router.start("/");
    const searches: SearchParams[] = [
      { q: "a", page: "1", sort: "date" },
      { q: "a", page: "2", sort: "date" },
    ];
    let i = 0;

    bench.add(
      "navigate/search-channel",
      batched(88, () => {
        void router.navigate("search", {}, searches[i++ % searches.length]);
      }),
    );
  }

  // navigate — the channel guard's cost on a HEALTHY call. Replaces
  // `navigate/search-single-bag` (#1572): that arm measured the per-navigate
  // split a migrated-from-v1 call site paid, and the form it measured now
  // throws, which would take the whole harness process down with it.
  //
  // What is worth measuring instead is what EVERY caller now pays for the
  // always-on guard: the predicate scans the route's declared query names
  // (small, cached) rather than the caller's bag, so the arm carries the widest
  // declaration list in this file to keep that scan honest. The route below
  // declares five query names against a two-key bag — the shape where the guard
  // does the most work and finds nothing.
  {
    const router = createRouter([
      { name: "home", path: "/" },
      { name: "search", path: "/search?q&page&sort&filter&limit" },
    ]);

    await router.start("/");
    const searches: SearchParams[] = [
      { q: "a", page: "1" },
      { q: "a", page: "2" },
    ];
    let i = 0;

    bench.add(
      "navigate/channel-guard-clean",
      batched(88, () => {
        void router.navigate("search", {}, searches[i++ % searches.length]);
      }),
    );
  }

  // buildPath — search-aware, explicit query channel (path slots from `params`,
  // query string from `search`). The canonical M2 build for a query URL.
  {
    const router = createRouter([
      { name: "home", path: "/" },
      { name: "search", path: "/search?q&page&sort" },
    ]);

    await router.start("/");
    const search: SearchParams = { q: "test", page: "1", sort: "date" };

    bench.add(
      "buildPath/warm-search",
      batched(384, () => {
        keep(router.buildPath("search", {}, search));
      }),
    );
  }

  // isActiveRoute — active state carries a query; the check compares the search
  // channel by passing `ignoreQueryParams: false` (position 5, after the
  // `search` slot at 3 and `strictEquality` at 4). The default arm ignores query
  // — that path is already covered by `state/isActiveRoute-exact` above.
  {
    const router = createRouter([
      { name: "home", path: "/" },
      { name: "search", path: "/search?q&page&sort" },
    ]);

    await router.start("/");
    const search: SearchParams = { q: "a", page: "1", sort: "date" };

    await router.navigate("search", {}, search);

    bench.add(
      "state/isActiveRoute-search",
      batched(1771, () => {
        keep(router.isActiveRoute("search", {}, search, undefined, false));
      }),
    );
  }

  // ========================================================================
  // Axis B — matchPath worst-case inputs (default options)
  // ========================================================================

  const matchCases: {
    batch: number;
    name: string;
    routes: Route[];
    start: string;
    url: string;
  }[] = [
    {
      batch: 310,
      name: "matchPath/flat",
      routes: [
        { name: "home", path: "/" },
        { name: "about", path: "/about" },
        { name: "users", path: "/users" },
      ],
      start: "/",
      url: "/users",
    },
    {
      batch: 166,
      name: "matchPath/nested-4",
      routes: [
        {
          name: "app",
          path: "/app",
          children: [
            {
              name: "users",
              path: "/users",
              children: [
                {
                  name: "view",
                  path: "/:id",
                  children: [{ name: "settings", path: "/settings" }],
                },
              ],
            },
          ],
        },
      ],
      start: "/app/users/1/settings",
      url: "/app/users/123/settings",
    },
    {
      batch: 118,
      name: "matchPath/search-params",
      routes: [
        { name: "home", path: "/" },
        { name: "search", path: "/search?q&page&category" },
      ],
      start: "/",
      url: "/search?q=hello&page=1&category=books",
    },
    {
      batch: 316,
      name: "matchPath/forwardTo",
      routes: [
        { name: "home", path: "/" },
        { name: "users", path: "/users" },
        { name: "members", path: "/members", forwardTo: "users" },
      ],
      start: "/",
      url: "/members",
    },
    {
      batch: 91,
      name: "matchPath/defaultParams",
      routes: [
        { name: "home", path: "/" },
        {
          // Same migration as `withDefaults` above, and the reason the scan
          // mattered: this one sits 320 lines later, so fixing only the first
          // would have moved the crash rather than removed it. `sort` / `page`
          // are both `?`-declared → query defaults. The measured shape is
          // unchanged — the URL supplies `sort=desc` (caller wins) and `page`
          // comes from the default, exactly as before.
          name: "users",
          path: "/users?sort&page",
          defaultSearch: { sort: "asc", page: "1" },
        },
      ],
      start: "/",
      url: "/users?sort=desc",
    },
    {
      batch: 167,
      name: "matchPath/splat-backtrack",
      routes: splatRoutes(50),
      start: "/base",
      url: "/base/unknown/deep/path",
    },
    {
      batch: 109,
      name: "matchPath/utf8-decode",
      routes: [{ name: "user", path: "/users/:id" }],
      start: "/users/seed",
      url: "/users/%E4%B8%AD%E6%96%87%E6%B5%8B%E8%AF%95",
    },
    {
      batch: 119,
      name: "matchPath/multi-decode",
      routes: [
        {
          name: "a",
          path: "/a/:p1",
          children: [{ name: "b", path: "/b/:p2" }],
        },
      ],
      start: "/a/seed/b/seed",
      url: "/a/hello%20world/b/foo%26bar",
    },
    {
      batch: 310,
      name: "matchPath/wide-500",
      routes: wideRoutes(500),
      start: "/route0",
      url: "/route250",
    },
    {
      batch: 278,
      name: "matchPath/deep-10",
      routes: deepRoutes(10),
      start: "/l0",
      url: deepPath(10),
    },
    {
      // Was `matchPath/constraints` (5 regex-constrained params). M1 removed
      // regex constraints — matching a plain 5-param path carries no per-segment
      // validation cost, so this now pins the multi-param capture path itself.
      batch: 118,
      name: "matchPath/params-5",
      routes: [{ name: "r", path: "/a/:p1/:p2/:p3/:p4/:p5" }],
      start: "/a/1/abc/2/def/3",
      url: "/a/1/abc/2/def/3",
    },
    {
      // Was `matchPath/constraints-uuid` (a UUID regex constraint). M1 removed
      // constraints; a plain `:id` captures the UUID-length value with no regex
      // check — pins the single-param, long-value capture cost.
      batch: 148,
      name: "matchPath/param-long-value",
      routes: [{ name: "entity", path: "/entities/:id" }],
      start: "/entities/550e8400-e29b-41d4-a716-446655440000",
      url: "/entities/550e8400-e29b-41d4-a716-446655440000",
    },
    {
      // M1 replaced optional params (`/profiles/:id?`) with two sibling routes.
      // These two pin the cost of matching the DEEP vs the SHALLOW sibling of
      // such a pair (the former optional-present / optional-absent cases).
      batch: 223,
      name: "matchPath/sibling-deep",
      routes: [
        { name: "profiles", path: "/profiles" },
        { name: "profile", path: "/profiles/:id" },
      ],
      start: "/profiles",
      url: "/profiles/456",
    },
    {
      batch: 205,
      name: "matchPath/sibling-shallow",
      routes: [
        { name: "profiles", path: "/profiles" },
        { name: "profile", path: "/profiles/:id" },
      ],
      start: "/profiles/seed",
      url: "/profiles",
    },
    {
      // Full-miss guard (matchPath → undefined) — every garbage URL on SSR /
      // the allowNotFound path. The URL first HITS the wide tree's static map
      // (route250), then dead-ends on the extra segment (no children, no
      // splat); a root-level miss would walk strictly less. Pins the miss path
      // to its O(1)-ish cost so an accidental O(N) sibling scan on failure
      // gets caught.
      batch: 453,
      name: "matchPath/no-match",
      routes: wideRoutes(500),
      start: "/route0",
      url: "/route250/extra",
    },
    {
      batch: 128,
      name: "matchPath/codec",
      routes: codecRoutes(),
      start: "/",
      url: CODEC_URL,
    },
  ];

  for (const matchCase of matchCases) {
    const router = createRouter(matchCase.routes);

    await router.start(matchCase.start);
    const api = getPluginApi(router);

    bench.add(
      matchCase.name,
      batched(matchCase.batch, () => {
        keep(api.matchPath(matchCase.url));
      }),
    );
  }

  // start: the page's first URL, read and committed. `stop()` puts the router
  // back where the next `start()` finds no state.
  {
    const router = createRouter(codecRoutes());

    bench.add(
      "start/codec",
      batchedAsync(60, async () => {
        keep(await router.start(CODEC_URL));
        router.stop();
      }),
    );
  }

  await settleHeap();
  await bench.run();
  console.table(bench.table());
}

if (isMain(__filename)) {
  run().catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  });
}
