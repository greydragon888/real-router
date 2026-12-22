import { describe, expect, it, vi } from "vitest";

import {
  createRouter,
  errorCodes,
  events,
  RouterError,
} from "@real-router/core";
import { getLifecycleApi, getPluginApi } from "@real-router/core/api";

import { captureSyncThrow } from "../../helpers";
import {
  CONTAINER_SHAPES,
  NON_OBJECT_CONTAINERS,
} from "../../helpers/hostileBags";
import { watchProcess } from "../../helpers/thenables";

import type { Options, Params, Router, State } from "@real-router/core";

/**
 * Core reads what application code threw — its prototype and its `code` — and
 * a read may itself throw (#3244, class D′ #3195, requirements 3 and 4). At
 * every door the failure still reaches the caller by the channel the door
 * promises and every observer once, as one object (#3088): a value whose
 * prototype cannot be read as the `cause` of an `Error`, one whose `code`
 * cannot be read as it is.
 *
 * The net that logs a rejection reads it too. A read that throws there leaves
 * the report to `console.error`, with the rejection and the throw beside it, in
 * the `navigate` family as in `start()` (`report-unawaited-3196.test.ts`), and
 * leaves nothing unhandled, whether or not the caller catches the rejection.
 *
 * The whole body of `navigate()` and `navigateToDefault()` in the namespace is
 * under the net, as `navigateToState()`'s is: a throw anywhere in it rejects
 * the call rather than leaving it synchronously.
 */

const NAVIGATION_LINE = "[router] Unexpected navigation error";
const NOT_FOUND_LINE =
  "[router.navigateToNotFound] Unexpected navigation error";
const START_LINE = "[router.start] Unexpected start error";

/**
 * They stand in for the thrown value and for the `Error` that carries it: a
 * deep comparison, and the diff of a failed one, would read its prototype.
 */
const THE_VALUE = "the thrown value";
const ITS_CARRIER = "an Error whose cause it is";

interface Unreadable {
  /** The thrown value. */
  readonly value: unknown;
  /** What reading its `code` throws, for a value that arrives as it is. */
  readonly fault?: unknown;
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

/** Values a read by core throws on — of the prototype, or of `code`. */
const UNREADABLE: readonly (readonly [
  kind: string,
  build: () => Unreadable,
])[] = [
  [
    "a Proxy whose getPrototypeOf trap throws",
    () => ({
      value: new Proxy(
        {},
        {
          getPrototypeOf: (): never => {
            throw new Error("prototype trap");
          },
        },
      ),
    }),
  ],
  [
    "a revoked Proxy",
    () => {
      const { proxy, revoke } = Proxy.revocable({}, {});

      revoke();

      return { value: proxy };
    },
  ],
  ["an object on RouterError.prototype whose code getter throws", throwingCode],
];

interface Door {
  readonly options?: Partial<Options>;
  /** Puts the throw where application code runs, before the call. */
  readonly arrange?: (router: Router) => void;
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

const toItem = (router: Router): Promise<State> =>
  router.navigate("item", { id: "1" });

const toDefault = (router: Router): Promise<State> =>
  router.navigateToDefault();

/** Each public method the navigation net serves, at each place it may throw. */
const NAVIGATE_DOORS: readonly (readonly [
  door: string,
  open: (value: unknown) => Door,
])[] = [
  [
    "navigate(), a descriptor getter throws it",
    (value) => ({
      call: (router) =>
        router.navigate(throwingField("name", value) as { name: string }),
    }),
  ],
  [
    "navigate(), a params getter throws it",
    (value) => ({
      call: (router) =>
        router.navigate("item", throwingField("id", value) as Params),
    }),
  ],
  [
    "navigate(), a guard throws it",
    (value) => ({
      arrange: (router) => {
        getLifecycleApi(router).addActivateGuard("item", () => () => {
          throw value;
        });
      },
      call: toItem,
    }),
  ],
  [
    "navigate(), a subscribeLeave listener throws it",
    (value) => ({
      arrange: (router) => {
        router.subscribeLeave(() => {
          throw value;
        });
      },
      call: toItem,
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
      call: toDefault,
    }),
  ],
  [
    "navigateToDefault(), a subscribeLeave listener throws it",
    (value) => ({
      options: { defaultRoute: "item", defaultParams: { id: "1" } },
      arrange: (router) => {
        router.subscribeLeave(() => {
          throw value;
        });
      },
      call: toDefault,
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

const boot = (router: Router): Promise<State> => router.start("/item/1");

/** Each place of `start()` that may throw, on a router not started yet. */
const START_DOORS: readonly (readonly [
  door: string,
  open: (value: unknown) => Door,
])[] = [
  [
    "start(), an interceptor throws it",
    (value) => ({
      arrange: (router) => {
        getPluginApi(router).addInterceptor("start", (): never => {
          throw value;
        });
      },
      call: boot,
    }),
  ],
  [
    "start(), an interceptor rejects with it",
    (value) => ({
      arrange: (router) => {
        getPluginApi(router).addInterceptor("start", () =>
          Promise.reject(value),
        );
      },
      call: boot,
    }),
  ],
  [
    "start(), a guard of the start route throws it",
    (value) => ({
      arrange: (router) => {
        getLifecycleApi(router).addActivateGuard("item", () => () => {
          throw value;
        });
      },
      call: boot,
    }),
  ],
];

const cellsOf = (
  doors: typeof NAVIGATE_DOORS,
): {
  door: string;
  kind: string;
  open: (value: unknown) => Door;
  build: () => Unreadable;
}[] =>
  doors.flatMap(([door, open]) =>
    UNREADABLE.map(([kind, build]) => ({ door, kind, open, build })),
  );

const NAVIGATE_CELLS = cellsOf(NAVIGATE_DOORS);
const START_CELLS = cellsOf(START_DOORS);

/**
 * Values core can read, none of them a `RouterError` of this core: the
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

interface Watched {
  readonly router: Router;
  /** What the router's logger reported, as its callback sees it. */
  readonly logged: string[];
  /** What `onTransitionError` received. */
  readonly observed: unknown[];
}

function watchedRouter({ options, arrange }: Partial<Door> = {}): Watched {
  const logged: string[] = [];
  const observed: unknown[] = [];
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

  router.usePlugin(() => ({
    onTransitionError: (_toState, _fromState, error) => {
      observed.push(error);
    },
  }));
  arrange?.(router);

  return { router, logged, observed };
}

async function startedRouter(door: Partial<Door> = {}): Promise<Watched> {
  const { arrange, ...rest } = door;
  const watched = watchedRouter(rest);

  await watched.router.start("/");
  arrange?.(watched.router);
  watched.logged.length = 0;

  return watched;
}

/** `THE_VALUE` and `ITS_CARRIER` for what they stand in for, `each` otherwise. */
const naming =
  (value: unknown) =>
  (each: unknown): unknown => {
    if (each === value) {
      return THE_VALUE;
    }

    return each instanceof Error && each.cause === value ? ITS_CARRIER : each;
  };

/** The one object a failure arrives as, by whether core could read the value. */
const arrivesAs = ({ fault }: Unreadable): string =>
  fault === undefined ? ITS_CARRIER : THE_VALUE;

/** What the net writes about it: through the logger, or past it with the fault. */
const lineOf = (
  line: string,
  unreadable: Unreadable,
): { logged: string[]; printed: unknown[][] } =>
  unreadable.fault === undefined
    ? { logged: [`error ${line}`], printed: [[line, ITS_CARRIER]] }
    : { logged: [], printed: [[line, THE_VALUE, unreadable.fault]] };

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

/** Runs `call` without `await`: what was logged, printed, observed, and left. */
async function leaveUnawaited(
  { router, logged, observed }: Watched,
  value: unknown,
  call: Door["call"],
): Promise<object> {
  const name = naming(value);
  const printed = vi.spyOn(console, "error").mockImplementation(() => {});

  const seen = await watchProcess(async () => {
    void call(router);
  });

  return {
    logged,
    printed: printed.mock.calls.map((line) => line.map((each) => name(each))),
    observed: observed.map((each) => name(each)),
    // The line names the object the observers received.
    oneObject: printed.mock.calls[0]?.[1] === observed[0],
    unhandled: seen.unhandled.map((each) => name(each)),
    uncaught: seen.uncaught.map((each) => name(each)),
  };
}

/** Runs `call` for a caller that catches: how it failed, and the same readings. */
async function catchOutcome(
  { router, logged, observed }: Watched,
  value: unknown,
  call: Door["call"],
): Promise<object> {
  const name = naming(value);
  const printed = vi.spyOn(console, "error").mockImplementation(() => {});
  let outcome: Outcome | undefined;

  const seen = await watchProcess(async () => {
    outcome = await outcomeOf(() => call(router));
  });
  const caught =
    outcome !== undefined && "error" in outcome ? outcome.error : undefined;

  return {
    channel: outcome?.channel,
    caught: name(caught),
    logged,
    printed: printed.mock.calls.map((line) => line.map((each) => name(each))),
    observed: observed.map((each) => name(each)),
    oneObject: caught === observed[0],
    unhandled: seen.unhandled.map((each) => name(each)),
    uncaught: seen.uncaught.map((each) => name(each)),
  };
}

const NOTHING_LEFT = { oneObject: true, unhandled: [], uncaught: [] };

describe("a thrown value core cannot read (#3244)", () => {
  it("CONTROL — the watch sees a rejection a `.catch()` reaction leaves", async () => {
    const fault = new Error("the reaction threw");

    const seen = await watchProcess(async () => {
      void Promise.reject(new Error("handled")).catch(() => {
        throw fault;
      });
    });

    expect(seen).toStrictEqual({ unhandled: [fault], uncaught: [] });
  });

  it("each table registers its cells: ten doors, three values", () => {
    expect(NAVIGATE_DOORS).toHaveLength(7);
    expect(START_DOORS).toHaveLength(3);
    expect(UNREADABLE).toHaveLength(3);
    expect(NAVIGATE_CELLS).toHaveLength(21);
    expect(START_CELLS).toHaveLength(9);
  });

  it.each(NAVIGATE_CELLS)(
    "$door — $kind: left without `await`, it is one line and one report, and nothing is unhandled",
    async ({ open, build }) => {
      const unreadable = build();
      const door = open(unreadable.value);
      const watched = await startedRouter(door);

      await expect(
        leaveUnawaited(watched, unreadable.value, door.call),
      ).resolves.toStrictEqual({
        ...NOTHING_LEFT,
        ...lineOf(NAVIGATION_LINE, unreadable),
        observed: [arrivesAs(unreadable)],
      });

      watched.router.dispose();
    },
  );

  it.each(NAVIGATE_CELLS)(
    "$door — $kind: a caller that awaits it gets the rejection the observers got, and the same line is written",
    async ({ open, build }) => {
      const unreadable = build();
      const door = open(unreadable.value);
      const watched = await startedRouter(door);

      await expect(
        catchOutcome(watched, unreadable.value, door.call),
      ).resolves.toStrictEqual({
        ...NOTHING_LEFT,
        ...lineOf(NAVIGATION_LINE, unreadable),
        channel: "rejection",
        caught: arrivesAs(unreadable),
        observed: [arrivesAs(unreadable)],
      });

      watched.router.dispose();
    },
  );

  it.each(START_CELLS)(
    "$door — $kind: left without `await`, it is one line and one report, and nothing is unhandled",
    async ({ open, build }) => {
      const unreadable = build();
      const door = open(unreadable.value);
      const watched = watchedRouter(door);

      await expect(
        leaveUnawaited(watched, unreadable.value, door.call),
      ).resolves.toStrictEqual({
        ...NOTHING_LEFT,
        ...lineOf(START_LINE, unreadable),
        observed: [arrivesAs(unreadable)],
      });

      watched.router.dispose();
    },
  );

  it.each(START_CELLS)(
    "$door — $kind: a caller that awaits it gets the rejection the observers got, and no line is written",
    async ({ open, build }) => {
      const unreadable = build();
      const door = open(unreadable.value);
      const watched = watchedRouter(door);

      await expect(
        catchOutcome(watched, unreadable.value, door.call),
      ).resolves.toStrictEqual({
        ...NOTHING_LEFT,
        logged: [],
        printed: [],
        channel: "rejection",
        caught: arrivesAs(unreadable),
        observed: [arrivesAs(unreadable)],
      });

      watched.router.dispose();
    },
  );

  it.each(UNREADABLE)(
    "navigateToNotFound(), a canDeactivate guard throws it — %s: thrown to the caller as the observers got it, and one line is written",
    async (_kind, build) => {
      const unreadable = build();
      const { router, logged, observed } = await startedRouter({
        arrange: (started) => {
          getLifecycleApi(started).addDeactivateGuard("home", () => () => {
            throw unreadable.value;
          });
        },
      });
      const name = naming(unreadable.value);
      const printed = vi.spyOn(console, "error").mockImplementation(() => {});
      const thrown = captureSyncThrow(() =>
        router.navigateToNotFound("/nowhere"),
      );

      expect({
        thrown: name(thrown),
        observed: observed.map((each) => name(each)),
        oneObject: thrown === observed[0],
        logged,
        printed: printed.mock.calls.map((line) =>
          line.map((each) => name(each)),
        ),
      }).toStrictEqual({
        thrown: arrivesAs(unreadable),
        observed: [arrivesAs(unreadable)],
        oneObject: true,
        ...lineOf(NOT_FOUND_LINE, unreadable),
      });

      router.dispose();
    },
  );

  it.each(UNREADABLE)(
    "PluginApi.emitTransitionError() handed it — %s: the observers get it once",
    async (_kind, build) => {
      const unreadable = build();
      const { router, logged, observed } = await startedRouter();

      getPluginApi(router).emitTransitionError(unreadable.value as Error);

      expect({
        observed: observed.map(naming(unreadable.value)),
        logged,
      }).toStrictEqual({ observed: [arrivesAs(unreadable)], logged: [] });

      router.dispose();
    },
  );

  it("the readable table registers its cells: an Error, six containers, six non-objects", () => {
    expect(READABLE).toHaveLength(13);
  });

  it.each(READABLE)(
    "CONTROL — %s, which core can read, goes to the router's logger with no throw beside it",
    async (_shape, value) => {
      const watched = await startedRouter();
      const arrives = value instanceof Error ? THE_VALUE : ITS_CARRIER;

      await expect(
        leaveUnawaited(watched, value, (router) =>
          router.navigate("item", throwingField("id", value) as Params),
        ),
      ).resolves.toStrictEqual({
        ...NOTHING_LEFT,
        logged: [`error ${NAVIGATION_LINE}`],
        printed: [[NAVIGATION_LINE, arrives]],
        observed: [arrives],
      });

      watched.router.dispose();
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
});
