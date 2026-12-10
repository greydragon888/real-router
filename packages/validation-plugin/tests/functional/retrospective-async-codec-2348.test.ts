import { createRouter } from "@real-router/core";
import { cloneRouter, getRoutesApi } from "@real-router/core/api";
import { describe, expect, it } from "vitest";

import { validationPlugin } from "@real-router/validation-plugin";

import type { ParamsSearch } from "@real-router/core";

/**
 * An async codec gets one answer from this plugin whichever door its route
 * came through (#2348).
 *
 * ⚑ The pair is the guard. Five arms reach the codec through the
 * retrospective pass at `usePlugin` — a route declared at `createRouter`,
 * added, replaced or updated before the plugin, or carried into a clone —
 * and three through the route doors with the plugin already on. The pass
 * judges the routes `RoutesApi.get` reports, so it judges what the
 * application wrote only while `get()` hands that back: core calls a codec
 * through a wrapper, and the wrapper is synchronous whatever it wraps.
 *
 * ⚠ A function that returns a promise without being `async` is refused at no
 * arm: the plugin reads the function's kind, not its answer, and core refuses
 * the answer at the call (#3111). It is in the table to pin that the arms
 * agree in that direction too.
 */

type Field = "decodeParams" | "encodeParams";

const FIELDS: readonly Field[] = ["decodeParams", "encodeParams"];

const HOME = { name: "home", path: "/" };

const withCodec = (field: Field, codec: unknown) =>
  ({ name: "u", path: "/u/:id", [field]: codec }) as never;

/** Each arm registers `codec` on route `u` and installs the plugin, in its order. */
const ARMS: Record<string, (field: Field, codec: unknown) => void> = {
  "createRouter, then usePlugin": (field, codec) => {
    createRouter([HOME, withCodec(field, codec)]).usePlugin(validationPlugin());
  },
  "add, then usePlugin": (field, codec) => {
    const router = createRouter([HOME]);

    getRoutesApi(router).add(withCodec(field, codec));
    router.usePlugin(validationPlugin());
  },
  "replace, then usePlugin": (field, codec) => {
    const router = createRouter([HOME]);

    getRoutesApi(router).replace([HOME, withCodec(field, codec)]);
    router.usePlugin(validationPlugin());
  },
  "update, then usePlugin": (field, codec) => {
    const router = createRouter([HOME, { name: "u", path: "/u/:id" }]);

    getRoutesApi(router).update("u", { [field]: codec });
    router.usePlugin(validationPlugin());
  },
  "cloneRouter, then usePlugin": (field, codec) => {
    cloneRouter(createRouter([HOME, withCodec(field, codec)])).usePlugin(
      validationPlugin(),
    );
  },
  "usePlugin, then add": (field, codec) => {
    const router = createRouter([HOME]);

    router.usePlugin(validationPlugin());
    getRoutesApi(router).add(withCodec(field, codec));
  },
  "usePlugin, then replace": (field, codec) => {
    const router = createRouter([HOME]);

    router.usePlugin(validationPlugin());
    getRoutesApi(router).replace([HOME, withCodec(field, codec)]);
  },
  "usePlugin, then update": (field, codec) => {
    const router = createRouter([HOME, { name: "u", path: "/u/:id" }]);

    router.usePlugin(validationPlugin());
    getRoutesApi(router).update("u", { [field]: codec });
  },
};

/** The arms where the retrospective pass is the one that judges the codec. */
const RETROSPECTIVE_ARMS = Object.keys(ARMS).filter((arm) =>
  arm.endsWith("then usePlugin"),
);

/** The source text is what the plugin reads: TypeScript's down-level `async`. */
function downLevelAsync(): string {
  return "__awaiter";
}

const ASYNC_CODECS: [label: string, codec: unknown][] = [
  ["an async arrow", async (channels: ParamsSearch) => channels],
  ["a down-level async function", downLevelAsync],
];

const SYNC_CODECS: [label: string, codec: unknown][] = [
  ["a sync arrow", (channels: ParamsSearch) => channels],
  [
    "a sync arrow returning a promise",
    (channels: ParamsSearch) => Promise.resolve(channels),
  ],
];

const verdict = (arm: string, field: Field, codec: unknown): string => {
  try {
    ARMS[arm](field, codec);

    return "accepted";
  } catch {
    return "refused";
  }
};

describe("an async codec is refused at every door (#2348)", () => {
  it("CONTROL — no table that indexes a loop is empty", () => {
    expect(FIELDS).toHaveLength(2);
    expect(Object.keys(ARMS)).toHaveLength(8);
    expect(RETROSPECTIVE_ARMS).toHaveLength(5);
    expect(ASYNC_CODECS).toHaveLength(2);
    expect(SYNC_CODECS).toHaveLength(2);
  });

  describe.each(FIELDS)("%s", (field) => {
    const label = field === "decodeParams" ? "decoder" : "encoder";

    describe.each(ASYNC_CODECS)("%s", (_name, codec) => {
      it.each(RETROSPECTIVE_ARMS)("%s refuses it in the pass", (arm) => {
        expect(() => {
          ARMS[arm](field, codec);
        }).toThrow(`[validation-plugin] Route "u" ${label} cannot be async`);
      });

      it("a nested route declared at createRouter is refused under its full name", () => {
        const parent = { children: [withCodec(field, codec)], name: "p" };

        expect(() => {
          createRouter([HOME, { ...parent, path: "/p" }]).usePlugin(
            validationPlugin(),
          );
        }).toThrow(`[validation-plugin] Route "p.u" ${label} cannot be async`);
      });
    });

    it.each([...ASYNC_CODECS, ...SYNC_CODECS])(
      "every arm answers %s alike",
      (_name, codec) => {
        const verdicts = Object.keys(ARMS).map((arm) =>
          verdict(arm, field, codec),
        );

        expect(new Set(verdicts).size).toBe(1);
      },
    );

    it.each(ASYNC_CODECS)("%s is refused, not accepted", (_name, codec) => {
      expect(verdict("usePlugin, then add", field, codec)).toBe("refused");
    });

    it.each(SYNC_CODECS)("%s is accepted, not refused", (_name, codec) => {
      expect(verdict("createRouter, then usePlugin", field, codec)).toBe(
        "accepted",
      );
    });
  });
});
