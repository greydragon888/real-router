import { createRouter } from "@real-router/core";
import { describe, it, expect } from "vitest";

import { validationPlugin } from "@real-router/validation-plugin";

/**
 * The options the retrospective pass refuses at `usePlugin`, option by option.
 *
 * Bare core stores each of these as it was handed — it judges the values of
 * `queryParams` and the logger config itself, and nothing else here — so every
 * refusal below is the plugin's, under the head `[router.constructor
 * (retrospective)]`. A limit core resolves to a non-integer is refused earlier in
 * the same pass, by `validateDependenciesStructure` (`retrospective.test.ts`).
 */
const ROUTES = [{ name: "home", path: "/home" }];
const HEAD = "[router.constructor (retrospective)]";

function install(options: Record<string, unknown>): void {
  createRouter(ROUTES, options as never).usePlugin(validationPlugin());
}

function refusal(options: Record<string, unknown>): Error | undefined {
  try {
    install(options);

    return undefined;
  } catch (error) {
    return error as Error;
  }
}

describe("CONTROL — bare core stores every shape below without a throw", () => {
  it.each([
    { bogus: 1 },
    { limits: { maxPlugins: "50" } },
    { limits: { warnListeners: 5000, maxListeners: 100 } },
    { trailingSlash: "bad" },
    { allowNotFound: "yes" },
  ])("%j", (options) => {
    expect(() => createRouter(ROUTES, options as never)).not.toThrow();
  });
});

describe("limits", () => {
  it.each([
    ["a numeric string", "50", "50"],
    [
      "an object whose valueOf is an integer",
      { valueOf: (): number => 3 },
      "[object Object]",
    ],
    ["null", null, "null"],
  ])(
    "refuses a limit that is %s, which core resolves to an integer",
    (_label, value, shown) => {
      expect(refusal({ limits: { maxPlugins: value } })).toStrictEqual(
        new TypeError(
          `${HEAD} limit "maxPlugins" must be an integer, got ${shown}`,
        ),
      );
    },
  );

  it.each([
    ["negative", -1],
    ["above its bound", 1001],
  ])("refuses a limit %s", (_label, value) => {
    expect(refusal({ limits: { maxPlugins: value } })).toStrictEqual(
      new RangeError(
        `${HEAD} limit "maxPlugins" must be between 0 and 1000, got ${value}`,
      ),
    );
  });

  it.each([0, 50, 1000])("accepts maxPlugins %i", (value) => {
    expect(refusal({ limits: { maxPlugins: value } })).toBeUndefined();
  });

  it.each([
    ["null", null, "object"],
    ["an array", [], "object"],
    ["a number", 123, "number"],
  ])("refuses limits that are %s", (_label, limits, type) => {
    expect(refusal({ limits })).toStrictEqual(
      new TypeError(
        `${HEAD} invalid limits: expected plain object, got ${type}`,
      ),
    );
  });

  it("refuses an unknown limit", () => {
    expect(refusal({ limits: { unknownLimit: 50 } })).toStrictEqual(
      new TypeError(`${HEAD} unknown limit: "unknownLimit"`),
    );
  });

  it("accepts an empty bag and every known limit", () => {
    expect(refusal({ limits: {} })).toBeUndefined();
    expect(
      refusal({
        limits: {
          maxDependencies: 50,
          maxPlugins: 10,
          maxListeners: 30,
          warnListeners: 20,
          maxLifecycleHandlers: 100,
        },
      }),
    ).toBeUndefined();
  });

  describe("warnListeners vs maxListeners cross-field (#471 case 1)", () => {
    it("refuses warnListeners above maxListeners", () => {
      expect(
        refusal({ limits: { warnListeners: 5000, maxListeners: 100 } }),
      ).toStrictEqual(
        new RangeError(
          `${HEAD} "limits.warnListeners" (5000) must not exceed "limits.maxListeners" (100) — the warning channel would be unreachable`,
        ),
      );
    });

    it.each([
      ["equal to maxListeners", { warnListeners: 100, maxListeners: 100 }],
      ["below maxListeners", { warnListeners: 50, maxListeners: 100 }],
      [
        "with maxListeners 0 (unlimited)",
        { warnListeners: 5000, maxListeners: 0 },
      ],
      ["alone", { warnListeners: 5000 }],
      ["absent, maxListeners alone", { maxListeners: 100 }],
    ])("accepts warnListeners %s", (_label, limits) => {
      expect(refusal({ limits })).toBeUndefined();
    });
  });
});

describe("the option bag's keys", () => {
  it("refuses an unknown option", () => {
    expect(refusal({ unknownKey: "value" })).toStrictEqual(
      new TypeError(`${HEAD} Unknown option: "unknownKey"`),
    );
  });

  // ⚑ Core stores an option the caller spelled `undefined` as `undefined`, so the
  // pass meets it, and an absent value is no refusal.
  it("accepts every option the caller spelled undefined", () => {
    expect(
      refusal({
        defaultRoute: undefined,
        defaultParams: undefined,
        defaultSearch: undefined,
        trailingSlash: undefined,
        queryParamsMode: undefined,
        urlParamsEncoding: undefined,
        allowNotFound: undefined,
        rewritePathOnMatch: undefined,
        caseSensitive: undefined,
        queryParams: undefined,
        limits: undefined,
      }),
    ).toBeUndefined();
  });

  it("accepts a complete bag", () => {
    expect(
      refusal({
        defaultRoute: "home",
        defaultParams: { tab: "overview" },
        defaultSearch: { q: "x" },
        trailingSlash: "preserve",
        queryParamsMode: "loose",
        urlParamsEncoding: "default",
        allowNotFound: true,
        rewritePathOnMatch: false,
        caseSensitive: false,
        queryParams: {
          arrayFormat: "none",
          booleanFormat: "none",
          nullFormat: "default",
          numberFormat: "none",
        },
        logger: { level: "warn-error" },
        limits: { maxPlugins: 10 },
      }),
    ).toBeUndefined();
  });
});

describe("defaultRoute, defaultParams and defaultSearch", () => {
  it("refuses a defaultRoute that is neither a name nor a callback", () => {
    expect(refusal({ defaultRoute: 42 })).toStrictEqual(
      new TypeError(
        `${HEAD} Invalid "defaultRoute": expected string or function, got number`,
      ),
    );
  });

  it("accepts a defaultRoute callback", () => {
    expect(refusal({ defaultRoute: () => "home" })).toBeUndefined();
  });

  // The two default bags share one rule, parameterised by name (RFC-4 M2 /
  // #1548): the message names the option that was wrong.
  it.each(["defaultParams", "defaultSearch"])(
    "%s: refuses what is no bag",
    (option) => {
      for (const [value, type] of [
        [[], "object"],
        [null, "object"],
        ["id=1", "string"],
      ] as const) {
        expect(refusal({ [option]: value })).toStrictEqual(
          new TypeError(
            `${HEAD} Invalid "${option}": expected plain object or function, got ${type}`,
          ),
        );
      }
    },
  );

  it.each(["defaultParams", "defaultSearch"])(
    "%s: accepts a bag and a callback",
    (option) => {
      expect(refusal({ [option]: { tab: "a" } })).toBeUndefined();
      expect(refusal({ [option]: () => ({ tab: "a" }) })).toBeUndefined();
    },
  );
});

describe("the enum options", () => {
  it.each([
    [
      "trailingSlash",
      '"strict", "never", "always", "preserve"',
      ["strict", "never", "always", "preserve"],
    ],
    [
      "queryParamsMode",
      '"default", "strict", "loose"',
      ["default", "strict", "loose"],
    ],
    [
      "urlParamsEncoding",
      '"default", "uri", "uriComponent", "none"',
      ["default", "uri", "uriComponent", "none"],
    ],
  ] as const)(
    "%s: refuses a value outside the set, and accepts each member",
    (option, list, members) => {
      expect(refusal({ [option]: "bad" })).toStrictEqual(
        new TypeError(
          `${HEAD} Invalid "${option}": "bad". Must be one of: ${list}`,
        ),
      );
      // A value that is not a string is shown by its type, not printed.
      expect(refusal({ [option]: 42 })).toStrictEqual(
        new TypeError(
          `${HEAD} Invalid "${option}": "(number)". Must be one of: ${list}`,
        ),
      );

      for (const member of members) {
        expect(refusal({ [option]: member })).toBeUndefined();
      }
    },
  );
});

describe("the boolean options", () => {
  it.each(["allowNotFound", "rewritePathOnMatch", "caseSensitive"])(
    "%s: refuses a non-boolean, and accepts both booleans",
    (option) => {
      expect(refusal({ [option]: "yes" })).toStrictEqual(
        new TypeError(
          `${HEAD} Invalid "${option}": expected boolean, got string`,
        ),
      );
      expect(refusal({ [option]: true })).toBeUndefined();
      expect(refusal({ [option]: false })).toBeUndefined();
    },
  );
});

describe("queryParams", () => {
  it.each([
    ["null", null],
    ["an array", []],
    ["a string", "string"],
  ])("refuses queryParams that are %s", (_label, queryParams) => {
    expect(refusal({ queryParams })).toStrictEqual(
      new TypeError(`${HEAD} Invalid "queryParams": expected plain object`),
    );
  });

  // A name `Object.prototype` answers to is no option either.
  it.each(["unknownParam", "toString", "constructor"])(
    "refuses an unknown queryParams key: %s",
    (key) => {
      expect(refusal({ queryParams: { [key]: "x" } })).toStrictEqual(
        new TypeError(`${HEAD} Invalid "queryParams.${key}": unknown option`),
      );
    },
  );

  // ⚑ The value of a known key is core's to judge, and core refuses a bad one
  // BY NAME at `createRouter` (#1318, #1819) — before the plugin exists.
  it.each(["arrayFormat", "booleanFormat", "nullFormat", "numberFormat"])(
    "leaves the VALUE of queryParams.%s to core, which refuses it",
    (key) => {
      expect(() =>
        createRouter(ROUTES, { queryParams: { [key]: "bad" } }),
      ).toThrow(`Invalid "queryParams.${key}"`);
    },
  );
});
