import { fc, test } from "@fast-check/vitest";
import { describe, expect, beforeAll, afterAll } from "vitest";

import { createRouter } from "@real-router/core";
import { getPluginApi } from "@real-router/core/api";

import { NUM_RUNS } from "./helpers";

import type { Route, Router, SearchParamValue, State } from "@real-router/core";

/**
 * RFC-4 M2 (#1548) + `defaultSearch` (#1549) — the STRUCTURAL anti-masker.
 *
 * Invariant (search ↔ path consistency): for ANY committed state whose query
 * values print as text, on a route without `encodeParams` — the domain this file
 * draws — the query reconstructed from `state.path` carries EXACTLY the defined
 * values in `state.search`. `state.path` faithfully encodes `state.search` — no
 * key the URL prints is missing from `state.search`, and no defined
 * `state.search` key is missing from the URL. Outside that domain the two can
 * part, and INVARIANTS makeState #6 says where.
 *
 * WHY THIS EXISTS: the CI e2e failure that motivated the `defaultSearch` work
 * was a `state.search` ↔ `state.path` DIVERGENCE — a state-commit path built
 * the URL from a different query bag than it committed to `state.search`
 * (`matchPath` rebuilt `state.path` from the raw matched query while committing
 * the recovered query to `state.search`). EVERY recovery unit test asserted
 * ONLY `state.search`, so the divergence hid; the e2e (which asserts the URL)
 * was the only thing that caught it. This property pins the two channels
 * together at the CORE level, across every state-producing path, so a future
 * regression in the pipeline's ⑤a (`buildURL` → `port.buildPath`, the navigate
 * path), in makeState's internal fallback
 * (`path: buildPath(name, mergedParams, mergedSearch)`, still used by every
 * entry point not yet migrated), in makeState's `defaultSearch` merge, or in the
 * `matchPath` URL rebuild can never again print one query while committing
 * another. (`buildPath`'s own default merge joined them in #1578 — block 8; the
 * measured map below records what each block actually kills.)
 *
 * DISCRIMINATING POWER — re-measured on the nav-pipeline milestone (independent
 * mutations, each applied and reverted; the previous map was written
 * before `navigate` moved onto `src/pipeline` and two of its four claims no
 * longer held). What each mutation actually kills:
 *
 *  | mutation                                                   | blocks red |
 *  |------------------------------------------------------------|------------|
 *  | `pipeline/buildURL` drops the query from `port.buildPath`   | 1, 2, 6    |
 *  | `makeState`'s path fallback drops `mergedSearch`            | 3          |
 *  | `matchPath`'s URL rebuild prints without the query          | 4, 7       |
 *  | `makeState` stops merging `defaultSearch`                   | 3, 5       |
 *  | `buildPath` stops merging `defaultSearch`                   | 8          |
 *  | `buildPath` skips its defaults when `search` is `undefined` | 8          |
 *  | a `loose` build skips a `search` key named like a path slot | 6          |
 *
 *  - blocks 1, 2 AND 6 (both navigate forms) now guard ONE builder — the
 *    pipeline's ⑤a. Block 2 used to sit with block 3: before the milestone the
 *    single-bag navigate reached its URL through makeState's internal fallback.
 *    It does not any more, so a `mergedSearch` regression is invisible to every
 *    navigate block and is pinned by block 3 alone.
 *  - block 3 is the only guard left on `makeState`'s own path build — the one
 *    still used by `canNavigateTo` / `isActiveRoute` and by direct plugin calls,
 *    i.e. by the seven entry points not yet on the pipeline.
 *  - blocks 4 and 7 guard the `matchPath` URL rebuild (the exact site of the e2e
 *    divergence — raw vs recovered query).
 *  - block 5 guards makeState's `defaultSearch` merge. Dropping buildPath's own
 *    merge used to kill nothing here (measured), because every block reached the
 *    URL through a state builder that merges the default itself and hands
 *    buildPath an explicit `search`, making buildPath's merge redundant on that
 *    path. That gap is what #1578 fell into — block 8 closes it by drawing the
 *    arm where NO state builder stands in front of buildPath, and both buildPath
 *    mutations above now die on it alone (measured: 1 failed / 420 passed).
 *    ⚠ No mutation in this set kills block 5 alone (both that reach it also reach
 *    block 3), so its unique contribution is the VALUE assertion (`state.search`
 *    equals the route default), not the consistency invariant. Mutations are not
 *    proof of redundancy; treat block 5 as the open end of this map.
 *
 * A `state.search`-only assertion (the masking shape the e2e exposed) survives
 * EVERY one of these mutations — this property is exactly what that shape could
 * not see.
 *
 * TOLERANCES (principled, none masking):
 *  - `numberFormat: "auto"` retypes `"1"`→`1` on the URL→State parse, so values
 *    are compared STRINGIFIED (a URL only ever carries strings).
 *  - `state.search` may retain an explicit `{k: undefined}` key that the URL
 *    (correctly) omits — the search channel is not undefined-stripped (an M2-era
 *    asymmetry orthogonal to this task). A URL cannot carry `undefined`, so the
 *    invariant is over DEFINED values only.
 *  - We parse the QUERY of `state.path` (not string-compare the whole path), so
 *    trailingSlash / path-encoding choices never false-fail. Generated values
 *    are URL-safe (`[a-zA-Z0-9_-]` + small ints), isolating the CONSISTENCY
 *    invariant from encoding correctness (covered by pathRoundtrip.properties).
 */

const ROUTES: Route[] = [
  { name: "home", path: "/" },
  // Pure query route with a query-channel default (page).
  {
    name: "search",
    path: "/search?q&page&sort",
    defaultSearch: { page: "1" },
  },
  // Mixed channels: `:id` on the path (defaultParams), `?ref` on the query
  // (defaultSearch) — the two channels must stay independent AND each stay in
  // step with the URL.
  {
    name: "item",
    path: "/item/:id?ref",
    defaultParams: { id: "0" },
    defaultSearch: { ref: "home" },
  },
  // A decoder that writes a declared `?tag` into the QUERY channel reproduces,
  // in bare core, the shape a plugin's forwardState injection produces
  // (persistent-params on start()): the injected key reaches `search` on the
  // matchPath rebuild, with no defaultParams pollution. Block 7 takes it as
  // written.
  {
    name: "tagged",
    path: "/tagged/:id?tag",
    decodeParams: ({ params }) => ({ params, search: { tag: "d" } }),
  },
  // The mirror of `tagged`: the SAME injection spelled into the path bag, which
  // the seam used to repair and now refuses.
  {
    name: "mis-tagged",
    path: "/mis-tagged/:id?tag",
    decodeParams: ({ params, search }) => ({
      params: { ...params, tag: "d" },
      search,
    }),
  },
];

/** URL-safe scalar: never needs percent-encoding, so router-encode and
 * URLSearchParams-decode agree trivially (isolates consistency from encoding). */
const arbVal = fc.oneof(
  fc.stringMatching(/^[a-zA-Z0-9_-]{1,12}$/),
  fc.integer({ min: 0, max: 9999 }),
);

/** Partial declared-query bag over {q, page, sort} — any subset present. */
const arbSearch = fc.record(
  { q: arbVal, page: arbVal, sort: arbVal },
  { requiredKeys: [] },
);

const arbId = fc.stringMatching(/^[a-zA-Z0-9_-]{1,10}$/);
const arbRefSearch = fc.record({ ref: arbVal }, { requiredKeys: [] });

/**
 * The query bag of `item` (`/item/:id?ref`), any subset present: `ref` is
 * declared, `id` is not and is named like the route's `:id` path slot (#2892),
 * and `extra` is declared nowhere. This router runs `loose`, which prints all
 * three.
 */
const arbItemSearch = fc.record(
  { ref: arbVal, id: arbVal, extra: arbVal },
  { requiredKeys: [] },
);

/** The declared query the URL string carries, decoded to strings. */
function urlQuery(path: string): Record<string, string> {
  const i = path.indexOf("?");

  if (i === -1) {
    return {};
  }

  const out: Record<string, string> = {};

  for (const [k, v] of new URLSearchParams(path.slice(i + 1))) {
    out[k] = v;
  }

  return out;
}

/** `state.search` restricted to defined values, stringified for URL comparison. */
function definedSearchAsStrings(state: State): Record<string, string> {
  const out: Record<string, string> = {};

  for (const key of Object.keys(state.search)) {
    // Every route here, and both decoders, put URL values in `search`.
    const value = state.search[key] as SearchParamValue | undefined;

    if (value !== undefined) {
      out[key] = String(value);
    }
  }

  return out;
}

/** THE invariant: the URL's query ≡ the committed `state.search` (defined). */
function assertSearchMatchesPath(state: State): void {
  expect(urlQuery(state.path)).toStrictEqual(definedSearchAsStrings(state));
}

describe("core/state — search ↔ path consistency (#1548/#1549)", () => {
  let router: Router;
  let pluginApi: ReturnType<typeof getPluginApi>;

  beforeAll(async () => {
    router = createRouter(ROUTES, {
      queryParams: { numberFormat: "auto" },
    } as never);
    pluginApi = getPluginApi(router);
    await router.start("/");
  });

  afterAll(() => {
    router.stop();
  });

  // 1. navigate via the explicit search arg — makeState commit + explicit search
  //    + defaultSearch merge. `reload` keeps each run an independent transition
  //    (no SAME_STATES on a repeated draw).
  test.prop([arbSearch], { numRuns: NUM_RUNS.standard })(
    "navigate(name, {}, search): committed state.path encodes state.search",
    async (search) => {
      const state = await router.navigate("search", {}, search, {
        reload: true,
      });

      assertSearchMatchesPath(state);
    },
  );

  // 2. The v1 single-bag form no longer produces a state at all: the always-on
  //    channel guard (#1572) rejects a declared query key riding the params bag
  //    with a SYNCHRONOUS TypeError, before any transition exists. This used to
  //    assert that stage ② routed such keys into `state.search` — the routing
  //    the nav-pipeline design removes in favour of the producer contract
  //    (RFC §4.3). Keeping the arm as a rejection property preserves what it was
  //    guarding: there is no way to commit a state whose path and search were
  //    built from differently-split bags, because this bag never reaches a
  //    builder.
  test.prop([arbSearch], { numRuns: NUM_RUNS.standard })(
    "navigate(name, searchInParamsBag): rejected by the channel guard, no state produced",
    async (search) => {
      // The guard is `undefined`-blind (#1550 / #1551): an `undefined` value is
      // absence, not a mis-channel, so only a DEFINED key trips it. An empty (or
      // all-`undefined`) bag is channel-correct by vacuity and still commits.
      const misChanneled = Object.values(search).some(
        (value) => value !== undefined,
      );

      if (misChanneled) {
        const before = router.getState();

        expect(() =>
          router.navigate("search", search, undefined, { reload: true }),
        ).toThrow(TypeError);

        expect(router.getState()).toBe(before);

        return;
      }

      const state = await router.navigate("search", search, undefined, {
        reload: true,
      });

      assertSearchMatchesPath(state);
    },
  );

  // 3. direct makeState (plugin API) — the pure state factory, no commit.
  test.prop([arbSearch], { numRuns: NUM_RUNS.standard })(
    "makeState(name, {}, search): state.path encodes state.search",
    (search) => {
      const state = pluginApi.makeState("search", {}, search);

      assertSearchMatchesPath(state);
    },
  );

  // 4. matchPath (URL→State rebuild) — the exact site of the e2e divergence.
  //    URL built manually from URL-safe values (decoupled from buildPath).
  test.prop([arbSearch], { numRuns: NUM_RUNS.standard })(
    "matchPath(url): rebuilt state.path encodes state.search",
    (search) => {
      const qs = Object.entries(search)
        .map(([k, v]) => `${k}=${v}`)
        .join("&");
      const url = qs ? `/search?${qs}` : "/search";

      const state = pluginApi.matchPath(url);

      expect(state).toBeDefined();

      assertSearchMatchesPath(state!);
    },
  );

  // 5. defaultSearch injection — no caller query at all. The query default must
  //    reach BOTH state.search AND state.path (the buildPath / makeState
  //    default-routing consistency). A default that lands in state.search but not
  //    in the URL fails here (and ONLY here — a search-only assert would pass).
  test.prop([fc.constant(null)], { numRuns: NUM_RUNS.fast })(
    "defaultSearch reaches state.search AND state.path together",
    () => {
      const state = pluginApi.makeState("search");

      expect(state.search).toStrictEqual({ page: "1" });

      assertSearchMatchesPath(state);
    },
  );

  // 6. mixed path-param + query-default route — the two channels stay independent
  //    and each stays in step with the URL, from both directions. The query bag
  //    may carry `id`, which the route uses for its path slot and does not
  //    declare: the URL prints it from the query channel, and the slot keeps
  //    its own value (#2892).
  test.prop([arbId, arbItemSearch], { numRuns: NUM_RUNS.standard })(
    "item(:id?ref): path param, query default and a query key named like the slot each stay in step with the URL",
    async (id, itemSearch) => {
      const state = await router.navigate("item", { id }, itemSearch, {
        reload: true,
      });
      // Every key drawn reaches the URL, `ref` filled by its default when the
      // draw has none.
      const drawnKeys = new Set(Object.keys({ ref: "home", ...itemSearch }));

      // Path param lives in state.params and never leaks into the query: an
      // `id` the URL's query carries is the caller's query value.
      expect(state.params).toStrictEqual({ id });
      expect(urlQuery(state.path).id).toBe(
        itemSearch.id === undefined ? undefined : String(itemSearch.id),
      );

      // ref: explicit wins over the default; absent → default "home". Either way
      // state.search and state.path agree.
      assertSearchMatchesPath(state);

      expect(new Set(Object.keys(urlQuery(state.path)))).toStrictEqual(
        drawnKeys,
      );

      // The URL direction: the same query parsed off a URL and printed back.
      const query = new URLSearchParams(
        Object.entries(itemSearch).map(([key, value]) => [key, String(value)]),
      ).toString();
      // An empty draw leaves a bare `?`, which parses as no query.
      const matched = pluginApi.matchPath(`/item/${id}?${query}`);

      expect(matched).toBeDefined();
      expect(matched!.params).toStrictEqual({ id });

      // `assertSearchMatchesPath` compares two halves of one state; the key
      // list ties them to the draw, so a key the parse drops is seen.
      assertSearchMatchesPath(matched!);

      expect(new Set(Object.keys(urlQuery(matched!.path)))).toStrictEqual(
        drawnKeys,
      );
    },
  );

  // Block 6 holds #2892 only while its draw carries `id` and `id` is a path
  // slot of `item` that `item` does not declare with `?`: a declared `?id`
  // prints in every mode, and a key named like no slot prints whether or not
  // a build skips slot names.
  test("block 6's route and draw keep `id` a query key named like `item`'s slot", async () => {
    expect(pluginApi.matchPath("/item/z")?.params).toStrictEqual({ id: "z" });
    // Under `default` an undeclared key is dropped and a declared one printed.
    expect(
      createRouter(ROUTES, { queryParamsMode: "default" }).buildPath(
        "item",
        { id: "z" },
        { id: "q" },
      ),
    ).toBe("/item/z?ref=home");

    const draws = await fc.sample(arbItemSearch, { numRuns: 100, seed: 1 });

    expect(draws.some((draw) => draw.id !== undefined)).toBe(true);
  });

  // 7. A decoder owns BOTH channels of its own route and must write each into
  //    its own slot. Spelled correctly, the injected key reaches state.search
  //    AND state.path; spelled into the path bag it is refused rather than
  //    repaired — the seam used to move it, which shipped a bag the decoder
  //    never wrote. Both arms in one block so the property cannot decay into
  //    "the happy shape works" while the refusal quietly stops firing.
  test.prop([arbId], { numRuns: NUM_RUNS.standard })(
    "matchPath: a decoder's own channels are taken as written, a mis-channelled one is refused",
    (id) => {
      const state = pluginApi.matchPath(`/tagged/${id}`);

      expect(state).toBeDefined();
      expect(state!.params).toStrictEqual({ id });
      expect(state!.search).toStrictEqual({ tag: "d" });

      assertSearchMatchesPath(state!);

      expect(() => pluginApi.matchPath(`/mis-tagged/${id}`)).toThrow(
        /`decodeParams`/,
      );
    },
  );

  // 8. The href a link renders and the URL a click commits are ONE string — the
  //    `buildPath` ↔ `navigate` agreement, drawn ACROSS the arm where the caller
  //    names no query channel at all (`fc.option(..., { nil: undefined })`).
  //    This is the block the map above was missing: blocks 1-7 all reach the URL
  //    through a state builder that merges `defaultSearch` itself and hands
  //    `buildPath` an explicit `search`, so `buildPath`'s own merge is redundant
  //    on every one of them — hence "kills none". A directly-called `buildPath`
  //    has no such builder in front of it, which is where #1578 lived: every
  //    adapter's `<Link to="x">` forwards an absent search prop verbatim, so the
  //    href dropped the route's query default while the click kept it.
  //    Verified mutationally: restoring the `search === undefined` skip fails
  //    this block on the `undefined` draw and no other block in the file.
  test.prop([arbId, fc.option(arbRefSearch, { nil: undefined })], {
    numRuns: NUM_RUNS.standard,
  })(
    "buildPath(name, params[, search]) prints the URL navigate commits for the same intent",
    async (id, refSearch) => {
      const committed = await router.navigate("item", { id }, refSearch, {
        reload: true,
      });

      expect(router.buildPath("item", { id }, refSearch)).toBe(committed.path);
    },
  );
});

/**
 * 9. The same agreement, with a plugin INJECTING (#2087).
 *
 * ⚑ Block 8 above runs on bare core — this file registers no interceptor there,
 * so it cannot reach the shape where the two injection seams sit on opposite
 * sides of the route-default merge. `search` on this route carries a
 * `defaultSearch`, and the default is the discriminator: without it both doors
 * agree whatever the seams do, and the property passes while blind.
 *
 * ⚠ The injector registers the one seam there is, which is what
 * `persistent-params` does.
 *
 * ⚠ **`state.search ⊆ matchPath(state.path).search` is NOT asserted here, and
 * the omission is measured rather than an oversight.** #2087 asks for it, and a
 * cell for it passes on every configuration this fixture can build. What broke
 * it needed a second seam below the route-default merge, so that a schema could
 * strip between the two; #1938 retired that seam, and the cell it called for
 * lives with the plugins as
 * `persistent-params-plugin/tests/functional/schema-governs-the-href-1938.test.ts`,
 * where two plugins can actually be stacked.
 */
describe("core/state — href equals destination with an injector (#2087)", () => {
  let router: Router;

  beforeAll(async () => {
    router = createRouter(ROUTES, {
      queryParams: { numberFormat: "auto" },
    } as never);

    const api = getPluginApi(router);

    // ⚠ The injected key is `page`, the one this route DEFAULTS. That is the
    // whole discriminator: on a key the route does not default, both sides of
    // the merge answer the same and the property passes while blind — measured,
    // injecting `sort` instead leaves the pre-#2087 door green on every draw.
    //
    // `{ page: stored, ...incoming }` is `mergeParams(stored, incoming)`: the
    // caller's own value wins, the stored one fills a slot left empty.
    api.addInterceptor("forwardState", (next, name, params, search) => {
      const forwarded = next(name, params, search);

      return {
        ...forwarded,
        search: { page: "stored", ...forwarded.search },
      };
    });

    await router.start("/");
  });

  afterAll(() => {
    router.stop();
  });

  test.prop([fc.option(arbSearch, { nil: undefined })], {
    numRuns: NUM_RUNS.standard,
  })(
    "buildPath prints the URL navigate commits, with the injection above the merge",
    async (search) => {
      const committed = await router.navigate("search", {}, search, {
        reload: true,
      });

      expect(router.buildPath("search", {}, search)).toBe(committed.path);
    },
  );
});
