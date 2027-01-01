import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";

import { createRouter } from "@real-router/core";
import {
  getLifecycleApi,
  getPluginApi,
  getRoutesApi,
} from "@real-router/core/api";

import {
  createFixtureRouter,
  arbSegmentName,
  FIXTURE_ROUTE_NAMES,
  NUM_RUNS,
} from "./helpers";

import type { Route, Router } from "@real-router/core";

/**
 * A route-name segment `arbSegmentName` cannot produce: its pattern caps at 16
 * characters (`/^[a-zA-Z_]\w{0,15}$/`) and this is longer, so a name built from
 * it can never collide with a generated route.
 */
const GHOST_SEGMENT = "ghostSegmentThatCannotBeGenerated";

describe("Route Management (getRoutesApi) Properties", () => {
  test.prop([arbSegmentName], { numRuns: NUM_RUNS.standard })(
    "add → has: after add(route), has(route.name) === true",
    (name) => {
      fc.pre(!FIXTURE_ROUTE_NAMES.includes(name as never));

      const router = createFixtureRouter();
      const routesApi = getRoutesApi(router);

      routesApi.add({ name, path: `/${name}` });

      expect(routesApi.has(name)).toBe(true);
    },
  );

  test.prop([arbSegmentName], { numRuns: NUM_RUNS.standard })(
    "add → get: after add(route), get(route.name).path matches",
    (name) => {
      fc.pre(!FIXTURE_ROUTE_NAMES.includes(name as never));

      const router = createFixtureRouter();
      const routesApi = getRoutesApi(router);
      const path = `/${name}`;

      routesApi.add({ name, path });

      const route = routesApi.get(name);

      expect(route).toBeDefined();
      expect(route!.path).toBe(path);
    },
  );

  test.prop([fc.uniqueArray(arbSegmentName, { minLength: 1, maxLength: 5 })], {
    numRuns: NUM_RUNS.standard,
  })(
    "add → NO_REGRESSION: existing routes are structurally unchanged after adding new routes",
    (newNames) => {
      fc.pre(newNames.every((n) => !FIXTURE_ROUTE_NAMES.includes(n as never)));

      const router = createFixtureRouter();
      const routesApi = getRoutesApi(router);

      // Snapshot every pre-existing route's full config BEFORE the add.
      const before = new Map(
        FIXTURE_ROUTE_NAMES.map((name) => [name, routesApi.get(name)]),
      );

      routesApi.add(newNames.map((name) => ({ name, path: `/${name}` })));

      // Adding new (top-level) routes must not mutate any existing route —
      // catches the historical dup-overwrite/torn-merge class (issue #698).
      for (const name of FIXTURE_ROUTE_NAMES) {
        expect(routesApi.has(name)).toBe(true);
        expect(routesApi.get(name)).toStrictEqual(before.get(name));
      }
    },
  );

  test.prop(
    [
      fc.constantFrom(
        ...(FIXTURE_ROUTE_NAMES as unknown as [string, ...string[]]),
      ),
    ],
    { numRuns: NUM_RUNS.fast },
  )("remove → has: after remove(name), has(name) === false", (name) => {
    fc.pre(name !== "oldUsers");

    const router = createFixtureRouter();
    const routesApi = getRoutesApi(router);

    routesApi.remove(name);

    expect(routesApi.has(name)).toBe(false);
  });

  it("cyclic forwardTo throws", () => {
    const router = createFixtureRouter();
    const routesApi = getRoutesApi(router);

    expect(() => {
      routesApi.add([
        { name: "cycA", path: "/cyc-a", forwardTo: "cycB" },
        { name: "cycB", path: "/cyc-b", forwardTo: "cycA" },
      ]);
    }).toThrow();

    // Atomicity (issue #698): a rejected cyclic batch leaves nothing behind.
    expect(routesApi.has("cycA")).toBe(false);
    expect(routesApi.has("cycB")).toBe(false);
  });

  it("replace atomicity: old routes gone, new routes present", () => {
    const router = createFixtureRouter();
    const routesApi = getRoutesApi(router);

    routesApi.replace([
      { name: "newA", path: "/new-a" },
      { name: "newB", path: "/new-b" },
    ]);

    expect(routesApi.has("home")).toBe(false);
    expect(routesApi.has("users")).toBe(false);
    expect(routesApi.has("newA")).toBe(true);
    expect(routesApi.has("newB")).toBe(true);
  });

  test.prop([arbSegmentName], { numRuns: NUM_RUNS.fast })(
    "update → get: after update, get reflects changes",
    (newForward) => {
      fc.pre(!FIXTURE_ROUTE_NAMES.includes(newForward as never));

      const router = createFixtureRouter();
      const routesApi = getRoutesApi(router);

      routesApi.add({ name: newForward, path: `/${newForward}` });
      routesApi.update("home", { forwardTo: newForward });

      const route = routesApi.get("home");

      expect(route).toBeDefined();
      expect(route!.forwardTo).toBe(newForward);
    },
  );

  it("clear → has: after clear(), no routes exist", () => {
    const router = createFixtureRouter();
    const routesApi = getRoutesApi(router);

    routesApi.clear();

    for (const name of FIXTURE_ROUTE_NAMES) {
      expect(routesApi.has(name)).toBe(false);
    }
  });

  /**
   * `clear()` atomicity, and it is a POST-CONDITION property on purpose.
   *
   * Unlike `replace` / `add` / `update`, whose prepare-then-commit contract is
   * declared and tested (#698 / #1046 / #1193), `clear()`'s atomicity is
   * STRUCTURAL: two consecutive steps — `resetStore` →
   * `lifecycleNamespace.clearAll()` — with no try/catch, which hold together
   * only because no user code runs in them. There is no exception to test
   * against, so this asserts the observable instead: whatever the router had
   * before, afterwards the tree and the guards are consistently empty
   * **together**. Stronger than "clear → has" above, which only looks at the
   * tree.
   *
   * ⚑ Neither step touches the committed pair (#1749). `current` is
   * `undefined` there by PRECONDITION (#1612 refuses a committed state), so a
   * shift could only move `previous`, which #1663 adjudicated a residue rather
   * than a contract. The state clause therefore asserts that `previous`
   * SURVIVES, and that arm is what reds a shift added to `clear()`.
   *
   * If a callback ever lands in one of those two steps, partial application
   * becomes possible and this is what notices — see INVARIANTS
   * "Route Management" #17.
   */
  test.prop([fc.array(arbSegmentName, { maxLength: 4 }), fc.boolean()], {
    numRuns: NUM_RUNS.standard,
  })(
    "clear atomicity: tree, guards and state go empty together",
    async (extra, ran) => {
      const router = createFixtureRouter();
      const routesApi = getRoutesApi(router);
      const lifecycle = getLifecycleApi(router);

      // "Whatever the router had before" includes having RUN: a stopped router
      // keeps its `previousState`, and that is the axis the state clause below
      // discriminates on — it is the only shape where `clear()` could still
      // change a state cell.
      if (ran) {
        await router.start("/home");
        await router.navigate("search");
        router.stop();
      }

      const previousBeforeClear = router.getPreviousState()?.name;

      // ⚠ The state clause below compares `previous` across `clear()`, so it is
      // only non-vacuous while there IS one — and `stop()`'s shift, the only
      // thing that puts it there, is pinned by nothing else in the tier
      // (measured: removing it leaves the functional and property tiers green).
      // Assert the precondition here rather than let the comparison quietly
      // become `undefined === undefined`.
      expect(previousBeforeClear).toBe(ran ? "search" : undefined);

      // Arbitrary prior shape: extra routes on top of the fixture, every route
      // carrying a BLOCKING guard so a survivor would be observable.
      for (const name of extra) {
        if (
          !FIXTURE_ROUTE_NAMES.includes(name as never) &&
          !routesApi.has(name)
        ) {
          routesApi.add({ name, path: `/${name}` });
        }
      }

      for (const name of [...FIXTURE_ROUTE_NAMES, ...extra]) {
        if (routesApi.has(name)) {
          lifecycle.addActivateGuard(name, () => () => false);
        }
      }

      routesApi.clear();

      // 1. the tree
      for (const name of [...FIXTURE_ROUTE_NAMES, ...extra]) {
        expect(routesApi.has(name)).toBe(false);
      }

      // 2. the state — `clear()` does not touch it (#1749). `current` is
      // `undefined` by precondition, and `previous` must come through
      // UNCHANGED: re-introducing the shift makes it `undefined` on the `ran`
      // arm and reds this.
      expect(router.getState()).toBeUndefined();
      expect(router.getPreviousState()?.name).toBe(previousBeforeClear);

      // 3. the guards — re-adding a name must not resurrect the blocking guard
      // that used to sit on it. Observed through behaviour, not internals, and
      // deliberately on a name that DID carry one: starting on a fresh name
      // would pass even if `clearAll()` never ran (measured — that is exactly
      // the mutant this arm exists to kill).
      routesApi.add({ name: "home", path: "/home" });

      await router.start("/home");

      expect(router.getState()?.name).toBe("home");
    },
  );

  it("add with parent: child is accessible via dot notation", () => {
    const router = createFixtureRouter();
    const routesApi = getRoutesApi(router);

    routesApi.add({ name: "child", path: "/child" }, { parent: "users" });

    expect(routesApi.has("users.child")).toBe(true);
  });

  it("getRouteConfig returns custom fields for a route", () => {
    const router = createFixtureRouter();
    const routesApi = getRoutesApi(router);

    routesApi.add({
      name: "custom",
      path: "/custom",
      myField: "value",
    });

    const config = getPluginApi(router).getRouteConfig("custom");

    expect(config).toBeDefined();
    expect(config!.myField).toBe("value");
  });

  it("getRouteConfig returns undefined for unknown route", () => {
    const router = createFixtureRouter();

    expect(getPluginApi(router).getRouteConfig("nonexistent")).toBeUndefined();
  });

  it("update with canActivate guard: guard blocks navigation", async () => {
    const router = createFixtureRouter();
    const routesApi = getRoutesApi(router);

    routesApi.update("admin.settings", {
      canActivate: () => () => false,
    });

    await router.start("/");

    expect(router.canNavigateTo("admin.settings")).toBe(false);

    router.stop();
  });

  it("update with canActivate null: removes the definition guard but preserves an external one (#952)", async () => {
    const router = createFixtureRouter();
    const lifecycle = getLifecycleApi(router);
    const routesApi = getRoutesApi(router);

    // Definition guard (set via update) — update(canActivate: null) clears it.
    routesApi.update("admin.settings", { canActivate: () => () => false });

    await router.start("/");

    expect(router.canNavigateTo("admin.settings")).toBe(false);

    routesApi.update("admin.settings", { canActivate: null });

    expect(router.canNavigateTo("admin.settings")).toBe(true);

    // An EXTERNAL guard, by contrast, SURVIVES update(canActivate: null) — the
    // clear is origin-selective (#952), not the old origin-blind wipe.
    lifecycle.addActivateGuard("admin.settings", () => () => false);

    expect(router.canNavigateTo("admin.settings")).toBe(false);

    routesApi.update("admin.settings", { canActivate: null });

    expect(router.canNavigateTo("admin.settings")).toBe(false);

    router.stop();
  });

  it("replace during active navigation is silent no-op", async () => {
    const router = createFixtureRouter();
    const lifecycle = getLifecycleApi(router);
    const routesApi = getRoutesApi(router);

    let resolveGuard!: (value: boolean) => void;
    let resolveReached!: () => void;
    const guardReached = new Promise<void>((resolve) => {
      resolveReached = resolve;
    });

    lifecycle.addActivateGuard(
      "admin.settings",
      () => () =>
        new Promise<boolean>((resolve) => {
          resolveGuard = resolve;
          resolveReached();
        }),
    );

    await router.start("/");

    const navPromise = router.navigate("admin.settings");

    await guardReached;

    routesApi.replace([{ name: "replaced", path: "/replaced" }]);

    expect(routesApi.has("home")).toBe(true);
    expect(routesApi.has("replaced")).toBe(false);

    resolveGuard(true);
    await navPromise;

    router.stop();
  });

  /**
   * Class guard for #1757, asserted over GENERATED trees. The rule itself is
   * INVARIANTS row 20; what belongs here is the shape that broke it — four
   * sites derived the cleared set from the name STRING,
   * `n === name || n.startsWith(name + ".")`, instead of from what the splice
   * took out.
   *
   * ⚠ The domain SHRANK at #1763. The arm that made the two forms disagree was a
   * dotted LEAF (`{ name: "a.b" }` beside `{ name: "a" }`), and bare core
   * refuses that spelling now, so the generator can no longer produce it —
   * `dotted-leaf-names-1763.test.ts` pins the refusal instead.
   *
   * ⚠ For one release this docstring then claimed the surviving arms "still
   * discriminate" the string-vs-set choice. They do not, and that was measured:
   * with `arbSegmentName` yielding dotless segments and the TREE spelling every
   * full name, the prefix form and the splice's own report agree on every shape
   * this property can generate — widening `shouldClear` back to
   * `n === name || n.startsWith(name + ".")` left the property tier green while
   * reddening one functional cell. The block was a class guard in name only.
   *
   * Assertion 5 restores it. After #1763 a dotted name that is NOT a route can
   * still be held by the LIFECYCLE registry, which takes names `add` /
   * `replace` never see, so the two candidate predicates still disagree on it,
   * and the property generates that shape.
   *
   * The other assertions stay independent of how the fix computes the set:
   * survivors keep their config, the event reports exactly what disappeared,
   * what disappeared is the tree-structural subtree, and the active-route
   * refusal obeys the same containment rule.
   */
  test.prop(
    [
      fc.uniqueArray(arbSegmentName, { minLength: 3, maxLength: 3 }),
      fc.boolean(),
      fc.boolean(),
      fc.constantFrom(0, 1, 2),
    ],
    { numRuns: NUM_RUNS.standard },
  )(
    "remove() clears config for exactly the routes that disappeared, and says so (#1757)",
    async ([a, b, c], nestB, nestC, targetIndex) => {
      // A node is either nested under its predecessor (so its FULL name is
      // dotted, built by the tree) or a separate top-level route (so its full
      // name is its own bare name). The dotted spelling is never WRITTEN — core
      // refuses it (#1763), and writing it is what the tree does.
      const bFull = nestB ? `${a}.${b}` : b;
      const cFull = nestC ? `${bFull}.${c}` : c;

      const cNode = {
        name: c,
        path: `/${c}`,
        defaultParams: { k: cFull },
      };
      const bNode = {
        name: b,
        path: `/${b}`,
        defaultParams: { k: bFull },
        ...(nestC ? { children: [cNode] } : {}),
      };
      const aNode = {
        name: a,
        path: `/${a}`,
        defaultParams: { k: a },
        ...(nestB ? { children: [bNode] } : {}),
      };

      const router = createRouter(
        [
          { name: "home", path: "/home" },
          aNode,
          ...(nestB ? [] : [bNode]),
          ...(nestC ? [] : [cNode]),
        ] as never,
        { allowNotFound: true },
      );
      const routesApi = getRoutesApi(router);

      await router.start("/home");

      const all = [a, bFull, cFull];
      const target = all[targetIndex];

      // The independent oracle: the subtree is a CONTAINMENT relation spelled by
      // `children`, never by the dots in the name.
      const inside = (name: string): boolean =>
        name === target ||
        // eslint-disable-next-line unicorn/prefer-simplified-conditions -- one disjunct per containment case
        (target === a && nestB && name === bFull) ||
        (target === a && nestB && nestC && name === cFull) ||
        (target === bFull && nestC && name === cFull);

      const payload: string[] = [];

      routesApi.subscribeChanges((event) => {
        if (event.op === "remove") {
          payload.push(...event.removedSubtree.map((route) => route.name));
        }
      });

      const before = all.filter((name) => routesApi.has(name));

      // A dotted name the tree does not hold, dot-prefixed by the target. Longer
      // than `arbSegmentName` can produce (16 chars), so it cannot collide with
      // a generated route however the three names land.
      const ghost = `${target}.${GHOST_SEGMENT}`;

      getLifecycleApi(router).addActivateGuard(ghost, () => () => false);

      routesApi.remove(target);

      const gone = before.filter((name) => !routesApi.has(name));

      const byName = (left: string, right: string): number =>
        left.localeCompare(right);
      const expected = before.filter((name) => inside(name));

      // 1. exactly the structural subtree disappeared
      expect(gone.toSorted(byName)).toStrictEqual(expected.toSorted(byName));
      // 2. the event named exactly that
      expect(payload.toSorted(byName)).toStrictEqual(gone.toSorted(byName));

      // 3. every survivor kept its own config
      for (const name of before.filter((n) => !gone.includes(n))) {
        expect(routesApi.get(name)?.defaultParams).toStrictEqual({ k: name });
      }

      // 5. A cell where the two candidate predicates still disagree after
      //    #1763: an EXTERNAL guard held for a dotted name that is not a
      //    route. Clearing by prefix takes it with the removal;
      //    clearing by the splice's own report leaves it. Observed by
      //    materialising the name — `replace()` preserves external guards — and
      //    asking the predicate: `false` means the guard is still registered.
      let node: unknown = { name: GHOST_SEGMENT, path: `/${GHOST_SEGMENT}` };

      for (const segment of target.split(".").toReversed()) {
        node = { name: segment, path: `/${segment}`, children: [node] };
      }

      routesApi.replace([{ name: "home", path: "/home" }, node] as never);

      // ⚠ POSITIVE CONTROL, and not optional: `canNavigateTo` answers `false`
      // for a route that does not exist too, so without this the assertion
      // below would pass whenever the materialisation silently failed — green
      // for the wrong reason on every run.
      expect(routesApi.has(ghost)).toBe(true);
      expect(router.canNavigateTo(ghost)).toBe(false);

      router.dispose();

      // 4. the active-route refusal obeys the SAME containment rule: standing on
      //    a route inside the subtree blocks the removal, standing on one that
      //    merely shares the name prefix does not. Asserted on a second router
      //    per candidate, because a refusal leaves the tree intact.
      for (const standingOn of before) {
        const second = createRouter(
          [
            { name: "home", path: "/home" },
            aNode,
            ...(nestB ? [] : [bNode]),
            ...(nestC ? [] : [cNode]),
          ] as never,
          { allowNotFound: true },
        );

        await second.start("/home");
        await second.navigate(standingOn);

        getRoutesApi(second).remove(target);

        expect(getRoutesApi(second).has(target)).toBe(inside(standingOn));

        second.dispose();
      }
    },
  );

  it("replace preserves external guards, clears definition guards", async () => {
    const router = createFixtureRouter();
    const routesApi = getRoutesApi(router);
    const lifecycle = getLifecycleApi(router);

    routesApi.update("admin.settings", {
      canActivate: () => () => false,
    });

    lifecycle.addActivateGuard("admin.dashboard", () => () => false);

    await router.start("/");

    expect(router.canNavigateTo("admin.settings")).toBe(false);
    expect(router.canNavigateTo("admin.dashboard")).toBe(false);

    routesApi.replace([
      { name: "home", path: "/" },
      {
        name: "admin",
        path: "/admin",
        children: [
          { name: "dashboard", path: "/" },
          { name: "settings", path: "/settings" },
        ],
      },
    ]);

    expect(router.canNavigateTo("admin.settings")).toBe(true);
    expect(router.canNavigateTo("admin.dashboard")).toBe(false);

    router.stop();
  });
});

// =============================================================================
// Static forwards (#3063)
//
// Two mechanisms hold one invariant: registration refuses a forward whose target
// the table lacks, and `remove` drops the forwards it leaves without a target.
// The names come from two branches of a parent and its child, plus one no table
// holds, and the anchor at the bottom counts that the sequences meet both.
// =============================================================================

const BRANCH_NAMES = ["a", "a.x", "b", "b.x"] as const;

const arbOperation = fc.record({
  door: fc.constantFrom("add", "replace", "update", "remove"),
  name: fc.constantFrom(...BRANCH_NAMES),
  forwardTo: fc.constantFrom(...BRANCH_NAMES, "ghost", null),
});

const arbOperations = fc.array(arbOperation, { minLength: 3, maxLength: 12 });

/** The route `fullName`, forwarding when the operation is about it. */
const routeOf = (
  fullName: string,
  forwarding: { name: string; forwardTo: string | null },
): Route => {
  const segment = fullName.split(".").at(-1)!;
  const route = { name: segment, path: `/${segment}` };

  return forwarding.name === fullName && forwarding.forwardTo !== null
    ? { ...route, forwardTo: forwarding.forwardTo }
    : route;
};

/** A parent with its child. */
const branchOf = (
  top: string,
  forwarding: { name: string; forwardTo: string | null },
): Route => ({
  ...routeOf(top, forwarding),
  children: [routeOf(`${top}.x`, forwarding)],
});

const createBranchRouter = (): Router => {
  const none = { name: "", forwardTo: null };

  return createRouter([branchOf("a", none), branchOf("b", none)], {
    logger: { level: "none" },
  });
};

/** Runs one operation; the answer is the refusal, or `undefined` when it applied. */
function refusalOf(
  router: Router,
  operation: {
    door: "add" | "replace" | "update" | "remove";
    name: string;
    forwardTo: string | null;
  },
): string | undefined {
  const routes = getRoutesApi(router);
  const { door, name, forwardTo } = operation;
  const [top, child] = name.split(".", 2);

  try {
    if (door === "update") {
      routes.update(name, { forwardTo });
    } else if (door === "remove") {
      routes.remove(name);
    } else if (door === "replace") {
      routes.replace([branchOf(top, operation)]);
    } else if (child === undefined) {
      routes.add(branchOf(top, operation));
    } else {
      routes.add(routeOf(name, operation), { parent: top });
    }
  } catch (error) {
    return (error as Error).message;
  }

  return undefined;
}

/** The static forwards of the routes the table holds. */
const forwardsOf = (router: Router): [source: string, target: string][] =>
  BRANCH_NAMES.flatMap((name) => {
    const forwardTo = getRoutesApi(router).get(name)?.forwardTo;

    return typeof forwardTo === "string" ? [[name, forwardTo]] : [];
  });

describe("Static forwards over sequences of route operations (#3063)", () => {
  test.prop([arbOperations], { numRuns: NUM_RUNS.standard })(
    "every static forward names a route of the table, after each operation",
    (operations) => {
      const router = createBranchRouter();
      const routes = getRoutesApi(router);

      for (const operation of operations) {
        refusalOf(router, operation);

        expect(
          forwardsOf(router).filter(([, target]) => !routes.has(target)),
        ).toStrictEqual([]);
      }
    },
  );

  it("the sequences meet a refused target at each door, and the removal of a live one", async () => {
    const SAMPLES = 500;
    const reached = { add: 0, replace: 0, update: 0, remove: 0 };

    for (const operations of await fc.sample(arbOperations, {
      numRuns: SAMPLES,
      seed: 3063,
    })) {
      const router = createBranchRouter();
      const routes = getRoutesApi(router);

      for (const operation of operations) {
        const before = forwardsOf(router);
        const refusal = refusalOf(router, operation);
        const met =
          operation.door === "remove"
            ? before.some(
                ([source, target]) => routes.has(source) && !routes.has(target),
              )
            : refusal?.startsWith("[router] forwardTo target") === true;

        if (met) {
          reached[operation.door]++;
        }
      }
    }

    for (const count of Object.values(reached)) {
      expect(count).toBeGreaterThanOrEqual(SAMPLES / 20);
    }
  });
});

// =============================================================================
// One name and one URL per route (#953, #968, #1351, #3381)
//
// Every door that takes a batch, over a table that holds `a`, `a.x` and `b`.
// Names and paths come from small pools, so a batch often takes one that the
// table or the batch itself has, and a nested path can spell a top-level one.
// The paths are static, so the model reads a URL off the definition; the anchor
// at the bottom counts that each door meets each of its answers.
// =============================================================================

interface Page {
  readonly name: string;
  readonly path: string;
  readonly children?: readonly Page[];
}

const TABLE: readonly Page[] = [
  { name: "a", path: "/p", children: [{ name: "x", path: "/x" }] },
  { name: "b", path: "/q" },
];

const arbBatch: fc.Arbitrary<Page[]> = fc.array(
  fc.record(
    {
      name: fc.constantFrom("a", "b", "c", "d", "x"),
      path: fc.constantFrom("/p", "/q", "/r", "/s", "/x", "/p/x"),
      children: fc.array(
        fc.record({
          name: fc.constantFrom("x", "y"),
          path: fc.constantFrom("/x", "/y"),
        }),
        { minLength: 1, maxLength: 2 },
      ),
    },
    { requiredKeys: ["name", "path"] },
  ),
  { minLength: 1, maxLength: 3 },
);

const BATCH_DOORS = [
  "createRouter",
  "replace",
  "add",
  "addUnderParent",
] as const;

type BatchDoor = (typeof BATCH_DOORS)[number];

type Entry = readonly [fullName: string, url: string];

/** Each route with its URL, a parent before its children. */
const entriesOf = (pages: readonly Page[], [above, base]: Entry): Entry[] =>
  pages.flatMap(({ name, path, children = [] }) => {
    const own: Entry = [above === "" ? name : `${above}.${name}`, base + path];

    return [own, ...entriesOf(children, own)];
  });

const ROOT: Entry = ["", ""];
const ACCEPTED = "accepted";
const NAME_HELD = "already exists";
const NAME_REPEATED = "in batch";
const URL_TAKEN = "[router] Duplicate route path";

/** What a door answers a batch that joins `held`, the URL refusal by its head. */
function expectedAnswer(
  held: readonly Entry[],
  batch: readonly Entry[],
): string {
  const heldNames = new Set(held.map(([name]) => name));
  const names = batch.map(([name]) => name);
  const urls = [...held, ...batch].map(([, url]) => url);
  const taken = names.find((name) => heldNames.has(name));
  const repeated = names.find((name, i) => names.indexOf(name) < i);

  if (taken !== undefined) {
    return `[router.addRoute] Route "${taken}" ${NAME_HELD}`;
  }

  if (repeated !== undefined) {
    return `[router.addRoute] Duplicate route "${repeated}" ${NAME_REPEATED}`;
  }

  return new Set(urls).size < urls.length ? URL_TAKEN : ACCEPTED;
}

const routesFrom = (pages: readonly Page[]): Route[] =>
  structuredClone(pages) as Route[];

/** Hands `batch` to `door`; no router is left when `createRouter` refuses it. */
function offer(
  door: BatchDoor,
  batch: readonly Page[],
): { answer: string; router: Router | undefined } {
  let router =
    door === "createRouter" ? undefined : createRouter(routesFrom(TABLE));

  try {
    if (router === undefined) {
      router = createRouter(routesFrom(batch));
    } else if (door === "replace") {
      getRoutesApi(router).replace(routesFrom(batch));
    } else {
      getRoutesApi(router).add(
        routesFrom(batch),
        door === "add" ? undefined : { parent: "a" },
      );
    }
  } catch (error) {
    return { answer: (error as Error).message, router };
  }

  return { answer: ACCEPTED, router };
}

describe("One name and one URL per route, at every door that takes a batch", () => {
  const table = entriesOf(TABLE, ROOT);

  test.prop([fc.constantFrom(...BATCH_DOORS), arbBatch], {
    numRuns: NUM_RUNS.thorough,
  })(
    "a batch is refused exactly when it takes a name or a URL twice, and every route left opens at its URL",
    (door, batch) => {
      const held = door.startsWith("add") ? table : [];
      const added = entriesOf(
        batch,
        door === "addUnderParent" ? table[0] : ROOT,
      );
      const expected = expectedAnswer(held, added);
      const { answer, router } = offer(door, batch);

      expect(answer.slice(0, expected.length)).toBe(expected);

      if (router === undefined) {
        return;
      }

      const left = expected === ACCEPTED ? [...held, ...added] : table;
      const { matchPath } = getPluginApi(router);

      expect(left.map(([, url]) => matchPath(url)?.name)).toStrictEqual(
        left.map(([name]) => name),
      );
    },
  );

  it("each door meets each of its answers", async () => {
    const SAMPLES = 500;
    const reached = new Map<string, number>();
    const answersOf = (door: BatchDoor): string[] => [
      ACCEPTED,
      NAME_REPEATED,
      URL_TAKEN,
      ...(door.startsWith("add") ? [NAME_HELD] : []),
    ];

    for (const batch of await fc.sample(arbBatch, {
      numRuns: SAMPLES,
      seed: 2577,
    })) {
      for (const door of BATCH_DOORS) {
        const { answer } = offer(door, batch);
        const met = answersOf(door).find((words) => answer.includes(words));

        reached.set(
          `${door}: ${met}`,
          (reached.get(`${door}: ${met}`) ?? 0) + 1,
        );
      }
    }

    expect(
      BATCH_DOORS.flatMap((door) =>
        answersOf(door).map((words) => `${door}: ${words}`),
      ).filter((met) => (reached.get(met) ?? 0) < SAMPLES / 50),
    ).toStrictEqual([]);
  });
});
