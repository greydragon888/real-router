import { describe, expect, it } from "vitest";

import { defer, isDeferred } from "@real-router/ssr-data-plugin";

/**
 * The brand of a `defer()` payload, read from the global symbol registry as
 * another copy of this package reads it: the brand is `Symbol.for`, so two
 * copies in one realm agree on it.
 */
const DEFER_BRAND = Symbol.for("@real-router/ssr-data-plugin/defer");

describe("defer()", () => {
  describe("happy path", () => {
    it("returns a payload with critical, deferred, and brand", () => {
      const promise = Promise.resolve(42);
      const payload = defer({
        critical: { name: "Alice" },
        deferred: { score: promise },
      });

      expect(payload.critical).toStrictEqual({ name: "Alice" });
      expect(payload.deferred.score).toBe(promise);
      expect(isDeferred(payload)).toBe(true);
    });

    it("freezes the payload", () => {
      const payload = defer({
        critical: { name: "Alice" },
        deferred: { score: Promise.resolve(0) },
      });

      expect(Object.isFrozen(payload)).toBe(true);
    });

    it("freezes the inner deferred map (not just the payload root)", () => {
      const payload = defer({
        critical: null,
        deferred: { score: Promise.resolve(1) },
      });

      expect(Object.isFrozen(payload.deferred)).toBe(true);
    });

    it("does not freeze the caller's original deferred reference", () => {
      const userMap: Record<string, Promise<unknown>> = {
        score: Promise.resolve(1),
      };

      defer({ critical: null, deferred: userMap });

      // Caller's reference stays mutable — defer() works on a clone.
      expect(Object.isFrozen(userMap)).toBe(false);
    });

    it("isolates payload.deferred from post-construction mutations of the caller's map", () => {
      const userMap: Record<string, Promise<unknown>> = {
        score: Promise.resolve(1),
      };
      const payload = defer({ critical: null, deferred: userMap });

      // Late mutation by the caller — possibly a non-promise, possibly a
      // reserved key, possibly a synchronously-rejecting promise. None of
      // these should leak into the payload.
      const lateAdd = Promise.reject(new Error("late"));

      lateAdd.catch(() => {
        /* prevent unhandledRejection in this test */
      });
      userMap.evil = lateAdd;

      expect(Object.keys(payload.deferred)).toStrictEqual(["score"]);
      expect("evil" in payload.deferred).toBe(false);
    });

    it("supports empty deferred record", () => {
      const payload = defer({
        critical: "shell",
        deferred: {},
      });

      expect(isDeferred(payload)).toBe(true);
      expect(Object.keys(payload.deferred)).toHaveLength(0);
    });

    it("preserves promise reference identity", () => {
      const p1 = Promise.resolve("a");
      const p2 = Promise.resolve("b");
      const payload = defer({ critical: 0, deferred: { p1, p2 } });

      expect(payload.deferred.p1).toBe(p1);
      expect(payload.deferred.p2).toBe(p2);
    });

    it("accepts critical === undefined and is properly branded", () => {
      // Edge case — wire-format-wise, `critical: undefined` serialises to
      // `null` (via JSON.stringify's contract) or is omitted entirely from
      // the JSON output depending on the consumer's serializer. The
      // structural shape and branding must hold regardless.
      const payload = defer({
        critical: undefined,
        deferred: { x: Promise.resolve(1) },
      });

      expect(isDeferred(payload)).toBe(true);
      expect(payload.critical).toBeUndefined();
      expect(Object.keys(payload.deferred)).toStrictEqual(["x"]);
    });

    it("handles a mix of native promises and duck-typed thenables in the same deferred map", () => {
      const native = Promise.resolve("n");
      const noopFn = (): void => undefined;
      const thenable = Object.assign(Object.create(null), {
        // eslint-disable-next-line unicorn/no-thenable -- intentional duck-type
        then: noopFn,
      }) as unknown as Promise<unknown>;

      const payload = defer({
        critical: 0,
        deferred: { n: native, t: thenable },
      });

      expect(isDeferred(payload)).toBe(true);
      expect(payload.deferred.n).toBe(native);
      expect(payload.deferred.t).toBe(thenable);
    });

    it("supports a large deferred map (1000 keys) without throwing or losing entries", () => {
      // Smoke test — no algorithmic claim beyond "no O(N²) regression in
      // the validation loop will trip the watchdog". 1000 keys takes
      // ~milliseconds on CI.
      const deferred: Record<string, Promise<number>> = {};
      const keys: string[] = [];

      for (let i = 0; i < 1000; i++) {
        const k = `k${i}`;

        deferred[k] = Promise.resolve(i);
        keys.push(k);
      }

      const payload = defer({ critical: null, deferred });

      expect(isDeferred(payload)).toBe(true);
      expect(Object.keys(payload.deferred)).toHaveLength(1000);
      expect(Object.keys(payload.deferred)).toStrictEqual(keys);
    });

    it("strict-mode mutation of the frozen deferred map throws", () => {
      // Module-level strict mode applies to all ESM test files. Frozen
      // objects throw on property assignment under strict — the test
      // documents this so a future change that swaps `Object.freeze` for
      // `Object.preventExtensions` (or just leaves the map mutable) would
      // surface here rather than as a downstream wire-format corruption.
      const payload = defer({
        critical: null,
        deferred: { x: Promise.resolve(1) },
      });

      expect(() => {
        (payload.deferred as Record<string, unknown>).evil = Promise.resolve(2);
      }).toThrow(TypeError);
    });
  });

  describe("validation", () => {
    it("rejects null options", () => {
      expect(() =>
        defer(
          null as unknown as {
            critical: number;
            deferred: Record<string, Promise<unknown>>;
          },
        ),
      ).toThrow(TypeError);
    });

    it("rejects non-object options", () => {
      expect(() =>
        defer(
          "invalid" as unknown as {
            critical: number;
            deferred: Record<string, Promise<unknown>>;
          },
        ),
      ).toThrow(TypeError);
    });

    it("rejects null deferred", () => {
      expect(() =>
        defer({
          critical: 1,
          deferred: null as unknown as Record<string, Promise<unknown>>,
        }),
      ).toThrow("`deferred` must be a non-null");
    });

    it("rejects non-object deferred", () => {
      expect(() =>
        defer({
          critical: 1,
          deferred: 123 as unknown as Record<string, Promise<unknown>>,
        }),
      ).toThrow("`deferred` must be a non-null");
    });

    it("rejects array deferred", () => {
      expect(() =>
        defer({
          critical: 1,
          deferred: [] as unknown as Record<string, Promise<unknown>>,
        }),
      ).toThrow("`deferred` must be a non-null");
    });

    it("rejects non-promise values in deferred", () => {
      expect(() =>
        defer({
          critical: 1,
          deferred: {
            x: 5 as unknown as Promise<unknown>,
          },
        }),
      ).toThrow(/deferred\.x.+must be a Promise/);
    });

    it("rejects null values in deferred", () => {
      expect(() =>
        defer({
          critical: 1,
          deferred: {
            x: null as unknown as Promise<unknown>,
          },
        }),
      ).toThrow(/deferred\.x.+must be a Promise/);
    });

    it("rejects __proto__ as a deferred key (prototype-pollution defence)", () => {
      expect(() =>
        defer({
          critical: 1,

          deferred: { ["__proto__" as any]: Promise.resolve(1) },
        }),
      ).toThrow(/is reserved/);
    });

    it("rejects constructor as a deferred key", () => {
      expect(() =>
        defer({
          critical: 1,
          deferred: { constructor: Promise.resolve(1) },
        }),
      ).toThrow(/is reserved/);
    });

    it("rejects prototype as a deferred key", () => {
      expect(() =>
        defer({
          critical: 1,
          deferred: { prototype: Promise.resolve(1) },
        }),
      ).toThrow(/is reserved/);
    });

    it("accepts thenables (duck-typed promises)", () => {
      const noopFn = (): void => undefined;
      const thenable = Object.assign(Object.create(null), {
        // duck-typed thenable: validator only checks `typeof then === 'function'`.
        // eslint-disable-next-line unicorn/no-thenable -- intentional duck-typed thenable for the validator
        then: noopFn,
      }) as unknown as Promise<unknown>;

      const payload = defer({
        critical: 1,
        deferred: { x: thenable },
      });

      // Branding must survive even when the deferred value is a duck-type
      // (not a native Promise). Without this check a regression where the
      // validator silently rejects thenables — or where branding is gated
      // on `instanceof Promise` — would slip past `not.toThrow()`.
      expect(isDeferred(payload)).toBe(true);
      expect(payload.critical).toBe(1);
      expect(payload.deferred.x).toBe(thenable);
    });
  });

  describe("isDeferred()", () => {
    it("returns false for null", () => {
      expect(isDeferred(null)).toBe(false);
    });

    it("returns false for inherited brand (prototype-chain bypass)", () => {
      // The brand symbol is a `Symbol.for(...)` — anyone in the same
      // realm can fabricate it. The defence is `Object.hasOwn`: an object
      // that inherits the brand from its prototype must NOT be tagged
      // as a defer() payload, otherwise a foreign-prototype attack could
      // smuggle a no-`critical`/no-`deferred` value into the defer branch
      // of writeLoaderResult.
      const proto = { [DEFER_BRAND]: true };
      const inherited = Object.create(proto) as Record<symbol, unknown>;

      // Sanity: the brand IS visible via prototype lookup.
      expect(inherited[DEFER_BRAND]).toBe(true);

      // But isDeferred must reject because the brand isn't OWN.
      expect(isDeferred(inherited)).toBe(false);
    });

    it("returns true only when the brand is an OWN property", () => {
      const own: Record<symbol, unknown> = { [DEFER_BRAND]: true };

      expect(isDeferred(own)).toBe(true);
    });

    it("returns false for undefined", () => {
      expect(isDeferred(undefined)).toBe(false);
    });

    it("returns false for primitives", () => {
      expect(isDeferred(42)).toBe(false);
      expect(isDeferred("string")).toBe(false);
      expect(isDeferred(true)).toBe(false);
    });

    it("returns false for plain objects", () => {
      expect(isDeferred({})).toBe(false);
      expect(isDeferred({ critical: 1, deferred: {} })).toBe(false);
    });

    it("returns false for arrays", () => {
      expect(isDeferred([])).toBe(false);
    });

    it("returns true for defer() output", () => {
      const payload = defer({
        critical: 1,
        deferred: { x: Promise.resolve(1) },
      });

      expect(isDeferred(payload)).toBe(true);
    });
  });

  // Regression: an eagerly-rejected deferred promise (e.g. validation
  // shortcut inside the loader) used to race the server-side
  // `injectDeferredScripts` `.then(...)` attachment, emitting a Node
  // `unhandledRejection` warning before the wire-format settler had a
  // chance to register. defer() now attaches a no-op sibling handler at
  // construction time so the runtime sees the promise as "handled".
  describe("unhandled-rejection suppression", () => {
    it("does not emit unhandledRejection when a deferred promise rejects synchronously", async () => {
      const seen: unknown[] = [];
      const onReject = (reason: unknown): void => {
        seen.push(reason);
      };

      process.on("unhandledRejection", onReject);

      try {
        const failing = Promise.reject(new Error("eager"));

        defer({ critical: null, deferred: { failing } });

        // Macrotask + microtask drain so unhandledRejection has a chance
        // to fire if the suppression broke.
        await new Promise((r) => setTimeout(r, 10));
        await Promise.resolve();

        expect(seen).toHaveLength(0);

        // The original rejection is still observable downstream — the
        // sibling `.catch(() => {})` does NOT consume it, only marks it
        // as handled for Node's tracker.
        await expect(failing).rejects.toThrow("eager");
      } finally {
        process.off("unhandledRejection", onReject);
      }
    });
  });
});
