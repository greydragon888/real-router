import { fc, test } from "@fast-check/vitest";
import { createRouter } from "@real-router/core";
import { getDependenciesApi } from "@real-router/core/api";
import { describe, expect, it } from "vitest";

import { validationPlugin } from "@real-router/validation-plugin";

import { NUM_RUNS } from "./helpers";

/**
 * `setAll` under `maxDependencies`, held to the record core stores (#2577).
 *
 * The plugin keeps no count of the bag: core asks it about each key the call
 * adds, before it stores the first (#3279). So the plugin refuses a bag exactly
 * when the record bare core would leave is over the limit, and a refused call
 * leaves the record as it was.
 *
 * ⚑ The record and the bag share six names, and a bag may hand `undefined`. An
 * overwritten key and an `undefined` one take no place, so a count of the bag's
 * own keys parts from core's on both; the reach anchor at the bottom counts them.
 */

type Bag = Record<string, unknown>;

const nameArbitrary = fc.constantFrom("a", "b", "c", "d", "e", "f");

const caseArbitrary: fc.Arbitrary<{
  readonly record: Bag;
  readonly bag: Bag;
  /** How many keys the limit leaves beside the record's. */
  readonly room: number;
}> = fc.record({
  record: fc.dictionary(nameArbitrary, fc.integer(), {
    maxKeys: 4,
    noNullPrototype: true,
  }),
  bag: fc.dictionary(
    nameArbitrary,
    fc.option(fc.integer(), { nil: undefined, freq: 2 }),
  ),
  room: fc.nat({ max: 3 }),
});

const ACCEPTED = "accepted";

const sizeOf = (bag: object): number => Object.keys(bag).length;

/** `setAll(bag)` over `record`, under `limit` with the plugin, or on bare core. */
function setAll(
  record: Bag,
  bag: Bag,
  limit?: number,
): { answer: string; left: Bag } {
  const router = createRouter<Bag>(
    [],
    {
      logger: { level: "none" },
      ...(limit !== undefined && { limits: { maxDependencies: limit } }),
    },
    { ...record },
  );
  const deps = getDependenciesApi(router);
  let answer = ACCEPTED;

  if (limit !== undefined) {
    router.usePlugin(validationPlugin());
  }

  try {
    deps.setAll(bag);
  } catch (error) {
    answer = (error as Error).message;
  }

  return { answer, left: { ...deps.getAll() } };
}

describe("setAll under maxDependencies, held to the record core stores (#2577)", () => {
  test.prop([caseArbitrary], { numRuns: NUM_RUNS.thorough })(
    "a bag is refused exactly when the record would outgrow the limit, and then nothing of it is stored",
    ({ record, bag, room }) => {
      const held = sizeOf(record);
      // `0` is the documented "no limit".
      const limit = held + room;
      const stored = setAll(record, bag).left;

      expect(setAll(record, bag, limit)).toStrictEqual(
        limit !== 0 && sizeOf(stored) > limit
          ? {
              answer: `[router.setDependencies] Dependency limit exceeded (${limit}). Current: ${held}, this batch adds at least ${room + 1}.`,
              left: record,
            }
          : { answer: ACCEPTED, left: stored },
      );
    },
  );

  it("the generator reaches both verdicts, and the bags a count of their keys gets wrong", async () => {
    const SAMPLES = 500;
    const reached = {
      refused: 0,
      fillsTheLimit: 0,
      overwritesPastTheLimit: 0,
      undefinedPastTheLimit: 0,
    };

    for (const { record, bag, room } of await fc.sample(caseArbitrary, {
      numRuns: SAMPLES,
      seed: 2577,
    })) {
      const limit = sizeOf(record) + room;
      const added = Object.keys(bag).filter((name) => !(name in record));
      const stored = added.filter((name) => bag[name] !== undefined).length;

      if (limit === 0) {
        continue;
      }

      reached.refused += Number(stored > room);
      reached.fillsTheLimit += Number(stored === room && stored > 0);
      reached.overwritesPastTheLimit += Number(
        stored <= room && sizeOf(bag) > room && added.length <= room,
      );
      reached.undefinedPastTheLimit += Number(
        stored <= room && added.length > room,
      );
    }

    for (const count of Object.values(reached)) {
      expect(count).toBeGreaterThanOrEqual(SAMPLES / 50);
    }
  });
});
