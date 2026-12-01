// #2141 / #1852 — `navigateWithHash` builds its options bag with a spread and
// then writes the fragment slot into it, and under the same-page bypass the
// `force` and `hashChange` slots (#3040).
//
// The spread produces no own key for those slots when the caller passed no
// extra options carrying one, so an assignment walks the prototype: an ambient
// accessor an application or a polyfill put on `Object.prototype` takes the
// value, and the navigation runs without the fragment it was asked for — or,
// without `force`, is refused as `SAME_STATES`.
//
// ⚠ `shared/dom-utils` feeds six packages, so one unguarded write here
// multiplies by six. This package is the dir's coverage owner (#1065 / #1086).
import { createRouter } from "@real-router/core";
import { describe, expect, it, vi } from "vitest";

import { navigateWithHash } from "../../../src/dom-utils/link-utils";

import type { Router, SearchParams } from "@real-router/core";

type Any = Record<string, unknown>;

const proto = Object.prototype as unknown as Any;

/** Runs `scenario` with an ambient accessor for `slot` on `Object.prototype`. */
const under = async <T>(
  slot: string,
  withSetter: boolean,
  scenario: () => Promise<T>,
  value?: unknown,
): Promise<{ seen: unknown[]; result: T | string }> => {
  const seen: unknown[] = [];
  const descriptor: PropertyDescriptor = {
    configurable: true,
    get: (): unknown => value,
  };

  if (withSetter) {
    descriptor.set = function (value: unknown): void {
      seen.push(value);
    };
  }

  Object.defineProperty(proto, slot, descriptor);

  try {
    return { seen, result: await scenario() };
  } catch (error) {
    const { code, message } = error as { code?: string; message: string };

    return { seen, result: `throws:${(code ?? message).slice(0, 70)}` };
  } finally {
    delete proto[slot];
  }
};

describe("#2141 — the fragment option is defined, not assigned", () => {
  const routes = [
    { name: "a", path: "/a" },
    { name: "b", path: "/b" },
  ];

  const navigate = async (): Promise<string> => {
    const router: Router = createRouter(routes as never, {});

    await router.start("/a");

    try {
      const state = (await navigateWithHash(
        router,
        "b",
        {},
        undefined,
        "SECTION",
      )) as unknown as { name: string };

      return `navigated:${state.name}`;
    } finally {
      router.dispose();
    }
  };

  it("an ambient setter never sees the fragment slot", async () => {
    const run = await under("hash", true, navigate);

    expect({ setterSaw: run.seen, outcome: run.result }).toStrictEqual({
      setterSaw: [],
      outcome: "navigated:b",
    });
  });

  it("a getter-only ambient slot does not make the navigation throw", async () => {
    const run = await under("hash", false, navigate);

    expect(run.result).toStrictEqual("navigated:b");
  });

  it("CONTROL — with no ambient member the navigation still runs", async () => {
    await expect(navigate()).resolves.toBe("navigated:b");
  });
});

describe("#2141 — the bypass flags are defined, not assigned (#3040)", () => {
  // On `/b`, a link naming no query takes the value arm; `[]` prints no key on
  // `b`, so a link carrying it takes the path arm. Both add the bypass.
  const routes = [
    { name: "a", path: "/a" },
    { name: "b", path: "/b?tags" },
  ];

  const ARMS: readonly (readonly [string, SearchParams | undefined])[] = [
    ["the value arm", undefined],
    ["the path arm", { tags: [] }],
  ];

  /** What the click committed, and the flags the navigation got as OWN keys. */
  const click = async (search: SearchParams | undefined): Promise<Any> => {
    const router: Router = createRouter(routes as never, {});

    await router.start("/b");

    const navigate = vi.spyOn(router, "navigate");

    try {
      const state = (await navigateWithHash(
        router,
        "b",
        {},
        search,
        "SECTION",
      )) as unknown as { name: string };
      const opts = navigate.mock.calls[0]?.[3] ?? {};

      return {
        outcome: `navigated:${state.name}`,
        force: Object.getOwnPropertyDescriptor(opts, "force")?.value,
        hashChange: Object.getOwnPropertyDescriptor(opts, "hashChange")?.value,
      };
    } finally {
      router.dispose();
    }
  };

  const BYPASSED = { outcome: "navigated:b", force: true, hashChange: true };

  describe.each(["force", "hashChange"])("the `%s` slot", (slot) => {
    it.each(ARMS)("%s: an ambient setter never sees it", async (_, search) => {
      const run = await under(slot, true, () => click(search));

      expect({ setterSaw: run.seen, result: run.result }).toStrictEqual({
        setterSaw: [],
        result: BYPASSED,
      });
    });

    it.each(ARMS)(
      "%s: a getter-only ambient slot does not make it throw",
      async (_, search) => {
        const run = await under(slot, false, () => click(search));

        expect(run.result).toStrictEqual(BYPASSED);
      },
    );
  });

  it.each(ARMS)(
    "CONTROL — %s: with no ambient member the bypass lands",
    async (_, search) => {
      await expect(click(search)).resolves.toStrictEqual(BYPASSED);
    },
  );

  // Core reads the caller's `reload` and `force` as own keys (#2132), and so
  // does the path arm: an ambient member is not the caller's.
  it.each(["force", "reload"])(
    "the path arm: an ambient truthy `%s` is not the caller's",
    async (slot) => {
      const run = await under(slot, false, () => click({ tags: [] }), true);

      expect(run.result).toStrictEqual(BYPASSED);
    },
  );
});
