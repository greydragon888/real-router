import {
  describe,
  beforeEach,
  afterEach,
  it,
  expect,
  expectTypeOf,
} from "vitest";

import { createRouter, errorCodes } from "@real-router/core";
import { getDependenciesApi, getPluginApi } from "@real-router/core/api";

import { createTestRouter } from "../helpers";

import type { Router, Options } from "@real-router/core";

let router: Router;

/**
 * Writes into the `slot` of a router built without it, then navigates another
 * such router to its default (#2837). Returns what each cell asserts, so the
 * assertions stay inline in the cells.
 */
async function writeIntoAbsentSlot(slot: "defaultParams" | "defaultSearch") {
  const routes = [
    { name: "home", path: "/home" },
    { name: "other", path: "/other" },
  ];
  const writer = createRouter(routes);
  const other = createRouter(routes, { defaultRoute: "home" });
  const bag = getPluginApi(writer).getOptions()[slot] as Record<
    string,
    unknown
  >;
  // The CONTROL, taken before the write: the bag is an object, and it is the
  // one the other router reads. Without it a write into a bag the other router
  // never reads would pass the outcome check below by construction.
  const read = {
    kind: typeof bag,
    sharedWithOther: getPluginApi(other).getOptions()[slot] === bag,
  };
  // The write is outside any `expect`, so the outcome below is measured even
  // where nothing asserts the refusal.
  let refused: unknown;

  try {
    bag.tab = "x";
  } catch (error) {
    refused = error;
  }

  try {
    await other.start("/other");
    const { path, params, search } = await other.navigateToDefault();

    return { read, refused, landed: { path, params, search } };
  } finally {
    // A write that lands must not outlive the cell that measured it.
    Reflect.deleteProperty(bag, "tab");
    writer.stop();
    other.stop();
  }
}

describe("core/options", () => {
  beforeEach(() => {
    router = createTestRouter();
  });

  afterEach(() => {
    router.stop();
  });

  describe("getOptions", () => {
    it("should return constructor-provided value", () => {
      const customRouter = createTestRouter({ trailingSlash: "always" });

      expect(getPluginApi(customRouter).getOptions().trailingSlash).toBe(
        "always",
      );

      customRouter.stop();
    });

    // 🔴 CRITICAL: Performance - same frozen object every call
    it("should return the same frozen object on each call", () => {
      const opts1 = getPluginApi(router).getOptions();
      const opts2 = getPluginApi(router).getOptions();

      // Same frozen object (performance optimization)
      expect(opts1).toBe(opts2);
      // Object is frozen
      expect(Object.isFrozen(opts1)).toBe(true);
    });

    // 🔴 CRITICAL: Isolation - mutations throw TypeError
    it("should throw when attempting to mutate returned object", () => {
      const opts = getPluginApi(router).getOptions();

      // Mutations should throw in strict mode (Vitest runs in strict mode)
      expect(() => {
        opts.allowNotFound = !opts.allowNotFound;
      }).toThrow(TypeError);

      expect(() => {
        opts.trailingSlash = "always";
      }).toThrow(TypeError);

      expect(() => {
        opts.defaultRoute = "mutated";
      }).toThrow(TypeError);
    });

    // 🔴 CRITICAL: the bags core adopts are frozen too; queryParams is not
    it("freezes the options and the bags it adopts, and leaves the caller's bags alone", () => {
      // #2171 retired the one-level copy model (#1958 / #1832) for the bags core
      // HOLDS — `defaultParams`, `defaultSearch`, `limits` are adopted at the
      // construction boundary. `queryParams` deliberately stays the caller's
      // object: the snapshot behind it carries the four declared names only, so
      // handing it back here would delete the unknown-key report
      // `@real-router/validation-plugin` raises for a mis-spelled field
      // (measured). Its clone-time RE-READ is what #2171 retired instead.
      const queryParams = { arrayFormat: "brackets" as const };
      const defaultParams = { id: "123" };
      const customRouter = createTestRouter({ defaultParams, queryParams });

      const opts = getPluginApi(customRouter).getOptions();

      expect(Object.isFrozen(opts)).toBe(true);
      expect(() => {
        (opts as { defaultParams?: unknown }).defaultParams = {};
      }).toThrow(TypeError);

      // Identity, and it is the whole cell: equal CONTENT would hold for a core
      // that kept the handle, so only identity separates adoption from aliasing.
      expect(opts.defaultParams).not.toBe(defaultParams);
      expect(opts.defaultParams).toStrictEqual(defaultParams);
      expect(Object.isFrozen(opts.defaultParams)).toBe(true);

      // …and the slot that stays aliased, asserted in the same breath so the
      // asymmetry is a stated choice rather than a gap.
      expect(opts.queryParams).toBe(queryParams);

      // Core froze its own copy; the caller's originals stay the caller's —
      // adoption is a copy, never a freeze of somebody else's object, which is
      // the half of #1832 that SURVIVES the retirement of its one-level model.
      expect(Object.isFrozen(queryParams)).toBe(false);
      expect(Object.isFrozen(defaultParams)).toBe(false);

      customRouter.stop();
    });

    // An ABSENT slot is filled with core's own default, which every router built
    // without that slot shares (#2837). A write into it is refused as a write
    // into an adopted bag is, so it cannot move another router's default.
    // Two STANDALONE cells, for the reason the `queryParams` format cells below
    // give: a list can be emptied without a cell going red.
    it("a write into an absent defaultParams is refused and moves no router's default", async () => {
      const { read, refused, landed } =
        await writeIntoAbsentSlot("defaultParams");

      expect(read).toStrictEqual({ kind: "object", sharedWithOther: true });
      expect(refused).toBeInstanceOf(TypeError);
      expect(landed).toStrictEqual({ path: "/home", params: {}, search: {} });
    });

    it("a write into an absent defaultSearch is refused and moves no router's default", async () => {
      const { read, refused, landed } =
        await writeIntoAbsentSlot("defaultSearch");

      expect(read).toStrictEqual({ kind: "object", sharedWithOther: true });
      expect(refused).toBeInstanceOf(TypeError);
      expect(landed).toStrictEqual({ path: "/home", params: {}, search: {} });
    });

    // CLASS GUARD (#2837): the set is what the door hands back, not a list, so a
    // plain-object default added later is judged too. `Object.isFrozen` asks
    // about the object alone: a frozen `Map`, or a bag holding an array, passes
    // while its contents still move.
    it("a router built without options hands back only frozen objects", () => {
      const plainRouter = createRouter([{ name: "test", path: "/test" }]);
      const opts = getPluginApi(plainRouter).getOptions();
      const objects = Object.entries(opts).filter(
        ([, value]) => typeof value === "object" && value !== null,
      );

      expect(objects.map(([name]) => name)).toStrictEqual(
        expect.arrayContaining([
          "defaultParams",
          "defaultSearch",
          "queryParams",
        ]),
      );
      expect(
        objects.filter(([, value]) => !Object.isFrozen(value)).map(([n]) => n),
      ).toStrictEqual([]);

      plainRouter.stop();
    });

    // ⚑ Why the freeze stops at core's own level (#1832): while it DID reach
    // down, the guarantee was illusory for the idiomatic shape. An array inside
    // a frozen bag was never itself frozen, so a `push` moved what the router
    // navigates to — and moved it for every router built from that one bag.
    it("an array inside the caller's bag moves what the router navigates to", async () => {
      const tags = ["x"];
      const first = createRouter([{ name: "u", path: "/u?tags" }], {
        defaultRoute: "u",
        defaultSearch: { tags },
      });
      const second = createRouter([{ name: "u", path: "/u?tags" }], {
        defaultRoute: "u",
        defaultSearch: { tags },
      });

      await first.start("/u");
      await second.start("/u");

      const before = await first.navigateToDefault();

      expect(before.path).toBe("/u?tags=x");

      tags.push("y");

      const afterFirst = await first.navigateToDefault();
      const afterSecond = await second.navigateToDefault();

      expect(afterFirst.path).toBe("/u?tags=x&tags=y");
      expect(afterSecond.path).toBe("/u?tags=x&tags=y");

      first.dispose();
      second.dispose();
    });

    // ⚑ The INVERSE of what this cell pinned until #2171, and it is here in
    // that form on purpose: a retired behaviour has to stay pinned, or the
    // retirement reverts without a single test going red. Until #2145,
    // `defaultParams` had no snapshot behind it and the bag the router read
    // at navigation time was the caller's own — measured, a write after
    // construction moved the route from `/u/1` to `/u/999`.
    //
    // ⚠ A null-prototype carrier deliberately, and not for exotic value: it
    // is what `Object.create(null)` configs and `JSON.parse`-shaped data
    // actually carry, and it is the shape #1961's plain-literal
    // reproduction missed.
    it("a defaultParams bag is ADOPTED, so a later write is ignored", async () => {
      const nullProto = Object.assign(
        Object.create(null) as Record<string, string>,
        { id: "1" },
      );

      const customRouter = createRouter(
        [
          { name: "u", path: "/u/:id" },
          { name: "home", path: "/home" },
        ],
        {
          defaultRoute: "u",
          defaultParams: nullProto,
          logger: { callback: () => undefined },
        },
      );

      await customRouter.start("/home");

      expect(Object.isFrozen(nullProto)).toBe(false);

      const first = await customRouter.navigateToDefault();

      expect(first.path).toBe("/u/1");

      await customRouter.navigate("home");

      // No throw — core copied the bag rather than freezing the caller's, so
      // the write lands. It simply reaches nothing: the router reads its copy.
      nullProto.id = "999";

      const second = await customRouter.navigateToDefault();

      expect(second.path).toBe("/u/1");

      customRouter.stop();
    });

    // ⚡ Only ONE reader touches the caller's bag. It was two — a value walk in
    // the options freeze plus `snapshotQueryParams` — and since #1832 the freeze
    // does not reach the bag at all.
    // Two readers compound: a bag whose getter constructs another router branches
    // TWICE per level instead of once, i.e. 2ⁿ calls for depth n. Measured on the
    // two-read build, this exact harness at depth 25 was still running after two
    // million getter calls (32s); at depth 14 it needs 65_534. The cap below is
    // what makes the failure FAST rather than a hang — a linear reader finishes
    // in 15.
    //
    // ⚠ The count, not the wall clock: a timing assertion here would flake under
    // concurrent CPU load, and the thing being pinned is a branching factor.
    it("a re-entrant queryParams getter is read once per construction, not twice", () => {
      const DEPTH = 14;
      const CAP = 200; // ≫ 15 (linear), ≪ 65_534 (two readers)
      const routes = [{ name: "s", path: "/s?a" }];

      let calls = 0;
      let depth = 0;

      const bag = {
        get arrayFormat(): string {
          calls++;

          if (calls > CAP) {
            throw new Error(`re-entrant getter exceeded ${CAP} calls`);
          }

          if (depth < DEPTH) {
            depth++;

            try {
              createRouter(routes, { queryParams: bag } as never).dispose();
            } finally {
              depth--;
            }
          }

          return "none";
        },
      };

      createRouter(routes, { queryParams: bag } as never).dispose();

      expect(calls).toBe(DEPTH + 1);
    });

    // 🔴 CRITICAL: Default values
    it("should return all options with default values when no custom options provided", () => {
      const opts = getPluginApi(router).getOptions();

      // Check all required fields exist
      expect(opts).toHaveProperty("trailingSlash");
      expect(opts).toHaveProperty("queryParamsMode");
      expect(opts).toHaveProperty("urlParamsEncoding");
      expect(opts).toHaveProperty("allowNotFound");
      expect(opts).toHaveProperty("rewritePathOnMatch");

      // Check default values
      expect(opts.trailingSlash).toBe("preserve");
      expect(opts.queryParamsMode).toBe("loose");
      expect(opts.urlParamsEncoding).toBe("default");
      expect(opts.allowNotFound).toBe(true);
      expect(opts.rewritePathOnMatch).toBe(true);
    });

    // 🟡 IMPORTANT: Works before start()
    it("should work before router.start()", () => {
      const opts = getPluginApi(router).getOptions();

      expect(opts).toBeDefined();
      expect(opts.trailingSlash).toBe("preserve");
    });

    // 🟡 IMPORTANT: Works after start()
    it("should work after router.start()", async () => {
      await router.start("/home");

      const opts = getPluginApi(router).getOptions();

      expect(opts).toBeDefined();
      expect(opts.trailingSlash).toBe("preserve");
    });

    // 🟡 IMPORTANT: Reflects custom options from constructor
    it("should return custom options provided during router creation", () => {
      const customRouter = createTestRouter({
        trailingSlash: "always",
        allowNotFound: false,
        defaultRoute: "dashboard",
        defaultParams: { id: "123" },
      });

      const opts = getPluginApi(customRouter).getOptions();

      expect(opts.trailingSlash).toBe("always");
      expect(opts.allowNotFound).toBe(false);
      expect(opts.defaultRoute).toBe("dashboard");
      expect(opts.defaultParams).toStrictEqual({ id: "123" });

      customRouter.stop();
    });

    // 🟡 IMPORTANT: Validates limits option (optional field)
    it("should validate and accept limits option", () => {
      const customRouter = createRouter([{ name: "test", path: "/test" }], {
        limits: {
          maxPlugins: 50,
        },
      });

      const opts = getPluginApi(customRouter).getOptions();

      expect(opts.limits).toStrictEqual({ maxPlugins: 50 });

      customRouter.stop();
    });

    // 🟡 IMPORTANT: Returns default values for optional fields when not set
    it("should return default values for optional fields when not set", () => {
      // Create router without custom options
      const plainRouter = createRouter([{ name: "test", path: "/test" }]);
      const opts = getPluginApi(plainRouter).getOptions();

      // Optional fields have defaults, not undefined
      expect(opts.defaultRoute).toBe("");
      expect(opts.defaultParams).toStrictEqual({});
      expect(opts.queryParams).toStrictEqual({
        arrayFormat: "none",
        booleanFormat: "auto",
        nullFormat: "default",
        numberFormat: "auto",
      });

      plainRouter.stop();
    });

    // 🟢 DESIRABLE: Multiple sequential calls return same frozen object
    it("should handle multiple sequential calls correctly", () => {
      const calls = Array.from({ length: 5 }, () =>
        getPluginApi(router).getOptions(),
      );

      // All same frozen object (performance optimization)
      for (let i = 0; i < calls.length; i++) {
        for (let j = i + 1; j < calls.length; j++) {
          expect(calls[i]).toBe(calls[j]);
        }
      }

      // All frozen
      calls.forEach((opts) => {
        expect(Object.isFrozen(opts)).toBe(true);
      });
    });

    // 🟢 DESIRABLE: Reflects multiple constructor options
    it("should reflect all options set via constructor", () => {
      const customRouter = createTestRouter({
        trailingSlash: "never",
        allowNotFound: false,
      });

      const opts = getPluginApi(customRouter).getOptions();

      expect(opts.trailingSlash).toBe("never");
      expect(opts.allowNotFound).toBe(false);

      customRouter.stop();
    });

    // 🟢 DESIRABLE: All option types are correct
    it("should handle all option types correctly (primitives)", () => {
      const customRouter = createTestRouter({
        trailingSlash: "always",
        defaultRoute: "home",
        defaultParams: { id: "123" },
      });

      const opts = getPluginApi(customRouter).getOptions();

      expectTypeOf(opts.trailingSlash).toBeString();

      expect(opts.defaultRoute).toBe("home");
      expect(opts.defaultParams).toStrictEqual({ id: "123" });

      customRouter.stop();
    });
  });

  describe("constructor validation", () => {
    // 🔴 CRITICAL: Type validation
    describe("type validation", () => {
      it("without validation plugin, invalid field types do NOT throw", () => {
        expect(() =>
          createRouter([], { trailingSlash: true as any }),
        ).not.toThrow();
        expect(() =>
          createRouter([], { defaultRoute: 123 as any }),
        ).not.toThrow();
      });

      it("without validation plugin, null field value does NOT throw", () => {
        expect(() =>
          createRouter([], { defaultRoute: null as any }),
        ).not.toThrow();
      });
    });

    // 🔴 CRITICAL: Enum validation for string options
    describe("enum validation", () => {
      it("without validation plugin, invalid trailingSlash value does NOT throw", () => {
        expect(() =>
          createRouter([], { trailingSlash: "INVALID" as any }),
        ).not.toThrow();
      });

      it("without validation plugin, invalid queryParamsMode value does NOT throw", () => {
        expect(() =>
          createRouter([], { queryParamsMode: "INVALID" as any }),
        ).not.toThrow();
      });

      it("without validation plugin, invalid urlParamsEncoding value does NOT throw", () => {
        expect(() =>
          createRouter([], { urlParamsEncoding: "INVALID" as any }),
        ).not.toThrow();
      });

      it("should accept all valid trailingSlash values", () => {
        for (const value of [
          "strict",
          "never",
          "always",
          "preserve",
        ] as const) {
          expect(() =>
            createRouter([], { trailingSlash: value }),
          ).not.toThrow();
        }
      });

      it("should accept all valid queryParamsMode values", () => {
        for (const value of ["default", "strict", "loose"] as const) {
          expect(() =>
            createRouter([], { queryParamsMode: value }),
          ).not.toThrow();
        }
      });

      it("should accept all valid urlParamsEncoding values", () => {
        for (const value of [
          "default",
          "uri",
          "uriComponent",
          "none",
        ] as const) {
          expect(() =>
            createRouter([], { urlParamsEncoding: value }),
          ).not.toThrow();
        }
      });

      it("without validation plugin, invalid enum value does NOT throw", () => {
        expect(() =>
          createRouter([], { trailingSlash: "typo-value" as any }),
        ).not.toThrow();
      });
    });

    // 🔴 CRITICAL: Object validation
    describe("object validation", () => {
      it("without validation plugin, array field value does NOT throw", () => {
        expect(() =>
          createRouter([], { queryParams: [] as any }),
        ).not.toThrow();
        expect(() =>
          createRouter([], { defaultParams: [] as any }),
        ).not.toThrow();
      });

      it("without validation plugin, Date field value does NOT throw", () => {
        expect(() =>
          createRouter([], { queryParams: new Date() as any }),
        ).not.toThrow();
        expect(() =>
          createRouter([], { defaultParams: new Date() as any }),
        ).not.toThrow();
      });

      it("without validation plugin, null field value does NOT throw", () => {
        expect(() =>
          createRouter([], { queryParams: null as any }),
        ).not.toThrow();
        expect(() =>
          createRouter([], { defaultParams: null as any }),
        ).not.toThrow();
      });

      it("without validation plugin, class instance field value does NOT throw", () => {
        class CustomClass {
          value = "test";
        }
        const instance = new CustomClass();

        expect(() =>
          createRouter([], { queryParams: instance as any }),
        ).not.toThrow();
        expect(() =>
          createRouter([], { defaultParams: instance as any }),
        ).not.toThrow();
      });

      it("without validation plugin, Object.create(null) field value does NOT throw", () => {
        const nullProto = Object.create(null);

        expect(() =>
          createRouter([], { queryParams: nullProto }),
        ).not.toThrow();
        expect(() =>
          createRouter([], { defaultParams: nullProto }),
        ).not.toThrow();
      });

      it("should accept plain objects for object options", () => {
        expect(() => createRouter([], { queryParams: {} })).not.toThrow();
        expect(() =>
          createRouter([], { queryParams: { arrayFormat: "brackets" } }),
        ).not.toThrow();
        expect(() => createRouter([], { defaultParams: {} })).not.toThrow();
        expect(() =>
          createRouter([], { defaultParams: { id: "123" } }),
        ).not.toThrow();
      });

      it("without validation plugin, objects with getters do NOT throw", () => {
        const withGetter = {
          get id() {
            return "123";
          },
        };

        expect(() =>
          createRouter([], { defaultParams: withGetter }),
        ).not.toThrow();
      });

      it("without validation plugin, a getter-supplied format is read and judged like any other", () => {
        // `"bracket"` is a typo of `"brackets"`, delivered through an accessor —
        // the value is read once at construction and refused by name, exactly as
        // the literal form is. The cell used to assert `not.toThrow()`; see the
        // block below for why that stopped being true.
        const withGetter = {
          get arrayFormat() {
            return "bracket";
          },
        } as const;

        expect(() =>
          createRouter([], { queryParams: withGetter as any }),
        ).toThrow('[router] Invalid "queryParams.arrayFormat": "bracket"');
      });

      it("without validation plugin, mixed getter objects do NOT throw", () => {
        const mixed = {
          normalProp: "value",
          get dangerousProp() {
            return "danger";
          },
        };

        expect(() => createRouter([], { defaultParams: mixed })).not.toThrow();
      });

      // 🔴 CRITICAL: queryParams key validation
      it("without validation plugin, unknown queryParams keys do NOT throw", () => {
        expect(() =>
          createRouter([], { queryParams: { unknownKey: "value" } as any }),
        ).not.toThrow();
      });

      // 🔴 CRITICAL: queryParams value validation
      //
      // ⚑ These four (and the getter cell above) used to assert `not.toThrow()`,
      // and that contract stopped being true at #1318, which made an unknown
      // format fail fast rather than defer a cryptic `TypeError`. They kept
      // passing only because they construct a router and never use it: the
      // refusal fired at the first parse or build. #1796 extended it to
      // prototype-named values, and its follow-up hoisted `resolveStrategies`
      // into `createMatcher`, so the refusal is now unconditional and lands here.
      //
      // Deliberately NOT rewritten as `not.toThrow()` against a valid value:
      // the point of the cell is the bare-core reaction to an INVALID one, and
      // the honest reaction is a named refusal. Bare core's tolerance survives
      // one door over — see the unknown-KEY cell above, which still passes,
      // because a mis-spelled field leaves all four known formats `undefined`
      // and `makeOptions` returns its cached defaults without resolving.
      //
      // ⚑ Four STANDALONE cells, not an `it.each` over a list. A list can be
      // emptied — by a bad merge, a filter, a refactor — and `it.each([])`
      // registers ZERO cells in silence: measured here, the file goes 62 -> 58
      // and stays GREEN. Four `it`s cannot vanish that way, and this file has no
      // non-vacuity control to catch it if they could.
      // ⚑ The assertion is INLINE in each cell, not behind a shared helper.
      // `vitest/expect-expect` flags a cell whose assertion it cannot see, and it
      // is right to: an assertion hidden in a helper can stop asserting without
      // the cell changing shape — the same failure mode as the emptiable list,
      // one level down.
      it("without validation plugin, an invalid arrayFormat is refused BY NAME at construction", () => {
        expect(() =>
          createRouter([], { queryParams: { arrayFormat: "invalid" } as any }),
        ).toThrow('[router] Invalid "queryParams.arrayFormat": "invalid"');
      });

      it("without validation plugin, an invalid booleanFormat is refused BY NAME at construction", () => {
        expect(() =>
          createRouter([], { queryParams: { booleanFormat: "wrong" } as any }),
        ).toThrow('[router] Invalid "queryParams.booleanFormat": "wrong"');
      });

      it("without validation plugin, an invalid nullFormat is refused BY NAME at construction", () => {
        expect(() =>
          createRouter([], { queryParams: { nullFormat: "bad" } as any }),
        ).toThrow('[router] Invalid "queryParams.nullFormat": "bad"');
      });

      it("without validation plugin, an invalid numberFormat is refused BY NAME at construction", () => {
        expect(() =>
          createRouter([], { queryParams: { numberFormat: "bad" } as any }),
        ).toThrow('[router] Invalid "queryParams.numberFormat": "bad"');
      });

      it("should accept all valid queryParams combinations", () => {
        expect(() =>
          createRouter([], {
            queryParams: {
              arrayFormat: "none",
              booleanFormat: "none",
              nullFormat: "default",
              numberFormat: "none",
            },
          }),
        ).not.toThrow();

        expect(() =>
          createRouter([], {
            queryParams: {
              arrayFormat: "brackets",
              booleanFormat: "auto",
              nullFormat: "hidden",
              numberFormat: "auto",
            },
          }),
        ).not.toThrow();

        expect(() =>
          createRouter([], {
            queryParams: {
              arrayFormat: "index",
              booleanFormat: "empty-true",
            },
          }),
        ).not.toThrow();

        expect(() =>
          createRouter([], { queryParams: { arrayFormat: "comma" } }),
        ).not.toThrow();
      });
    });

    // 🔴 CRITICAL: Non-existent option
    describe("non-existent options", () => {
      it("without validation plugin, unknown option name does NOT throw", () => {
        expect(() =>
          createRouter([], { unknownOption: true } as any),
        ).not.toThrow();
      });

      it("without validation plugin, prototype pollution keys do NOT throw", () => {
        const dangerousKeys = [
          "constructor",
          "hasOwnProperty",
          "toString",
          "prototype",
        ];

        for (const key of dangerousKeys) {
          expect(() => createRouter([], { [key]: {} } as any)).not.toThrow();
        }
      });
    });

    // 🟢 DESIRABLE: Edge cases
    describe("edge cases", () => {
      it("should accept empty string for defaultRoute", () => {
        const r = createRouter([], { defaultRoute: "" });

        expect(getPluginApi(r).getOptions().defaultRoute).toBe("");
      });

      it("should accept empty object for queryParams", () => {
        const r = createRouter([], { queryParams: {} });

        expect(getPluginApi(r).getOptions().queryParams).toStrictEqual({});
      });

      it("should accept empty object for defaultParams", () => {
        const r = createRouter([], { defaultParams: {} });

        expect(getPluginApi(r).getOptions().defaultParams).toStrictEqual({});
      });

      it("without validation plugin, object with throwing toString does NOT throw on construction", () => {
        const evilValue = {
          toString() {
            throw new Error("toString bomb");
          },
          valueOf() {
            throw new Error("valueOf bomb");
          },
        };

        expect(() =>
          createRouter([], { defaultRoute: evilValue as any }),
        ).not.toThrow();
      });

      it("without validation plugin, number for string option does NOT throw", () => {
        expect(() =>
          createRouter([], { trailingSlash: 1 as any }),
        ).not.toThrow();
      });

      it("should accept frozen object for defaultParams", () => {
        const frozenParams = Object.freeze({ id: "123" });
        const r = createRouter([], { defaultParams: frozenParams });

        expect(getPluginApi(r).getOptions().defaultParams).toStrictEqual({
          id: "123",
        });
      });

      it("should accept sealed object for defaultParams", () => {
        const sealedParams = Object.seal({ id: "456" });
        const r = createRouter([], { defaultParams: sealedParams });

        expect(getPluginApi(r).getOptions().defaultParams).toStrictEqual({
          id: "456",
        });
      });
    });
  });

  describe("options.ts edge cases", () => {
    it("without validation plugin, unknown option does NOT throw", () => {
      expect(() =>
        createRouter([], { unknownOption: "value" } as any),
      ).not.toThrow();
    });

    it("crash guard: array as options throws TypeError", () => {
      expect(() => createRouter([], [] as any)).toThrow(TypeError);
      expect(() => createRouter([], [] as any)).toThrow(
        "options must be a plain object",
      );
    });

    it("without validation plugin, class instance as options does NOT throw", () => {
      class CustomOptions {
        allowNotFound = true;
      }

      expect(() => createRouter([], new CustomOptions() as any)).not.toThrow();
    });

    it("should skip validation for undefined option values", () => {
      // When an option has undefined value, validation is skipped (no error thrown)
      // The undefined value is still assigned via spread, overriding the default
      // This allows conditional configuration like: { trailingSlash: condition ? "always" : undefined }
      expect(() =>
        createRouter(
          [{ name: "test", path: "/test" }],
          // @ts-expect-error: testing undefined value for conditional config
          { trailingSlash: undefined, allowNotFound: true },
        ),
      ).not.toThrow();
    });
  });

  // 🟡 IMPORTANT: Integration - effect on buildPath
  describe("integration with buildPath", () => {
    it("should apply trailingSlash option to buildPath", async () => {
      const r = createTestRouter({ trailingSlash: "always" });

      await r.start("/home");

      const path = r.buildPath("users.view", { id: "123" });

      expect(path).toMatch(/\/$/); // ends with /

      r.stop();
    });

    it("should apply trailingSlash 'never' option to buildPath", async () => {
      const r = createTestRouter({ trailingSlash: "never" });

      await r.start("/home");

      const path = r.buildPath("users.view", { id: "123" });

      expect(path).not.toMatch(/\/$/); // doesn't end with /

      r.stop();
    });

    it("should apply urlParamsEncoding option to buildPath", async () => {
      const r = createTestRouter({ urlParamsEncoding: "uriComponent" });

      await r.start("/home");

      const path = r.buildPath("users.view", { id: "hello world" });

      expect(path).toContain("hello%20world");

      r.stop();
    });
  });

  // 🟡 IMPORTANT: Integration - effect on matchPath
  describe("integration with matchPath", () => {
    it("should apply trailingSlash option to matchPath", async () => {
      const r = createTestRouter({ trailingSlash: "strict" });

      await r.start("/home");

      // Route 'users.list' is defined as '/users/list' without trailing slash
      const withoutSlash = getPluginApi(r).matchPath("/users/list");
      const withSlash = getPluginApi(r).matchPath("/users/list/");

      // In strict mode, trailing slash matters
      expect(withoutSlash).toBeDefined();
      expect(withSlash).toBeUndefined();

      r.stop();
    });
  });

  describe("dynamic default route/params with callbacks", () => {
    it("should resolve callback defaultRoute via navigateToDefault", async () => {
      const customRouter = createTestRouter({
        defaultRoute: "home",
      });

      await customRouter.start("/users");

      const state = await customRouter.navigateToDefault();

      expect(state).toStrictEqual(expect.objectContaining({ name: "home" }));

      customRouter.stop();
    });

    it("types getDependency against the router's own dependency map", () => {
      // `Options` is generic over `Dependencies`, so the three resolver
      // callbacks receive a TYPED accessor. Before that they defaulted to
      // `object`, whose `keyof` is `never` — every key was rejected and the
      // documented `defaultParams: (getDependency) => …` example did not
      // compile. A type-level pin because that is the only level it lives on.
      interface Deps {
        currentUserId: string;
        preferredTab: string;
      }

      const typed = createRouter<Deps>(
        [
          {
            name: "users",
            path: "/users",
            children: [{ name: "view", path: "/view/:id?tab" }],
          },
        ],
        {
          defaultRoute: (getDependency) =>
            getDependency("currentUserId") ? "users.view" : "users",
          defaultParams: (getDependency) => ({
            id: getDependency("currentUserId"),
          }),
          defaultSearch: (getDependency) => ({
            tab: getDependency("preferredTab"),
          }),
        },
        { currentUserId: "42", preferredTab: "profile" },
      );

      // The discriminating half — a key the map does not declare must still be
      // rejected, or the parameter would be typing nothing at all.
      createRouter<Deps>(
        [],
        // @ts-expect-error -- "nope" is not a key of Deps
        { defaultParams: (getDependency) => ({ id: getDependency("nope") }) },
        { currentUserId: "1", preferredTab: "a" },
      );

      expect(typed).toBeDefined();

      typed.stop();
    });

    it("should resolve callback defaultParams via navigateToDefault", async () => {
      const customRouter = createTestRouter({
        defaultRoute: "users.view",
        defaultParams: () => ({ id: "42" }),
      });

      await customRouter.start("/home");

      const state = await customRouter.navigateToDefault();

      expect(state).toStrictEqual(
        expect.objectContaining({
          name: "users.view",
          params: { id: "42" },
        }),
      );

      customRouter.stop();
    });

    it("without validation plugin, callback for non-callback option does NOT throw", () => {
      expect(() => {
        createTestRouter({
          trailingSlash: (() => "never") as never,
        });
      }).not.toThrow();
    });

    it("navigateToDefault resolves callback defaultRoute via getDependency", async () => {
      const customRouter = createTestRouter({
        defaultRoute: ((getDep: (name: string) => unknown) =>
          getDep("routeName")) as Options["defaultRoute"],
      });

      const deps = getDependenciesApi(customRouter);

      // @ts-expect-error: DefaultDependencies = object, ad-hoc key for test
      deps.set("routeName", "home");
      await customRouter.start("/users");

      const state = await customRouter.navigateToDefault();

      expect(state).toStrictEqual(expect.objectContaining({ name: "home" }));

      customRouter.stop();
    });

    it("start resolves callback defaultRoute via getDependency", async () => {
      const customRouter = createTestRouter({
        defaultRoute: ((getDep: (name: string) => unknown) =>
          getDep("routeName")) as Options["defaultRoute"],
      });

      const deps = getDependenciesApi(customRouter);

      // @ts-expect-error: DefaultDependencies = object, ad-hoc key for test
      deps.set("routeName", "home");

      const state = await customRouter.start("/home");

      expect(state).toStrictEqual(expect.objectContaining({ name: "home" }));

      customRouter.stop();
    });

    it("navigateToDefault returns noop when callback resolves to empty string", async () => {
      const customRouter = createTestRouter({
        defaultRoute: () => "",
      });

      await customRouter.start("/home");

      // navigateToDefault now returns a Promise that rejects when defaultRoute returns empty string
      await expect(customRouter.navigateToDefault()).rejects.toMatchObject({
        code: errorCodes.ROUTE_NOT_FOUND,
      });

      // State should not change (noop)
      expect(customRouter.getState()?.name).toBe("home");

      customRouter.stop();
    });
  });
});
