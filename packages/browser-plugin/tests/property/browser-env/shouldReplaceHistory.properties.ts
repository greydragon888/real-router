import { fc, test } from "@fast-check/vitest";

import { shouldReplaceHistory } from "../../../src/browser-env";
import { NUM_RUNS, arbNavigationOptions, arbState } from "./helpers";

import type { NavigationOptions, State } from "@real-router/core";

describe("shouldReplaceHistory Properties", () => {
  describe("replace: true — always returns true", () => {
    test.prop([arbState, fc.option(arbState, { nil: undefined })], {
      numRuns: NUM_RUNS.standard,
    })(
      "navOptions.replace === true forces replaceState",
      (toState: State, fromState: State | undefined) => {
        const navOptions: NavigationOptions = { replace: true };

        expect(shouldReplaceHistory(navOptions, toState, fromState)).toBe(true);
      },
    );
  });

  describe("fromState === undefined — always returns true", () => {
    test.prop([arbNavigationOptions, arbState], {
      numRuns: NUM_RUNS.standard,
    })(
      "first navigation (no fromState) forces replaceState",
      (navOptions: NavigationOptions, toState: State) => {
        const optsWithoutReplace: NavigationOptions = {
          ...navOptions,
          replace: undefined,
        };

        expect(
          shouldReplaceHistory(optsWithoutReplace, toState, undefined),
        ).toBe(true);
      },
    );
  });

  describe("reload && same path — returns true", () => {
    test.prop([arbState], { numRuns: NUM_RUNS.standard })(
      "reload to same state forces replaceState",
      (state: State) => {
        const navOptions: NavigationOptions = {
          replace: false,
          reload: true,
        };

        expect(shouldReplaceHistory(navOptions, state, state)).toBe(true);
      },
    );
  });

  describe("normal navigation — returns false", () => {
    test.prop([arbState, arbState], { numRuns: NUM_RUNS.standard })(
      "non-replace, non-reload, another path returns false",
      (toState: State, fromState: State) => {
        fc.pre(toState.path !== fromState.path);

        const navOptions: NavigationOptions = {
          replace: false,
          reload: false,
        };

        expect(shouldReplaceHistory(navOptions, toState, fromState)).toBe(
          false,
        );
      },
    );

    test.prop([arbState], { numRuns: NUM_RUNS.standard })(
      "non-replace, non-reload, the page shown returns false",
      (state: State) => {
        expect(shouldReplaceHistory({}, state, state)).toBe(false);
      },
    );
  });

  describe("another page of the URL (#3320) — returns true", () => {
    test.prop([arbState, arbState], { numRuns: NUM_RUNS.standard })(
      "the same path under another name returns true",
      (toState: State, { name }: State) => {
        fc.pre(toState.name !== name);

        expect(shouldReplaceHistory({}, toState, { ...toState, name })).toBe(
          true,
        );
      },
    );
  });

  describe("G4: domain completeness — never throws for any valid input", () => {
    test.prop(
      [arbNavigationOptions, arbState, fc.option(arbState, { nil: undefined })],
      { numRuns: NUM_RUNS.standard },
    )(
      "returns boolean for all (replace, reload, fromState) combinations",
      (
        navOptions: NavigationOptions,
        toState: State,
        fromState: State | undefined,
      ) => {
        const result = shouldReplaceHistory(navOptions, toState, fromState);

        expect(typeof result).toBe("boolean");
      },
    );

    test.prop(
      [
        fc.record({
          replace: fc.constantFrom(true, false, undefined),
          reload: fc.constantFrom(true, false, undefined),
        }),
        arbState,
      ],
      { numRuns: NUM_RUNS.standard },
    )(
      "fromState=undefined never crashes regardless of replace/reload values",
      (navOptions: NavigationOptions, toState: State) => {
        const result = shouldReplaceHistory(navOptions, toState, undefined);

        expect(typeof result).toBe("boolean");
      },
    );
  });
});
