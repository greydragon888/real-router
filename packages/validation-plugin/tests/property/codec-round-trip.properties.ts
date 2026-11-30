import { fc, test } from "@fast-check/vitest";
import { createRouter } from "@real-router/core";
import { getPluginApi } from "@real-router/core/api";
import { describe, expect } from "vitest";

import { NUM_RUNS } from "./helpers";
import { validationPlugin } from "../../src";

import type {
  ParamsSearch,
  QueryParamsOptions,
  Route,
  SearchParams,
} from "@real-router/core";

/**
 * Class guard for #3037: a codec that undoes itself is never blamed for what
 * the query format does to a value.
 *
 * The values are the ones the format either prints faithfully or erases whole,
 * under every array and null format: short strings, lists of them, the empty
 * list and `null`. The format's loss is then exactly the set of keys a reload
 * of the link's URL lacks, and every warning about it names the format.
 *
 * ⚠ A list holding `null` beside a value is left out: under
 * `nullFormat: "hidden"` or `arrayFormat: "comma"` the format drops the `null`
 * and prints the rest, a change rather than an erasure, which the diagnostic
 * still reports as the codec's.
 */

const passThrough = (channels: ParamsSearch): ParamsSearch => channels;

const ROUTES: Route[] = [
  { name: "home", path: "/home" },
  {
    name: "picked",
    path: "/picked?a&b&c",
    encodeParams: passThrough,
    decodeParams: passThrough,
  },
];

const arbFormat: fc.Arbitrary<QueryParamsOptions> = fc.record(
  {
    arrayFormat: fc.constantFrom("none", "brackets", "index", "comma"),
    nullFormat: fc.constantFrom("default", "hidden"),
  },
  { requiredKeys: [] },
);

const arbWord = fc.stringMatching(/^[a-z]{1,3}$/);

const arbValue = fc.oneof(
  arbWord,
  fc.array(arbWord, { maxLength: 3 }),
  fc.constant(null),
);

const arbSearch: fc.Arbitrary<SearchParams> = fc.record(
  { a: arbValue, b: arbValue, c: arbValue },
  { requiredKeys: [] },
);

/** The key a warning about the format's loss names. */
function erasedKey(message: string): string | undefined {
  return /the query format prints no key for the value of "([^"]+)"/u.exec(
    message,
  )?.[1];
}

describe("codec round-trip diagnostic, a codec that undoes itself (#3037)", () => {
  test.prop([arbFormat, arbSearch], { numRuns: NUM_RUNS.thorough })(
    "names the format for exactly the keys a reload lacks, and never the codec",
    async (queryParams, search) => {
      const warnings: string[] = [];
      const router = createRouter(ROUTES, {
        queryParams,
        logger: {
          level: "none",
          callbackIgnoresLevel: true,
          callback: (_level, _channel, message) => {
            warnings.push(message);
          },
        },
      });

      router.usePlugin(validationPlugin());
      await router.start("/home");

      const state = await router.navigate("picked", {}, search);
      const back = getPluginApi(router).matchPath(state.path)?.search ?? {};
      const lost = Object.keys(search)
        .filter((key) => !Object.hasOwn(back, key))
        .toSorted((left, right) => left.localeCompare(right));
      const named = warnings.map((message) => erasedKey(message));
      const erased = named
        .filter((key) => key !== undefined)
        .toSorted((left, right) => left.localeCompare(right));

      // Every warning names the format, never the codec, and for exactly the
      // keys a reload lacks.
      expect(erased).toHaveLength(named.length);
      expect(erased).toStrictEqual(lost);

      router.dispose();
    },
  );
});
