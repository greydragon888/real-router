import { fc, test } from "@fast-check/vitest";
import { describe, expect, it, vi } from "vitest";

import {
  createRouter,
  errorCodes,
  events,
  RouterError,
} from "@real-router/core";
import { getPluginApi } from "@real-router/core/api";

import {
  createFixtureRouter,
  createStartedRouter,
  arbNavigableRoute,
  arbIdParam,
  NUM_RUNS,
  navArgsForRoute,
} from "./helpers";

import type {
  Params,
  ParamsSearch,
  Route,
  SearchParams,
  SimpleState,
  State,
} from "@real-router/core";

describe("pluginApi.buildNavigationState Properties", () => {
  test.prop([arbIdParam], { numRuns: NUM_RUNS.standard })(
    "path matches buildPath for valid route",
    (params) => {
      const router = createFixtureRouter();
      const pluginApi = getPluginApi(router);

      const state = pluginApi.buildNavigationState("users.view", params);
      const path = router.buildPath("users.view", params);

      expect(state).toBeDefined();
      expect(state!.path).toBe(path);
    },
  );

  it("returns undefined for unknown route", () => {
    const router = createFixtureRouter();
    const pluginApi = getPluginApi(router);

    const state = pluginApi.buildNavigationState("nonexistent", {});

    expect(state).toBeUndefined();
  });

  it("forward resolved: forwardTo route resolves to target", () => {
    const router = createFixtureRouter();
    const pluginApi = getPluginApi(router);

    const state = pluginApi.buildNavigationState("oldUsers", {});

    expect(state).toBeDefined();
    expect(state!.name).toBe("users");
  });
});

describe("pluginApi.addEventListener Properties", () => {
  test.prop([arbNavigableRoute], { numRuns: NUM_RUNS.fast })(
    "TRANSITION_SUCCESS event delivered on navigate",
    async (targetRoute) => {
      fc.pre(targetRoute !== "home");

      const router = createFixtureRouter();
      const pluginApi = getPluginApi(router);
      const listener = vi.fn();

      pluginApi.addEventListener(events.TRANSITION_SUCCESS, listener);

      await router.start("/");
      await router.navigate(targetRoute, ...navArgsForRoute(targetRoute));

      expect(listener).toHaveBeenCalled();

      router.stop();
    },
  );

  it("unsubscribe prevents future event delivery", async () => {
    const router = createFixtureRouter();
    const pluginApi = getPluginApi(router);
    const listener = vi.fn();

    const unsub = pluginApi.addEventListener(
      events.TRANSITION_SUCCESS,
      listener,
    );

    unsub();

    await router.start("/");
    await router.navigate("admin.settings");

    expect(listener).not.toHaveBeenCalled();

    router.stop();
  });

  it("TRANSITION_START event fires before TRANSITION_SUCCESS", async () => {
    const router = createFixtureRouter();
    const pluginApi = getPluginApi(router);
    const order: string[] = [];
    let recording = false;

    pluginApi.addEventListener(events.TRANSITION_START, () => {
      if (recording) {
        order.push("start");
      }
    });
    pluginApi.addEventListener(events.TRANSITION_SUCCESS, () => {
      if (recording) {
        order.push("success");
      }
    });

    await router.start("/");

    recording = true;

    await router.navigate("admin.settings");

    expect(order).toStrictEqual(["start", "success"]);

    router.stop();
  });

  it("ROUTER_START and ROUTER_STOP events fire on lifecycle", async () => {
    const router = createFixtureRouter();
    const pluginApi = getPluginApi(router);
    const startListener = vi.fn();
    const stopListener = vi.fn();

    pluginApi.addEventListener(events.ROUTER_START, startListener);
    pluginApi.addEventListener(events.ROUTER_STOP, stopListener);

    await router.start("/");

    expect(startListener).toHaveBeenCalledTimes(1);

    router.stop();

    expect(stopListener).toHaveBeenCalledTimes(1);
  });
});

describe("pluginApi.addInterceptor Properties", () => {
  // Observed through `router.buildPath`, which runs the `forwardState` chain on
  // the caller's intent (#2087) — the door is the observation point, the seam is
  // the subject.
  const rewriteId =
    (id: string) =>
    (
      next: (n: string, p: Params, s?: SearchParams) => SimpleState,
      name: string,
      params: Params,
      search?: SearchParams,
    ): SimpleState => {
      const result = next(name, params, search);

      return { ...result, params: { ...result.params, id } };
    };

  test.prop([arbIdParam], { numRuns: NUM_RUNS.standard })(
    "interceptor rewrites the channel the URL is printed from",
    (params) => {
      const router = createFixtureRouter();
      const pluginApi = getPluginApi(router);

      pluginApi.addInterceptor("forwardState", rewriteId("intercepted"));

      expect(router.buildPath("users.view", params)).toBe("/users/intercepted");
    },
  );

  it("multiple interceptors execute in LIFO order", () => {
    const router = createFixtureRouter();
    const pluginApi = getPluginApi(router);
    const order: number[] = [];

    pluginApi.addInterceptor("forwardState", (next, name, params, search) => {
      order.push(1);

      return next(name, params, search);
    });
    pluginApi.addInterceptor("forwardState", (next, name, params, search) => {
      order.push(2);

      return next(name, params, search);
    });

    router.buildPath("home");

    expect(order).toStrictEqual([2, 1]);
  });

  it("unsubscribe removes interceptor", () => {
    const router = createFixtureRouter();
    const pluginApi = getPluginApi(router);

    const unsub = pluginApi.addInterceptor(
      "forwardState",
      rewriteId("intercepted"),
    );

    expect(router.buildPath("users.view", { id: "raw" })).toBe(
      "/users/intercepted",
    );

    unsub();

    expect(router.buildPath("users.view", { id: "raw" })).toBe("/users/raw");
  });

  it("addInterceptor on disposed router throws", async () => {
    const router = await createStartedRouter();
    const pluginApi = getPluginApi(router);

    router.dispose();

    expect(() => {
      pluginApi.addInterceptor("forwardState", (next, name, params, search) =>
        next(name, params, search),
      );
    }).toThrow(RouterError);
  });
});

describe("pluginApi.extendRouter Properties", () => {
  it("extension is accessible on router", () => {
    const router = createFixtureRouter();
    const pluginApi = getPluginApi(router);

    const remove = pluginApi.extendRouter({
      myCustom: () => 42,
    });

    expect((router as unknown as Record<string, () => number>).myCustom()).toBe(
      42,
    );

    remove();
  });

  it("conflict with existing property throws PLUGIN_CONFLICT", () => {
    const router = createFixtureRouter();
    const pluginApi = getPluginApi(router);

    expect(() => {
      pluginApi.extendRouter({ buildPath: () => "/fake" });
    }).toThrow(expect.objectContaining({ code: errorCodes.PLUGIN_CONFLICT }));
  });

  it("cleanup removes extensions", () => {
    const router = createFixtureRouter();
    const pluginApi = getPluginApi(router);

    const remove = pluginApi.extendRouter({
      tempMethod: () => "temp",
    });

    expect(
      (router as unknown as Record<string, unknown>).tempMethod,
    ).toBeDefined();

    remove();

    expect(
      (router as unknown as Record<string, unknown>).tempMethod,
    ).toBeUndefined();
  });

  it("idempotent cleanup: second call is no-op", () => {
    const router = createFixtureRouter();
    const pluginApi = getPluginApi(router);

    const remove = pluginApi.extendRouter({
      ext: () => "value",
    });

    remove();

    expect(() => {
      remove();
    }).not.toThrow();
  });

  it("extendRouter on disposed router throws", async () => {
    const router = await createStartedRouter();
    const pluginApi = getPluginApi(router);

    router.dispose();

    expect(() => {
      pluginApi.extendRouter({ foo: "bar" });
    }).toThrow(RouterError);
  });
});

describe("pluginApi.setRootPath / getRootPath Properties", () => {
  it("roundtrip: set then get returns same value", () => {
    const router = createFixtureRouter();
    const pluginApi = getPluginApi(router);

    pluginApi.setRootPath("/app");

    expect(pluginApi.getRootPath()).toBe("/app");
  });

  it("default rootPath is empty string", () => {
    const router = createFixtureRouter();
    const pluginApi = getPluginApi(router);

    expect(pluginApi.getRootPath()).toBe("");
  });
});

describe("pluginApi.getOptions Properties", () => {
  it("returns frozen options object", () => {
    const router = createFixtureRouter();
    const pluginApi = getPluginApi(router);

    const options = pluginApi.getOptions();

    expect(Object.isFrozen(options)).toBe(true);
  });

  it("returns same reference on repeated calls", () => {
    const router = createFixtureRouter();
    const pluginApi = getPluginApi(router);

    const options1 = pluginApi.getOptions();
    const options2 = pluginApi.getOptions();

    expect(options1).toBe(options2);
  });
});

describe("pluginApi.matchPath Properties", () => {
  test.prop([arbIdParam], { numRuns: NUM_RUNS.standard })(
    "matchPath(buildPath(name, params)) finds the route",
    (params) => {
      const router = createFixtureRouter();
      const pluginApi = getPluginApi(router);

      const path = router.buildPath("users.view", params);
      const matched = pluginApi.matchPath(path);

      expect(matched).toBeDefined();
      expect(matched!.name).toBe("users.view");
    },
  );

  it("matchPath returns undefined for unknown path", () => {
    const router = createFixtureRouter();
    const pluginApi = getPluginApi(router);

    const matched = pluginApi.matchPath("/this/does/not/exist");

    expect(matched).toBeUndefined();
  });

  /**
   * The routes a URL is matched against, by where a state fails to print: in
   * the route's encoder, in the query format, or for a path param the state
   * lacks. The control below names the shapes that print, value by value.
   *
   * ⚠ An encoder that edits a NESTED value in place is outside the domain: the
   * copy is shallow, as `buildPath`'s is, so `search.tags.sort()` reaches the
   * state.
   */
  const SHAPES: Record<string, readonly Route[]> = {
    "an identity encoder": [codecRoute((channels) => channels)],
    // edits its argument in place and returns it, as `buildPath` lets it
    "an encoder that edits its argument": [
      codecRoute((channels) => {
        channels.params.v = "edited";
        channels.search.q = "edited";

        return channels;
      }),
    ],
    // throws on an Invalid Date
    "an encoder that throws on a path value": [
      codecRoute(({ params, search }) => ({
        params: {
          ...params,
          v:
            params.v instanceof Date
              ? params.v.toISOString().slice(0, 10)
              : params.v,
        },
        search,
      })),
    ],
    // reads a field of a value the decoder leaves out without `?q`
    "an encoder that throws on an absent key": [
      codecRoute(({ params, search }) => ({
        params,
        search: { ...search, q: (search.q as { n: string }).n },
      })),
    ],
    "an encoder whose query value has no printed form": [
      codecRoute(({ params, search }) => ({
        params,
        search: { ...search, q: [undefined] as unknown as string[] },
      })),
    ],
    "a decoder whose query value has no printed form": [
      {
        name: "c",
        path: "/c/:v?q",
        decodeParams: ({ params, search }) => ({
          params,
          search: { ...search, q: [undefined] as unknown as string[] },
        }),
      },
    ],
    "a decoder that leaves out a path param it cannot read": [
      {
        name: "c",
        path: "/c/:v?q",
        decodeParams: ({ params, search }) => ({
          params: {
            ...params,
            v: Number.isNaN(Date.parse(params.v)) ? undefined : params.v,
          },
          search,
        }),
      },
    ],
    "a callback that forwards to a route with a param its source lacks": [
      { name: "c", path: "/c/:v?q", forwardTo: () => "target" },
      { name: "target", path: "/t/:id" },
    ],
    "a forward to a route with the param of its source": [
      { name: "c", path: "/c/:v?q", forwardTo: "target" },
      { name: "target", path: "/t/:v?q" },
    ],
  };

  function codecRoute(encodeParams: NonNullable<Route["encodeParams"]>): Route {
    return {
      name: "c",
      path: "/c/:v?q",
      decodeParams: ({ params, search }) => ({
        params: { ...params, v: new Date(params.v) },
        search: {
          ...search,
          q: typeof search.q === "string" ? { n: search.q } : undefined,
        },
      }),
      encodeParams,
    };
  }

  /** What `matchPath` answers for `url`: a refusal, or the state and its print. */
  function matched(
    shape: string,
    url: string,
    rewritePathOnMatch: boolean,
  ): {
    verdict: string;
    path?: string;
    printed?: string;
    /** How many times the match ran the route's encoder. */
    encoded: number;
    /** Whether the state differs from the channels the encoder was handed. */
    edited: boolean;
  } {
    let encoded = 0;
    let handed: string | undefined;
    const router = createRouter(
      SHAPES[shape].map((route) => {
        const { encodeParams } = route;

        return encodeParams === undefined
          ? route
          : {
              ...route,
              encodeParams: (channels: ParamsSearch) => {
                encoded += 1;
                handed = JSON.stringify(channels);

                return encodeParams(channels);
              },
            };
      }),
      { rewritePathOnMatch },
    );
    let state: State | undefined;

    try {
      state = getPluginApi(router).matchPath(url);
    } catch (error) {
      return { verdict: `refuses: ${String(error)}`, encoded, edited: false };
    }

    const { name, params, search, path } = state!;
    const answer = {
      verdict: JSON.stringify([name, params, search]),
      path,
      encoded,
      edited:
        handed !== undefined && handed !== JSON.stringify({ params, search }),
    };

    // Throws, and fails the property, on a state that does not print.
    return { ...answer, printed: router.buildPath(name, params, search) };
  }

  test.prop(
    [
      fc.oneof(
        fc.constantFrom("2024-03-15", "garbage"),
        fc.stringMatching(/^\w[\w.~-]{0,11}$/),
      ),
      fc.option(fc.stringMatching(/^\w{1,8}$/), { nil: undefined }),
      fc.constantFrom(...Object.keys(SHAPES)),
    ],
    {
      numRuns: NUM_RUNS.standard,
      // Every shape, on a value its codec reads and on one it does not.
      examples: Object.keys(SHAPES).flatMap(
        (shape): [string, string | undefined, string][] => [
          ["2024-03-15", "abc", shape],
          ["garbage", undefined, shape],
        ],
      ),
    },
  )(
    "a state matchPath hands out prints, and rewritePathOnMatch decides only its path",
    (segment, query, shape) => {
      const url = `/c/${encodeURIComponent(segment)}${
        query === undefined ? "" : `?q=${query}`
      }`;
      const kept = matched(shape, url, false);
      const rewritten = matched(shape, url, true);

      expect(rewritten.verdict).toBe(kept.verdict);
      expect(kept.path).toBe(kept.printed === undefined ? undefined : url);
      expect(rewritten.path).toBe(rewritten.printed);
      // The encoder gets a copy of each channel, so its edits reach the URL alone.
      expect([kept.edited, rewritten.edited]).toStrictEqual([false, false]);

      const encoders = SHAPES[shape].filter(
        ({ encodeParams }) => encodeParams !== undefined,
      );

      expect([kept.encoded, rewritten.encoded]).toStrictEqual([
        encoders.length,
        encoders.length,
      ]);
    },
  );

  it("CONTROL — the property meets both a printed state and a refusal", () => {
    const outcomes = (value: string, query: string): string[] =>
      Object.keys(SHAPES).map((shape) =>
        matched(shape, `/c/${value}${query}`, true).verdict.startsWith(
          "refuses",
        )
          ? "refuses"
          : "prints",
      );

    expect(outcomes("2024-03-15", "?q=abc")).toStrictEqual([
      "prints",
      "prints",
      "prints",
      "prints",
      "refuses",
      "refuses",
      "prints",
      "refuses",
      "prints",
    ]);
    expect(outcomes("garbage", "")).toStrictEqual([
      "prints",
      "prints",
      "refuses",
      "refuses",
      "refuses",
      "refuses",
      "refuses",
      "refuses",
      "prints",
    ]);
  });
});
