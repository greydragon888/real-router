import { fc, test } from "@fast-check/vitest";
import { createRouter } from "@real-router/core";
import { getLifecycleApi, getPluginApi } from "@real-router/core/api";
import { describe, expect } from "vitest";

import { persistentParamsPluginFactory } from "@real-router/persistent-params-plugin";

import {
  arbParamName,
  arbParamValue,
  arbQueryValue,
  arbStateValue,
  arbTwoDifferentParamNames,
  arbTwoDistinctValues,
  arbUnstorableValue,
  createStartedRouter,
  createStartedRouterWithDefaults,
  createStartedRouterWithSlot,
  nextId,
  NUM_RUNS,
  STORED,
} from "./helpers";

import type { Route, Router, State } from "@real-router/core";

// =============================================================================
// Persistence
// =============================================================================

describe("persistence: persistent param survives navigation to a different route", () => {
  test.prop([arbParamName, arbParamValue], { numRuns: NUM_RUNS.async })(
    "param set on routeA is present in routeB state without re-passing",
    async (paramName, paramValue) => {
      const router = await createStartedRouter([paramName]);

      const idA = nextId();
      const idB = nextId();

      await router.navigate("routeA", { id: idA }, { [paramName]: paramValue });
      await router.navigate("routeB", { id: idB });

      expect(router.getState()?.search[paramName]).toBe(paramValue);

      router.stop();
    },
  );

  test.prop([arbParamName, arbParamValue], { numRuns: NUM_RUNS.async })(
    "param persists across two consecutive cross-route navigations",
    async (paramName, paramValue) => {
      const router = await createStartedRouter([paramName]);

      const idA = nextId();
      const idB = nextId();
      const idC = nextId();

      await router.navigate("routeA", { id: idA }, { [paramName]: paramValue });
      await router.navigate("routeB", { id: idB });
      await router.navigate("routeC", { id: idC });

      expect(router.getState()?.search[paramName]).toBe(paramValue);

      router.stop();
    },
  );
});

// =============================================================================
// Override
// =============================================================================

describe("override: explicitly passed param overrides the stored persistent value", () => {
  test.prop([arbParamName, arbTwoDistinctValues], { numRuns: NUM_RUNS.async })(
    "explicit override value wins over previously stored value on the same navigation",
    async (paramName, [initialValue, overrideValue]) => {
      const router = await createStartedRouter([paramName]);

      const idA = nextId();
      const idB = nextId();

      await router.navigate(
        "routeA",
        { id: idA },
        { [paramName]: initialValue },
      );
      await router.navigate(
        "routeB",
        { id: idB },
        { [paramName]: overrideValue },
      );

      expect(router.getState()?.search[paramName]).toBe(overrideValue);

      router.stop();
    },
  );

  test.prop([arbParamName, arbTwoDistinctValues], { numRuns: NUM_RUNS.async })(
    "override value becomes the new persistent value for subsequent navigations",
    async (paramName, [initialValue, overrideValue]) => {
      const router = await createStartedRouter([paramName]);

      const idA = nextId();
      const idB = nextId();
      const idC = nextId();

      await router.navigate(
        "routeA",
        { id: idA },
        { [paramName]: initialValue },
      );
      await router.navigate(
        "routeB",
        { id: idB },
        { [paramName]: overrideValue },
      );
      await router.navigate("routeC", { id: idC });

      expect(router.getState()?.search[paramName]).toBe(overrideValue);

      router.stop();
    },
  );
});

// =============================================================================
// No-Clobber
// =============================================================================

describe("no-clobber: route path params are not modified by plugin injection", () => {
  test.prop([arbParamName, arbParamValue, arbStateValue], {
    numRuns: NUM_RUNS.async,
  })(
    "the destination route's params equal exactly what was passed, whatever state value `meta` holds",
    async (paramName, paramValue, appValue) => {
      const router = await createStartedRouter([paramName]);

      const idA = nextId();
      const idB = nextId();

      await router.navigate("routeA", { id: idA }, { [paramName]: paramValue });
      // `meta` is declared by no route: app-level data, any state value (#2939).
      await router.navigate("routeB", { id: idB, meta: appValue });

      expect(router.getState()?.params).toStrictEqual({
        id: idB,
        meta: appValue,
      });

      router.stop();
    },
  );

  test.prop([arbParamName, arbParamValue], { numRuns: NUM_RUNS.async })(
    "id param is always the explicitly passed value across multiple navigations",
    async (paramName, paramValue) => {
      const router = await createStartedRouter([paramName]);

      const idA = nextId();
      const idB = nextId();
      const idC = nextId();

      await router.navigate("routeA", { id: idA }, { [paramName]: paramValue });
      await router.navigate("routeB", { id: idB });
      await router.navigate("routeC", { id: idC });

      expect(router.getState()?.params.id).toBe(idC);

      router.stop();
    },
  );
});

// =============================================================================
// Scope
// =============================================================================

describe("scope: persistent params apply ONLY to params listed in plugin config", () => {
  test.prop([arbTwoDifferentParamNames, arbParamValue], {
    numRuns: NUM_RUNS.async,
  })(
    "param not in plugin config is not injected into subsequent navigations",
    async ([configuredName, unconfiguredName], paramValue) => {
      const router = await createStartedRouter([configuredName], "loose");

      const idA = nextId();
      const idB = nextId();

      const onA = await router.navigate(
        "routeA",
        { id: idA },
        { [unconfiguredName]: paramValue },
      );

      await router.navigate("routeB", { id: idB });

      // CONTROL — the untracked key committed, so it had a value to persist.
      expect(onA.search[unconfiguredName]).toBe(paramValue);
      // `search` is where an injection would land: the plugin writes no other
      // channel, so a `params` check here could not fail.
      expect(router.getState()?.search).not.toHaveProperty(unconfiguredName);

      router.stop();
    },
  );

  test.prop([arbTwoDifferentParamNames, arbParamValue, arbParamValue], {
    numRuns: NUM_RUNS.async,
  })(
    "configured param persists while unconfigured param is absent on next navigation",
    async (
      [configuredName, unconfiguredName],
      configuredValue,
      unconfiguredValue,
    ) => {
      const router = await createStartedRouter([configuredName], "loose");

      const idA = nextId();
      const idB = nextId();

      const onA = await router.navigate(
        "routeA",
        { id: idA },
        {
          [configuredName]: configuredValue,
          [unconfiguredName]: unconfiguredValue,
        },
      );

      await router.navigate("routeB", { id: idB });

      const state = router.getState();

      // CONTROL — the untracked key committed, so it had a value to persist.
      expect(onA.search[unconfiguredName]).toBe(unconfiguredValue);
      expect(state?.search[configuredName]).toBe(configuredValue);
      expect(state?.search).not.toHaveProperty(unconfiguredName);

      router.stop();
    },
  );
});

// =============================================================================
// Idempotency
// =============================================================================

describe("idempotency: double merge does not duplicate persistent params", () => {
  test.prop([arbParamName, arbParamValue], { numRuns: NUM_RUNS.async })(
    "buildPath with explicit param equals buildPath with implicit injection after persistence",
    async (paramName, paramValue) => {
      const router = await createStartedRouter([paramName]);

      const idA = nextId();
      const idB = nextId();

      await router.navigate("routeA", { id: idA }, { [paramName]: paramValue });

      const pathExplicit = router.buildPath("routeB", {
        id: idB,
        [paramName]: paramValue,
      });
      const pathImplicit = router.buildPath("routeB", { id: idB });

      expect(pathExplicit).toBe(pathImplicit);

      router.stop();
    },
  );

  test.prop([arbParamName, arbParamValue], { numRuns: NUM_RUNS.async })(
    "persistent param appears exactly once after multiple merge operations",
    async (paramName, paramValue) => {
      const router = await createStartedRouter([paramName]);

      const idA = nextId();
      const idB = nextId();
      const idC = nextId();

      await router.navigate("routeA", { id: idA }, { [paramName]: paramValue });
      await router.navigate("routeB", { id: idB });
      await router.navigate("routeC", { id: idC });

      const search = router.getState()?.search ?? {};
      const occurrences = Object.keys(search).filter((k) => k === paramName);

      expect(occurrences).toStrictEqual([paramName]);

      router.stop();
    },
  );
});

// =============================================================================
// Removal
// =============================================================================

describe("removal: an absent tracked key clears its stored value, and the key stays tracked", () => {
  test.prop([arbParamName, arbParamValue], { numRuns: NUM_RUNS.async })(
    "param set to undefined is absent on subsequent navigation",
    async (paramName, paramValue) => {
      const router = await createStartedRouter([paramName]);

      const idA = nextId();
      const idB = nextId();
      const idC = nextId();

      await router.navigate("routeA", { id: idA }, { [paramName]: paramValue });
      await router.navigate("routeB", { id: idB }, { [paramName]: undefined });
      await router.navigate("routeC", { id: idC });

      expect(router.getState()?.search).not.toHaveProperty(paramName);

      router.stop();
    },
  );

  // The key goes absent by an explicit `undefined` or by a commit past the
  // `forwardState` seam — `navigateToState`, the path of a history step. Either
  // clears the stored value, and the key comes back by a navigation that sets
  // it or by such a commit of a state that carries it (#3158).
  test.prop(
    [
      arbParamName,
      arbTwoDistinctValues,
      fc.constantFrom("commit", "removal"),
      fc.constantFrom("commit", "navigation"),
    ],
    { numRuns: NUM_RUNS.async },
  )(
    "a key made absent is cleared and stays tracked: the next value that commits is stored",
    async (paramName, [initialValue, laterValue], absence, comeback) => {
      const router = await createStartedRouter([paramName]);
      const api = getPluginApi(router);
      const commit = (state: State): Promise<State> =>
        api.navigateToState(
          api.makeState(state.name, state.params, state.search, state.path),
        );

      const recordedBefore = await router.navigate("routeB", { id: nextId() });
      const recordedWith = await router.navigate(
        "routeA",
        { id: nextId() },
        { [paramName]: initialValue },
      );

      if (absence === "commit") {
        await commit(recordedBefore);
      } else {
        await router.navigate(
          "routeB",
          { id: nextId() },
          { [paramName]: undefined },
        );
      }

      const cleared = await router.navigate("routeC", { id: nextId() });

      expect(
        cleared.search,
        "the absence clears the stored value",
      ).not.toHaveProperty(paramName);

      if (comeback === "commit") {
        await commit(recordedWith);
      } else {
        await router.navigate(
          "routeC",
          { id: nextId() },
          { [paramName]: laterValue },
        );
      }

      const next = await router.navigate("routeA", { id: nextId() });

      expect(next.search[paramName]).toBe(
        comeback === "commit" ? initialValue : laterValue,
      );

      router.stop();
    },
  );

  test.prop([arbParamName, arbParamValue], { numRuns: NUM_RUNS.async })(
    "a removal rejected by a guard does not drop the param (#803)",
    async (paramName, paramValue) => {
      const router = await createStartedRouter([paramName]);

      const idA = nextId();
      const idB = nextId();
      const idC = nextId();

      // persist the param
      await router.navigate("routeA", { id: idA }, { [paramName]: paramValue });

      // block routeB so the removal navigation is rejected by the guard
      getLifecycleApi(router).addActivateGuard("routeB", () => () => false);
      await router
        .navigate("routeB", { id: idB }, { [paramName]: undefined })
        .catch(() => {});

      // the rejected removal never committed — the param must still persist
      await router.navigate("routeC", { id: idC });

      expect(router.getState()?.search[paramName]).toBe(paramValue);

      router.stop();
    },
  );

  // Sibling of the #803 property above, on the axis it excludes: there the
  // removal never COMMITS, here a state commits that carries no channels at all.
  test.prop([arbParamName, arbParamValue], { numRuns: NUM_RUNS.async })(
    "a committed 404 is not a removal request (#1676)",
    async (paramName, paramValue) => {
      const router = await createStartedRouter([paramName]);

      const idA = nextId();
      const idC = nextId();

      // persist the param
      await router.navigate("routeA", { id: idA }, { [paramName]: paramValue });

      // the 404 commits with both channels empty — it matched no route, so it
      // declares none. Every core channel that commits one lands here: start()
      // on an unmatched path, a popstate onto a dead link, replace() dropping
      // the active route.
      router.navigateToNotFound("/nonexistent");

      await router.navigate("routeC", { id: idC });

      expect(router.getState()?.search[paramName]).toBe(paramValue);

      router.stop();
    },
  );
});

// =============================================================================
// Default Values
// =============================================================================

describe("default values: object config injects defaults before any explicit set", () => {
  test.prop([arbParamName, arbParamValue], { numRuns: NUM_RUNS.async })(
    "default value is present on first navigation without explicit param",
    async (paramName, defaultValue) => {
      const router = await createStartedRouterWithDefaults({
        [paramName]: defaultValue,
      });

      const idA = nextId();

      await router.navigate("routeA", { id: idA });

      expect(router.getState()?.search[paramName]).toBe(defaultValue);

      router.stop();
    },
  );

  test.prop([arbParamName, arbTwoDistinctValues], { numRuns: NUM_RUNS.async })(
    "explicit value overrides default and persists",
    async (paramName, [defaultValue, explicitValue]) => {
      const router = await createStartedRouterWithDefaults({
        [paramName]: defaultValue,
      });

      const idA = nextId();
      const idB = nextId();

      await router.navigate(
        "routeA",
        { id: idA },
        { [paramName]: explicitValue },
      );
      await router.navigate("routeB", { id: idB });

      expect(router.getState()?.search[paramName]).toBe(explicitValue);

      router.stop();
    },
  );
});

// =============================================================================
// Multi-Param
// =============================================================================

describe("multi-param: multiple persistent params coexist correctly", () => {
  test.prop([arbTwoDifferentParamNames, arbParamValue, arbParamValue], {
    numRuns: NUM_RUNS.async,
  })(
    "two persistent params both survive navigation",
    async ([param1, param2], value1, value2) => {
      const router = await createStartedRouter([param1, param2]);

      const idA = nextId();
      const idB = nextId();

      await router.navigate(
        "routeA",
        { id: idA },
        { [param1]: value1, [param2]: value2 },
      );
      await router.navigate("routeB", { id: idB });

      const search = router.getState()?.search ?? {};

      expect(search[param1]).toBe(value1);
      expect(search[param2]).toBe(value2);

      router.stop();
    },
  );

  test.prop([arbTwoDifferentParamNames, arbTwoDistinctValues, arbParamValue], {
    numRuns: NUM_RUNS.async,
  })(
    "overriding one param does not affect the other",
    async ([param1, param2], [val1Initial, val1Override], val2) => {
      const router = await createStartedRouter([param1, param2]);

      const idA = nextId();
      const idB = nextId();
      const idC = nextId();

      await router.navigate(
        "routeA",
        { id: idA },
        { [param1]: val1Initial, [param2]: val2 },
      );
      await router.navigate("routeB", { id: idB }, { [param1]: val1Override });
      await router.navigate("routeC", { id: idC });

      const search = router.getState()?.search ?? {};

      expect(search[param1]).toBe(val1Override);
      expect(search[param2]).toBe(val2);

      router.stop();
    },
  );
});

// =============================================================================
// Channel correctness (#1563)
// =============================================================================

describe("channel: persisted values ride the query channel, never the path bag", () => {
  // The `viaSearch` dimension is gone (#1572): it contrasted a params-bag write
  // against a search-bag one, and the params-bag arm is now refused outright for
  // a key the route declares with `?`. There is one channel left to set a
  // declared value through, so generating a boolean would generate the same
  // call twice.
  test.prop([arbParamName, arbParamValue], {
    numRuns: NUM_RUNS.async,
  })(
    "a value set through the query channel is committed to state.search only",
    async (paramName, paramValue) => {
      const router = await createStartedRouter([paramName]);

      const idA = nextId();
      const idB = nextId();

      await router.navigate("routeA", { id: idA }, { [paramName]: paramValue });
      await router.navigate("routeB", { id: idB });

      const state = router.getState();

      expect(state?.search[paramName]).toBe(paramValue);
      // The path bag carries the route's own params and nothing else — the
      // plugin declared this key as query and injects it there.
      expect(state?.params).toStrictEqual({ id: idB });

      router.stop();
    },
  );

  test.prop([arbParamName, arbParamValue], {
    numRuns: NUM_RUNS.async,
  })(
    "an undefined removal marker is honored on the query channel",
    async (paramName, paramValue) => {
      const router = await createStartedRouter([paramName]);

      const idA = nextId();
      const idB = nextId();
      const idC = nextId();

      await router.navigate("routeA", { id: idA }, { [paramName]: paramValue });

      const removal = await router.navigate(
        "routeB",
        { id: idB },
        { [paramName]: undefined },
      );

      // The marker must reach the URL build too — a plugin that reads removals
      // from one channel only drops the key from `search` while the built path
      // keeps re-injecting the stored value.
      expect(removal.search).not.toHaveProperty(paramName);
      expect(removal.path).not.toContain(`${paramName}=`);

      await router.navigate("routeC", { id: idC });

      const state = router.getState();

      expect(state?.search).not.toHaveProperty(paramName);
      expect(state?.params).not.toHaveProperty(paramName);

      router.stop();
    },
  );

  test.prop(
    [
      arbParamName,
      arbParamValue,
      fc.boolean(),
      fc.constantFrom("value", "removal", "reset"),
    ],
    { numRuns: NUM_RUNS.async },
  )(
    "a path slot named like a tracked key never feeds the stored value",
    async (paramName, slotValue, objectConfig, visit) => {
      // The slot owns the name on its route, so `state.params` carries it
      // there — the route's value, never the query one (#2939). "reset"
      // spells the slot `undefined` in the path bag: the slot takes its
      // default, and the stored value is not removed.
      const router = await createStartedRouterWithSlot(
        paramName,
        objectConfig ? { [paramName]: STORED } : [paramName],
      );

      await router.navigate(
        "slotted",
        { [paramName]: visit === "reset" ? undefined : slotValue },
        visit === "removal" ? { [paramName]: undefined } : {},
      );

      const next = await router.navigate("routeB", { id: nextId() });
      const expected = objectConfig && visit !== "removal" ? STORED : undefined;

      expect(next.search[paramName]).toBe(expected);
      expect(next.context.persistentParams?.[paramName]).toBe(expected);

      router.stop();
    },
  );
});

// =============================================================================
// Parity with bare core (#3159)
// =============================================================================

const PARITY_ROUTES: Route[] = [
  { name: "home", path: "/" },
  { name: "list", path: "/list" },
  { name: "about", path: "/about" },
];

/** Every combination of the four query formats. */
const arbQueryParams = fc.record({
  arrayFormat: fc.constantFrom("none", "brackets", "index", "comma"),
  booleanFormat: fc.constantFrom("none", "auto", "empty-true"),
  nullFormat: fc.constantFrom("default", "hidden"),
  numberFormat: fc.constantFrom("none", "auto"),
} as const);

/** A value with whether the plugin stores it: what a query string carries is stored. */
const arbTaggedValue = fc.oneof(
  arbQueryValue.map((value) => [value, true] as const),
  arbUnstorableValue.map((value) => [value, false] as const),
);

type QueryParamsOptions = NonNullable<
  NonNullable<Parameters<typeof createRouter>[1]>["queryParams"]
>;

function parityPair(queryParams: QueryParamsOptions): [Router, Router] {
  const bare = createRouter(PARITY_ROUTES, { queryParams });
  const withPlugin = createRouter(PARITY_ROUTES, { queryParams });

  withPlugin.usePlugin(persistentParamsPluginFactory(["lang"]));

  return [bare, withPlugin];
}

/** A settled navigation, comparable across the two routers. */
async function outcome(navigation: Promise<State>): Promise<object> {
  return navigation.then(
    (state) => ({ path: state.path, search: state.search }),
    (error: unknown) => {
      const { name, message } = error as Error;

      return { name, message, code: (error as { code?: unknown }).code };
    },
  );
}

const MISSING = Symbol("missing");

function carried(state: State): unknown {
  return Object.hasOwn(state.search, "lang") ? state.search.lang : MISSING;
}

/** A `<Link>` href, or the error building it raised. */
function href(router: Router, value: unknown): unknown {
  try {
    return router.buildPath("about", {}, { lang: value as never });
  } catch (error) {
    return { name: (error as Error).name, message: (error as Error).message };
  }
}

describe("parity: the plugin commits what bare core commits for a tracked key (#3159)", () => {
  test.prop([arbQueryParams, arbTaggedValue], { numRuns: NUM_RUNS.async })(
    "navigate() commits what bare core commits, or fails as it fails, and the next navigation carries the value only if it is stored",
    async (queryParams, [value, storable]) => {
      const [bare, router] = parityPair(queryParams);

      await bare.start("/list?lang=en");
      await router.start("/list?lang=en");

      expect(href(router, value)).toStrictEqual(href(bare, value));

      const expected = await outcome(
        bare.navigate("list", {}, { lang: value as never }),
      );
      const actual = await outcome(
        router.navigate("list", {}, { lang: value as never }),
      );

      expect(actual).toStrictEqual(expected);

      const next = await router.navigate("about");
      let survivor: unknown = MISSING;

      if (!("path" in expected)) {
        survivor = "en";
      } else if (storable) {
        survivor = value;
      }

      expect(carried(next)).toStrictEqual(survivor);

      bare.stop();
      router.stop();
    },
  );

  test.prop([arbQueryParams, arbQueryValue], { numRuns: NUM_RUNS.async })(
    "start() on the URL bare core prints for a value commits what bare core commits, and the next navigation carries what it parsed",
    async (queryParams, value) => {
      const [bare, router] = parityPair(queryParams);
      const url = bare.buildPath("list", {}, { lang: value });

      const landed = await bare.start(url);
      const actual = await outcome(router.start(url));

      expect(actual).toStrictEqual({
        path: landed.path,
        search: landed.search,
      });

      const next = await router.navigate("about");

      expect(carried(next)).toStrictEqual(carried(landed));

      bare.stop();
      router.stop();
    },
  );
});

// =============================================================================
// State context
// =============================================================================

const SESSION_KEYS = ["lang", "theme"];

interface SessionStep {
  route: string;
  lang: { value: unknown } | undefined;
  untracked: boolean;
}

/**
 * One navigation of a session. The tracked `lang` gets a value a query string
 * carries, a value only code passes (a removal among them), or nothing at all;
 * an untracked key rides along under `queryParamsMode: "loose"`, and the
 * route's own `id` is fresh every time, so no step is refused as SAME_STATES.
 */
const arbSessionStep: fc.Arbitrary<SessionStep> = fc.record({
  route: fc.constantFrom("routeA", "routeB", "routeC"),
  lang: fc.option(
    fc.oneof(arbQueryValue, arbUnstorableValue).map((value) => ({ value })),
    { nil: undefined },
  ),
  untracked: fc.boolean(),
});

/** Runs a session and hands every committed state to `check`. */
async function runSession(
  steps: readonly SessionStep[],
  check: (state: State) => void,
): Promise<void> {
  const router = await createStartedRouter(SESSION_KEYS, "loose");

  for (const step of steps) {
    const search: Record<string, unknown> = {};

    if (step.lang) {
      search.lang = step.lang.value;
    }

    if (step.untracked) {
      search.other = "x";
    }

    const state = await router
      .navigate(step.route, { id: nextId() }, search as never)
      .catch(() => undefined);

    if (state) {
      check(state);
    }
  }

  router.stop();
}

describe("state context: state.context.persistentParams is the stored snapshot (#3159)", () => {
  test.prop([fc.array(arbSessionStep, { minLength: 1, maxLength: 6 })], {
    numRuns: NUM_RUNS.async,
  })(
    "after every commit the snapshot is published and holds the tracked keys alone",
    async (steps) => {
      await runSession(steps, (state) => {
        const published = state.context.persistentParams;

        expect(published).toBeDefined();

        for (const key of Object.keys(published ?? {})) {
          expect(SESSION_KEYS).toContain(key);
        }
      });
    },
  );

  test.prop([fc.array(arbSessionStep, { minLength: 1, maxLength: 6 })], {
    numRuns: NUM_RUNS.async,
  })(
    "every value the snapshot holds is in state.search under its key, as an equal value",
    async (steps) => {
      await runSession(steps, (state) => {
        for (const [key, value] of Object.entries(
          state.context.persistentParams ?? {},
        )) {
          if (value !== undefined) {
            expect(state.search[key]).toStrictEqual(value);
          }
        }
      });
    },
  );
});
