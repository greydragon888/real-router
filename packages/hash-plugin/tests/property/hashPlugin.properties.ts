import { fc, test } from "@fast-check/vitest";

import { normalizeBase } from "../../src/browser-env";
import { createHashPrefixRegex, extractHashPath } from "../../src/hash-utils";
import {
  arbHashPrefix,
  arbRegexSpecialPrefix,
  arbSimpleRouteName,
  arbParamValue,
  arbUnsafeIdParam,
  arbBase,
  arbRawBase,
  arbStringParams,
  createHashRouter,
  NUM_RUNS,
} from "./helpers";

// =============================================================================
// Roundtrip: matchUrl(buildUrl(name, params)) returns original route
// =============================================================================

describe("roundtrip: matchUrl(buildUrl(name)) returns original route", () => {
  test.prop([arbHashPrefix, arbSimpleRouteName], {
    numRuns: NUM_RUNS.standard,
  })(
    "route name is preserved through buildUrl → matchUrl",
    (hashPrefix: string, routeName: string) => {
      const router = createHashRouter(hashPrefix);
      const url = router.buildUrl(routeName, {});
      const state = router.matchUrl(`https://example.com${url}`);

      expect(state).toBeDefined();
      expect(state!.name).toStrictEqual(routeName);

      router.stop();
    },
  );

  test.prop([arbHashPrefix, arbSimpleRouteName], {
    numRuns: NUM_RUNS.standard,
  })(
    "path in state matches buildPath output",
    (hashPrefix: string, routeName: string) => {
      const router = createHashRouter(hashPrefix);
      const url = router.buildUrl(routeName, {});
      const expectedPath = router.buildPath(routeName, {});
      const state = router.matchUrl(`https://example.com${url}`);

      expect(state).toBeDefined();
      expect(state!.path).toStrictEqual(expectedPath);

      router.stop();
    },
  );
});

// =============================================================================
// Prefix: buildUrl always includes hash prefix
// =============================================================================

describe("prefix: buildUrl includes hash prefix", () => {
  beforeEach(() => {
    globalThis.history.replaceState({}, "", "/");
  });

  test.prop([arbHashPrefix, arbSimpleRouteName], {
    numRuns: NUM_RUNS.standard,
  })(
    "buildUrl output contains `#${prefix}`",
    (hashPrefix: string, routeName: string) => {
      const router = createHashRouter(hashPrefix);
      const url = router.buildUrl(routeName, {});

      expect(url).toContain(`#${hashPrefix}`);

      router.stop();
    },
  );

  test.prop([arbHashPrefix, arbSimpleRouteName], {
    numRuns: NUM_RUNS.standard,
  })(
    "buildUrl output starts with `#${prefix}/`",
    (hashPrefix: string, routeName: string) => {
      const router = createHashRouter(hashPrefix);
      const url = router.buildUrl(routeName, {});

      expect(url.startsWith(`#${hashPrefix}/`)).toBe(true);

      router.stop();
    },
  );
});

// =============================================================================
// Prefix Stripping: matchUrl strips hash prefix and finds route
// =============================================================================

describe("prefix stripping: matchUrl correctly strips hash prefix", () => {
  test.prop([arbHashPrefix, arbSimpleRouteName], {
    numRuns: NUM_RUNS.standard,
  })(
    "matchUrl returns defined state for URL built with same prefix",
    (hashPrefix: string, routeName: string) => {
      const router = createHashRouter(hashPrefix);
      const url = router.buildUrl(routeName, {});
      const state = router.matchUrl(`https://example.com${url}`);

      expect(state).toBeDefined();

      router.stop();
    },
  );

  test.prop([arbHashPrefix], { numRuns: NUM_RUNS.standard })(
    "matchUrl with non-matching prefix returns undefined",
    (hashPrefix: string) => {
      const router = createHashRouter(hashPrefix);
      const wrongPrefix = hashPrefix === "!" ? "~" : "!";
      const url = `https://example.com/#${wrongPrefix}/home`;
      const state = router.matchUrl(url);

      expect(state).toBeUndefined();

      router.stop();
    },
  );
});

// =============================================================================
// Regex Escape: createHashPrefixRegex correctly escapes special chars
// =============================================================================

describe("regex-escape: createHashPrefixRegex escapes regex special chars", () => {
  test.prop([arbRegexSpecialPrefix], { numRuns: NUM_RUNS.thorough })(
    "regex matches hash+prefix literal (not as regex metacharacter)",
    (prefix: string) => {
      const regex = createHashPrefixRegex(prefix);

      expect(regex).not.toBeNull();
      expect(regex!.test(`#${prefix}`)).toBe(true);
      expect(regex!.test(`#${prefix}/some/path`)).toBe(true);
    },
  );

  test.prop([arbRegexSpecialPrefix], { numRuns: NUM_RUNS.thorough })(
    "regex does not match hash with a different literal character",
    (prefix: string) => {
      const regex = createHashPrefixRegex(prefix);
      const differentChar = prefix === "." ? "x" : ".";
      const hashWithDifferent = `#${differentChar}`;

      expect(regex).not.toBeNull();
      expect(regex!.test(hashWithDifferent)).toBe(false);
    },
  );

  test.prop([arbRegexSpecialPrefix], { numRuns: NUM_RUNS.thorough })(
    "regex does not match a hash-only string (no prefix)",
    (prefix: string) => {
      const regex = createHashPrefixRegex(prefix);

      expect(regex).not.toBeNull();
      expect(regex!.test("#")).toBe(false);
    },
  );
});

// =============================================================================
// Default Prefix: default prefix is "" — URLs start with `#/`
// =============================================================================

describe("default-prefix: default hashPrefix is empty string", () => {
  test.prop([arbSimpleRouteName], { numRuns: NUM_RUNS.standard })(
    "buildUrl with no prefix starts with `#/`",
    (routeName: string) => {
      const router = createHashRouter("");
      const url = router.buildUrl(routeName, {});

      expect(url.startsWith("#/")).toBe(true);
      expect(url.startsWith("#!/")).toBe(false);

      router.stop();
    },
  );

  test.prop([arbSimpleRouteName], { numRuns: NUM_RUNS.standard })(
    "createHashPrefixRegex returns null for empty prefix",
    (_routeName: string) => {
      const regex = createHashPrefixRegex("");

      expect(regex).toBeNull();
    },
  );
});

// =============================================================================
// Encoding: query params roundtrip through buildUrl → matchUrl
// =============================================================================

describe("encoding: path params correctly encode and decode through URL", () => {
  test.prop([arbHashPrefix, arbParamValue], { numRuns: NUM_RUNS.standard })(
    "path param id is preserved after buildUrl → matchUrl roundtrip",
    (hashPrefix: string, idValue: string) => {
      const router = createHashRouter(hashPrefix);
      const url = router.buildUrl("users.view", { id: idValue });
      const state = router.matchUrl(`https://example.com${url}`);

      expect(state).toBeDefined();
      expect(state!.params.id).toStrictEqual(idValue);

      router.stop();
    },
  );

  test.prop([arbHashPrefix, arbParamValue], {
    numRuns: NUM_RUNS.standard,
  })(
    "path param value in URL matches buildPath output exactly",
    (hashPrefix: string, idValue: string) => {
      const router = createHashRouter(hashPrefix);
      const url = router.buildUrl("users.view", { id: idValue });
      const state = router.matchUrl(`https://example.com${url}`);
      const expectedPath = router.buildPath("users.view", { id: idValue });

      expect(state).toBeDefined();
      expect(state!.path).toStrictEqual(expectedPath);

      router.stop();
    },
  );
});

// =============================================================================
// Encoding: URL-unsafe chars survive buildUrl → matchUrl roundtrip
// =============================================================================

describe("unsafe-encoding: URL-unsafe characters roundtrip through hash URL", () => {
  test.prop([arbHashPrefix, arbUnsafeIdParam], {
    numRuns: NUM_RUNS.standard,
  })(
    "arbitrary string id is preserved after buildUrl → matchUrl roundtrip",
    (hashPrefix: string, idValue: string) => {
      const router = createHashRouter(hashPrefix);
      const url = router.buildUrl("users.view", { id: idValue });
      const state = router.matchUrl(`https://example.com${url}`);

      expect(state).toBeDefined();
      expect(state!.name).toBe("users.view");
      expect(state!.params.id).toStrictEqual(idValue);

      router.stop();
    },
  );
});

// =============================================================================
// Base: base option prepends path before hash
// =============================================================================

describe("base: base option is prepended before hash in buildUrl", () => {
  test.prop([arbBase, arbHashPrefix, arbSimpleRouteName], {
    numRuns: NUM_RUNS.standard,
  })(
    "buildUrl output starts with `${base}#${prefix}/`",
    (base: string, hashPrefix: string, routeName: string) => {
      const router = createHashRouter(hashPrefix, base);
      const url = router.buildUrl(routeName, {});

      expect(url.startsWith(`${base}#${hashPrefix}/`)).toBe(true);

      router.stop();
    },
  );

  test.prop([arbBase, arbHashPrefix, arbSimpleRouteName], {
    numRuns: NUM_RUNS.standard,
  })(
    "buildUrl → matchUrl roundtrip works with base",
    (base: string, hashPrefix: string, routeName: string) => {
      const router = createHashRouter(hashPrefix, base);
      const url = router.buildUrl(routeName, {});
      const state = router.matchUrl(`https://example.com${url}`);

      expect(state).toBeDefined();
      expect(state!.name).toBe(routeName);

      router.stop();
    },
  );
});

// =============================================================================
// Empty-hash fallback: extractHashPath returns "/" for prefix-only hash
// =============================================================================

describe("empty-hash fallback: extractHashPath returns '/' when hash has no path", () => {
  test.prop([arbRegexSpecialPrefix], { numRuns: NUM_RUNS.thorough })(
    "hash with prefix only (no path) yields '/'",
    (prefix: string) => {
      const regex = createHashPrefixRegex(prefix);
      const path = extractHashPath(`#${prefix}`, regex);

      expect(path).toBe("/");
    },
  );

  test.prop([arbHashPrefix], { numRuns: NUM_RUNS.standard })(
    "bare '#' with null regex yields '/'",
    (_prefix: string) => {
      const path = extractHashPath("#", null);

      expect(path).toBe("/");
    },
  );

  test.prop([arbHashPrefix], { numRuns: NUM_RUNS.standard })(
    "bare '#' yields '/' regardless of configured prefix (#504)",
    (prefix: string) => {
      const regex = createHashPrefixRegex(prefix);
      const path = extractHashPath("#", regex);

      expect(path).toBe("/");
    },
  );

  test.prop([arbHashPrefix], { numRuns: NUM_RUNS.standard })(
    "empty hash '' yields '/' regardless of configured prefix (#504)",
    (prefix: string) => {
      const regex = createHashPrefixRegex(prefix);
      const path = extractHashPath("", regex);

      expect(path).toBe("/");
    },
  );
});

// =============================================================================
// Search Params: query params survive buildUrl → matchUrl roundtrip
// =============================================================================

describe("search-params: query params preserved through hash URL matchUrl", () => {
  test.prop(
    [
      arbHashPrefix,
      fc.constantFrom("1", "10", "42"),
      fc.constantFrom("asc", "desc", "name"),
    ],
    { numRuns: NUM_RUNS.standard },
  )(
    "search params in hash URL are parsed correctly by matchUrl",
    (hashPrefix: string, page: string, sort: string) => {
      // `loose`: the subject here is whether a query written AFTER the hash
      // reaches the matcher at all. `page` / `sort` are declared by no route in
      // the fixture, so under `default` the mode gate (#1575) would drop them
      // before `state.search` and the property would pass or fail on the gate's
      // policy instead of on the plumbing it is named after.
      const router = createHashRouter(hashPrefix, "", "loose");

      const baseUrl = router.buildUrl("users.list", {});
      const urlWithParams = `https://example.com${baseUrl}?page=${page}&sort=${sort}`;
      const state = router.matchUrl(urlWithParams);

      expect(state).toBeDefined();
      expect(state!.name).toBe("users.list");
      // Query params live in the dedicated search channel (RFC-4 M2), and the
      // URL direction parses `?page=1` into a number.
      expect(String(state!.search.page as number)).toBe(page);
      expect(state!.search.sort).toBe(sort);

      router.stop();
    },
  );
});

// =============================================================================
// Rejection: matchUrl returns undefined for unparseable URLs
// =============================================================================

describe("rejection: matchUrl returns undefined for unmatched hash path", () => {
  test.prop([arbHashPrefix], { numRuns: NUM_RUNS.standard })(
    "matchUrl returns undefined when hash path matches no route",
    (hashPrefix: string) => {
      const router = createHashRouter(hashPrefix);
      const url = `https://example.com/#${hashPrefix}/this/route/does/not/exist`;
      const state = router.matchUrl(url);

      expect(state).toBeUndefined();

      router.stop();
    },
  );
});

// =============================================================================
// Determinism: buildUrl is a pure function
// =============================================================================

describe("determinism: repeated buildUrl calls produce identical output", () => {
  test.prop([arbBase, arbHashPrefix, arbSimpleRouteName], {
    numRuns: NUM_RUNS.standard,
  })(
    "same (name, params) inputs produce same URL",
    (base: string, hashPrefix: string, routeName: string) => {
      const router = createHashRouter(hashPrefix, base);
      const url1 = router.buildUrl(routeName, {});
      const url2 = router.buildUrl(routeName, {});

      expect(url1).toBe(url2);

      router.stop();
    },
  );
});

// =============================================================================
// Path suffix: buildUrl ends with buildPath on a route without forwardTo
// =============================================================================

describe("path suffix: buildUrl ends with buildPath on a route without forwardTo", () => {
  test.prop([arbBase, arbHashPrefix, arbSimpleRouteName, arbParamValue], {
    numRuns: NUM_RUNS.standard,
  })(
    "buildUrl(name, params).endsWith(buildPath(name, params))",
    (base: string, hashPrefix: string, routeName: string, idValue: string) => {
      const router = createHashRouter(hashPrefix, base);
      const params = routeName === "users.list" ? { id: idValue } : {};
      const url = router.buildUrl(routeName, params);
      const path = router.buildPath(routeName, params);

      expect(url.endsWith(path)).toBe(true);

      router.stop();
    },
  );
});

// =============================================================================
// Leading-slash invariant: extractHashPath on well-formed hash always starts with '/'
// =============================================================================

describe("leading-slash invariant: extracted path starts with '/'", () => {
  test.prop([arbHashPrefix, arbSimpleRouteName], {
    numRuns: NUM_RUNS.standard,
  })(
    "extractHashPath on hash produced by buildUrl always starts with '/'",
    (hashPrefix: string, routeName: string) => {
      const regex = createHashPrefixRegex(hashPrefix);
      const router = createHashRouter(hashPrefix);
      const url = router.buildUrl(routeName, {});
      // buildUrl is "${base}#${prefix}${path}" — with empty base here,
      // the full URL starts with '#' so the hash is the URL itself.
      const hash = url.slice(url.indexOf("#"));
      const path = extractHashPath(hash, regex);

      expect(path.startsWith("/")).toBe(true);

      router.stop();
    },
  );
});

// =============================================================================
// Injectivity: distinct route names yield distinct URLs
// =============================================================================

describe("injectivity: distinct routes produce distinct URLs", () => {
  test.prop([arbBase, arbHashPrefix], { numRuns: NUM_RUNS.standard })(
    "buildUrl('home') !== buildUrl('users.list')",
    (base: string, hashPrefix: string) => {
      const router = createHashRouter(hashPrefix, base);

      expect(router.buildUrl("home", {})).not.toBe(
        router.buildUrl("users.list", {}),
      );

      router.stop();
    },
  );
});

// =============================================================================
// Arbitrary multi-key query params roundtrip
// =============================================================================

describe("multi-key query params survive matchUrl parsing", () => {
  test.prop([arbHashPrefix, arbStringParams], {
    numRuns: NUM_RUNS.standard,
  })(
    "arbitrary query dictionary is parsed correctly",
    (hashPrefix: string, params: Record<string, string>) => {
      // `loose` for the same reason as above, and here it is structural: the
      // dictionary is ARBITRARY, so no route could declare its keys.
      const router = createHashRouter(hashPrefix, "", "loose");
      const base = router.buildUrl("users.list", {});
      const query = new URLSearchParams(params).toString();
      const state = router.matchUrl(`https://example.com${base}?${query}`);

      expect(state).toBeDefined();
      expect(state!.name).toBe("users.list");

      for (const [key, value] of Object.entries(params)) {
        // The search channel (RFC-4 M2); the URL direction may parse a numeric
        // string into a number, so compare by printed form.
        expect(String(state!.search[key] as string | number)).toBe(value);
      }

      router.stop();
    },
  );
});

// =============================================================================
// Query collision: inner hash query takes precedence over outer search
// =============================================================================

describe("base normalization: non-canonical base survives roundtrip", () => {
  test.prop([arbRawBase, arbHashPrefix, arbSimpleRouteName], {
    numRuns: NUM_RUNS.standard,
  })(
    "non-normalized base (trailing slash, missing leading slash) works via matchUrl",
    (base: string, hashPrefix: string, routeName: string) => {
      const router = createHashRouter(hashPrefix, base);
      const url = router.buildUrl(routeName, {});
      const state = router.matchUrl(`https://example.com${url}`);

      expect(state).toBeDefined();
      expect(state!.name).toBe(routeName);

      router.stop();
    },
  );
});

describe("query collision: inner hash query is source of truth", () => {
  test.prop(
    [
      arbHashPrefix,
      fc.constantFrom("1", "10", "42"),
      fc.constantFrom("asc", "desc"),
    ],
    { numRuns: NUM_RUNS.standard },
  )(
    "outer ?... is ignored when hash has its own query",
    (hashPrefix: string, page: string, sort: string) => {
      // `loose` is load-bearing for the NEGATIVE half. Under `default` the mode
      // gate drops every undeclared key, so `outer` would be absent whatever the
      // precedence rule did — the assertion would pass for the wrong reason and
      // stop discriminating. In `loose` an undeclared key IS admitted, so
      // `outer`'s absence can only mean the outer query never reached the
      // matcher.
      const router = createHashRouter(hashPrefix, "", "loose");
      const url = `https://example.com/?outer=1#${hashPrefix}/users/list?page=${page}&sort=${sort}`;
      const state = router.matchUrl(url);

      expect(state).toBeDefined();
      expect(state!.name).toBe("users.list");
      expect(state!.path).toBe(`/users/list?page=${page}&sort=${sort}`);
      // Query params live in the dedicated search channel (RFC-4 M2).
      expect(String(state!.search.page as number)).toBe(page);
      expect(state!.search.sort).toBe(sort);
      expect(state!.search.outer).toBeUndefined();

      router.stop();
    },
  );
});

// =============================================================================
// Mode gate: an undeclared key in the hash query is dropped under `default`
// =============================================================================

describe("mode gate: the hash query obeys queryParamsMode (#1575)", () => {
  test.prop(
    [
      arbHashPrefix,
      fc.constantFrom("1", "10", "42"),
      fc.constantFrom("asc", "desc"),
    ],
    { numRuns: NUM_RUNS.standard },
  )(
    "a key no route declares does not reach state.search under `default`",
    (hashPrefix: string, page: string, sort: string) => {
      // The counterpart of the three `loose` properties above, and the reason
      // they had to ask for that mode. No route in the fixture declares `?page`
      // or `?sort`, and under `default` the URL build prints declared names
      // only — so admitting them would publish a `state.search` its own
      // `state.path` contradicts (INVARIANTS makeState #6). The gate drops them
      // instead, and the state round-trips through its own path.
      const router = createHashRouter(hashPrefix);
      const url = `https://example.com/#${hashPrefix}/users/list?page=${page}&sort=${sort}`;
      const state = router.matchUrl(url);

      expect(state).toBeDefined();
      expect(state!.name).toBe("users.list");
      expect(state!.search).toStrictEqual({});
      expect(state!.path).toBe("/users/list");

      // The drop is not a loss of information the URL still carries: matching
      // the state's OWN path yields the same state.
      const again = router.matchUrl(
        `https://example.com/#${hashPrefix}${state!.path}`,
      );

      expect(again?.path).toBe(state!.path);
      expect(again?.search).toStrictEqual({});

      router.stop();
    },
  );
});

// =============================================================================
// Idempotence: extractHashPath applied to its own output is stable
// =============================================================================

describe("idempotence: extractHashPath is stable under its own output", () => {
  test.prop([arbHashPrefix, arbSimpleRouteName], {
    numRuns: NUM_RUNS.standard,
  })(
    "extractHashPath(buildUrl-hash, regex) re-wrapped with '#' yields the same path (null regex branch)",
    (_hashPrefix: string, routeName: string) => {
      // For null-regex branch: re-extract after wrapping with '#'
      const router = createHashRouter("");
      const url = router.buildUrl(routeName, {});
      const hash = url.slice(url.indexOf("#"));
      const first = extractHashPath(hash, null);
      const second = extractHashPath(`#${first}`, null);

      expect(second).toBe(first);

      router.stop();
    },
  );

  test.prop([fc.string()], { numRuns: NUM_RUNS.standard })(
    "extractHashPath(arbitrary-string, null) is idempotent when re-wrapped",
    (raw: string) => {
      const first = extractHashPath(raw, null);
      // Re-wrap with '#' to turn the path back into a valid hash form.
      const second = extractHashPath(`#${first}`, null);

      expect(second).toBe(first);
    },
  );
});

// =============================================================================
// Idempotence: normalizeBase(normalizeBase(x)) === normalizeBase(x)
// =============================================================================

describe("idempotence: normalizeBase is a projection", () => {
  test.prop([arbRawBase], { numRuns: NUM_RUNS.standard })(
    "normalizeBase(normalizeBase(base)) === normalizeBase(base) for fixture bases",
    (base: string) => {
      const once = normalizeBase(base);
      const twice = normalizeBase(once);

      expect(twice).toBe(once);
    },
  );

  test.prop(
    [
      fc
        .string({ minLength: 0, maxLength: 20 })
        // Drop bases that safeBaseRule would reject — validation is out of scope.
        // eslint-disable-next-line no-control-regex -- reject control chars
        .filter((s) => !/[\u0000-\u001F\u007F]/.test(s))
        .filter((s) => !s.split("/").includes("..")),
    ],
    { numRuns: NUM_RUNS.standard },
  )(
    "normalizeBase is idempotent for arbitrary strings that pass safeBaseRule",
    (base: string) => {
      const once = normalizeBase(base);
      const twice = normalizeBase(once);

      expect(twice).toBe(once);
    },
  );
});
