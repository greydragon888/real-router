import { describe, expect, it, vi } from "vitest";

import {
  createRouter,
  errorCodes,
  events,
  RouterError,
} from "@real-router/core";
import { getPluginApi } from "@real-router/core/api";

import {
  CONTAINER_SHAPES,
  NON_OBJECT_CONTAINERS,
} from "../../helpers/hostileBags";
import { watchProcess } from "../../helpers/thenables";

import type { Options, Params, Router, State } from "@real-router/core";

/**
 * The `navigate` family's net holds what `start()`'s holds (#3244, class D′
 * #3195, requirements 3 and 4).
 *
 * The net asks `isExpectedRejection` about each rejection, and the predicate
 * reads the rejection's prototype and its `code`. A read that throws leaves
 * the report to `console.error`, with the rejection and the throw beside it,
 * as `start()`'s net leaves it (`report-unawaited-3196.test.ts`), and leaves
 * nothing unhandled, whether or not the caller catches the rejection.
 *
 * The whole body of `navigate()` and `navigateToDefault()` in the namespace is
 * under the net too, as `navigateToState()`'s is: a throw anywhere in it
 * rejects the call rather than leaving it synchronously.
 */

const NAVIGATION_LINE = "[router] Unexpected navigation error";
const START_LINE = "[router.start] Unexpected start error";

/**
 * Stands in for the rejection: a deep comparison, and the diff of a failed
 * one, would read its prototype.
 */
const THE_REJECTION = "the rejection";

interface Unreadable {
  /** The rejection. */
  readonly value: unknown;
  /** What reading it throws. */
  readonly fault: unknown;
}

/** What reading `value`'s prototype throws: an error equal to the predicate's. */
function readFault(value: object): unknown {
  try {
    Object.getPrototypeOf(value);
  } catch (error: unknown) {
    return error;
  }

  return "the read did not throw";
}

/** An object on `RouterError.prototype` whose `code` getter throws. */
function throwingCode(): Unreadable {
  const fault = new Error("code getter");

  return {
    value: Object.create(RouterError.prototype, {
      code: {
        get: (): never => {
          throw fault;
        },
      },
    }) as unknown,
    fault,
  };
}

/** Values whose read by the predicate throws — of the prototype, or of `code`. */
const UNREADABLE: readonly (readonly [
  kind: string,
  build: () => Unreadable,
])[] = [
  [
    "a Proxy whose getPrototypeOf trap throws",
    () => {
      const fault = new Error("prototype trap");

      return {
        value: new Proxy(
          {},
          {
            getPrototypeOf: (): never => {
              throw fault;
            },
          },
        ),
        fault,
      };
    },
  ],
  [
    "a revoked Proxy",
    () => {
      const { proxy, revoke } = Proxy.revocable({}, {});

      revoke();

      return { value: proxy, fault: readFault(proxy) };
    },
  ],
  ["an object on RouterError.prototype whose code getter throws", throwingCode],
];

interface Door {
  readonly options?: Partial<Options>;
  readonly call: (router: Router) => Promise<unknown>;
}

/** An own enumerable getter that throws `value` when it is read. */
function throwingField(field: string, value: unknown): object {
  return Object.defineProperty({}, field, {
    enumerable: true,
    get: (): never => {
      throw value;
    },
  });
}

/** Each public method `#settle` serves, fed a rejection it hands on as is. */
const DOORS: readonly (readonly [
  door: string,
  open: (value: unknown) => Door,
])[] = [
  [
    "navigate(), a params getter throws it",
    (value) => ({
      call: (router) =>
        router.navigate("item", throwingField("id", value) as Params),
    }),
  ],
  [
    "navigateToDefault(), a defaultParams callback throws it",
    (value) => ({
      options: {
        defaultRoute: "item",
        defaultParams: (): never => {
          throw value;
        },
      },
      call: (router) => router.navigateToDefault(),
    }),
  ],
  [
    "PluginApi.navigateToState(), a name getter throws it",
    (value) => ({
      call: (router) =>
        getPluginApi(router).navigateToState(
          throwingField("name", value) as State,
        ),
    }),
  ],
];

const CELLS = DOORS.flatMap(([door, open]) =>
  UNREADABLE.map(([kind, build]) => ({ door, kind, open, build })),
);

/**
 * Rejections the net can read, none of them a `RouterError` of this core: the
 * containers carry a code core expects, which alone does not make them one.
 */
const READABLE: readonly (readonly [shape: string, value: unknown])[] = [
  ["an Error", new Error("getter failed")],
  ...CONTAINER_SHAPES.map(
    ([label, wrap]) =>
      [`a bag ${label}`, wrap({ code: errorCodes.SAME_STATES })] as const,
  ),
  ...NON_OBJECT_CONTAINERS,
];

/** The router's logger callback sees what the router's logger reports. */
async function startedRouter(
  options: Partial<Options> = {},
): Promise<{ router: Router; logged: string[] }> {
  const logged: string[] = [];
  const router = createRouter(
    [
      { name: "home", path: "/" },
      { name: "item", path: "/item/:id" },
    ],
    {
      ...options,
      logger: {
        callback: (level, context, message) => {
          logged.push(`${level} [${context}] ${message}`);
        },
      },
    },
  );

  await router.start("/");
  logged.length = 0;

  return { router, logged };
}

const byIdentity =
  (value: unknown) =>
  (values: unknown[]): unknown[] =>
    values.map((each) => (each === value ? THE_REJECTION : each));

describe("a rejection whose read by the net throws (#3244)", () => {
  it("CONTROL — the watch sees a rejection a `.catch()` reaction leaves", async () => {
    const fault = new Error("the reaction threw");

    const seen = await watchProcess(async () => {
      void Promise.reject(new Error("handled")).catch(() => {
        throw fault;
      });
    });

    expect(seen).toStrictEqual({ unhandled: [fault], uncaught: [] });
  });

  it("each table registers its cells: three doors, three values, nine cells", () => {
    expect(DOORS).toHaveLength(3);
    expect(UNREADABLE).toHaveLength(3);
    expect(CELLS).toHaveLength(9);
  });

  it.each(CELLS)(
    "$door — $kind: left without `await`, it is one line on console.error, with the throw, and nothing is unhandled",
    async ({ open, build }) => {
      const { value, fault } = build();
      const { options, call } = open(value);
      const { router, logged } = await startedRouter(options);
      const printed = vi.spyOn(console, "error").mockImplementation(() => {});

      const seen = await watchProcess(async () => {
        void call(router);
      });

      expect({
        logged,
        printed: printed.mock.calls.map(byIdentity(value)),
        unhandled: byIdentity(value)(seen.unhandled),
        uncaught: byIdentity(value)(seen.uncaught),
      }).toStrictEqual({
        logged: [],
        printed: [[NAVIGATION_LINE, THE_REJECTION, fault]],
        unhandled: [],
        uncaught: [],
      });

      router.dispose();
    },
  );

  it.each(CELLS)(
    "$door — $kind: a caller that awaits it gets the rejection, and nothing is unhandled",
    async ({ open, build }) => {
      const { value, fault } = build();
      const { options, call } = open(value);
      const { router } = await startedRouter(options);
      const printed = vi.spyOn(console, "error").mockImplementation(() => {});
      let caught: unknown;

      const seen = await watchProcess(async () => {
        try {
          await call(router);
        } catch (error: unknown) {
          caught = error;
        }
      });

      expect({
        caught: byIdentity(value)([caught]),
        printed: printed.mock.calls.map(byIdentity(value)),
        unhandled: byIdentity(value)(seen.unhandled),
        uncaught: byIdentity(value)(seen.uncaught),
      }).toStrictEqual({
        caught: [THE_REJECTION],
        printed: [[NAVIGATION_LINE, THE_REJECTION, fault]],
        unhandled: [],
        uncaught: [],
      });

      router.dispose();
    },
  );

  it.each(UNREADABLE)(
    "%s: the net of navigate() reports it as the net of start() does",
    async (_kind, build) => {
      const navigated = build();
      const { router } = await startedRouter();
      const starting = build();
      const unstarted = createRouter([{ name: "home", path: "/" }]);

      getPluginApi(unstarted).addInterceptor("start", (): never => {
        throw starting.value;
      });

      const printed = vi.spyOn(console, "error").mockImplementation(() => {});

      const seen = await watchProcess(async () => {
        void router.navigate(
          "item",
          throwingField("id", navigated.value) as Params,
        );
        void unstarted.start("/");
      });

      const named = (values: unknown[]): unknown[] =>
        values.map((each) =>
          each === navigated.value || each === starting.value
            ? THE_REJECTION
            : each,
        );

      expect({
        printed: printed.mock.calls.map((call) => named(call)),
        unhandled: named(seen.unhandled),
        uncaught: named(seen.uncaught),
      }).toStrictEqual({
        printed: [
          [NAVIGATION_LINE, THE_REJECTION, navigated.fault],
          [START_LINE, THE_REJECTION, starting.fault],
        ],
        unhandled: [],
        uncaught: [],
      });

      router.dispose();
      unstarted.dispose();
    },
  );

  it("the readable table registers its cells: an Error, six containers, six non-objects", () => {
    expect(READABLE).toHaveLength(13);
  });

  it.each(READABLE)(
    "CONTROL — %s, which the net can read, goes to the router's logger with no throw beside it",
    async (_shape, value) => {
      const { router, logged } = await startedRouter();
      const printed = vi.spyOn(console, "error").mockImplementation(() => {});

      const seen = await watchProcess(async () => {
        void router.navigate("item", throwingField("id", value) as Params);
      });

      expect({
        logged,
        printed: printed.mock.calls.map(byIdentity(value)),
        seen,
      }).toStrictEqual({
        logged: ["error [router] Unexpected navigation error"],
        printed: [[NAVIGATION_LINE, THE_REJECTION]],
        seen: { unhandled: [], uncaught: [] },
      });

      router.dispose();
    },
  );

  it("a rejection the net can read, whose report the logger cannot print: one more line on console.error, with the throw, and nothing is unhandled", async () => {
    const thrown = new Error("getter failed");
    const consoleFault = new Error("console.error threw");
    const { router, logged } = await startedRouter();
    let throwsNext = true;
    const printed = vi.spyOn(console, "error").mockImplementation(() => {
      if (throwsNext) {
        throwsNext = false;

        throw consoleFault;
      }
    });

    const seen = await watchProcess(async () => {
      void router.navigate("item", throwingField("id", thrown) as Params);
    });

    expect({ logged, printed: printed.mock.calls, seen }).toStrictEqual({
      logged: [],
      printed: [
        [NAVIGATION_LINE, thrown],
        [NAVIGATION_LINE, thrown, consoleFault],
      ],
      seen: { unhandled: [], uncaught: [] },
    });

    router.dispose();
  });
});

type Outcome =
  | { channel: "sync"; error: unknown }
  | { channel: "rejection"; error: unknown }
  | { channel: "resolved"; state: unknown };

/** The channel of the failure apart from its value: a sync throw is caught alone. */
async function outcomeOf(call: () => Promise<unknown>): Promise<Outcome> {
  let pending: Promise<unknown>;

  // eslint-disable-next-line sonarjs/no-try-promise -- the try captures the SYNC throw alone; the rejection half is awaited below, on its own
  try {
    pending = call();
  } catch (error: unknown) {
    return { channel: "sync", error };
  }

  try {
    return { channel: "resolved", state: await pending };
  } catch (error: unknown) {
    return { channel: "rejection", error };
  }
}

/**
 * A throw out of the body of `navigate()` or `navigateToDefault()` of the
 * namespace, through the public API: the body announces its own refusal,
 * `ROUTE_NOT_FOUND`, a listener of it throws, and the logger cannot print the
 * listener's error because `console.error` throws.
 */
const BODY_DOORS: readonly (readonly [
  door: string,
  options: Partial<Options>,
  call: (router: Router) => Promise<unknown>,
])[] = [
  [
    "navigate() to a route that does not exist",
    {},
    (router) => router.navigate("nope"),
  ],
  [
    "navigateToDefault() to a defaultRoute that does not exist",
    { defaultRoute: "nope" },
    (router) => router.navigateToDefault(),
  ],
];

/**
 * A throw out of the same bodies with no console fault: a synchronous
 * `subscribeLeave` listener throws a value whose `code` the failure arc reads,
 * and the read throws.
 */
const LEAVE_DOORS: readonly (readonly [
  door: string,
  options: Partial<Options>,
  call: (router: Router) => Promise<unknown>,
])[] = [
  ["navigate()", {}, (router) => router.navigate("item", { id: "1" })],
  [
    "navigateToDefault()",
    { defaultRoute: "item", defaultParams: { id: "1" } },
    (router) => router.navigateToDefault(),
  ],
];

describe("a throw in the namespace's body rejects the call (#3244)", () => {
  it("the table registers its cells: two doors", () => {
    expect(BODY_DOORS).toHaveLength(2);
  });

  it.each(BODY_DOORS)(
    "%s: a listener's throw the logger cannot print rejects the promise",
    async (_door, options, call) => {
      const router = createRouter(
        [
          { name: "home", path: "/" },
          { name: "item", path: "/item/:id" },
        ],
        options,
      );

      await router.start("/");

      const listenerFault = new Error("listener threw");
      const consoleFault = new Error("console.error threw");
      let throwsNext = true;

      getPluginApi(router).addEventListener(events.TRANSITION_ERROR, () => {
        throw listenerFault;
      });

      const printed = vi.spyOn(console, "error").mockImplementation(() => {
        if (throwsNext) {
          throwsNext = false;

          throw consoleFault;
        }
      });
      let outcome: Outcome | undefined;

      const seen = await watchProcess(async () => {
        outcome = await outcomeOf(() => call(router));
      });

      expect({ outcome, printed: printed.mock.calls, seen }).toStrictEqual({
        outcome: { channel: "rejection", error: consoleFault },
        printed: [
          [
            `[router] Error in listener for ${events.TRANSITION_ERROR}:`,
            listenerFault,
          ],
          [NAVIGATION_LINE, consoleFault],
        ],
        seen: { unhandled: [], uncaught: [] },
      });

      router.dispose();
    },
  );

  it("the leave table registers its cells: two doors", () => {
    expect(LEAVE_DOORS).toHaveLength(2);
  });

  it.each(LEAVE_DOORS)(
    "%s: a subscribeLeave listener throws a value whose `code` cannot be read, and the call rejects with the read's fault",
    async (_door, options, call) => {
      const { value, fault } = throwingCode();
      const router = createRouter(
        [
          { name: "home", path: "/" },
          { name: "item", path: "/item/:id" },
        ],
        options,
      );

      await router.start("/");

      router.subscribeLeave(() => {
        throw value;
      });

      const printed = vi.spyOn(console, "error").mockImplementation(() => {});
      let outcome: Outcome | undefined;

      const seen = await watchProcess(async () => {
        outcome = await outcomeOf(() => call(router));
      });

      expect({ outcome, printed: printed.mock.calls, seen }).toStrictEqual({
        outcome: { channel: "rejection", error: fault },
        printed: [[NAVIGATION_LINE, fault]],
        seen: { unhandled: [], uncaught: [] },
      });

      router.dispose();
    },
  );
});
