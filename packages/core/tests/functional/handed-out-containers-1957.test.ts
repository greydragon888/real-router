// #1957 — what core HANDS OUT may not be a prototype-swap primitive.
//
// The discriminator, and it is about the CONSUMER's merge rather than core's own
// write: an own `"__proto__"` on a container is inert while it sits there, and
// becomes a swap the moment anyone merges it with `Object.assign` or a `for…in`
// copy — both `[[Set]]` that name on the TARGET, where `Object.prototype`'s
// accessor replaces the target's prototype instead of adding an entry.
//
// ⚠ A SPREAD is NOT one of them, and an earlier revision of this header said it
// was. `{ ...container }` performs `CreateDataProperty`, so it can never swap —
// measured on three carrier shapes. #1823's pin had the list right and this
// widened it; the hazard is real and narrower. `swapsOnMerge` below is
// `Object.assign` only for exactly that reason.
//
// The SOURCE's own prototype decides nothing either (measured: a null-prototype
// source swaps the target exactly the same), so the only two fixes are removing
// the key or removing it from ENUMERATION.
//
// ⚑ Which of the two, per door, is decided by ONE question: does core read that
// key back off the very object it published?
//
//   • No  → DROP it (`getAll`'s shape, #1823): the copy exists only to be handed
//     out, so the key carries nothing. Unconditional, because a `hasOwn` gate in
//     front of the one line that neutralises the hazard is an intrinsic read an
//     application can re-point.
//   • Yes → CONCEAL it (non-enumerable own property): the meta record IS core's
//     working table, read by key on every navigation. Dropping is not a milder
//     fix there, it is a WRONG one — measured below.
//
// ⚠ FOUR doors are listed as CARVE-OUTS rather than fixed, each with its
// measured reason, in the last block. Two are prior owner decisions
// (`state.context` #1191, `getRouteConfig` #1788); one is a PASS-THROUGH, where
// the container is the caller's own object and core minted nothing; one is the
// internals handle, which exists to hand out core's live stores. They are
// recorded so each exemption is a statement someone can disagree with, not a
// door nobody looked at.
//
// ⚠ `forwardState` was the second pass-through and is FIXED (#1986): a
// pass-through gets a copy when the door is INTERCEPTABLE, because the
// documented extension idiom merges its result.
//
// ⚠ The issue named FOUR doors. A deep walk of every door's object graph found
// seven containers that swap, so three of the carve-outs below are additions to
// its list — which is the argument for deriving the set rather than listing it.
import { describe, expect, it } from "vitest";

import { createRouter, getNavigator, RouterError } from "@real-router/core";
import {
  cloneRouter,
  getDependenciesApi,
  getLifecycleApi,
  getPluginApi,
  getRoutesApi,
} from "@real-router/core/api";

import { getInternals } from "../../src/internals";
import { CONTAINER_SHAPES } from "../helpers/hostileBags";

import type { Params, Router } from "@real-router/core/types";

/**
 * The property every row is measured on: merging this container into a fresh
 * object replaces THAT object's prototype.
 *
 * Deliberately not `Object.hasOwn(container, "__proto__")`. The own key is the
 * mechanism, the swap is the harm — and the two part company at exactly the door
 * the conceal fixes, where the key stays and the swap goes.
 */
function swapsOnMerge(container: unknown): boolean {
  if (container === null || typeof container !== "object") {
    return false;
  }

  // ⚠ `Object.assign`, and ONLY `Object.assign`. It uses `[[Set]]`, which is the
  // mechanism under test; a spread performs `CreateDataProperty`, i.e.
  // `[[DefineOwnProperty]]`, which cannot reach the inherited accessor at all.
  //
  // ⚑ This carried a second `{ ...container }` arm OR-ed onto the result, added
  // for symmetry with the doors' own spreads. It is an equivalent mutant:
  // measured on the poisoned bag, on a null-prototype carrier and through a
  // pass-through Proxy, the spread arm reports `false` in all three — it can
  // never fire. #1823's own pin already warns about this axis from the other
  // side (`eslint --fix` once rewrote its `Object.assign` into a spread and
  // silently removed the point of the cell); the "instrument" block below is
  // what would red if that happened here.
  return (
    Object.getPrototypeOf(Object.assign({}, container)) !== Object.prototype
  );
}

const parse = (json: string): Record<string, unknown> =>
  JSON.parse(json) as Record<string, unknown>;

/** `JSON.parse` mints the own key. No adversarial construction is involved. */
const POISON = '{"kept":1,"__proto__":{"pwned":"YES"}}';
const POISONED_OPTIONS = '{"defaultRoute":"home","__proto__":{"pwned":"YES"}}';

const ROUTES = [
  { name: "home", path: "/home" },
  { name: "away", path: "/away" },
];

describe("#1957 — no door hands out a container that swaps a merge target", () => {
  describe("the instrument", () => {
    it("swapsOnMerge fires on the shape, and on nothing else", () => {
      // Without this the whole table can pass by measuring nothing.
      expect(swapsOnMerge(parse(POISON))).toBe(true);
      expect(swapsOnMerge({ kept: 1 })).toBe(false);
      expect(swapsOnMerge({ __proto__: { pwned: "YES" } })).toBe(false);
      expect(swapsOnMerge(undefined)).toBe(false);
    });

    it("a null-prototype source swaps the target just the same", () => {
      // The reason `Object.create(null)` is not a fix at a hand-out door, and
      // the reason `getAll` deletes rather than relying on its own store.
      const source: Record<string, unknown> = Object.create(null) as Record<
        string,
        unknown
      >;

      source.__proto__ = { pwned: "YES" };

      expect(Object.getPrototypeOf(source)).toBeNull();
      expect(swapsOnMerge(source)).toBe(true);
    });
  });

  describe("options — `getOptions()` and the clone transport read one object", () => {
    it("neither door swaps a merge target", () => {
      const router = createRouter(ROUTES, parse(POISONED_OPTIONS));

      expect({
        getOptions: swapsOnMerge(getPluginApi(router).getOptions()),
        cloneState: swapsOnMerge(getInternals(router).getCloneState().options),
      }).toStrictEqual({ getOptions: false, cloneState: false });
    });

    it("a CLONE's options are clean too, because the fix is ABOVE both doors", () => {
      // The issue's own line: "It survives cloneRouter — the clone's
      // getOptions() is polluted too."
      //
      // ⚠ NOT because the two doors share an object — measured, they do not:
      // `getCloneState()` returns `{ ...this.#options.get() }`, a fresh and
      // (unlike `getOptions()`'s) UNFROZEN spread, identity `false`. An earlier
      // revision of this comment, of `CLAUDE.md` and of the commit message all
      // said "the same object"; the fix covers both for a stronger reason —
      // it is applied at the SOURCE, in the `OptionsNamespace` constructor, so
      // every door downstream spreads an object that never had the key.
      const router = createRouter(ROUTES, parse(POISONED_OPTIONS));

      expect(getInternals(router).getCloneState().options as unknown).not.toBe(
        getPluginApi(router).getOptions(),
      );

      const clone = cloneRouter(router);

      expect(swapsOnMerge(getPluginApi(clone).getOptions())).toBe(false);
      expect(
        (getPluginApi(clone).getOptions() as unknown as Record<string, unknown>)
          .defaultRoute,
      ).toBe("home");

      clone.dispose();
      router.dispose();
    });

    it("POSITIVE CONTROL — the rest of the poisoned bag is still the router's options", () => {
      // The drop must not be a refusal: `createRouter` accepts an options bag
      // with unknown keys, and every other key on this one still lands.
      const router = createRouter(ROUTES, parse(POISONED_OPTIONS));
      const options = getPluginApi(router).getOptions() as unknown as Record<
        string,
        unknown
      >;

      expect(options.defaultRoute).toBe("home");
      expect(options.trailingSlash).toBeDefined();
    });
  });

  describe("dependencies — the clone transport, beside the door #1823 already closed", () => {
    it("neither door swaps a merge target", () => {
      const router = createRouter(ROUTES);

      getDependenciesApi(router).setAll(parse(POISON));

      expect({
        getAll: swapsOnMerge(getDependenciesApi(router).getAll()),
        cloneState: swapsOnMerge(
          getInternals(router).getCloneState().dependencies,
        ),
      }).toStrictEqual({ getAll: false, cloneState: false });
    });

    it("POSITIVE CONTROL — the store still HOLDS the name, and a single read answers", () => {
      // The asymmetry #1823 recorded and this extends: a single read hands back
      // a VALUE, a door hands back a CONTAINER someone will merge. Only the
      // second is withheld.
      const router = createRouter(ROUTES);

      getDependenciesApi(router).setAll(parse(POISON));

      const deps = getDependenciesApi(router) as unknown as {
        has: (name: string) => boolean;
        get: (name: string) => unknown;
      };

      expect(deps.has("__proto__")).toBe(true);
      expect(deps.get("__proto__")).toStrictEqual({ pwned: "YES" });
      expect(getDependenciesApi(router).getAll()).toStrictEqual({ kept: 1 });
    });
  });

  describe("route meta — the one door where DROPPING is the wrong fix", () => {
    const metaRouter = (): Router =>
      createRouter([{ name: "__proto__", path: "/p/:id" }]);

    it("the published record does not swap a merge target", () => {
      const router = metaRouter();

      expect(
        swapsOnMerge(getInternals(router).getMetaForState("__proto__")),
      ).toBe(false);
    });

    it("an ORDINARY route's meta gains no own `__proto__` at all", () => {
      // Found by mutation: deleting the conceal's `hasOwn` gate reds NOTHING
      // otherwise. Ungated, the read `record[UNSAFE_KEY]` reaches the inherited
      // accessor and answers `Object.prototype`, which then gets DEFINED as an
      // own (non-enumerable) key on every parameterised route's meta — a
      // descriptor write per route at registration, for a name nobody used.
      // Invisible to the swap rows above and to `toStrictEqual`, which does not
      // compare non-enumerable properties.
      const router = createRouter([{ name: "plain", path: "/plain/:id" }]);
      const meta = getInternals(router).getMetaForState("plain");

      expect(Object.getOwnPropertyNames(meta!)).toStrictEqual(["plain"]);
    });

    it("DISCRIMINATOR — the entry is still there, and still read by key", () => {
      // A `delete`-shaped fix passes the row above and reds this one. Core reads
      // `meta[segmentName]` on every navigation, so with the entry gone the read
      // reaches the INHERITED accessor and answers `Object.prototype` — an
      // object, whose `Object.keys` is `[]`, so `segmentParamsEqual` reports the
      // segment unchanged. Measured, both halves.
      const router = metaRouter();
      const meta = getInternals(router).getMetaForState("__proto__");

      expect(meta?.__proto__).toStrictEqual({ id: "url" });
    });

    it("DISCRIMINATOR — a param change still re-activates the segment", async () => {
      // The end-to-end consequence of the same read. On the drop this is `[]`.
      const router = metaRouter();

      await router.start("/p/1");

      const state = await router.navigate("__proto__", { id: "2" });

      expect(state.transition?.segments.activated).toStrictEqual(["__proto__"]);
    });
  });

  describe("NavigationOptions — the object a plugin hook receives", () => {
    const opts = async (
      boot: string,
      allowNotFound: boolean,
      withSignal: boolean,
    ): Promise<{ seen: unknown; passedIn: Record<string, unknown> }> => {
      const router = createRouter(ROUTES, { allowNotFound });
      let seen: unknown;

      router.usePlugin(() => ({
        onTransitionSuccess(_toState, _fromState, received) {
          if (received !== undefined) {
            seen = received;
          }
        },
      }));

      await router.start(boot);

      const passedIn = parse(POISON);

      if (withSignal) {
        passedIn.signal = new AbortController().signal;
      }

      seen = undefined;
      await router.navigate("away", {}, {}, passedIn);

      return { seen, passedIn };
    };

    it("the two arcs where CORE mints the container do not swap", async () => {
      // ⚠ This cell is named for a split that no longer exists. When it was
      // written the three arcs differed in who OWNED the object — the issue
      // recorded `=== false` for all three, and measured, the plain arc's
      // identity was `true` — so only two were core's to fix. Since #1962 the
      // entry door owns every arc, and the cell survives as the pin that the
      // two SPREADING arcs still cannot carry the key: a spread `[[Define]]`s,
      // so an own `"__proto__"` would ride it into every hook if the door above
      // had not already dropped it.
      const signalled = await opts("/home", false, true);
      const forced = await opts("/nope", true, false);

      expect({
        signalled: swapsOnMerge(signalled.seen),
        forced: swapsOnMerge(forced.seen),
      }).toStrictEqual({ signalled: false, forced: false });
    });

    it("the carve-out is CLOSED — the plain arc hands back core's own container (#1962)", async () => {
      // ⚠ This cell used to assert the opposite, and the reason it gave was
      // sound for the fix it was considering: "sanitising it means COPYING it,
      // and copying reads every key — i.e. invokes the caller's accessors a
      // second time BELOW the read that already decided", which
      // `opts-read-once-1817` pins at one.
      //
      // What refuted it was the copy's POSITION, not its cost. #1962 puts the
      // copy ABOVE every read but the signal's, so the six flags are then read
      // off core's own record and the caller's accessors are entered exactly
      // once per key — fewer, not more, than before. The trade the old comment
      // priced never had to be made.
      const plain = await opts("/home", false, false);

      expect(plain.seen).not.toBe(plain.passedIn);
      expect(swapsOnMerge(plain.seen)).toBe(false);
      // CONTROL — the container is real and carries the caller's other options,
      // so the two assertions above are not passing on an empty object.
      expect((plain.seen as Record<string, unknown>).kept).toBe(1);
    });

    it("POSITIVE CONTROL — the hook still receives the caller's other options", async () => {
      const { seen } = await opts("/home", false, false);

      expect((seen as Record<string, unknown>).kept).toBe(1);
    });

    it("an ordinary navigation hands the hook core's own FROZEN copy (#1962)", async () => {
      // The ordinary arc, with no poison and no signal — the one an application
      // takes on every navigation. It used to hand back the caller's literal by
      // identity; it now hands back core's record, and the freeze is what turns
      // the annotation habit (`opts.handled = true` in a hook) from a silent
      // cross-plugin channel into a `TypeError`.
      const router = createRouter(ROUTES);
      let seen: unknown;

      router.usePlugin(() => ({
        onTransitionSuccess(_toState, _fromState, received) {
          if (received !== undefined) {
            seen = received;
          }
        },
      }));

      await router.start("/home");

      const passedIn = { replace: true };

      await router.navigate("away", {}, {}, passedIn);

      expect(seen).not.toBe(passedIn);
      expect(Object.isFrozen(seen)).toBe(true);
      // CONTROL — the copy carries what the caller asked for, so `not.toBe`
      // above is not satisfied by an empty or absent container.
      expect((seen as Record<string, unknown>).replace).toBe(true);
    });
  });

  describe("doors that were already safe — the controls for the table", () => {
    it("nothing else in the sweep swaps", async () => {
      // ⚠ The slot is an ordinary one: no state of a route with a `:__proto__`
      // slot prints, so a match of its URL is refused (#3017).
      const router = createRouter(
        [
          parse(
            '{"name":"__proto__","path":"/p/:id","__proto__":{"pwned":"YES"}}',
          ) as never,
          { name: "away", path: "/away" },
        ],
        { queryParamsMode: "loose" },
      );
      const internals = getInternals(router);
      // ⚠ Two values: the parser makes them an array, which a merge takes as a
      // prototype. One value is a primitive, and the setter ignores it.
      const poison = "?__proto__=1&__proto__=2";

      await router.start(`/p/1${poison}`);

      const matched = internals.matchPath(
        `/p/9${poison}`,
        getPluginApi(router).getOptions(),
      );

      expect({
        getTree: swapsOnMerge(getPluginApi(router).getTree()),
        routeConfig: swapsOnMerge(getRoutesApi(router).get("__proto__")),
        matchedParams: swapsOnMerge(matched?.params),
        matchedSearch: swapsOnMerge(matched?.search),
        stateParams: swapsOnMerge(router.getState()?.params),
        stateSearch: swapsOnMerge(router.getState()?.search),
        transition: swapsOnMerge(router.getState()?.transition),
        navigator: swapsOnMerge(getNavigator(router)),
        lifecycleApi: swapsOnMerge(getLifecycleApi(router)),
        routesApi: swapsOnMerge(getRoutesApi(router)),
        error: swapsOnMerge(
          new RouterError("ROUTE_NOT_FOUND", parse(POISON) as never),
        ),
        errorJson: swapsOnMerge(
          new RouterError("ROUTE_NOT_FOUND", parse(POISON) as never).toJSON(),
        ),
      }).toStrictEqual({
        getTree: false,
        routeConfig: false,
        matchedParams: false,
        matchedSearch: false,
        stateParams: false,
        stateSearch: false,
        transition: false,
        navigator: false,
        lifecycleApi: false,
        routesApi: false,
        error: false,
        errorJson: false,
      });
    });
  });

  describe("forwardState — the pass-through that is sanitised anyway (#1986)", () => {
    // ⚑ The one PASS-THROUGH the rule was extended to. Core mints nothing here:
    // on the no-default fast path the seam hands back exactly the bags it was
    // given, so the poison is the caller's. What makes it worth a copy anyway is
    // that this is an INTERCEPTABLE door — a plugin author arrives at it through
    // the documented extension seam and merges its result — so core would be
    // handing a booby-trapped object to someone following the instructions.
    //
    // ⚠ The sibling pass-through, the plain `NavigationOptions` arc, is
    // deliberately NOT fixed: sanitising it puts a second read on `reload` and
    // `replace` below the read that already decided, and reds
    // `opts-read-once-1817` — a pin whose whole subject is that count.

    it("a poisoned params bag is sanitised, and is no longer the caller's object", () => {
      const router = createRouter(ROUTES);
      const bag = parse(POISON);
      const out = getPluginApi(router).forwardState(
        "home",
        bag as never,
        {} as never,
      );

      expect(swapsOnMerge(out.params)).toBe(false);
      expect(out.params).not.toBe(bag);
      expect(
        (out.params as Record<string, unknown>).kept,
        "the rest of the bag survives",
      ).toBe(1);
    });

    it("an INTERCEPTOR's `next()` hands back a clean bag — the shape this closes", () => {
      // ⚠ THE cell of this block, and the one the exit copy did not satisfy.
      // The door's own contract is about what it RETURNS, but the reported shape
      // is a plugin merging what `next()` handed IT — and the interceptor runs
      // inside the chain, so a sanitiser on the chain's result is too late.
      // Measured with only that one in place: the interceptor received a bag
      // that swapped its merge target, while the door's final answer was clean.
      const router = createRouter(ROUTES);
      const api = getPluginApi(router);
      const seen: Record<string, boolean> = {};

      api.addInterceptor("forwardState", (next, name, params, search) => {
        const result = next(name, params, search);

        seen.received = swapsOnMerge(result.params);
        // BOTH channels, at the inner point: the exit copy cleans the door's
        // answer either way, so only a reader INSIDE the chain discriminates.
        seen.receivedSearch = swapsOnMerge(result.search);

        // The documented idiom, verbatim from the issue.
        const merged = Object.assign({}, result.params, { extra: 1 });

        seen.mergeTarget = Object.getPrototypeOf(merged) !== Object.prototype;

        return { ...result, params: merged };
      });

      const out = api.forwardState(
        "home",
        parse(POISON) as never,
        parse(POISON) as never,
      );

      expect(seen).toStrictEqual({
        received: false,
        receivedSearch: false,
        mergeTarget: false,
      });
      expect(swapsOnMerge(out.params), "and the door's own answer too").toBe(
        false,
      );
    });

    it("the HREF door reaches the same seam, and is sanitised there too (#2087)", () => {
      // ⚠ The seam has TWO doors since #2087, and this table ENUMERATES rather
      // than derives — so the second one is a row, not a corollary of the first.
      // What makes it one: the href door carries its own terminal (literal, it
      // resolves no `forwardTo`), so "the navigate door sanitises" is a claim
      // about a different function.
      const router = createRouter(ROUTES);
      const seen: Record<string, boolean> = {};

      getPluginApi(router).addInterceptor(
        "forwardState",
        (next, name, params, search) => {
          const result = next(name, params, search);

          seen.received = swapsOnMerge(result.params);
          seen.receivedSearch = swapsOnMerge(result.search);

          return result;
        },
      );

      const href = router.buildPath(
        "home",
        parse(POISON) as Params,
        parse(POISON) as never,
      );

      expect(seen).toStrictEqual({ received: false, receivedSearch: false });
      // `kept` prints because the route declares no query and the default mode
      // is permissive; the unsafe key does not, which is this row's subject.
      expect(href).toBe("/home?kept=1");
      expect(href).not.toContain("__proto__");
    });

    it("the query channel too — both bags leave through the same door", () => {
      const router = createRouter(ROUTES);
      const bag = parse(POISON);
      const out = getPluginApi(router).forwardState(
        "home",
        {} as never,
        bag as never,
      );

      expect(swapsOnMerge(out.search)).toBe(false);
      expect(
        (out.search as Record<string, unknown>).kept,
        "the rest of the bag survives",
      ).toBe(1);
    });

    it("an interceptor's OWN poison does not leave the door either", () => {
      // ⚠ What the exit copy is for, and the only thing it is for: with the
      // INNER copy in place the fast path's result is already clean, so the
      // chain is the one remaining way for the key to appear. The two guard
      // different parties — the inner one protects everyone INSIDE the chain
      // from the caller, this one protects the door's published contract from
      // the chain — and removing either reds exactly one cell.
      const router = createRouter(ROUTES);
      const api = getPluginApi(router);

      api.addInterceptor("forwardState", (next, name, params, search) => {
        const result = next(name, params, search);

        return { ...result, params: parse(POISON) as never };
      });

      const out = api.forwardState("home", {} as never, {} as never);

      expect(swapsOnMerge(out.params)).toBe(false);
      expect(
        (out.params as Record<string, unknown>).kept,
        "the interceptor's other keys still ship",
      ).toBe(1);
    });

    it("poison MINTED inside the chain does not reach the interceptor outside it", () => {
      // ⚑ The seam BETWEEN links, which the exit copy cannot see: the outermost
      // interceptor's answer is what that copy cleans, so a bag an interceptor
      // mints for ITSELF used to pass to the interceptor outside it untouched.
      // Closed by wrapping the `next` each hop receives.
      const router = createRouter(ROUTES);
      const api = getPluginApi(router);
      const seen: Record<string, unknown> = {};

      // Registered FIRST, so INNERMOST under the LIFO onion — it mints the
      // poison, and the interceptor registered after it wraps it.
      api.addInterceptor("forwardState", (next, name, params, search) => ({
        ...next(name, params, search),
        params: parse(POISON) as never,
      }));

      api.addInterceptor("forwardState", (next, name, params, search) => {
        const result = next(name, params, search);

        seen.outerReceived = swapsOnMerge(result.params);
        seen.outerKept = (result.params as Record<string, unknown>).kept;

        // The documented idiom, one plugin away from the one that poisoned it.
        seen.mergeTarget =
          Object.getPrototypeOf(Object.assign({}, result.params)) !==
          Object.prototype;

        return result;
      });

      const out = api.forwardState("home", {} as never, {} as never);

      expect(seen).toStrictEqual({
        outerReceived: false,
        outerKept: 1,
        mergeTarget: false,
      });
      expect(swapsOnMerge(out.params), "and the door's own answer too").toBe(
        false,
      );
    });

    it("a hop's `next()` is a SNAPSHOT, so a second read cannot answer poisoned", () => {
      // ⚠ What makes the closure real rather than defeatable. Returning the
      // hop's own object when it reads clean leaves the interceptor outside it
      // reading an accessor a second time — the shape `proto-key-guarantee`
      // builds for the `name` and `params` slots of this same seam.
      const router = createRouter(ROUTES);
      const api = getPluginApi(router);
      const seen: Record<string, unknown> = {};

      api.addInterceptor("forwardState", (next, name, params, search) => {
        const result = next(name, params, search);
        let reads = 0;

        return {
          ...result,
          get params(): Params {
            return (++reads <= 1 ? {} : parse(POISON)) as Params;
          },
        };
      });

      api.addInterceptor("forwardState", (next, name, params, search) => {
        const result = next(name, params, search);

        seen.first = swapsOnMerge(result.params);
        seen.second = swapsOnMerge(result.params);

        return result;
      });

      api.forwardState("home", {} as never, {} as never);

      expect(seen).toStrictEqual({ first: false, second: false });
    });

    it("a hop may hand `next()` an absent slot without felling the chain", () => {
      // Both nullish arms of the hop sanitiser, on the two sources that reach
      // it: `params` absent from the namespace itself (the pass-through hands
      // back what it was given), and `search` nulled by the interceptor BELOW
      // this one — the namespace resolves that slot, so only a hop can empty it.
      const router = createRouter(ROUTES);
      const api = getPluginApi(router);
      const seen: Record<string, unknown> = {};

      api.addInterceptor("forwardState", (next, name, params, search) => ({
        ...next(name, params, search),
        search: null as never,
      }));

      api.addInterceptor("forwardState", (next, name, params, search) => {
        const result = next(name, params, search);

        seen.params = result.params;
        seen.search = result.search;

        return result;
      });

      const out = api.forwardState("home", undefined as never, {} as never);

      expect(seen).toStrictEqual({ params: undefined, search: null });
      expect(out.params, "and the door still normalises them").toStrictEqual(
        {},
      );
    });

    it("a CLEAN bag is still handed back BY IDENTITY — the gate, not a copy", () => {
      // This is the half that makes the fix affordable, and the reason it is a
      // cell rather than a comment: `withoutUnsafeKey` is gated on `hasOwn`, so
      // the common path pays one intrinsic read and copies nothing.
      //
      // ⚠ NOT because the seam is on the render path — it is not. Measured, the
      // doors that reach it are `navigate`, `matchPath`, `canNavigateTo`,
      // `buildNavigationState` and `start`; `isActiveRoute` and `buildPath` take
      // `canonicalize`'s LITERAL form and enter it zero times. This comment said
      // the opposite in three other places at once.
      const router = createRouter(ROUTES);
      const params = { id: "1" };
      const search = { tab: "a" };
      const out = getPluginApi(router).forwardState(
        "home",
        params as never,
        search as never,
      );

      expect(out.params).toBe(params);
      expect(out.search).toBe(search);
    });

    it("and it carries only ENUMERABLE own keys, as the entry rule says", () => {
      // ⚠ The descriptor walk sees more than `Object.keys` does, so without this
      // filter the copy would SMUGGLE IN a non-enumerable own key — turning
      // input the "own enumerable properties only" rule declares unsupported
      // into input that survives. The value-copy form it replaced could not:
      // `Object.keys` never offered the key in the first place.
      const router = createRouter(ROUTES);
      const bag = parse(POISON);

      Object.defineProperty(bag, "hidden", {
        enumerable: false,
        value: "H",
      });

      const out = getPluginApi(router).forwardState(
        "home",
        bag as never,
        {} as never,
      );

      expect(Object.hasOwn(out.params, "hidden")).toBe(false);
      expect(
        (out.params as Record<string, unknown>).kept,
        "the enumerable siblings still survive",
      ).toBe(1);
    });

    it("an absent channel slot still ANSWERS — the sanitiser is nullish-guarded", () => {
      // The sanitiser added a READ where the seam used to pass a slot through
      // untouched, so every shape that leaves a slot absent became a cryptic
      // `TypeError` from a frame the caller never named. Three reachable ones,
      // and the third goes through a public door:
      const router = createRouter(ROUTES);
      const api = getPluginApi(router);

      expect(() => api.forwardState("home", undefined as never)).not.toThrow();
      expect(() => api.forwardState("home", null as never)).not.toThrow();

      // A route codec that fills one channel and leaves the other absent.
      const decoded = createRouter([
        {
          name: "x",
          path: "/x/:id?kept",
          decodeParams: ({ search }: { search: unknown }) => ({ search }),
        },
      ] as never);

      expect(() =>
        getPluginApi(decoded).matchPath("/x/1?kept=2"),
      ).not.toThrow();

      decoded.dispose();
      router.dispose();
    });

    it("and an interceptor may null a slot without felling the door", () => {
      const router = createRouter(ROUTES);
      const api = getPluginApi(router);

      api.addInterceptor("forwardState", (next, name, params, search) => {
        const result = next(name, params, search);

        return { ...result, search: null as never };
      });

      expect(() =>
        api.forwardState("home", {} as never, {} as never),
      ).not.toThrow();

      router.dispose();
    });

    it("an ambient `Object.prototype` accessor does not fell a navigation", async () => {
      // REGRESSION GUARD, and it is about a MECHANISM rather than a shape.
      // Stripping the key by copying DESCRIPTORS is the obvious way to avoid
      // reading the caller's values, and it makes `Object.defineProperties` run
      // `ToPropertyDescriptor` — which asks `HasProperty` for `get` / `set` /
      // `value` / `writable`, names a data descriptor does not own. With an
      // ambient `Object.prototype.get` every such copy throws, and measured on
      // that form `navigate()` failed SILENTLY: the committed state did not
      // move and the `TypeError` surfaced only in the fire-and-forget log.
      //
      // This is the module's own threat model — an application extending
      // `Object.prototype` — so the cell pins the outcome rather than the
      // implementation.
      const router = createRouter([{ name: "r", path: "/r/:id" }] as never);

      await router.start("/r/0");

      const bag = parse('{"id":"2","__proto__":{"pwned":"YES"}}');

      Object.defineProperty(Object.prototype, "get", {
        value: () => "AMBIENT",
        configurable: true,
      });

      let landed: string | undefined;

      try {
        await router.navigate("r", bag as never);
        landed = router.getState()?.path;
      } finally {
        delete (Object.prototype as Record<string, unknown>).get;
      }

      // ⚠ Asserted OUTSIDE the polluted window. `expect` builds objects of its
      // own and reaches `Object.defineProperty`, so an assertion inside the try
      // fails on the ambient the cell installed -- the instrument reporting
      // itself rather than the router.
      expect(landed, "the navigation happened").toBe("/r/2");

      router.dispose();
    });

    it("an interceptor's partial result still survives the sanitiser", async () => {
      // ⚠ NOT a hypothetical shape. Measured through this seam: an interceptor
      // spreading a partial result leaves `undefined` in the slot, and the
      // sanitiser would throw on it — a new failure mode on a path that
      // survives today. The `params` half already had `?? EMPTY_PARAMS` and its
      // own pin in `forwardState.test.ts`; this is the query half.
      const router = createRouter(ROUTES);
      const api = getPluginApi(router);

      api.addInterceptor("forwardState", (next, name, params, search) => {
        const result = next(name, params, search);

        return { ...result, search: undefined as never };
      });

      expect(() =>
        api.forwardState("home", {} as never, {} as never),
      ).not.toThrow();
      expect(
        api.forwardState("home", {} as never, {} as never).search,
      ).toBeUndefined();

      await Promise.resolve();
    });
  });

  describe("the CARVE-OUTS, measured rather than skipped", () => {
    // ⚑ Found by a DEEP walk of every door's object graph, not from the issue's
    // list. The walk is what makes "every container-returning door" a
    // derivation instead of an enumeration, and what it added split cleanly
    // into the two shapes core does not MINT a container for:
    //
    //   PASS-THROUGH — the container is the CALLER's own object, identity
    //     intact, so core minted no swap primitive. ONE of the two is left that
    //     way: the plain `NavigationOptions` arc, where sanitising costs a
    //     second read of `reload` and `replace` below the read that already
    //     decided (`opts-read-once-1817` counts exactly those). `forwardState`
    //     was the other and is sanitised now (#1986) — see its own block above.
    //   LIVE STORE — the container IS core's mutable state, handed out through
    //     the internals handle whose entire purpose is that (`routeGetStore`,
    //     `dependenciesGetStore`). Withholding a key there withholds it from the
    //     router, not from a consumer.
    //
    // Both are stated so a later reader can disagree with the reason rather
    // than rediscover the door.

    it("the internals handle hands out the LIVE stores", () => {
      // `dependenciesGetStore()` / `routeGetStore()` return core's own mutable
      // objects — writing to them corrupts the router outright, which is a
      // larger licence than merging them. They are not copies made for a
      // caller, so there is nothing here to withhold from.
      const router = createRouter(ROUTES);

      getDependenciesApi(router).setAll(parse(POISON));

      const internals = getInternals(router);

      expect(swapsOnMerge(internals.dependenciesGetStore().dependencies)).toBe(
        true,
      );

      // ...and the COPY door beside it is the one that was fixed.
      expect(swapsOnMerge(getDependenciesApi(router).getAll())).toBe(false);
    });

    it("`getRouteConfig` still carries a route's `__proto__` custom field", () => {
      // #1788's carve-out, and its premise is "the record does not escape to a
      // MERGING consumer" — re-measured in the issue against all three shipped
      // consumers (`lifecycle-plugin`, `preload-plugin`, `search-schema-plugin`),
      // which read by key. That is a statement about in-repo plugins, not a
      // structural fact about third-party ones.
      const router = createRouter([
        parse('{"name":"home","path":"/home","__proto__":{"pwned":"YES"}}'),
      ] as never);

      expect(swapsOnMerge(getPluginApi(router).getRouteConfig("home"))).toBe(
        true,
      );
    });

    it("`state.context` still carries a plugin's `__proto__` namespace", async () => {
      // #1191 stores every namespace name as ordinary data, deliberately: the
      // record is a plugin's own and core does not merge it.
      //
      // ⚠ What this cell records is that the premise has a TRANSPORT.
      // `JSON.stringify(getState())` emits the name, a client `JSON.parse`
      // re-creates the own key, and the merge on the far side swaps — so "not a
      // container a consumer merges" is true of core and not of SSR. Left as it
      // stands because reversing #1191 is a decision about `claimContextNamespace`,
      // not about this door; the cell exists so the exemption cannot be mistaken
      // for a door nobody measured.
      const router = createRouter(ROUTES);
      const claim = getPluginApi(router).claimContextNamespace("__proto__");

      await router.start("/home");
      claim.write(router.getState()!, { pwned: "YES" });

      expect(swapsOnMerge(router.getState()?.context)).toBe(true);

      // The JSON hop is the point: `structuredClone` preserves the own key
      // without going through a string, so it does not model the SSR transport
      // this cell measures (serialize on the server, `JSON.parse` on the
      // client).
      const serialized = JSON.stringify(router.getState()?.context);
      const roundTripped = JSON.parse(serialized) as object;

      expect(swapsOnMerge(roundTripped)).toBe(true);
    });
  });

  describe("the LEVEL this closes, and the one above it", () => {
    it("the fix reaches a container and the bags core adopted, not a value held by reference", () => {
      // ⚑ The recurring failure this cell exists to prevent is not "the fix is
      // wrong" but "the fix is one level below the hole". So: the level closed
      // is the container a door RETURNS, and the options and route bags core
      // adopted below it are core's copies, which the same drop covers. A
      // dependency value is the caller's object, handed back by reference, and
      // it is NOT cleaned — all measured below at once.
      //
      // That is the same answer the pass-through carve-outs get, for the same
      // reason: core owns no copy there. Stated here so the boundary is a
      // measurement rather than an absence.
      const nested = parse('{"__proto__":{"pwned":"YES"},"id":"1"}');
      const router = createRouter(
        [{ name: "home", path: "/home", defaultParams: nested }] as never,
        { defaultParams: nested } as never,
        { svc: nested },
      );
      const options = getPluginApi(router).getOptions() as unknown as Record<
        string,
        unknown
      >;
      const routeConfig = getRoutesApi(router).get("home") as unknown as Record<
        string,
        unknown
      >;
      const all = getDependenciesApi(router).getAll() as Record<
        string,
        unknown
      >;

      expect({
        optionsTop: swapsOnMerge(options),
        dependenciesTop: swapsOnMerge(all),
        optionsDefaultParams: swapsOnMerge(options.defaultParams),
        routeDefaultParams: swapsOnMerge(routeConfig.defaultParams),
        dependencyValue: swapsOnMerge(all.svc),
      }).toStrictEqual({
        optionsTop: false,
        dependenciesTop: false,
        // ⚑ `options.defaultParams` is CORE's object since #2171, so the drop
        // that covers the top level covers it too — the exemption here was
        // "the bag is the caller's, not ours", and adoption retired it.
        optionsDefaultParams: false,
        // And the route-config half since #2172 — the same drop, at the
        // registration door and the update door both.
        routeDefaultParams: false,
        dependencyValue: true,
      });

      // ...and it is CORE's object now, not the caller's — the identity half of
      // the same retirement (#2171).
      expect(options.defaultParams).not.toBe(nested);
    });
  });

  describe("VECTOR 0 — the adversarial container battery, at the fixed doors", () => {
    // `hostileBags.ts`'s six shapes are the forms a caller-supplied bag
    // legitimately arrives in. The fix reads and copies caller-supplied objects,
    // so the battery belongs in the same commit rather than in a transcript.
    it("every shape passes the fixed doors clean, and none of them throws", () => {
      // ⚑ ONE assertion over a signature per shape, the form
      // `hostile-bags-battery.test.ts` argues for: an `it.each` branching on the
      // label puts a conditional inside a test, and a shape that silently
      // stopped being constructed would then pass by running nothing.
      const signature = CONTAINER_SHAPES.map(([label, wrap]) => {
        const bag = wrap({ kept: 1 });

        const optionsRouter = createRouter(
          [{ name: "home", path: "/home" }],
          bag as never,
        );
        const depsRouter = createRouter(
          [{ name: "home", path: "/home" }],
          {},
          bag,
        );

        const row = [
          label,
          swapsOnMerge(getPluginApi(optionsRouter).getOptions()),
          swapsOnMerge(getInternals(optionsRouter).getCloneState().options),
          swapsOnMerge(getInternals(depsRouter).getCloneState().dependencies),
          swapsOnMerge(getDependenciesApi(depsRouter).getAll()),
        ];

        optionsRouter.dispose();
        depsRouter.dispose();

        return row;
      });

      expect(signature).toStrictEqual(
        CONTAINER_SHAPES.map(([label]) => [label, false, false, false, false]),
      );
      // The battery must not have quietly emptied — a zero-row table compares
      // equal to a zero-row expectation.
      expect(signature.length).toBeGreaterThan(5);
    });

    it("a `__proto__` whose VALUE is a string is dropped too, though it never swapped", () => {
      // The battery's own poison shape carries `"from-the-wire"`, a STRING — and
      // the inherited setter ignores primitives, so that form was never a swap
      // primitive. The withholding is value-blind, exactly as `getAll`'s
      // unconditional delete is, and this cell says so rather than leaving a
      // reader to assume the drop is conditioned on the hazard.
      const router = createRouter(
        [{ name: "home", path: "/home" }],
        parse('{"kept":1,"__proto__":"from-the-wire"}') as never,
      );
      const options = getPluginApi(router).getOptions() as unknown as Record<
        string,
        unknown
      >;

      expect(Object.hasOwn(options, "__proto__")).toBe(false);
      expect(options.kept).toBe(1);
    });
  });

  describe("a NEW door cannot ship unclassified", () => {
    it("every public surface has exactly the members this table walked", () => {
      // The table above is a list, and a list cannot notice a fifth door. This
      // cell is what makes one answer the question: add a member to any surface
      // and it reds, so the author has to classify it — fixed, or carve-out with
      // a reason.
      const router = createRouter(ROUTES);
      const members = (surface: object): string[] =>
        Object.keys(surface).toSorted((a, b) => a.localeCompare(b));

      expect({
        routes: members(getRoutesApi(router)),
        dependencies: members(getDependenciesApi(router)),
        lifecycle: members(getLifecycleApi(router)),
        plugin: members(getPluginApi(router)),
        navigator: members(getNavigator(router)),
        internals: members(getInternals(router) as unknown as object),
      }).toStrictEqual({
        routes: [
          "add",
          "clear",
          "get",
          "has",
          "remove",
          "replace",
          "subscribeChanges",
          "update",
        ],
        dependencies: [
          "get",
          "getAll",
          "has",
          "remove",
          "reset",
          "set",
          "setAll",
        ],
        lifecycle: [
          "addActivateGuard",
          "addDeactivateGuard",
          "removeActivateGuard",
          "removeDeactivateGuard",
        ],
        plugin: [
          "addCheck",
          "addEventListener",
          "addInterceptor",
          "buildNavigationState",
          "buildPathResolved",
          "claimContextNamespace",
          "emitTransitionError",
          "extendRouter",
          "forwardState",
          "getAdoptedOrigins",
          "getDeclaredQueryNames",
          "getDependencyKeys",
          "getExternalGuardNames",
          "getForwardMap",
          "getOptions",
          "getResolvedLimits",
          "getRootPath",
          "getRouteConfig",
          "getTree",
          "getUrlParams",
          "logger",
          "makeState",
          "matchPath",
          "navigateToState",
          "setRootPath",
          "subscribeDiagnostic",
        ],
        navigator: [
          "canNavigateTo",
          "getState",
          "isActiveRoute",
          "isLeaveApproved",
          "navigate",
          "subscribe",
          "subscribeLeave",
        ],
        internals: [
          "addEventListener",
          "buildPathResolved",
          "buildStateResolved",
          "checks",
          "contextClaimRecords",
          "dependenciesGetStore",
          "emitTransitionError",
          "forwardState",
          "getAdoptedOrigins",
          "getCloneState",
          "getDeclaredQueryNames",
          "getMetaForState",
          "getOptions",
          "getRootPath",
          "getStateName",
          "getTree",
          "interceptors",
          "isDisposed",
          "isTransitioning",
          "logger",
          "makeState",
          "matchPath",
          "navigateToNotFound",
          "navigateToState",
          "port",
          // The revalidation twin of `navigateToNotFound` (#1981) — same shape,
          // same classification: it commits a hand-built state and hands back
          // what `systemCommit` committed, never the argument.
          "revalidateToNotFound",
          "routeGetStore",
          "routerExtensions",
          "setRootPath",
          "start",
          "subscribeDiagnostic",
          "systemCommit",
        ],
      });
    });
  });
});
