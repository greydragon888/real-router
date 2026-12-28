import { fc, test } from "@fast-check/vitest";
import { describe, expect } from "vitest";

import { createRouteEnterGate } from "../../src/createRouteEnterGate.js";

import type { State } from "@real-router/core";

// Pure over name / transition.from / transition identity — structural fakes.
const mkState = (name: string, from?: string): State =>
  ({ name, transition: { from } }) as unknown as State;

const PURE_RUNS = 1000;

const arbName = fc.string({ minLength: 1, maxLength: 8 });

describe("createRouteEnterGate — properties", () => {
  test.prop(
    [
      arbName,
      fc.array(fc.record({ again: fc.boolean(), hasPrev: fc.boolean() }), {
        minLength: 1,
        maxLength: 12,
      }),
    ],
    { numRuns: PURE_RUNS },
  )(
    "one transition dispatches once across N consecutive calls, for the state it came with first and as soon as that has a previousRoute; its state again (StrictMode) and a new state that keeps it (replace()) do not dispatch",
    (name, calls) => {
      const gate = createRouteEnterGate();
      // from !== name so the same-route arm never fires
      const route = mkState(name, `${name}~from`);
      const previousRoute = mkState("prev");
      const states = calls.map(({ again }) => (again ? route : { ...route }));

      const dispatched = calls.map(({ hasPrev }, index) =>
        Boolean(gate(states[index], hasPrev ? previousRoute : undefined, true)),
      );

      const due = calls.findIndex(
        ({ hasPrev }, index) => hasPrev && states[index] === states[0],
      );

      expect(dispatched).toStrictEqual(calls.map((_, index) => index === due));
    },
  );

  test.prop(
    [
      fc.array(
        fc.record({
          name: fc.string({ minLength: 1, maxLength: 6 }),
          from: fc.option(fc.string({ maxLength: 6 }), { nil: undefined }),
          hasPrev: fc.boolean(),
          skipSameRoute: fc.boolean(),
        }),
        { maxLength: 20 },
      ),
    ],
    { numRuns: PURE_RUNS },
  )(
    "a dispatch implies transition.from is truthy AND previousRoute is present (and, under skipSameRoute, from !== name)",
    (calls) => {
      const gate = createRouteEnterGate();

      for (const call of calls) {
        // fresh reference per call → the dedupe arm never masks the guards
        const route = mkState(call.name, call.from);
        const previousRoute = call.hasPrev ? mkState("prev") : undefined;

        const result = gate(route, previousRoute, call.skipSameRoute);

        if (result !== null) {
          expect(Boolean(route.transition.from)).toBe(true);
          expect(previousRoute).toBeDefined();

          if (call.skipSameRoute) {
            expect(route.transition.from).not.toBe(route.name);
          }
        }
      }
    },
  );
});
