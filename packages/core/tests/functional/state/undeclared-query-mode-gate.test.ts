import { describe, beforeEach, afterEach, it, expect, vi } from "vitest";

import { createRouter } from "@real-router/core";
import { getPluginApi } from "@real-router/core/api";

import type { QueryParamsMode, Router } from "@real-router/core";

/**
 * The mode gate (#1575), phase 0b-4.
 *
 * One rule: **a key the active `queryParamsMode` does not PRINT does not enter
 * the canonical query channel — from either direction.** `loose` skips the
 * gate, since its build prints every key of the query channel, a key named
 * like a path slot included (#2892).
 *
 * The rule is about key NAMES. Without it, `default` and `strict` would publish
 * a state whose own `path` contradicts its own `search`: the URL build prints
 * declared names only, while the parse side and the intent side both hand the
 * undeclared key in. It does not buy
 * `keys(state.search) ⊆ keys(matchPath(state.path).search)` for every value — a
 * value the query format prints as no key stays in `state.search` with nothing
 * in `state.path` — so the containment cell below draws scalars.
 *
 * It is a DROP, not a move: the key does not fall back into `state.params`.
 * Re-channelling it there is what would keep #1553's ambiguity alive.
 */
const ROUTES = [
  { name: "h", path: "/h" },
  { name: "plain", path: "/plain" },
  { name: "dec", path: "/dec?a" },
  // `defaultSearch` for a key the route does NOT declare with `?` — dead config
  // under default/strict, the side edge the RFC asked to name explicitly.
  { name: "dead", path: "/dead", defaultSearch: { und: "U" } },
  // The #843/#1549 carve-out: `id` owns a PATH slot AND is declared with `?`.
  { name: "coll", path: "/items/:id?id" },
  // A path slot on the parent and one on the child, and no `?` declaration: a
  // query key named like either slot is undeclared (#2892).
  {
    name: "shop",
    path: "/shop/:cat",
    children: [{ name: "item", path: "/item/:sku" }],
  },
];

function mk(mode: QueryParamsMode): Router {
  return createRouter(ROUTES, { queryParamsMode: mode });
}

let router: Router;

/** The two modes that gate. */
const GATING_MODES = ["default", "strict"] as const;

/** A query key named like a path slot of `shop.item` (#2892). */
const SLOT_TWINS = [
  ["cat", "the parent's"],
  ["sku", "the route's own"],
] as const;

/**
 * Mode, route, path bag, query bag, and the keys the mode keeps of it. The last
 * row is #2892: a query key named like a path slot of the route, in the one
 * mode that keeps it.
 */
const CONTAINMENT_ROWS = [
  ["loose", "dec", {}, { a: "1", foo: "2" }, ["a", "foo"]],
  ["default", "dec", {}, { a: "1", foo: "2" }, ["a"]],
  [
    "loose",
    "shop.item",
    { cat: "a", sku: "y" },
    { cat: "c", foo: "2" },
    ["cat", "foo"],
  ],
] as const;

// `each([])` registers no cells and reads as green, so the tables are named and
// counted here (`table-vacuity-authority.test.ts`).
describe("the tables this file draws its cells from", () => {
  it("hold every row", () => {
    expect(GATING_MODES).toHaveLength(2);
    expect(SLOT_TWINS).toHaveLength(2);
    expect(CONTAINMENT_ROWS).toHaveLength(3);
  });
});

describe("undeclared query key — the queryParamsMode gate (#1575)", () => {
  afterEach(() => {
    router.stop();
  });

  describe("loose — the gate is skipped, so an undeclared key is admitted", () => {
    beforeEach(() => {
      router = mk("loose");
    });

    it("keeps an undeclared key on the intent direction and prints it", async () => {
      await router.start("/h");

      const state = await router.navigate("plain", {}, { foo: "1" });

      expect(state.search).toStrictEqual({ foo: "1" });
      expect(state.path).toBe("/plain?foo=1");
    });

    it("keeps an undeclared key on the URL direction", () => {
      expect(
        getPluginApi(router).matchPath("/plain?foo=1")?.search,
      ).toStrictEqual({ foo: 1 });
    });

    it("keeps a defaultSearch declared for an undeclared key", async () => {
      await router.start("/h");

      const state = await router.navigate("dead");

      expect(state.search).toStrictEqual({ und: "U" });
      expect(state.path).toBe("/dead?und=U");
    });

    // #2892. The query channel is a bag of its own, so a key in it that shares
    // a name with a path slot is a query key like any other: `loose` prints it,
    // and the slot keeps its own value. `extra`, named like nothing, rides
    // along as the control.
    describe("a query key named like a path slot is printed (#2892)", () => {
      it.each(SLOT_TWINS)(
        "prints `%s`, named like %s path slot, on the intent direction",
        async (key) => {
          await router.start("/h");

          const state = await router.navigate(
            "shop.item",
            { cat: "a", sku: "y" },
            { [key]: "q", extra: "2" },
          );

          expect(state.path).toBe(`/shop/a/item/y?${key}=q&extra=2`);
          expect(state.search).toStrictEqual({ [key]: "q", extra: "2" });
          expect(state.params).toStrictEqual({ cat: "a", sku: "y" });
        },
      );

      it.each(SLOT_TWINS)(
        "keeps `%s`, named like %s path slot, in the path it rebuilds from a URL",
        (key) => {
          const state = getPluginApi(router).matchPath(
            `/shop/a/item/x?${key}=q&extra=1`,
          );

          expect(state?.path).toBe(`/shop/a/item/x?${key}=q&extra=1`);
          expect(state?.search).toStrictEqual({ [key]: "q", extra: 1 });
          expect(state?.params).toStrictEqual({ cat: "a", sku: "x" });
        },
      );

      it("prints it into the href router.buildPath renders", () => {
        expect(
          router.buildPath("shop.item", { cat: "a", sku: "x" }, { cat: "c" }),
        ).toBe("/shop/a/item/x?cat=c");
      });

      // On a route with a codec, `RoutesNamespace.buildPath` hands the matcher
      // the codec's `search`, a branch the cells above never take.
      it("prints it through a route codec that returns both channels", () => {
        router = createRouter(
          [
            {
              name: "coded",
              path: "/coded/:id",
              encodeParams: ({ params, search }) => ({ params, search }),
            },
          ],
          { queryParamsMode: "loose" },
        );

        expect(
          router.buildPath("coded", { id: "1" }, { id: "x", extra: "2" }),
        ).toBe("/coded/1?id=x&extra=2");
      });

      it("prints a key named like a ROOT path slot", async () => {
        getPluginApi(router).setRootPath("/app/:tenant");

        const state = await router.start("/app/t1/h?tenant=t2");

        expect(state.path).toBe("/app/t1/h?tenant=t2");
        expect(state.search).toStrictEqual({ tenant: "t2" });
        expect(state.params).toStrictEqual({ tenant: "t1" });
      });

      it("navigates to a new value of it rather than refusing SAME_STATES", async () => {
        await router.start("/h");
        await router.navigate(
          "shop.item",
          { cat: "a", sku: "y" },
          { cat: "c" },
        );

        const state = await router.navigate(
          "shop.item",
          { cat: "a", sku: "y" },
          { cat: "d" },
        );

        expect(state.path).toBe("/shop/a/item/y?cat=d");
        expect(state.search).toStrictEqual({ cat: "d" });
      });
    });
  });

  describe.each(GATING_MODES)(
    "%s — undeclared is not printed, so it is dropped",
    (mode) => {
      beforeEach(() => {
        router = mk(mode);
      });

      it("drops an undeclared key from state.search on the intent direction", async () => {
        await router.start("/h");

        const state = await router.navigate("plain", {}, { foo: "1" });

        expect(state.search).toStrictEqual({});
        expect(state.path).toBe("/plain");
      });

      it("keeps the declared half of a mixed bag and drops the rest", async () => {
        await router.start("/h");

        const state = await router.navigate("dec", {}, { a: "1", foo: "2" });

        // The declared key is the control: a gate that dropped everything would
        // pass the assertion above and fail here.
        expect(state.search).toStrictEqual({ a: "1" });
        expect(state.path).toBe("/dec?a=1");
      });

      it("does NOT re-channel the dropped key into state.params", async () => {
        await router.start("/h");

        const state = await router.navigate("plain", {}, { foo: "1" });

        // A drop, not a move — putting it in the path bag would re-create the
        // per-entry-point channel ambiguity this step exists to remove (#1553).
        expect(state.params).toStrictEqual({});
      });

      it("drops from a DIRECT makeState too, silently in bare core", () => {
        // `makeState` is the same pipeline in its literal form (Phase 4), but a
        // distinct ENTRY — the one plugins use to rebuild a state from a
        // serialized history entry. Bare core (no validation-plugin) drops
        // without a word.
        const state = getPluginApi(router).makeState("plain", {}, { foo: "1" });

        expect(state.search).toStrictEqual({});
        expect(state.path).toBe("/plain");
      });

      it("makes a defaultSearch for an undeclared key dead config", async () => {
        await router.start("/h");

        const state = await router.navigate("dead");

        expect(state.search).toStrictEqual({});
        expect(state.path).toBe("/dead");
      });

      // CONTROL for #2892: what `loose` prints, this mode drops. A name shared
      // with a path slot does not make an undeclared key printed.
      it("drops a key named like a path slot, as any undeclared key", async () => {
        await router.start("/h");

        const state = await router.navigate(
          "shop.item",
          { cat: "a", sku: "y" },
          { cat: "c" },
        );

        expect(state.search).toStrictEqual({});
        expect(state.path).toBe("/shop/a/item/y");
        expect(state.params).toStrictEqual({ cat: "a", sku: "y" });
      });
    },
  );

  describe("default — the URL direction still MATCHES, it just does not keep the key", () => {
    beforeEach(() => {
      router = mk("default");
    });

    it("matches a URL carrying an undeclared key but drops it from state", () => {
      const state = getPluginApi(router).matchPath("/plain?foo=1");

      // Accepting the URL is what distinguishes `default` from `strict`; the
      // gate changes what becomes STATE, never what matches.
      expect(state?.name).toBe("plain");
      expect(state?.search).toStrictEqual({});
      expect(state?.path).toBe("/plain");
    });

    it("keeps the declared half of a mixed URL", () => {
      const state = getPluginApi(router).matchPath("/dec?a=1&foo=2");

      expect(state?.search).toStrictEqual({ a: 1 });
      expect(state?.path).toBe("/dec?a=1");
    });
  });

  describe("strict — the parse side still rejects such a URL", () => {
    beforeEach(() => {
      router = mk("strict");
    });

    it("leaves the matcher's rejection untouched", () => {
      expect(getPluginApi(router).matchPath("/plain?foo=1")).toBeUndefined();
    });
  });

  describe("the containment the gate buys on scalar values", () => {
    it.each(CONTAINMENT_ROWS)(
      "keys(state.search) ⊆ keys(matchPath(state.path).search) — %s, %s",
      async (mode, name, params, search, kept) => {
        router = mk(mode);
        await router.start("/h");

        const state = await router.navigate(name, params, search);
        const reparsed = getPluginApi(router).matchPath(state.path);

        expect(reparsed).toBeDefined();
        expect(new Set(Object.keys(state.search))).toStrictEqual(new Set(kept));
        expect(
          Object.keys(state.search).every((k) => k in reparsed!.search),
        ).toBe(true);
      },
    );
  });

  describe("the opt-in diagnostic — core's call-site contract", () => {
    // Bare core drops SILENTLY; making the drop visible is `validation-plugin`'s
    // job. Core's own responsibility is only to RAISE `DROPPED_QUERY_KEY`, with
    // the resolved route name and the dropped key — asserted here with a
    // listener of the kind, so the contract is covered without depending on the
    // plugin package.

    /** A spy on the kind the mode gate raises for each dropped key. */
    const listenToDropped = (target: Router) => {
      const spy = vi.fn();

      getPluginApi(target).subscribeDiagnostic("DROPPED_QUERY_KEY", spy);

      return spy;
    };

    it("reports each dropped key on the intent direction", async () => {
      router = mk("default");

      const dropped = listenToDropped(router);

      await router.start("/h");
      await router.navigate("plain", {}, { foo: "1", bar: "2" });

      expect(dropped).toHaveBeenCalledWith("plain", "foo");
      expect(dropped).toHaveBeenCalledWith("plain", "bar");
    });

    it("reports nothing when the ROUTE does not exist (#1584)", async () => {
      // The gate's DROP is always-on and unaffected — the navigation fails on
      // its own with ROUTE_NOT_FOUND either way. What was wrong is the REPORT:
      // the declaration registry answers `[]` for a route with no declarations
      // AND for a route with no existence, so every query key was announced as
      // "not declared on route X" for a route X that is not a route. That
      // blames the query for a typo in the ROUTE name.
      //
      // Same precondition as the params-bag diagnostic's (#1579), found by
      // sweeping this file's sibling rather than named in the issue.
      router = mk("default");

      const dropped = listenToDropped(router);

      await router.start("/h");

      await expect(
        router.navigate("plainn", {}, { foo: "1" }),
      ).rejects.toMatchObject({ code: "ROUTE_NOT_FOUND" });

      expect(dropped).not.toHaveBeenCalled();

      // Discrimination: the same key on a route that DOES exist still reports.
      await router.navigate("plain", {}, { foo: "1" });

      expect(dropped).toHaveBeenCalledWith("plain", "foo");
    });

    it("reports nothing from the makeState terminal either (#1584)", () => {
      // The gate HAD two terminals, and #1584 landed on one. It was found by
      // sweeping `pipeline/canonicalize`'s PORT consumers — a sweep that could
      // not see the other, which read its own dependency bag. Phase 4 folded
      // `makeState` onto `canonicalize`, so there is one implementation now and
      // this case is guarded by it; the test stays because the ENTRY is still
      // distinct. `makeState` with an explicit `path` is precisely the shape a
      // URL plugin uses to rebuild a state from a serialized history entry,
      // where the route name may be gone or not yet registered, so it does not
      // even fail on its own the way the navigate arm does.
      //
      // The second-order cost is what makes it worth a test rather than a
      // comment: the de-dup cache is shared by both terminals, so a bogus report
      // from here burns the slot and silences the GENUINE warning at the
      // terminal that WAS gated, once the name becomes real.
      router = mk("default");

      const dropped = listenToDropped(router);
      const api = getPluginApi(router);

      api.makeState("plainn", {}, { foo: "1" }, "/plainn");

      expect(dropped).not.toHaveBeenCalled();

      // The DROP itself is unaffected — always-on and correct for any name.
      expect(
        api.makeState("plainn", {}, { foo: "1" }, "/plainn").search,
      ).toStrictEqual({});

      // Discrimination: a route that DOES exist still reports from here.
      api.makeState("plain", {}, { foo: "1" }, "/plain");

      expect(dropped).toHaveBeenCalledWith("plain", "foo");
    });

    it("reports on the URL direction too", () => {
      router = mk("default");

      const dropped = listenToDropped(router);

      getPluginApi(router).matchPath("/plain?foo=1");

      expect(dropped).toHaveBeenCalledWith("plain", "foo");
    });

    it("reports from a DIRECT makeState — the producer navigate does not use", () => {
      router = mk("default");

      const dropped = listenToDropped(router);

      // `makeState` is the literal form of the same pipeline since Phase 4, so
      // this is no longer a second terminal — but it IS a second ENTRY, the one
      // plugins reconstructing a state from a serialized history entry come
      // through, and the rule must reach it identically.
      const state = getPluginApi(router).makeState("plain", {}, { foo: "1" });

      expect(state.search).toStrictEqual({});
      expect(dropped).toHaveBeenCalledWith("plain", "foo");
    });

    it("stays silent when nothing is dropped", async () => {
      router = mk("default");

      const dropped = listenToDropped(router);

      await router.start("/h");
      await router.navigate("dec", {}, { a: "1" });

      expect(dropped).not.toHaveBeenCalled();
    });

    /**
     * Every producer reports — the predicates included (#1581).
     *
     * The tests above pin `navigate`, `matchPath` and `makeState`, which is
     * exactly the set Phase 2 did NOT change. The producers it DID change —
     * `buildPath` and `isActiveRoute`'s descendant arm, which had no gate at all
     * before and so could not report — were pinned by nothing, so a refactor
     * could silence them again and this file would stay green. That is the
     * "one producer out of step" shape the phase exists to remove, and it is
     * uniformity, not an accident: measured on `ac0ffc0e3`, `canNavigateTo` and
     * `isActiveRoute`'s exact arm ALREADY reported (through `makeState`), so the
     * render path was never actually silent.
     *
     * Asserted as one list rather than eight cases so a failure names every
     * producer that went quiet, not just the first.
     */
    it("feeds the gate from EVERY producer, predicates included (#1581)", async () => {
      const routes = [
        { name: "h", path: "/h" },
        { name: "x", path: "/x?a", children: [{ name: "kid", path: "/kid" }] },
      ];
      const search = { a: "1", zz: "9" };

      async function reports(
        startPath: string,
        run: (r: Router) => unknown,
      ): Promise<boolean> {
        router.stop();
        router = createRouter(routes, { queryParamsMode: "default" });

        const spy = listenToDropped(router);

        await router.start(startPath);
        spy.mockClear();
        await run(router);

        return spy.mock.calls.length > 0;
      }

      // `x` is active → the exact arm; `x.kid` is active → the descendant arm.
      // Both reach the gate through the same `canonicalize` call, but only the
      // first one did before the phase, so both are worth naming.
      const producers: [string, string, (r: Router) => unknown][] = [
        ["buildPath", "/h", (r) => r.buildPath("x", {}, search)],
        ["canNavigateTo", "/h", (r) => r.canNavigateTo("x", {}, search)],
        [
          "isActiveRoute (exact)",
          "/x?a=1",
          (r) => r.isActiveRoute("x", {}, search, false, false),
        ],
        [
          "isActiveRoute (descendant)",
          "/x/kid?a=1",
          (r) => r.isActiveRoute("x", {}, search, false, false),
        ],
        ["navigate", "/h", (r) => r.navigate("x", {}, search)],
        [
          "buildNavigationState",
          "/h",
          (r) => getPluginApi(r).buildNavigationState("x", {}, search),
        ],
        ["makeState", "/h", (r) => getPluginApi(r).makeState("x", {}, search)],
        ["matchPath", "/h", (r) => getPluginApi(r).matchPath("/x?a=1&zz=9")],
      ];

      const silent: string[] = [];

      for (const [label, startPath, run] of producers) {
        if (!(await reports(startPath, run))) {
          silent.push(label);
        }
      }

      expect(silent).toStrictEqual([]);
    });
  });

  // ⚑ The carve-out `/items/:id?id` (#843 / #1549 / #1932). The gate's rule is
  // "a key the mode does not PRINT does not enter the channel" — and the build
  // DOES print this one in every mode: the matcher's `declaredQueryParams` keeps
  // path-slot collisions, which `SegmentMatcher` states at the site. The gate
  // was reading `getQueryParams` — the same registry minus the route's path
  // slots — which answers a DIFFERENT question: not "will it print?" but "which
  // channel owns it?". For a collision those answers differ, and only the gate
  // wants the first one.
  describe.each(GATING_MODES)(
    "%s — a path-slot collision still reaches the query channel",
    (mode) => {
      beforeEach(() => {
        router = mk(mode);
      });

      it("prints the query twin the caller supplied", () => {
        expect(router.buildPath("coll", { id: "7" }, { id: "Q" })).toBe(
          "/items/7?id=Q",
        );
      });

      it("keeps it in state.search on the intent direction", async () => {
        await router.start("/h");
        await router.navigate("coll", { id: "8" }, { id: "Q" });

        expect(router.getState()?.search).toStrictEqual({ id: "Q" });
        expect(router.getState()?.params).toStrictEqual({ id: "8" });
        expect(router.getState()?.path).toBe("/items/8?id=Q");
      });

      it("keeps it on the URL direction", () => {
        expect(
          getPluginApi(router).matchPath("/items/7?id=Q")?.search,
        ).toStrictEqual({ id: "Q" });
      });

      // CONTROL — the gate is still a gate. An UNDECLARED key on the same route
      // is still dropped, so the fix widens the admitted set by exactly the
      // collision and not by "everything".
      it("CONTROL — an undeclared key on the same route is still dropped", async () => {
        await router.start("/h");
        await router.navigate("coll", { id: "8" }, {
          id: "Q",
          zz: "9",
        } as never);

        expect(router.getState()?.search).toStrictEqual({ id: "Q" });
      });
    },
  );

  // CONTROL — `loose` never gated, and must stay exactly as it was.
  describe("loose — the carve-out was never gated there", () => {
    beforeEach(() => {
      router = mk("loose");
    });

    it("prints and keeps the query twin", async () => {
      expect(router.buildPath("coll", { id: "7" }, { id: "Q" })).toBe(
        "/items/7?id=Q",
      );

      await router.start("/h");
      await router.navigate("coll", { id: "8" }, { id: "Q" });

      expect(router.getState()?.search).toStrictEqual({ id: "Q" });
    });
  });
});
