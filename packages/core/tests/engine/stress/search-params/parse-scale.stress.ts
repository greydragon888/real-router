import { describe, expect, it, vi } from "vitest";

import { build, parseQuery } from "../../../../src/engine/search-params";

/**
 * Scale guards for `parseQuery` breadth and array accumulation.
 *
 * `parseQuery` is on the router hot path (every navigation parses the query string)
 * and the input is user-controlled (the address bar). These assert what unit and
 * property tests (small inputs, ≤5 keys) cannot: across tens of thousands of
 * params, parseQuery (a) drops/merges/cross-wires no key and accumulates arrays in
 * order, and (b) stays well below quadratic. The precise, non-flaky guard is the
 * structural correctness at scale (count + sampled identity). Each timing ceiling
 * names the O(n²) regression it catches and sits at least 100× above the healthy
 * time and at most a third of that regression's time, so it neither flakes under
 * load nor passes the regression; the key-only case counts its scans instead.
 *
 * **No heap tests:** `parseQuery` returns a fresh object and retains nothing (the only
 * caches are the fixed `DEFAULT_OPTIONS`/strategy singletons), so a create→drop
 * loop is GC-masked — a heap-threshold assertion here would be theatre. **No
 * recursion-depth guard:** parseQuery is fully iterative; there is no stack to blow.
 */

describe("parseQuery: wide breadth (distinct keys)", () => {
  const N = 50_000;
  const qs = Array.from({ length: N }, (_, i) => `k${i}=v${i}`).join("&");

  it(`parses ${N} distinct params with no key dropped, merged, or cross-wired`, () => {
    parseQuery(qs); // warm up JIT before timing

    const t0 = performance.now();
    const parsed = parseQuery(qs);
    const ms = performance.now() - t0;

    // Precise guard: every key present exactly once, mapped to its own value.
    expect(Object.keys(parsed)).toHaveLength(N);

    for (let i = 0; i < N; i += 1009) {
      expect(parsed[`k${i}`]).toBe(`v${i}`);
    }

    // Catastrophe-guard for an O(n²) collision-detection regression: an
    // `Object.keys().includes` rescan in place of `Object.hasOwn`. The no-drop
    // count above is the precise discriminating guard.
    expect(ms).toBeLessThan(4000);
  });
});

describe("parseQuery: repeated-key array accumulation", () => {
  const K = 150_000;
  const qs = Array.from({ length: K }, (_, i) => `tag=v${i}`).join("&");

  it(`accumulates ${K} repeats of one key into an ordered array of length ${K}`, () => {
    parseQuery(qs, { numberFormat: "none" }); // warm up

    const t0 = performance.now();
    const parsed = parseQuery(qs, { numberFormat: "none" });
    const ms = performance.now() - t0;

    const tag = parsed.tag;

    expect(Array.isArray(tag)).toBe(true);
    expect(tag).toHaveLength(K);

    // Order is preserved across the accumulation (no shuffle/truncation).
    for (let i = 0; i < K; i += 1013) {
      expect((tag as string[])[i]).toBe(`v${i}`);
    }

    // Guards the O(1)-amortized push path against a copy-per-append regression
    // — `[...currentValue, v]` per repeat, O(n²).
    expect(ms).toBeLessThan(7000);
  });
});

describe("parseQuery: key-only chunks (no '=')", () => {
  const N = 300_000;
  const qs = "a&".repeat(N); // N repeats of the key-only chunk `a` (a&a&a&…)

  it(`parses ${N} key-only chunks in O(n) — the missing-'=' scan does not go quadratic`, () => {
    const parsed = parseQuery(qs);

    // Precise guard: a key-only chunk decodes to null (auto boolean), and the
    // repeated key accumulates one null per chunk in order (#1155/#1156).
    const a = parsed.a as unknown[];

    expect(Array.isArray(a)).toBe(true);
    expect(a).toHaveLength(N);
    expect(a[0]).toBeNull();
    expect(a[N - 1]).toBeNull();

    // The O(n²) regression (#1316) is a per-chunk `indexOf("=", start)` that
    // scans to the end of a string holding no `=`. The parse keeps one cursor
    // for the next `=`, so a string without one is searched for it once. The
    // count needs no scale, so it runs on a shorter input of the same shape.
    const indexOf = vi.spyOn(String.prototype, "indexOf");

    try {
      parseQuery("a&".repeat(10_000));

      const equalsScans = indexOf.mock.calls.filter(
        ([search]) => search === "=",
      ).length;

      expect(equalsScans).toBe(1);
    } finally {
      indexOf.mockRestore();
    }
  });
});

describe("parseQuery: comma array at scale (literal commas preserved)", () => {
  const N = 20_000;
  // Half the elements embed a literal comma → encoded as %2C by build and must
  // survive as a literal, distinct from the unencoded ',' element separator.
  const elements = Array.from({ length: N }, (_, i) =>
    i % 2 === 0 ? `a${i},b${i}` : `v${i}`,
  );
  const opts = { arrayFormat: "comma" as const, numberFormat: "none" as const };
  const qs = build({ list: elements }, opts);

  it(`splits ${N} comma elements in order, keeping embedded commas literal`, () => {
    const parsed = parseQuery(qs, opts);
    const list = parsed.list;

    expect(Array.isArray(list)).toBe(true);
    expect(list).toHaveLength(N);

    for (let i = 0; i < N; i += 503) {
      expect((list as string[])[i]).toBe(elements[i]);
    }
  });
});

describe("parseQuery: bracket array at scale", () => {
  const N = 20_000;
  const qs = Array.from({ length: N }, (_, i) => `items[]=v${i}`).join("&");
  const opts = {
    arrayFormat: "brackets" as const,
    numberFormat: "none" as const,
  };

  it(`accumulates ${N} bracketed elements into an ordered array`, () => {
    const parsed = parseQuery(qs, opts);
    const items = parsed.items;

    expect(Array.isArray(items)).toBe(true);
    expect(items).toHaveLength(N);

    for (let i = 0; i < N; i += 509) {
      expect((items as string[])[i]).toBe(`v${i}`);
    }
  });
});
