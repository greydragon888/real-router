import { describe, expect, it } from "vitest";

import { createRouter } from "@real-router/core";
import { getPluginApi } from "@real-router/core/api";

import type { Route, Router } from "@real-router/core";

/**
 * A router core cannot find in its registry is one of THREE things, and the
 * refusal says which (#2294, #3399).
 *
 * Core identifies a router by object IDENTITY in a `WeakMap`, so
 * `getInternals` misses for:
 *
 * 1. **an object that is not a router** — a test double, a wrong argument.
 *    `buildHref` accepts a `Router`-SHAPED object by contract;
 * 2. **a stand-in for a real router** — the PROXY `reactive()` / Pinia wrap it
 *    in, or an object that inherits from it: a different key.
 *    `packages/vue/CLAUDE.md` has the remedy (`markRaw`);
 * 3. **a router of another build of `@real-router/core`** — one page can hold
 *    two versions, each with its own registry. `two-copies-3399.test.ts` holds
 *    this one, and the copies of one build beside it.
 *
 * ⚑ **A REAL router is behind cases 2 and 3, and none behind case 1.**
 * `[Symbol.for("real-router.router")]` answers that, since a global symbol
 * crosses the module boundary and a transparent proxy forwards the read;
 * `[Symbol.for("real-router.build")]` tells 2 from 3.
 *
 * ⚠ **The symbols pick a MESSAGE, they do not gate behaviour.** The WeakMap
 * decides who is served.
 */
const ROUTES: readonly Route[] = [
  { name: "home", path: "/" },
  { name: "old", path: "/old", forwardTo: "fresh" },
  { name: "fresh", path: "/fresh" },
];

async function started(): Promise<Router> {
  const router = createRouter([...ROUTES]);

  await router.start("/");

  return router;
}

/** What a call refused with, by its class and its message, or `"ACCEPTED"`. */
function refusal(run: () => unknown): string {
  try {
    run();

    return "ACCEPTED";
  } catch (error) {
    return String(error);
  }
}

/** What stands in for a router, by what it is. */
const STAND_INS: readonly (readonly [string, (router: Router) => Router])[] = [
  ["a Proxy over a router", (router) => new Proxy(router, {})],
  [
    "an object that inherits from a router",
    (router) => Object.create(router) as Router,
  ],
];

/** What has a router's members and is none. */
const DOUBLES: readonly (readonly [string, (router: Router) => object])[] = [
  ["an object of one method", () => ({ buildPath: () => "/" })],
  [
    "a spread of a router's own properties",
    (router) => ({
      ...(router as unknown as Record<string, unknown>),
      navigate: () => undefined,
    }),
  ],
];

/** The symbols the refusal reads off the caller's object. */
const MARKS = ["real-router.router", "real-router.build"] as const;

describe("a router core cannot find says WHY (#2294)", () => {
  it("the tables have every row", () => {
    expect(STAND_INS).toHaveLength(2);
    expect(DOUBLES).toHaveLength(2);
    expect(MARKS).toHaveLength(2);
  });

  it.each(STAND_INS)("%s is told it is a stand-in", async (_, over) => {
    const router = await started();

    expect(refusal(() => getPluginApi(over(router)))).toBe(
      "TypeError: [real-router] This is not the router itself but a stand-in, such as a Proxy over it (Vue `reactive()` / Pinia). Core knows a router by object identity — store the router with `markRaw`.",
    );

    router.stop();
  });

  // The contract `buildHref` depends on: a `Router`-shaped double is not a
  // router, and core must go on saying exactly that. Changing this message
  // would be a different change with different consumers.
  it.each(DOUBLES)(
    "CONTROL — %s is no router, and keeps the message it had",
    async (_, double) => {
      const router = await started();

      expect(
        refusal(() => getPluginApi(double(router) as unknown as Router)),
      ).toBe(
        "TypeError: [real-router] Invalid router instance — not found in internals registry",
      );

      router.stop();
    },
  );

  it("CONTROL — a registered router is still accepted", async () => {
    // Without this the cells above are equally true of a core that refuses
    // everything.
    const router = await started();

    expect(refusal(() => getPluginApi(router))).toBe("ACCEPTED");

    router.stop();
  });

  it("the marks of a router are not listed and cannot be changed", () => {
    const router = createRouter([...ROUTES]);
    const fixed = { writable: false, enumerable: false, configurable: false };

    expect(
      MARKS.map((mark) =>
        Object.getOwnPropertyDescriptor(router, Symbol.for(mark)),
      ),
    ).toStrictEqual([
      { value: true, ...fixed },
      { value: expect.any(Symbol), ...fixed },
    ]);
  });

  it("a router of a release that names no build is told it is an older one", () => {
    // What such a release puts on a router: the brand alone.
    const older = Object.defineProperty({}, Symbol.for("real-router.router"), {
      value: true,
    }) as Router;

    expect(refusal(() => getPluginApi(older))).toBe(
      "TypeError: [real-router] This router belongs to another copy of @real-router/core: an older version built it, and this copy is a source checkout. Copies share routers when they are of one build and on one global object — dedupe @real-router/core to one version.",
    );
  });

  // ⚠ The #1572 class: this diagnostic reads the caller's object, so it can
  // throw — and then the error comes FROM the diagnostic rather than from
  // core, which is the defect, not the report. The trap is selective because a
  // blanket one would throw before the WeakMap is even consulted.
  it.each(MARKS)(
    "a candidate whose read of `%s` throws is refused by core, not by the trap",
    async (mark) => {
      const router = await started();
      const hostile = new Proxy(router, {
        get(target, key, receiver) {
          if (key === Symbol.for(mark)) {
            throw new Error("hostile get trap");
          }

          return Reflect.get(target, key, receiver) as unknown;
        },
      });

      expect(refusal(() => getPluginApi(hostile))).toBe(
        "TypeError: [real-router] Invalid router instance — not found in internals registry",
      );

      router.stop();
    },
  );

  it("the two refusals are DISTINGUISHABLE, which is the point", async () => {
    const router = await started();
    const viaProxy = refusal(() => getPluginApi(new Proxy(router, {})));
    const viaStub = refusal(() =>
      getPluginApi({ buildPath: () => "/" } as unknown as Router),
    );

    expect(viaProxy).not.toBe(viaStub);

    router.stop();
  });
});
