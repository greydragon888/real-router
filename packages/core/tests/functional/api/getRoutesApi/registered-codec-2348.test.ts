import { describe, expect, it } from "vitest";

import { createRouter } from "@real-router/core";
import { cloneRouter, getPluginApi, getRoutesApi } from "@real-router/core/api";

import type {
  DiagnosticEventMap,
  ParamsSearch,
  Route,
  Router,
  TreeChangedEvent,
  UrlChannels,
} from "@real-router/core";

/**
 * A door that reports a route hands back the codec the application
 * registered, not the wrapper the router calls it through (#2348).
 *
 * ⚑ A reader judging a route judges what the application wrote. The
 * validation plugin's retrospective pass reads `get()`, and the wrapper is a
 * synchronous function whatever it wraps, so an async codec declared at
 * `createRouter` passed the check written to refuse it.
 *
 * ⚠ The router's own calls keep the wrapper. Two cells pin that a codec
 * answering nothing still leaves the channels it was handed, and that a codec
 * read back from `get()` and installed on another route is refused at the call
 * under that route's name (#3111).
 *
 * ⚑ A door reads the codec back from a record kept beside the wrapper, so a
 * wrapper stored without its record would be reported as no codec, and an
 * entry read past the record would report the wrapper.
 * `registered-codec-census-2348.test.ts` pins, from `src`, the writes and the
 * reads that take a wrapper out of a map, and the `KEEPING_DOORS` cells hold
 * `add` and `cloneRouter`, the doors that copy a config.
 */

type Field = "decodeParams" | "encodeParams";

type Codec = (channels: ParamsSearch) => ParamsSearch;

const FIELDS: readonly Field[] = ["decodeParams", "encodeParams"];

const HOME: Route = { name: "home", path: "/" };

const withCodec = (field: Field, codec: Codec): Route => ({
  name: "u",
  path: "/u/:id",
  [field]: codec,
});

/** A fresh codec per cell: its identity is what each cell measures. */
const freshCodec = (): Codec => (channels) => channels;

/** Every door that stores a codec, each leaving it on route `u`. */
const STORING_DOORS: Record<string, (field: Field, codec: Codec) => Router> = {
  createRouter: (field, codec) => createRouter([HOME, withCodec(field, codec)]),
  add: (field, codec) => {
    const router = createRouter([HOME]);

    getRoutesApi(router).add(withCodec(field, codec));

    return router;
  },
  replace: (field, codec) => {
    const router = createRouter([HOME]);

    getRoutesApi(router).replace([HOME, withCodec(field, codec)]);

    return router;
  },
  update: (field, codec) => {
    const router = createRouter([HOME, { name: "u", path: "/u/:id" }]);

    getRoutesApi(router).update("u", { [field]: codec });

    return router;
  },
};

/**
 * Every door that leaves route `u` in place, each run on a router that
 * registered `u`'s codec at `createRouter`: `add` copies the config, a clone
 * copies it into another router, and the rest change another route or the
 * root path.
 */
const KEEPING_DOORS: Record<string, (router: Router) => Router> = {
  "add of another route": (router) => {
    getRoutesApi(router).add({ name: "w", path: "/w" });

    return router;
  },
  "remove of another route": (router) => {
    getRoutesApi(router).remove("home");

    return router;
  },
  "update of another route's codecs": (router) => {
    getRoutesApi(router).update("home", {
      decodeParams: freshCodec(),
      encodeParams: freshCodec(),
    });

    return router;
  },
  setRootPath: (router) => {
    getPluginApi(router).setRootPath("/app");

    return router;
  },
  cloneRouter: (router) => cloneRouter(router),
};

const codecOf = (
  route: Readonly<Partial<Record<Field, unknown>>> | undefined,
  field: Field,
): unknown => route?.[field];

/** The first event `run` produces, read through `subscribeChanges`. */
function firstChange(router: Router, run: () => void): TreeChangedEvent {
  const events: TreeChangedEvent[] = [];
  const unsubscribe = getRoutesApi(router).subscribeChanges((event) => {
    events.push(event);
  });

  run();
  unsubscribe();

  expect(events).toHaveLength(1);

  return events[0];
}

/** Every payload that carries a codec, each reporting route `u`'s. */
const PAYLOADS: Record<string, (field: Field, codec: Codec) => unknown> = {
  "add · added": (field, codec) => {
    const router = createRouter([HOME]);
    const event = firstChange(router, () => {
      getRoutesApi(router).add(withCodec(field, codec));
    });

    return event.op === "add"
      ? codecOf(
          event.added.find(({ name }) => name === "u"),
          field,
        )
      : event.op;
  },
  "replace · added": (field, codec) => {
    const router = createRouter([HOME]);
    const event = firstChange(router, () => {
      getRoutesApi(router).replace([HOME, withCodec(field, codec)]);
    });

    return event.op === "replace"
      ? codecOf(
          event.added.find(({ name }) => name === "u"),
          field,
        )
      : event.op;
  },
  "replace · removed": (field, codec) => {
    const router = createRouter([HOME, withCodec(field, codec)]);
    const event = firstChange(router, () => {
      getRoutesApi(router).replace([HOME]);
    });

    return event.op === "replace"
      ? codecOf(
          event.removed.find(({ name }) => name === "u"),
          field,
        )
      : event.op;
  },
  "remove · removedSubtree": (field, codec) => {
    const router = createRouter([HOME, withCodec(field, codec)]);
    const event = firstChange(router, () => {
      getRoutesApi(router).remove("u");
    });

    return event.op === "remove"
      ? codecOf(
          event.removedSubtree.find(({ name }) => name === "u"),
          field,
        )
      : event.op;
  },
  "clear · removed": (field, codec) => {
    const router = createRouter([HOME, withCodec(field, codec)]);
    const event = firstChange(router, () => {
      getRoutesApi(router).clear();
    });

    return event.op === "clear"
      ? codecOf(
          event.removed.find(({ name }) => name === "u"),
          field,
        )
      : event.op;
  },
  "update · patch": (field, codec) => {
    const router = createRouter([HOME, { name: "u", path: "/u/:id" }]);
    const event = firstChange(router, () => {
      getRoutesApi(router).update("u", { [field]: codec });
    });

    return event.op === "update" ? event.patch[field] : event.op;
  },
};

describe("a reported route carries the codec the application registered (#2348)", () => {
  it("CONTROL — no table that indexes a loop is empty", () => {
    expect(FIELDS).toHaveLength(2);
    expect(Object.keys(STORING_DOORS)).toHaveLength(4);
    expect(Object.keys(KEEPING_DOORS)).toHaveLength(5);
    expect(Object.keys(PAYLOADS)).toHaveLength(6);
  });

  describe.each(FIELDS)("%s", (field) => {
    it.each(Object.keys(STORING_DOORS))(
      "get() after %s hands back the application's function",
      (door) => {
        const codec = freshCodec();
        const router = STORING_DOORS[door](field, codec);

        expect(codecOf(getRoutesApi(router).get("u"), field)).toBe(codec);
      },
    );

    it.each(Object.keys(PAYLOADS))(
      "the %s payload hands back the application's function",
      (payload) => {
        const codec = freshCodec();

        expect(PAYLOADS[payload](field, codec)).toBe(codec);
      },
    );

    it.each(Object.keys(KEEPING_DOORS))(
      "get() after %s still hands back the application's function",
      (door) => {
        const codec = freshCodec();
        const router = KEEPING_DOORS[door](
          STORING_DOORS.createRouter(field, codec),
        );

        expect(codecOf(getRoutesApi(router).get("u"), field)).toBe(codec);
      },
    );

    it("a nested route's codec, reached through its parent's children, is the application's function", () => {
      const codec = freshCodec();
      const router = createRouter([
        HOME,
        { children: [withCodec(field, codec)], name: "p", path: "/p" },
      ]);

      expect(codecOf(getRoutesApi(router).get("p")?.children?.[0], field)).toBe(
        codec,
      );
    });
  });

  it("a codec read back from get() and installed on another route is refused under that route", () => {
    const router = createRouter([
      HOME,
      withCodec(
        "decodeParams",
        (async (channels: ParamsSearch) => channels) as unknown as Codec,
      ),
      { name: "v", path: "/v/:id" },
    ]);
    const routes = getRoutesApi(router);
    const handedOut = routes.get("u")?.decodeParams as Codec;

    routes.update("v", { decodeParams: handedOut });

    expect(() => getPluginApi(router).matchPath("/v/1")).toThrow(
      'decodeParams of route "v" returned a thenable',
    );
  });

  it("the router keeps its wrapper while get() hands back the codec: a codec answering nothing leaves the channels", () => {
    const calls = { decode: 0, encode: 0 };
    const decodesNothing = (() => {
      calls.decode += 1;
    }) as unknown as Codec;
    const encodesNothing = (() => {
      calls.encode += 1;
    }) as unknown as Codec;
    const router = createRouter([
      HOME,
      { decodeParams: decodesNothing, name: "d", path: "/d/:id" },
      { encodeParams: encodesNothing, name: "e", path: "/e/:id" },
    ]);

    expect(getPluginApi(router).matchPath("/d/1")?.params).toStrictEqual({
      id: "1",
    });
    expect(router.buildPath("e", { id: "1" })).toBe("/e/1");
    expect(calls).toStrictEqual({ decode: 1, encode: 1 });
    expect(getRoutesApi(router).get("d")?.decodeParams).toBe(decodesNothing);
  });

  it("the CODEC_ROUND_TRIP listener is handed the functions the router calls, not the ones get() reports", () => {
    const decodesNothing = (() => undefined) as unknown as Codec;
    const router = createRouter([
      HOME,
      { decodeParams: decodesNothing, name: "d", path: "/d/:id" },
    ]);
    const handed: DiagnosticEventMap["CODEC_ROUND_TRIP"][1][] = [];

    getPluginApi(router).subscribeDiagnostic(
      "CODEC_ROUND_TRIP",
      (_state, codec) => {
        handed.push(codec);
      },
    );
    getPluginApi(router).buildNavigationState("d", { id: "1" });

    expect(handed).toHaveLength(1);

    const channels: UrlChannels = { params: { id: "1" }, search: {} };

    expect(handed[0].decode).not.toBe(decodesNothing);
    expect(handed[0].decode?.(channels)).toBe(channels);
  });
});
