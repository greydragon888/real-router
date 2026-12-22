import { createRouter } from "@real-router/core";
import { getLifecycleApi } from "@real-router/core/api";
import { describe, it, expect } from "vitest";

import { validationPlugin } from "@real-router/validation-plugin";

/**
 * How a refusal describes the value it refused (`getTypeDescription`), read off
 * two messages. `addActivateGuard` hands its `:entry` check the caller's
 * handler and describes any handler that is neither a boolean nor a function
 * without reading it first; `buildPath` describes a params bag that is not a
 * plain object, which is where a boolean and a function are described.
 */
const router = ((): ReturnType<typeof createRouter> => {
  const built = createRouter([{ name: "home", path: "/home" }]);

  built.usePlugin(validationPlugin());

  return built;
})();

const lifecycle = getLifecycleApi(router);

function describedOf(call: () => unknown, head: string): string {
  try {
    call();
  } catch (error) {
    const message = (error as Error).message;

    expect(message.startsWith(head)).toBe(true);

    return message.slice(head.length);
  }

  throw new Error("no refusal");
}

/** The description of a handler `addActivateGuard` refuses. */
function described(value: unknown): string {
  return describedOf(() => {
    lifecycle.addActivateGuard("home", value as never);
  }, "[router.addActivateGuard] Handler must be a boolean or factory function, got ");
}

/** The description of a params bag `buildPath` refuses. */
function describedAsParams(value: unknown): string {
  return describedOf(
    () => router.buildPath("home", value as never),
    "[router.buildPath] params must be a plain object, got ",
  );
}

describe("Helper Functions", () => {
  describe("getTypeDescription", () => {
    it("returns 'null' for null", () => {
      expect(described(null)).toBe("null");
    });

    it("returns 'undefined' for undefined", () => {
      expect(described(undefined)).toBe("undefined");
    });

    it("returns 'array[N]' for arrays with length", () => {
      expect(described([])).toBe("array[0]");
      expect(described([1, 2, 3])).toBe("array[3]");
      expect(described(["a", "b"])).toBe("array[2]");
      expect(described(Array.from({ length: 10 }))).toBe("array[10]");
    });

    it("returns constructor name for class instances", () => {
      expect(described(new Date())).toBe("Date");
      expect(described(new Error("test"))).toBe("Error");
      expect(described(/regex/)).toBe("RegExp");

      class CustomClass {
        public test() {
          return true;
        }
      }

      expect(described(new CustomClass())).toBe("CustomClass");
    });

    it("returns 'object' for plain objects", () => {
      expect(described({})).toBe("object");
      expect(described({ a: 1 })).toBe("object");
      expect(described(Object.create(null))).toBe("object");
    });

    it("returns 'object' for objects with an adversarial own constructor (#787)", () => {
      // An own `constructor` that is not a real constructor function must not
      // crash (null) or yield a non-string (string/number) — only a function
      // constructor has a usable `.name`.
      expect(described({ constructor: null })).toBe("object");
      expect(described({ constructor: "evil" })).toBe("object");
      expect(described({ constructor: 42 })).toBe("object");
      expect(described({ constructor: {} })).toBe("object");
      expect(described({ constructor: { name: "Widget" } })).toBe("object");
    });

    it("reads the constructor's `name` once, so a drifting `name` cannot pass a non-string (#2823)", () => {
      let reads = 0;
      const constructor = (): void => {};

      Object.defineProperty(constructor, "name", {
        get(): unknown {
          reads += 1;

          return reads === 1 ? "Widget" : Symbol("drift");
        },
      });

      expect(described({ constructor })).toBe("Widget");
      expect(reads).toBe(1);
    });

    it("returns 'object' for a throwing `constructor` / `.name` getter or Proxy (#1052)", () => {
      // A throwing accessor (own `constructor` getter, a function constructor
      // with a throwing `.name` getter, or a Proxy that throws on [[Get]]) must
      // NOT crash the refusal — the same never-crash contract as the
      // non-function #787 value above, for a throwing *getter* rather than a
      // throwing *value*.
      const evilCtorGetter = Object.defineProperty({}, "constructor", {
        get() {
          throw new Error("BOOM");
        },
      });

      expect(described(evilCtorGetter)).toBe("object");

      // eslint-disable-next-line @typescript-eslint/no-empty-function -- name-carrier ctor; only its throwing `.name` getter matters
      function EvilName() {}
      Object.defineProperty(EvilName, "name", {
        get() {
          throw new Error("BOOM");
        },
      });

      expect(described(Object.create(EvilName.prototype))).toBe("object");

      expect(
        described(
          new Proxy(
            {},
            {
              get() {
                throw new Error("BOOM");
              },
            },
          ),
        ),
      ).toBe("object");
    });

    it("returns 'object' when the constructor's `name` is not a string (#2823)", () => {
      // The description lands in a message: a Symbol or a null-prototype object
      // handed back breaks the message, and a number prints as a type.
      for (const name of [Symbol("name"), Object.create(null), 42]) {
        const constructor = (): void => {};

        Object.defineProperty(constructor, "name", { value: name });

        expect(described({ constructor })).toBe("object");
      }
    });

    it("returns 'object' for a revoked proxy and for an array proxy whose `length` read throws (#2823)", () => {
      const { proxy, revoke } = Proxy.revocable({}, {});

      revoke();

      expect(described(proxy)).toBe("object");
      expect(
        described(
          new Proxy([], {
            get(_target, key) {
              if (key === "length") {
                throw new Error("BOOM");
              }

              return;
            },
          }),
        ),
      ).toBe("object");
    });

    it("returns 'object' for anonymous class instances (#787)", () => {
      // An anonymous class has an empty constructor name; fall back to "object"
      // rather than returning an empty string.
      expect(
        described(
          new (class {
            x = 1;
          })(),
        ),
      ).toBe("object");
    });

    it("returns typeof for primitives", () => {
      expect(described("string")).toBe("string");
      expect(described(123)).toBe("number");
      expect(describedAsParams(true)).toBe("boolean");
      expect(describedAsParams(false)).toBe("boolean");
      expect(described(Symbol("test"))).toBe("symbol");
      expect(described(123n)).toBe("bigint");
    });

    it("returns 'function' for functions", () => {
      expect(describedAsParams(() => {})).toBe("function");

      // eslint-disable-next-line @typescript-eslint/no-extraneous-class
      expect(describedAsParams(class Test {})).toBe("function");
    });

    it("handles edge cases", () => {
      expect(described(Number.NaN)).toBe("number");
      expect(described(Infinity)).toBe("number");
      expect(described(-Infinity)).toBe("number");
    });

    it("handles Map and Set", () => {
      expect(described(new Map())).toBe("Map");
      expect(described(new Set())).toBe("Set");
      expect(described(new WeakMap())).toBe("WeakMap");
      expect(described(new WeakSet())).toBe("WeakSet");
    });

    it("handles Promise", () => {
      expect(described(Promise.resolve())).toBe("Promise");
    });

    it("returns 'bigint' for BigInt constructor values", () => {
      expect(described(42n)).toBe("bigint");
      expect(described(0n)).toBe("bigint");
      expect(described(9_007_199_254_740_991n)).toBe("bigint");
    });
  });
});
