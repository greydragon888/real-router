import vm from "node:vm";

import { beforeAll, describe, expect, it } from "vitest";

import { createRouter } from "@real-router/core";
import {
  getLifecycleApi,
  getPluginApi,
  getRoutesApi,
} from "@real-router/core/api";

import {
  drifting,
  lateRejecting,
  nullProto,
  ownCall,
  throwingThen,
  unreadable,
  watchProcess,
} from "../helpers/thenables";

import type { Route, State } from "@real-router/core";
import type { Options } from "@real-router/core/types";

/**
 * Where core takes a callback's answer synchronously, a thenable cannot be that
 * answer. A check and a plugin factory refuse one already; this file holds the
 * five places that had no copy of the rule — a `forwardState` interceptor, the
 * `defaultRoute` / `defaultParams` / `defaultSearch` callbacks, a route's
 * codecs, a `forwardTo` callback, a guard factory. The call is refused with a
 * `TypeError` through the channel a synchronous throw of the same callback
 * takes, the promise is consumed, and its rejection's reason is dropped: the
 * refusal reports the call (#3111, class #3109 — the form of `runChecks`).
 */

const failure = new Error("application failure");

const ROUTES: Route[] = [
  { name: "home", path: "/" },
  { name: "b", path: "/b" },
  { name: "c", path: "/c?lang" },
  { name: "d", path: "/d/:lang" },
];

type Channel = "returned" | "threw" | "resolved" | "rejected";

/** What the door answered, through which channel, and what reached the process. */
interface Attempt {
  readonly channel: Channel;
  readonly value: unknown;
  /** Each log line as level, channel and message; its arguments carry the error. */
  readonly logged: readonly string[];
  /** How many times the application's callback ran. */
  readonly calls: number;
  readonly unhandled: readonly unknown[];
  readonly uncaught: readonly unknown[];
}

/** The callback's answer, given the value a synchronous callback returns there. */
type Answer = (valid: unknown) => unknown;

interface Place {
  readonly place: string;
  /** The channel and the value of the call when the callback answers `valid`. */
  readonly succeeds: readonly [Channel, unknown];
  /** The channel a synchronous throw of the callback ends the call through. */
  readonly fails: Channel;
  /** What the door logs when the callback throws. */
  readonly logged: readonly string[];
  readonly refusal: string;
  /** Sets the door up with `answer` behind the callback; returns the call. */
  readonly door: (
    answer: Answer,
    options: Partial<Options>,
  ) => Promise<() => unknown>;
}

/** What a navigation logs when it rejects with an error that is not core's. */
const UNEXPECTED = ["error [router] Unexpected navigation error"];

const FORWARD_STATE =
  "[router] Async forwardState interceptors are not supported: an interceptor returned a thenable. A forwardState interceptor returns its state synchronously.";

const SET_ROOT_PATH =
  "[router] Async setRootPath interceptors are not supported: an interceptor returned a thenable. A setRootPath interceptor returns its answer synchronously.";

const optionRefusal = (option: string): string =>
  `[router.navigateToDefault] Async option callbacks are not supported: ${option} returned a thenable. An option callback returns its value synchronously.`;

const codecRefusal = (codec: string, route: string): string =>
  `[router] Async codecs are not supported: ${codec} of route "${route}" returned a thenable. A codec returns its channels synchronously.`;

const forwardToRefusal = (route: string): string =>
  `[router] Async forwardTo callbacks are not supported: the forwardTo of route "${route}" returned a thenable. A forwardTo callback returns a route name synchronously.`;

const factoryRefusal = (method: string): string =>
  `[router.${method}] Async guard factories are not supported: the factory returned a thenable. A guard factory returns its guard function synchronously; an async guard is the function it returns.`;

interface Channels {
  params: Record<string, unknown>;
  search: Record<string, unknown>;
}

const toNumber = ({ params, search }: Channels): Channels => ({
  params: { ...params, id: Number(params.id) },
  search,
});

/** An encoder whose answer differs from its input, so a dropped answer shows in the path. */
const toTagged = ({ params, search }: Channels): Channels => ({
  params: { ...params, id: `n${String(params.id)}` },
  search,
});

const withRoute = (route: Route): Route[] => [...ROUTES, route];

const stateName = (state: State): string => state.name;

const PLACES: readonly Place[] = [
  {
    place: "R1 — a forwardState interceptor, navigate",
    succeeds: ["resolved", "b"],
    fails: "rejected",
    logged: UNEXPECTED,
    refusal: FORWARD_STATE,
    door: async (answer, options) => {
      const router = createRouter(ROUTES, options);

      await router.start("/");
      getPluginApi(router).addInterceptor(
        "forwardState",
        (next, ...args) => answer(next(...args)) as never,
      );

      return () => router.navigate("b").then(stateName);
    },
  },
  {
    place: "R1 — a step of the chain: an inner interceptor, navigate",
    succeeds: ["resolved", "b"],
    fails: "rejected",
    logged: UNEXPECTED,
    refusal: FORWARD_STATE,
    door: async (answer, options) => {
      const router = createRouter(ROUTES, options);
      const api = getPluginApi(router);

      await router.start("/");
      // Registered first, so it runs inside the one below, which hands on a
      // copy of what its `next` returned.
      api.addInterceptor(
        "forwardState",
        (next, ...args) => answer(next(...args)) as never,
      );
      api.addInterceptor("forwardState", (next, ...args) => ({
        ...next(...args),
      }));

      return () => router.navigate("b").then(stateName);
    },
  },
  {
    place: "R1 — a forwardState interceptor, matchPath",
    succeeds: ["returned", "b"],
    fails: "threw",
    logged: [],
    refusal: FORWARD_STATE,
    door: async (answer, options) => {
      const router = createRouter(ROUTES, options);
      const api = getPluginApi(router);

      api.addInterceptor(
        "forwardState",
        (next, ...args) => answer(next(...args)) as never,
      );

      return () => api.matchPath("/b")?.name;
    },
  },
  {
    place: "R1 — a forwardState interceptor, PluginApi.forwardState",
    succeeds: ["returned", "b"],
    fails: "threw",
    logged: [],
    refusal: FORWARD_STATE,
    door: async (answer, options) => {
      const router = createRouter(ROUTES, options);
      const api = getPluginApi(router);

      api.addInterceptor(
        "forwardState",
        (next, ...args) => answer(next(...args)) as never,
      );

      return () => api.forwardState("b", {}).name;
    },
  },
  {
    place: "R1 — a forwardState interceptor, buildPath",
    succeeds: ["returned", "/b"],
    fails: "threw",
    logged: [],
    refusal: FORWARD_STATE,
    door: async (answer, options) => {
      const router = createRouter(ROUTES, options);

      getPluginApi(router).addInterceptor(
        "forwardState",
        (next, ...args) => answer(next(...args)) as never,
      );

      return () => router.buildPath("b");
    },
  },
  {
    place: "R1 — a setRootPath interceptor (#3165)",
    succeeds: ["returned", true],
    fails: "threw",
    logged: [],
    refusal: SET_ROOT_PATH,
    door: async (answer, options) => {
      const api = getPluginApi(createRouter(ROUTES, options));

      api.addInterceptor(
        "setRootPath",
        (next, rootPath) => answer(next(rootPath)) as never,
      );

      return () => api.setRootPath("/app");
    },
  },
  {
    place: "R1 — a step of the setRootPath chain: an inner interceptor (#3165)",
    succeeds: ["returned", true],
    fails: "threw",
    logged: [],
    refusal: SET_ROOT_PATH,
    door: async (answer, options) => {
      const api = getPluginApi(createRouter(ROUTES, options));

      api.addInterceptor(
        "setRootPath",
        (next, rootPath) => answer(next(rootPath)) as never,
      );
      // The outer one answers on its own, so its answer tells nothing of the
      // inner one's.
      api.addInterceptor("setRootPath", (next, rootPath) => {
        next(rootPath);

        return true;
      });

      return () => api.setRootPath("/app");
    },
  },
  {
    place: "R2 — defaultRoute",
    succeeds: ["resolved", "/b"],
    fails: "rejected",
    logged: UNEXPECTED,
    refusal: optionRefusal("defaultRoute"),
    door: async (answer, options) => {
      const router = createRouter(ROUTES, {
        ...options,
        defaultRoute: () => answer("b") as string,
      });

      await router.start("/");

      return () => router.navigateToDefault().then((state) => state.path);
    },
  },
  {
    place: "R2 — defaultParams",
    succeeds: ["resolved", "/d/en"],
    fails: "rejected",
    logged: UNEXPECTED,
    refusal: optionRefusal("defaultParams"),
    door: async (answer, options) => {
      const router = createRouter(ROUTES, {
        ...options,
        defaultRoute: "d",
        defaultParams: () => answer({ lang: "en" }) as never,
      });

      await router.start("/");

      return () => router.navigateToDefault().then((state) => state.path);
    },
  },
  {
    place: "R2 — defaultSearch",
    succeeds: ["resolved", "/c?lang=en"],
    fails: "rejected",
    logged: UNEXPECTED,
    refusal: optionRefusal("defaultSearch"),
    door: async (answer, options) => {
      const router = createRouter(ROUTES, {
        ...options,
        defaultRoute: "c",
        defaultSearch: () => answer({ lang: "en" }) as never,
      });

      await router.start("/");

      return () => router.navigateToDefault().then((state) => state.path);
    },
  },
  {
    place: "R3 — decodeParams of a definition, start",
    succeeds: ["resolved", 1],
    fails: "rejected",
    logged: [],
    refusal: codecRefusal("decodeParams", "e"),
    door: async (answer, options) => {
      const router = createRouter(
        withRoute({
          name: "e",
          path: "/e/:id",
          decodeParams: (channels) => answer(toNumber(channels)) as never,
        }),
        options,
      );

      return () => router.start("/e/1").then((state) => state.params.id);
    },
  },
  {
    place: "R3 — decodeParams of a child route's definition, matchPath",
    succeeds: ["returned", 1],
    fails: "threw",
    logged: [],
    refusal: codecRefusal("decodeParams", "p.e"),
    door: async (answer, options) => {
      const router = createRouter(
        withRoute({
          name: "p",
          path: "/p",
          children: [
            {
              name: "e",
              path: "/e/:id",
              decodeParams: (channels) => answer(toNumber(channels)) as never,
            },
          ],
        }),
        options,
      );

      return () => getPluginApi(router).matchPath("/p/e/1")?.params.id;
    },
  },
  {
    place: "R3 — encodeParams of a child route's definition, buildPath",
    succeeds: ["returned", "/p/e/n1"],
    fails: "threw",
    logged: [],
    refusal: codecRefusal("encodeParams", "p.e"),
    door: async (answer, options) => {
      const router = createRouter(
        withRoute({
          name: "p",
          path: "/p",
          children: [
            {
              name: "e",
              path: "/e/:id",
              encodeParams: (channels) => answer(toTagged(channels)) as never,
            },
          ],
        }),
        options,
      );

      return () => router.buildPath("p.e", { id: "1" });
    },
  },
  {
    place: "R3 — encodeParams of a definition, navigate",
    succeeds: ["resolved", "/e/n1"],
    fails: "rejected",
    logged: UNEXPECTED,
    refusal: codecRefusal("encodeParams", "e"),
    door: async (answer, options) => {
      const router = createRouter(
        withRoute({
          name: "e",
          path: "/e/:id",
          encodeParams: (channels) => answer(toTagged(channels)) as never,
        }),
        options,
      );

      await router.start("/");

      return () =>
        router.navigate("e", { id: "1" }).then((state) => state.path);
    },
  },
  {
    place: "R3 — encodeParams of a definition, start",
    succeeds: ["resolved", "/e/n1"],
    fails: "rejected",
    logged: [],
    refusal: codecRefusal("encodeParams", "e"),
    door: async (answer, options) => {
      const router = createRouter(
        withRoute({
          name: "e",
          path: "/e/:id",
          encodeParams: (channels) => answer(toTagged(channels)) as never,
        }),
        options,
      );

      return () => router.start("/e/1").then((state) => state.path);
    },
  },
  {
    // The match prints the state here too; only its path stays the URL's.
    place: "R3 — encodeParams of a definition, start that keeps the URL",
    succeeds: ["resolved", "/e/1"],
    fails: "rejected",
    logged: [],
    refusal: codecRefusal("encodeParams", "e"),
    door: async (answer, options) => {
      const router = createRouter(
        withRoute({
          name: "e",
          path: "/e/:id",
          encodeParams: (channels) => answer(toTagged(channels)) as never,
        }),
        { ...options, rewritePathOnMatch: false },
      );

      return () => router.start("/e/1").then((state) => state.path);
    },
  },
  {
    place: "R3 — decodeParams of update(), start",
    succeeds: ["resolved", 1],
    fails: "rejected",
    logged: [],
    refusal: codecRefusal("decodeParams", "e"),
    door: async (answer, options) => {
      const router = createRouter(
        withRoute({ name: "e", path: "/e/:id" }),
        options,
      );

      getRoutesApi(router).update("e", {
        decodeParams: (channels) => answer(toNumber(channels)) as never,
      });

      return () => router.start("/e/1").then((state) => state.params.id);
    },
  },
  {
    place: "R3 — encodeParams of update(), buildPath",
    succeeds: ["returned", "/e/n1"],
    fails: "threw",
    logged: [],
    refusal: codecRefusal("encodeParams", "e"),
    door: async (answer, options) => {
      const router = createRouter(
        withRoute({ name: "e", path: "/e/:id" }),
        options,
      );

      getRoutesApi(router).update("e", {
        encodeParams: (channels) => answer(toTagged(channels)) as never,
      });

      return () => router.buildPath("e", { id: "1" });
    },
  },
  {
    place: "R4 — forwardTo, the first read, navigate",
    succeeds: ["resolved", "b"],
    fails: "rejected",
    logged: UNEXPECTED,
    refusal: forwardToRefusal("old"),
    door: async (answer, options) => {
      const router = createRouter(
        withRoute({
          name: "old",
          path: "/old",
          forwardTo: () => answer("b") as string,
        }),
        options,
      );

      await router.start("/");

      return () => router.navigate("old").then(stateName);
    },
  },
  {
    place: "R4 — forwardTo, the first read, matchPath",
    succeeds: ["returned", "b"],
    fails: "threw",
    logged: [],
    refusal: forwardToRefusal("old"),
    door: async (answer, options) => {
      const router = createRouter(
        withRoute({
          name: "old",
          path: "/old",
          forwardTo: () => answer("b") as string,
        }),
        options,
      );

      return () => getPluginApi(router).matchPath("/old")?.name;
    },
  },
  {
    place: "R4 — forwardTo, a later read of the chain, navigate",
    succeeds: ["resolved", "b"],
    fails: "rejected",
    logged: UNEXPECTED,
    refusal: forwardToRefusal("mid"),
    door: async (answer, options) => {
      const router = createRouter(
        [
          ...ROUTES,
          { name: "old", path: "/old", forwardTo: () => "mid" },
          {
            name: "mid",
            path: "/mid",
            forwardTo: () => answer("b") as string,
          },
        ],
        options,
      );

      await router.start("/");

      return () => router.navigate("old").then(stateName);
    },
  },
  {
    place: "X2 — a guard factory, addActivateGuard",
    succeeds: ["returned", "registered"],
    fails: "threw",
    logged: [],
    refusal: factoryRefusal("canActivate"),
    door: async (answer, options) => {
      const router = createRouter(ROUTES, options);

      return () => {
        getLifecycleApi(router).addActivateGuard(
          "b",
          () => answer(() => true) as never,
        );

        return "registered";
      };
    },
  },
  {
    place: "X2 — a guard factory, addDeactivateGuard",
    succeeds: ["returned", "registered"],
    fails: "threw",
    logged: [],
    refusal: factoryRefusal("canDeactivate"),
    door: async (answer, options) => {
      const router = createRouter(ROUTES, options);

      return () => {
        getLifecycleApi(router).addDeactivateGuard(
          "b",
          () => answer(() => true) as never,
        );

        return "registered";
      };
    },
  },
  {
    place: "X2 — a guard factory of a definition, createRouter",
    succeeds: ["returned", "created"],
    fails: "threw",
    logged: [],
    refusal: factoryRefusal("canActivate"),
    door: async (answer, options) => () => {
      createRouter(
        withRoute({
          name: "g",
          path: "/g",
          canActivate: () => answer(() => true) as never,
        }),
        options,
      );

      return "created";
    },
  },
];

/** Calls `call` and settles it, naming the channel its answer took. */
async function settleCall(
  call: () => unknown,
): Promise<{ channel: Channel; value: unknown }> {
  let returned: unknown;

  try {
    returned = call();
  } catch (error: unknown) {
    return { channel: "threw", value: error };
  }

  if (!(returned instanceof Promise)) {
    return { channel: "returned", value: returned };
  }

  try {
    return { channel: "resolved", value: (await returned) as unknown };
  } catch (error: unknown) {
    return { channel: "rejected", value: error };
  }
}

async function attempt(
  place: Pick<Place, "place" | "door">,
  answer: Answer,
): Promise<Attempt> {
  const logged: string[] = [];
  let calls = 0;
  let settled: { channel: Channel; value: unknown } | undefined;

  const faults = await watchProcess(async () => {
    const call = await place.door(
      (valid) => {
        calls += 1;

        return answer(valid);
      },
      {
        logger: {
          level: "none",
          callbackIgnoresLevel: true,
          callback: (level, context, message) => {
            logged.push(`${level} [${context}] ${message}`);
          },
        },
      },
    );

    settled = await settleCall(call);
  });

  if (settled === undefined) {
    throw new Error(`${place.place}: the door did not settle`);
  }

  return { ...settled, logged, calls, ...faults };
}

/** Everything of an attempt but its value, which a refusal replaces. */
const course = ({
  channel,
  logged,
  calls,
  unhandled,
  uncaught,
}: Attempt): Omit<Attempt, "value"> => ({
  channel,
  logged,
  calls,
  unhandled,
  uncaught,
});

const describeError = (value: unknown): unknown =>
  value instanceof Error ? `${value.name}: ${value.message}` : value;

/** A thenable outside Promises/A+, with the count of calls of its `then`. */
function countedThenable(): { thenable: unknown; calls: () => number } {
  const inner = lateRejecting(failure);
  let calls = 0;

  return {
    thenable: {
      // eslint-disable-next-line unicorn/no-thenable -- a value carrying `then` is the shape under test
      then: (resolve: unknown, reject: (error: unknown) => void): void => {
        calls += 1;
        inner.then(resolve, reject);
      },
    },
    calls: () => calls,
  };
}

const THENABLES: readonly (readonly [string, Answer])[] = [
  [
    "an async function resolving the valid answer",
    async (valid) => {
      await Promise.resolve();

      return valid;
    },
  ],
  ["a rejected promise", () => Promise.reject(failure)],
  [
    "a rejected promise of another realm",
    () => vm.runInNewContext("Promise.reject(new Error('another realm'))"),
  ],
  ["a thenable outside Promises/A+", () => lateRejecting(failure)],
  ["a rejected promise whose `then` drifts", () => drifting(failure)],
  ["a thenable whose `then` throws", () => throwingThen(failure)],
  ["a `then` with a `call` of its own", () => ownCall(failure)],
  ["a `then` with a null prototype", () => nullProto(failure)],
];

/** A door that swallows the callback's throw: its answer is the same channel either way. */
interface Swallowing extends Pick<Place, "place" | "logged" | "door"> {
  readonly channel: Channel;
  /** What the call answers when the callback answers `valid`. */
  readonly succeeds: unknown;
  /** What the call answers when the callback throws. */
  readonly swallowed: unknown;
}

const SWALLOWING: readonly Swallowing[] = [
  {
    place: "R3 — encodeParams, canNavigateTo",
    channel: "returned",
    succeeds: true,
    swallowed: false,
    logged: [
      'warn [router.canNavigateTo] Printing route "e" threw while answering the predicate; treating the route as unreachable.',
    ],
    door: async (answer, options) => {
      const router = createRouter(
        withRoute({
          name: "e",
          path: "/e/:id",
          encodeParams: (channels) => answer(toTagged(channels)) as never,
        }),
        options,
      );

      await router.start("/");

      return () => router.canNavigateTo("e", { id: "1" });
    },
  },
  {
    place: "R4 — forwardTo, isActiveRoute",
    channel: "returned",
    succeeds: true,
    swallowed: false,
    logged: [
      'warn [router.isActiveRoute] Dynamic forwardTo of route "old" threw while resolving the active-link destination; treating the link as inactive.',
    ],
    door: async (answer, options) => {
      const router = createRouter(
        withRoute({
          name: "old",
          path: "/old",
          forwardTo: () => answer("b") as string,
        }),
        options,
      );

      await router.start("/b");

      return () => router.isActiveRoute("old");
    },
  },
];

/**
 * One row per refusing site whose valid answer is an object or a function —
 * `resolveOption` once, for the three options — and how many times `then` is
 * read on that answer. The `forwardTo` reads and a comparison key take a
 * string, on which nothing is read.
 */
const READS: readonly (readonly [string, number])[] = [
  ["R1 — a forwardState interceptor, navigate", 1],
  ["R1 — a step of the chain: an inner interceptor, navigate", 1],
  ["R2 — defaultParams", 1],
  ["R3 — decodeParams of a definition, start", 1],
  ["R3 — encodeParams of a definition, navigate", 1],
  ["R3 — decodeParams of update(), start", 1],
  ["R3 — encodeParams of update(), buildPath", 1],
  ["X2 — a guard factory, addActivateGuard", 0],
];

describe("the tables (#3111)", () => {
  it("CONTROL — every place and every shape registers its cells", () => {
    expect(PLACES).toHaveLength(24);
    expect(THENABLES).toHaveLength(8);
    expect(SWALLOWING).toHaveLength(2);
    expect(READS).toHaveLength(8);
  });
});

describe.each(PLACES)("$place (#3111)", (place) => {
  let thrown: Attempt;

  beforeAll(async () => {
    thrown = await attempt(place, () => {
      throw failure;
    });
  });

  it("CONTROL — a synchronous answer goes through", async () => {
    const valid = await attempt(place, (value) => value);

    expect(valid).toMatchObject({
      channel: place.succeeds[0],
      value: place.succeeds[1],
      calls: 1,
      unhandled: [],
      uncaught: [],
    });
  });

  it("CONTROL — a synchronous throw ends the call, the callback run once", () => {
    expect(thrown).toMatchObject({
      channel: place.fails,
      value: failure,
      logged: place.logged,
      calls: 1,
      unhandled: [],
      uncaught: [],
    });
  });

  it.each(THENABLES)(
    "%s: refused as the throw ends the call, nothing unhandled",
    async (_shape, answer) => {
      const refused = await attempt(place, answer);

      expect(describeError(refused.value)).toBe(`TypeError: ${place.refusal}`);
      expect(course(refused)).toStrictEqual(course(thrown));
    },
  );

  it("a thenable's `then` is called once: its promise is consumed", async () => {
    const counted = countedThenable();

    const refused = await attempt(place, () => counted.thenable);

    expect([describeError(refused.value), counted.calls()]).toStrictEqual([
      `TypeError: ${place.refusal}`,
      1,
    ]);
    expect(course(refused)).toStrictEqual(course(thrown));
  });

  it("a read of `then` that throws ends the call as the throw does", async () => {
    const unread = await attempt(place, () => unreadable(failure));

    expect(unread).toStrictEqual(thrown);
  });
});

describe.each(SWALLOWING)(
  "$place — a door that swallows the callback's throw swallows its refusal too (#3111)",
  (row) => {
    let thrown: Attempt;

    beforeAll(async () => {
      thrown = await attempt(row, () => {
        throw failure;
      });
    });

    it("CONTROL — a synchronous answer goes through", async () => {
      const valid = await attempt(row, (value) => value);

      expect(valid).toStrictEqual({
        channel: row.channel,
        value: row.succeeds,
        logged: [],
        calls: 1,
        unhandled: [],
        uncaught: [],
      });
    });

    it("CONTROL — a synchronous throw is swallowed", () => {
      expect(thrown).toStrictEqual({
        channel: row.channel,
        value: row.swallowed,
        logged: row.logged,
        calls: 1,
        unhandled: [],
        uncaught: [],
      });
    });

    it.each(THENABLES)(
      "%s: swallowed as the throw is",
      async (_shape, answer) => {
        await expect(attempt(row, answer)).resolves.toStrictEqual(thrown);
      },
    );
  },
);

describe("a synchronous answer pays one read of `then`, and a guard function none (#3111)", () => {
  const placeNamed = (name: string): Place => {
    const found = PLACES.find((place) => place.place === name);

    if (found === undefined) {
      throw new Error(`no place named ${name}`);
    }

    return found;
  };

  /** A copy of `valid` whose `then` is a getter that counts its reads and answers no function. */
  const withCountedThen = (
    valid: unknown,
    reads: { count: number },
  ): unknown => {
    const copy =
      typeof valid === "function"
        ? (...args: unknown[]): unknown =>
            (valid as (...passed: unknown[]) => unknown)(...args)
        : { ...(valid as object) };

    // eslint-disable-next-line unicorn/no-thenable -- a value carrying `then` is the shape under test
    return Object.defineProperty(copy, "then", {
      get: () => {
        reads.count += 1;
      },
    });
  };

  it.each(READS)("%s: %i", async (name, expected) => {
    const place = placeNamed(name);
    const reads = { count: 0 };

    const valid = await attempt(place, (value) =>
      withCountedThen(value, reads),
    );

    expect([valid.channel, valid.value, reads.count]).toStrictEqual([
      ...place.succeeds,
      expected,
    ]);
  });
});

describe("a refused option callback stops navigateToDefault before the options after it run (#3111)", () => {
  type Option = "defaultRoute" | "defaultParams" | "defaultSearch";

  /** Navigates to the default with `async` answering a promise, and names the callbacks that ran. */
  const navigateToDefault = async (
    async: Option | undefined,
  ): Promise<readonly [unknown, readonly Option[]]> => {
    const ran: Option[] = [];

    function answer(option: Option, value: unknown): unknown {
      ran.push(option);

      return option === async ? Promise.resolve(value) : value;
    }

    const router = createRouter(ROUTES, {
      logger: { level: "none" },
      defaultRoute: () => answer("defaultRoute", "d") as string,
      defaultParams: () => answer("defaultParams", { lang: "en" }) as never,
      defaultSearch: () => answer("defaultSearch", {}) as never,
    });

    await router.start("/");

    const outcome = await router.navigateToDefault().then(
      (state) => state.path,
      (error: unknown) => describeError(error),
    );

    return [outcome, ran];
  };

  it("CONTROL — synchronous callbacks all run, in order", async () => {
    await expect(navigateToDefault(undefined)).resolves.toStrictEqual([
      "/d/en",
      ["defaultRoute", "defaultParams", "defaultSearch"],
    ]);
  });

  it("an async defaultRoute is refused before defaultParams and defaultSearch run", async () => {
    await expect(navigateToDefault("defaultRoute")).resolves.toStrictEqual([
      `TypeError: ${optionRefusal("defaultRoute")}`,
      ["defaultRoute"],
    ]);
  });

  it("an async defaultParams is refused before defaultSearch runs", async () => {
    await expect(navigateToDefault("defaultParams")).resolves.toStrictEqual([
      `TypeError: ${optionRefusal("defaultParams")}`,
      ["defaultRoute", "defaultParams"],
    ]);
  });
});

describe("a param value whose toString answers a thenable — objectComparisonKey (#3111)", () => {
  class Key {
    readonly #answer: () => unknown;

    constructor(answer: () => unknown) {
      this.#answer = answer;
    }

    toString(): unknown {
      return this.#answer();
    }
  }

  const compare = (answer: () => unknown): boolean => {
    const router = createRouter(ROUTES, { logger: { level: "none" } });
    const state = (): State =>
      ({
        name: "b",
        path: "/b",
        params: { k: new Key(answer) },
        search: {},
      }) as unknown as State;

    // `false`: every key of `params`; the default compares the route's URL
    // slots only, and `/b` has none.
    return router.areStatesEqual(state(), state(), false);
  };

  it("CONTROL — a key its toString answers compares the two values equal", () => {
    expect(compare(() => "same")).toBe(true);
  });

  it("a rejected promise is consumed, and the two values compare by identity", async () => {
    let answer: boolean | undefined;

    const faults = await watchProcess(async () => {
      answer = compare(() => Promise.reject(failure));
    });

    expect({ answer, ...faults }).toStrictEqual({
      answer: false,
      unhandled: [],
      uncaught: [],
    });
  });

  it("a thenable's `then` is called once", async () => {
    const counted = countedThenable();
    let answer: boolean | undefined;

    const faults = await watchProcess(async () => {
      answer = compare(() => counted.thenable);
    });

    expect({ answer, calls: counted.calls(), ...faults }).toStrictEqual({
      answer: false,
      calls: 1,
      unhandled: [],
      uncaught: [],
    });
  });
});

describe("a forwardTo function's source is read by the intrinsic, not its own toString — assertForwardToShape (#3111)", () => {
  const ASYNC_SHAPE =
    '[router] forwardTo callback cannot be async for route "f". Async functions break matchPath/buildPath.';

  /** A synchronous `forwardTo`, a new one per call, whose source names the transpiled-async helper. */
  const transpiledShape = (): (() => string) =>
    function shaped(): string {
      const marker = "__awaiter";

      return marker.length > 0 ? "b" : "home";
    };

  const register = (forwardTo: unknown): unknown => {
    try {
      createRouter(withRoute({ name: "f", path: "/f", forwardTo } as Route), {
        logger: { level: "none" },
      });
    } catch (error: unknown) {
      return describeError(error);
    }

    return "registered";
  };

  it("CONTROL — a source that names `__awaiter` is refused", () => {
    expect(register(transpiledShape())).toBe(`TypeError: ${ASYNC_SHAPE}`);
  });

  it("a Function.prototype.toString replaced after the router loaded cannot hide that source", () => {
    const intrinsic = Function.prototype.toString;
    let verdict: unknown;

    Function.prototype.toString = function replaced(): string {
      return "function plain() {}";
    };

    try {
      verdict = register(transpiledShape());
    } finally {
      Function.prototype.toString = intrinsic;
    }

    expect(verdict).toBe(`TypeError: ${ASYNC_SHAPE}`);
  });

  it("an own toString cannot hide that source", () => {
    const disguised = Object.assign(transpiledShape(), {
      toString: () => "function plain() {}",
    });

    expect(register(disguised)).toBe(`TypeError: ${ASYNC_SHAPE}`);
  });

  it("an own toString answering a rejected promise is never called, and the forward works", async () => {
    let calls = 0;
    let name: string | undefined;
    const forwardTo = Object.assign(() => "b", {
      toString: (): unknown => {
        calls += 1;

        return Promise.reject(failure);
      },
    });

    const faults = await watchProcess(async () => {
      const router = createRouter(
        withRoute({ name: "f", path: "/f", forwardTo }),
        { logger: { level: "none" } },
      );

      await router.start("/");

      const state = await router.navigate("f");

      name = state.name;
    });

    expect({ calls, name, ...faults }).toStrictEqual({
      calls: 0,
      name: "b",
      unhandled: [],
      uncaught: [],
    });
  });
});
